interface Token {
  text: string;
  key: string;
  spaceBefore: boolean;
}

interface DiffSegment {
  kind: 'equal' | 'remove' | 'add';
  text: string;
  spaceBefore: boolean;
}

type RawBlock =
  | { kind: 'equal'; orig: Token[]; pol: Token[] }
  | { kind: 'change'; removed: Token[]; added: Token[] };

const TOKEN_PATTERN = /(\s*)(\p{L}[\p{L}\p{N}'’-]*|\p{N}+(?:[.,]\p{N}+)*|[^\s])/gu;
const FUNCTION_WORDS = new Set([
  'a', 'an', 'the', 'to', 'of', 'in', 'on', 'at', 'for', 'by', 'with',
  'from', 'as', 'is', 'am', 'are', 'was', 'were', 'be', 'or', 'and',
]);

function normalizeTokenKey(value: string): string {
  return value
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"');
}

function tokenize(input: string): Token[] {
  const trimmed = input.trim();
  if (!trimmed) {
    return [];
  }

  const tokens: Token[] = [];
  for (const match of trimmed.matchAll(TOKEN_PATTERN)) {
    const text = match[2];
    tokens.push({
      text,
      key: normalizeTokenKey(text),
      spaceBefore: tokens.length > 0 && match[1].length > 0,
    });
  }
  return tokens;
}

function joinTokens(tokens: Token[]): string {
  return tokens
    .map((token, index) => (index > 0 && token.spaceBefore ? ` ${token.text}` : token.text))
    .join('');
}

/**
 * Absorb isolated 1-token accidental stopword matches (like "to" or "a") when
 * flanked on both sides by large rewrites, keeping complete rewrites readable.
 */
function cleanupIslands(blocks: RawBlock[]): RawBlock[] {
  const out = [...blocks];
  let changed = true;

  while (changed) {
    changed = false;
    for (let i = 1; i < out.length - 1; i += 1) {
      const prev = out[i - 1];
      const curr = out[i];
      const next = out[i + 1];
      if (prev.kind !== 'change' || curr.kind !== 'equal' || next.kind !== 'change') {
        continue;
      }
      const prevSize = prev.removed.length + prev.added.length;
      const nextSize = next.removed.length + next.added.length;
      const shiftedAcrossFunctionWord = (prev.removed.length === 0 && next.added.length === 0)
        || (prev.added.length === 0 && next.removed.length === 0);
      if (
        curr.pol.length === 1
        && FUNCTION_WORDS.has(curr.pol[0].key.toLowerCase())
        && (shiftedAcrossFunctionWord || (prevSize >= 3 && nextSize >= 3 && prevSize + nextSize >= 7))
      ) {
        out.splice(i - 1, 3, {
          kind: 'change',
          removed: [...prev.removed, ...curr.orig, ...next.removed],
          added: [...prev.added, ...curr.pol, ...next.added],
        });
        changed = true;
        break;
      }
    }
  }

  return out;
}

/**
 * Word- and punctuation-level inline diff between the learner's original
 * translation and the polished version.
 */
export function buildInlineDiff(original: string, polished: string): { segments: DiffSegment[]; hasChanges: boolean } {
  const orig = tokenize(original);
  const pol = tokenize(polished);

  const n = orig.length;
  const m = pol.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => Array<number>(m + 1).fill(0));

  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      dp[i][j] = orig[i].key === pol[j].key
        ? dp[i + 1][j + 1] + 1
        : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const rawBlocks: RawBlock[] = [];
  let i = 0;
  let j = 0;

  while (i < n || j < m) {
    if (i < n && j < m && orig[i].key === pol[j].key) {
      const last = rawBlocks[rawBlocks.length - 1];
      if (last?.kind === 'equal') {
        last.orig.push(orig[i]);
        last.pol.push(pol[j]);
      } else {
        rawBlocks.push({ kind: 'equal', orig: [orig[i]], pol: [pol[j]] });
      }
      i += 1;
      j += 1;
    } else if (i < n && (j === m || dp[i + 1][j] >= dp[i][j + 1])) {
      const last = rawBlocks[rawBlocks.length - 1];
      if (last?.kind === 'change') {
        last.removed.push(orig[i]);
      } else {
        rawBlocks.push({ kind: 'change', removed: [orig[i]], added: [] });
      }
      i += 1;
    } else {
      const last = rawBlocks[rawBlocks.length - 1];
      if (last?.kind === 'change') {
        last.added.push(pol[j]);
      } else {
        rawBlocks.push({ kind: 'change', removed: [], added: [pol[j]] });
      }
      j += 1;
    }
  }

  const blocks = cleanupIslands(rawBlocks);
  const segments: DiffSegment[] = [];
  let hasChanges = false;

  for (const block of blocks) {
    if (block.kind === 'equal') {
      segments.push({
        kind: 'equal',
        text: joinTokens(block.pol),
        spaceBefore: segments.length > 0 && (block.pol[0].spaceBefore || block.orig[0].spaceBefore),
      });
      continue;
    }

    hasChanges = true;
    if (block.removed.length > 0) {
      segments.push({
        kind: 'remove',
        text: joinTokens(block.removed),
        spaceBefore: segments.length > 0 && block.removed[0].spaceBefore,
      });
    }
    if (block.added.length > 0) {
      segments.push({
        kind: 'add',
        text: joinTokens(block.added),
        spaceBefore: block.removed.length > 0 ? segments.length > 0 : (segments.length > 0 && block.added[0].spaceBefore),
      });
    }
  }

  return { segments, hasChanges };
}

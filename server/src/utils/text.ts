/** Trim and collapse internal whitespace runs to single spaces. */
export function collapseSpaces(value: string) {
  return value.trim().replace(/\s+/g, ' ');
}

/** Case-insensitive comparison key: collapsed whitespace, lower case. */
export function normalizeKey(value: string) {
  return collapseSpaces(value).toLowerCase();
}

export function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Collapse whitespace and cut to `max` characters with an ellipsis. */
export function truncate(value: string, max: number) {
  const compact = collapseSpaces(value);
  return compact.length <= max ? compact : `${compact.slice(0, max - 1)}…`;
}

export function nowIso() {
  return new Date().toISOString();
}

/** Local calendar date as YYYY-MM-DD. */
export function localDate(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

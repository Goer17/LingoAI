// Copy the bundled dictionary data next to the compiled server (dist/data).
import fs from 'node:fs';

fs.mkdirSync('dist/data', { recursive: true });
for (const file of ['common-words.json', 'common-pronunciations.json']) {
  if (fs.existsSync(`src/data/${file}`)) {
    fs.copyFileSync(`src/data/${file}`, `dist/data/${file}`);
  }
}

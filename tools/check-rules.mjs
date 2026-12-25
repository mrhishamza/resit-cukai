// Checks every rules file before it is published. Run: node tools/check-rules.mjs
import fs from 'node:fs';
import { checkRules } from '../js/rules.js';
const dir = new URL('../rules/', import.meta.url), index = JSON.parse(fs.readFileSync(new URL('index.json', dir)));
let bad = 0;
for (const y of index.years) {
  const errors = checkRules(JSON.parse(fs.readFileSync(new URL(y.file, dir))), y.ya);
  console.log(`${y.file}: ${errors.length ? 'FAILED\n  ' + errors.join('\n  ') : 'ok'}`); bad += errors.length;
}
process.exit(bad ? 1 : 0);

import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildCss } from './index.js';

const out = fileURLToPath(new URL('./tokens.css', import.meta.url));
writeFileSync(out, buildCss());
console.log(`wrote ${out}`);

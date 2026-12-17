// Copies the supplied logo files, unchanged, from assets/brand into public/brand.
// assets/brand is the single source; public/brand is generated and git-ignored.
import { cpSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const src = fileURLToPath(new URL('../../../assets/brand/', import.meta.url));
const dest = fileURLToPath(new URL('../public/brand/', import.meta.url));
mkdirSync(dest, { recursive: true });
cpSync(src, dest, { recursive: true });
console.log('brand assets copied to public/brand');

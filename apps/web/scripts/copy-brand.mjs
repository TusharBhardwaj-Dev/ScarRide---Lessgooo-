// Copies static files the app serves as-is:
//  - the supplied logo files, unchanged, from assets/brand into public/brand
//  - MapLibre's web worker files into public/vendor/maplibre/<version>/ (the bundler
//    cannot resolve the worker's own URL, so it is served as a plain file)
// Both targets are generated and git-ignored.
import { cpSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const pub = fileURLToPath(new URL('../public/', import.meta.url));

const brandSrc = fileURLToPath(new URL('../../../assets/brand/', import.meta.url));
mkdirSync(join(pub, 'brand'), { recursive: true });
cpSync(brandSrc, join(pub, 'brand'), { recursive: true });

const require = createRequire(import.meta.url);
const pkgPath = require.resolve('maplibre-gl/package.json');
const { version } = JSON.parse(readFileSync(pkgPath, 'utf8'));
const dist = join(dirname(pkgPath), 'dist');
const out = join(pub, 'vendor', 'maplibre');
rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, version), { recursive: true });
for (const f of ['maplibre-gl-worker.mjs', 'maplibre-gl-shared.mjs'])
  cpSync(join(dist, f), join(out, version, f));
console.log(`brand assets and maplibre ${version} worker copied to public/`);

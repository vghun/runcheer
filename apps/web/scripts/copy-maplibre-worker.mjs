// MapLibre 6 starts its worker from a file next to the library. Next's bundler renames that file,
// so the worker fails to load and the map stays blank. We serve the original files from /maplibre/
// and point MapLibre at them (see route-map.tsx). Runs before `dev` and `build`.
import { cpSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const dist = dirname(require.resolve('maplibre-gl/package.json')) + '/dist';
const target = join(import.meta.dirname, '..', 'public', 'maplibre');
mkdirSync(target, { recursive: true });
for (const file of ['maplibre-gl-worker.mjs', 'maplibre-gl-shared.mjs']) cpSync(join(dist, file), join(target, file));
console.log('maplibre worker files copied to public/maplibre');

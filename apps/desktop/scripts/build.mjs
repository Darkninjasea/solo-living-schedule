// Bundles the main process and the preload script into dist/ (CommonJS, as Electron's
// sandboxed preload requires). Electron itself stays external; everything else is bundled.
import { build } from 'esbuild';

const common = {
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  external: ['electron'],
  sourcemap: false,
  legalComments: 'none',
  logLevel: 'info',
};

await build({ ...common, entryPoints: ['main/main.ts'], outfile: 'dist/main.cjs' });
await build({ ...common, entryPoints: ['preload/preload.ts'], outfile: 'dist/preload.cjs' });

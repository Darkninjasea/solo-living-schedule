import { defineConfig } from 'tsup';

export default defineConfig({
  entry: {
    index: 'src/index.ts',
    vercel: 'src/vercel.ts',
    'migrate-vercel': 'src/scripts/migrate-vercel.ts',
    'reset-owner-password': 'src/scripts/reset-owner-password.ts',
  },
  outDir: 'dist',
  format: ['esm'],
  platform: 'node',
  target: 'node22',
  sourcemap: true,
  clean: true,
  splitting: false,
  // Internal workspace packages are TypeScript source, so bundle them.
  // Third-party packages stay in node_modules.
  noExternal: [/^@sls\//],
});

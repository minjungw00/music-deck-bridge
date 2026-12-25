import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const options = {
  absWorkingDir: fileURLToPath(new URL('../chrome-extension/', import.meta.url)),
  bundle: true, format: 'iife', platform: 'browser', target: ['chrome116', 'firefox128'],
  legalComments: 'inline',
};

// executeScript serializes only the function. Keep the entire static bundle
// in its body so the page needs no imports, global helper or second injection.
await build({
  ...options, entryPoints: ['player/entry.mjs'], outfile: 'background/page-controls.js',
  globalName: 'page',
  banner: { js: "'use strict';\nglobalThis.MusicDeckPageControls = Object.freeze({ playerPlayback: async function playerPlayback(...args) {" },
  footer: { js: 'return page.execute(...args);\n} });' },
});
await build({
  ...options, entryPoints: ['player/metadata.mjs'], outfile: 'content/player-reader.js',
  globalName: 'MusicDeckContentMetadata',
});

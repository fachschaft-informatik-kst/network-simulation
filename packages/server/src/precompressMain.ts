// `node precompressMain.mjs <folder>`: packs the editor's bundle in the image's
// build (precompress.ts).

import { precompress } from './precompress.js';

const folder = process.argv[2];
if (folder === undefined) {
  console.error('usage: node precompressMain.mjs <folder>');
  process.exit(2);
}
console.log(`precompress: ${await precompress(folder)} packed files laid in ${folder}`);

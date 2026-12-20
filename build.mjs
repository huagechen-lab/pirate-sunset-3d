import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const dev = process.argv.includes('--dev');

const result = await build({
  entryPoints: [resolve(__dirname, 'src/main.js')],
  bundle: true,
  format: 'iife',
  minify: !dev,
  write: false,
  target: ['es2020'],
  legalComments: 'none',
  logLevel: 'info',
});

const js = result.outputFiles[0].text;
let html = readFileSync(resolve(__dirname, 'src/index.template.html'), 'utf8');
html = html.replace('/*__APP__*/', () => js);
writeFileSync(resolve(__dirname, 'index.html'), html);
console.log(`Built index.html (${(html.length / 1024).toFixed(0)} KB)`);

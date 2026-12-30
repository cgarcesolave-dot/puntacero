// Junta dist-single en un solo HTML para vistas previas sin servidor propio.
import { readFileSync, writeFileSync } from 'node:fs';
const dir = 'dist-single/';
const file = (p) => readFileSync(dir + p.replace('./', ''), 'utf8');
let html = readFileSync(dir + 'index.html', 'utf8');
let js = '';
html = html
  .replace(/<script type="module"[^>]*src="([^"]+)"[^>]*><\/script>/, (_, p) => { js = file(p); return ''; })
  .replace(/<link rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/, (_, p) => `<style>${file(p)}</style>`)
  .replace(/<link rel="(icon|apple-touch-icon)"[^>]*>\n?/g, '')
  .replace('</body>', () => `<script type="module">${js.replace(/<\/script/g, '<\\/script')}</script>\n</body>`);
writeFileSync(dir + 'index.html', html);

// Gera o pacote da Lousa (Excalidraw + React) em public/vendor/excalidraw/, com as fontes ao lado.
// O Excalidraw tenta as fontes também numa CDN (esm.sh) como reserva; a CSP do app bloqueia isso e enche o
// console de avisos, então a reserva passa a apontar para a mesma pasta do pacote.
import { build } from 'esbuild';
import { cpSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';

const OUT = 'public/vendor/excalidraw';
const PKG = 'node_modules/@excalidraw/excalidraw/dist/prod';
const FALLBACK = /`https:\/\/esm\.sh\/\$\{[^`]*`[^`]*`[^`]*\}\/dist\/prod\/`/;

const sameOriginFonts = {
  name: 'excalidraw-fontes-locais',
  setup(b) {
    b.onLoad({ filter: /@excalidraw[\\/]excalidraw[\\/]dist[\\/]prod[\\/].*\.js$/ }, (args) => {
      const src = readFileSync(args.path, 'utf8');
      if (!src.includes('https://esm.sh/')) return undefined;
      if (!FALLBACK.test(src)) throw new Error(`reserva de fontes (esm.sh) mudou de formato em ${path.basename(args.path)}`);
      return { contents: src.replace(FALLBACK, 'new URL("./",import.meta.url).href'), loader: 'js' };
    });
  },
};

rmSync(OUT, { recursive: true, force: true });
await build({
  entryPoints: ['src/excalidraw-entry.js'],
  bundle: true,
  splitting: true,
  format: 'esm',
  minify: true,
  target: 'es2022',
  conditions: ['production'],
  define: { 'process.env.NODE_ENV': '"production"' },
  external: ['*.woff2'], // fontes referenciadas pelo CSS: copiadas abaixo, com o mesmo caminho relativo
  legalComments: 'linked',
  entryNames: 'excalidraw',
  chunkNames: '[name]-[hash]',
  outdir: OUT,
  plugins: [sameOriginFonts],
  logLevel: 'warning',
});
cpSync(path.join(PKG, 'fonts'), path.join(OUT, 'fonts'), { recursive: true });
console.log(`Lousa gerada em ${OUT}`);

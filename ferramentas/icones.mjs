// Gera os ícones PNG a partir do SVG: node ferramentas/icones.mjs
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const svg = readFileSync('public/icone.svg', 'utf8');
const nav = await chromium.launch();
for (const [nome, lado, fundo] of [['icone-192', 192], ['icone-512', 512], ['icone-mascara-512', 512, true]]) {
  const p = await nav.newPage({ viewport: { width: lado, height: lado } });
  await p.setContent(`<style>*{margin:0}svg{width:100vw;height:100vh;display:block}</style>${fundo ? svg.replace('rx="112"', '').replace('viewBox="0 0 512 512"', 'viewBox="-40 -40 592 592"').replace('<rect width="512" height="512"', '<rect x="-40" y="-40" width="592" height="592"') : svg}`);
  await p.screenshot({ path: `public/${nome}.png`, omitBackground: !fundo });
}
await nav.close();

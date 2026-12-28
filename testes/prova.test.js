// node testes/prova.test.js (requer Playwright) — simula o fluxo inteiro; a pasta escolhida é uma pasta interna (OPFS) com WAVs.
const { chromium, devices } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const tipos = { html: 'text/html', js: 'text/javascript', webmanifest: 'application/manifest+json', png: 'image/png', txt: 'text/plain' };
const srv = http.createServer((q, s) => {
  const f = path.join(__dirname, '../docs/prova', q.url.split('?')[0].replace(/\/$/, '/index.html'));
  if (!fs.existsSync(f)) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { 'content-type': tipos[f.split('.').pop()] }); s.end(fs.readFileSync(f));
});
(async () => {
  await new Promise(ok => srv.listen(8123, ok));
  const perfil = fs.mkdtempSync('/tmp/prova-');
  const abrir = async negar => {
    const ctx = await chromium.launchPersistentContext(perfil, { ...devices['Pixel 7'], args: ['--autoplay-policy=user-gesture-required'] });
    await ctx.addInitScript(() => {
      self.showDirectoryPicker = async () => {
        const raiz = await (await navigator.storage.getDirectory()).getDirectoryHandle('Music', { create: true });
        const sub = await raiz.getDirectoryHandle('Album', { create: true });
        const wav = seg => { const n = 8000 * seg, b = new ArrayBuffer(44 + n), v = new DataView(b), t = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
          t(0, 'RIFF'); v.setUint32(4, 36 + n, true); t(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); t(36, 'data'); v.setUint32(40, n, true); new Uint8Array(b, 44).fill(128); return b; };
        for (const [d, n, c] of [[raiz, 'a.wav', wav(30)], [sub, 'b.wav', wav(30)], [sub, 'c.wav', wav(30)], [raiz, 'estragada.mp3', new ArrayBuffer(9)], [raiz, 'foto.jpg', new ArrayBuffer(9)]]) {
          const w = await (await d.getFileHandle(n, { create: true })).createWritable(); await w.write(c); await w.close();
        }
        return raiz;
      };
    });
    if (negar) await ctx.addInitScript(() => { FileSystemHandle.prototype.queryPermission = async () => 'prompt'; FileSystemHandle.prototype.requestPermission = async () => 'granted'; });
    const p = ctx.pages()[0]; p.on('pageerror', e => { throw e; });
    await p.goto('http://localhost:8123/'); await p.waitForSelector('html[data-pronto]');
    return { ctx, p, r: () => p.evaluate(() => JSON.parse(localStorage.r)) };
  };

  let { ctx, p, r } = await abrir();
  assert(await p.isDisabled('#tocar'));
  await p.click('#pasta'); await p.waitForSelector('#s2.ok');
  await p.reload(); await p.waitForSelector('html[data-pronto]');
  assert(!await p.isDisabled('#tocar'), 'recarregar mantém as músicas prontas para tocar');
  assert.equal((await r()).pasta.total, 4);
  await p.click('#tocar');
  await p.evaluate(() => { Object.defineProperty(document, 'hidden', { get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
  for (let i = 0, b; i < 80 && !(b && b.trocas >= 2 && b.seg >= 41 && b.naoTocaram); i++) { await p.waitForTimeout(1000); b = (await r()).bloqueio; }
  await p.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); });
  await p.waitForSelector('#s3.ok');
  const b = (await r()).bloqueio;
  assert(b.trocas >= 2 && b.seg >= 40 && b.naoTocaram >= 1, JSON.stringify(b));
  await p.click('#parar');
  await p.click('#guardar'); await p.waitForSelector('#s4.ok');
  await p.reload(); await p.waitForSelector('html[data-pronto]');
  assert(await p.isHidden('#offline'), 'recarregar não conta como reabrir');
  await ctx.close();

  // o celular pediu a permissão de novo: um toque no passo 2 resolve
  ({ ctx, p, r } = await abrir(true));
  assert(await p.isDisabled('#tocar'));
  await p.click('#liberar');
  await p.waitForFunction(() => !document.querySelector('#tocar').disabled);
  assert.equal((await r()).reabrir.aposToque, 'granted');
  await ctx.close();

  // com internet, o teste offline não pode passar
  ({ ctx, p, r } = await abrir());
  assert.equal((await r()).reabrir.sozinha, true);
  await p.click('#offline'); await p.waitForSelector('#s5b.ruim');
  await ctx.close();

  srv.closeAllConnections(); await new Promise(ok => srv.close(ok)); // sem rede de verdade
  ({ ctx, p, r } = await abrir());
  await p.click('#offline'); await p.waitForSelector('#s5b.ok');
  assert((await r()).offline.tocou);
  assert(!/a\.wav|b\.wav|estragada/.test(await p.inputValue('#texto')), 'resultado sem nomes de músicas');
  await p.screenshot({ path: process.argv[2] || '/tmp/prova.png', fullPage: true });
  console.log('ok', JSON.stringify(await r()));
  await ctx.close();
})().catch(e => { console.error(e); process.exit(1); });

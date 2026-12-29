// Percorre o app em um celular simulado, com arquivos de verdade: npm run build && npm run test:tela
// SONS aponta para uma pasta com os áudios de teste (criados por testes/sons.sh).
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, mkdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { createRequire } from 'node:module';
import { preview } from 'vite';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const SONS = process.env.SONS || '/tmp/sons', FOTOS = process.env.FOTOS || '/tmp/fotos';
mkdirSync(FOTOS, { recursive: true });
const arquivos = (d) => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? arquivos(join(d, n)) : [join(d, n)]));

const servidor = await preview({ preview: { port: 4199 } });
const nav = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const ctx = await nav.newContext({ ...devices['Pixel 7'], locale: 'pt-BR', colorScheme: process.env.TEMA || 'light' });
const p = await ctx.newPage();
p.setDefaultTimeout(12000);
const erros = [];
p.on('pageerror', (e) => erros.push(e.message));
p.on('console', (m) => m.type() === 'error' && !/404|Failed to load resource|^INFO:/.test(m.text()) && erros.push(m.text()));
const foto = async (n) => { await p.waitForTimeout(350); await p.screenshot({ path: `${FOTOS}/${n}.png` }); };
const passo = async (nome, f) => { await f(); console.log('ok', nome); };
const pasta = arquivos(SONS).filter((a) => !a.endsWith('.jpg')).map((a) => [relative(SONS, a), readFileSync(a).toString('base64')]);

// A pasta do celular vira uma pasta real do navegador; a permissão pode ser fechada como o Chrome faz.
await p.addInitScript(() => {
  window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('Musicas');
  const fechada = () => localStorage.getItem('teste-fechada') === '1';
  FileSystemHandle.prototype.queryPermission = async () => (fechada() ? 'prompt' : 'granted');
  FileSystemHandle.prototype.requestPermission = async () => { localStorage.removeItem('teste-fechada'); window.pediu = (window.pediu || 0) + 1; return 'granted'; };
});

const tocando = () => p.waitForFunction(() => document.querySelector('.mini button[aria-label="Pausar"], .tocando button[aria-label="Pausar"]'));
const contar = async (aba) => +(await p.getByRole('tab', { name: new RegExp(`^${aba}`) }).locator('sup').textContent());

try {
  await p.goto('http://localhost:4199/');
  await passo('começo sem músicas', async () => { await p.getByRole('heading', { name: 'Traga suas músicas' }).waitFor(); await foto('01-comeco'); });
  await p.evaluate(async (lista) => {
    const raiz = await (await navigator.storage.getDirectory()).getDirectoryHandle('Musicas', { create: true });
    for (const [caminho, b64] of lista) {
      const partes = caminho.split('/');
      let d = raiz;
      for (const x of partes.slice(0, -1)) d = await d.getDirectoryHandle(x, { create: true });
      const w = await (await d.getFileHandle(partes.at(-1), { create: true })).createWritable();
      await w.write(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
      await w.close();
    }
  }, pasta);

  await passo('lê a pasta e separa músicas de áudios', async () => {
    await p.getByRole('button', { name: 'Escolher pasta' }).click();
    await p.getByRole('tab', { name: /^Músicas/ }).waitFor();
    await p.waitForFunction(() => !document.querySelector('.barra-anda'));
    assert.equal(await contar('Músicas'), 4);
    assert.equal(await contar('Áudios'), 1);
    assert.equal(await contar('A classificar'), 2);
    await foto('02-biblioteca');
  });
  await passo('toca, avança e mostra a onda', async () => {
    await p.locator('.faixa', { hasText: 'Azul da Cor do Mar' }).locator('.corpo').click();
    await tocando();
    // Cartão: linha do tempo, anterior e parar, que fecha tudo.
    await p.locator('.mini').getByLabel('Posição na faixa').fill('2');
    await p.waitForFunction(() => +document.querySelector('.mini input').value >= 2);
    await foto('03b-cartao');
    await p.locator('.mini .abrir').click();
    // Repetir trecho: de 1 a 3 segundos, sem nunca passar do fim.
    const pos = p.locator('.tocando').getByLabel('Posição na faixa');
    await pos.fill('1');
    await p.getByRole('button', { name: 'Repetir trecho' }).click();
    await pos.fill('3');
    await p.getByRole('button', { name: 'Marcar o fim do trecho' }).click();
    await foto('04b-trecho');
    let maior = 0, voltas = 0, antes = 0;
    for (let i = 0; i < 25; i++) { await p.waitForTimeout(200); const v = +await pos.inputValue(); maior = Math.max(maior, v); if (v < antes) voltas++; antes = v; }
    assert.ok(maior <= 3 && voltas >= 1, `trecho: chegou a ${maior}, voltou ${voltas}`);
    await p.getByRole('button', { name: 'Desligar a repetição do trecho' }).click();
    await p.locator('.tocando').getByRole('button', { name: 'Próxima' }).click();
    await p.waitForFunction(() => document.querySelector('.tocando h1')?.textContent === 'Oceano' && document.querySelector('.tocando button[aria-label="Pausar"]'));
    await p.waitForFunction(() => new Set([...document.querySelectorAll('.onda rect')].map((r) => r.getAttribute('height'))).size > 3);
    await p.waitForTimeout(1500);
    await foto('03-tocando');
  });
  await passo('avança sozinha quando a faixa acaba', async () => {
    await p.locator('.tocando').getByRole('slider').fill('199');
    await p.waitForFunction(() => document.querySelector('.tocando h1')?.textContent === 'Sina', null, { timeout: 8000 });
    await tocando();
  });
  await passo('favorita e playlist', async () => {
    await p.getByRole('button', { name: 'Favorita' }).click();
    await p.goBack();
    await p.getByRole('button', { name: 'Escolher várias' }).click();
    await p.locator('.faixa .corpo').nth(0).click(); await p.locator('.faixa .corpo').nth(1).click();
    await foto('04-escolher');
    await p.getByRole('button', { name: 'Adicionar a uma playlist' }).click();
    await p.getByRole('button', { name: 'Nova playlist' }).click();
    await p.getByLabel('Nome').fill('Viagem');
    await p.getByRole('button', { name: 'Criar playlist' }).click();
    await p.getByRole('link', { name: 'Playlists' }).click();
    await p.getByRole('link', { name: /Viagem.*2 faixas/ }).waitFor();
    await foto('05-playlists');
    await p.getByRole('link', { name: /Viagem/ }).click();
    await p.getByRole('button', { name: 'Mudar a ordem' }).click();
    const antes = await p.locator('.faixa .nome').allTextContents();
    await p.locator('.faixa').nth(1).getByRole('button', { name: /^Subir/ }).click();
    assert.deepEqual(await p.locator('.faixa .nome').allTextContents(), antes.reverse());
  });
  await passo('corrige dúvida e a escolha fica', async () => {
    await p.getByRole('link', { name: 'Biblioteca' }).click();
    await p.getByRole('tab', { name: /A classificar/ }).click();
    await foto('06-duvidas');
    await p.getByRole('button', { name: 'faixa nova é música' }).click();
    assert.equal(await contar('Músicas'), 5);
  });
  await passo('menu, busca, grupos, filtro', async () => {
    await p.getByRole('tab', { name: /^Músicas/ }).click();
    await p.getByRole('button', { name: 'Opções de Oceano' }).click();
    await foto('07-menu');
    await p.getByRole('button', { name: 'Guardar para ouvir sem internet' }).click();
    await p.locator('.faixa', { hasText: 'Oceano' }).getByLabel('Guardada no app').waitFor();
    await p.getByRole('button', { name: 'Artistas' }).click();
    assert.match(await p.locator('.grade').innerText(), /Djavan\s+3 faixas/);
    await foto('08-artistas');
    await p.getByRole('button', { name: 'Faixas' }).click();
    await p.locator('.chip.ml-auto').click();
    await foto('09-filtros');
    await p.getByLabel('Guardadas para ouvir sem internet').check();
    await p.getByRole('button', { name: 'Ver 1 faixa' }).click();
    await p.getByRole('link', { name: 'Buscar' }).click();
    await p.getByRole('searchbox').fill('djavan oceano');
    assert.equal(await p.locator('.faixa').count(), 1);
  });
  await passo('repetidas e ajustes', async () => {
    await p.getByRole('link', { name: 'Ajustes' }).click();
    await p.waitForTimeout(300); await foto('10-ajustes');
    await p.getByRole('link', { name: /Repetidas/ }).click();
    await p.getByText('O mesmo arquivo em mais de uma pasta').waitFor();
    assert.equal(await p.getByRole('button', { name: /^Manter/ }).count(), 2);
    await foto('11-repetidas');
  });
  await passo('música nova na pasta aparece; tirar e recolocar a pasta traz tudo de volta', async () => {
    const por = (nome, de) => p.evaluate(async ([nome, de]) => {
      const m = await (await (await navigator.storage.getDirectory()).getDirectoryHandle('Musicas')).getDirectoryHandle('Music');
      const b = new Uint8Array(await (await (await (await m.getDirectoryHandle('Djavan')).getFileHandle(de)).getFile()).arrayBuffer());
      b[b.length >> 1] ^= 255;
      const w = await (await m.getFileHandle(nome, { create: true })).createWritable(); await w.write(b); await w.close();
    }, [nome, de]);
    await p.goto('http://localhost:4199/#/ajustes');
    await por('Djavan - Nova.mp3', 'sina.mp3');
    await p.getByRole('button', { name: 'Atualizar' }).click();
    await p.getByText('1 faixa nova.').waitFor();
    await p.goto('http://localhost:4199/#/');
    const antes = [await contar('Músicas'), await contar('Áudios')];
    assert.deepEqual(antes, [6, 1]);
    p.once('dialog', (d) => d.accept());
    await p.goto('http://localhost:4199/#/ajustes');
    await p.getByRole('button', { name: 'Tirar' }).click();
    await p.getByRole('button', { name: 'Atualizar' }).waitFor({ state: 'detached' });
    await p.getByRole('button', { name: 'Escolher pasta' }).click();
    await p.getByText(/faixas voltaram/).waitFor();
    assert.deepEqual([await contar('Músicas'), await contar('Áudios')], antes);
    // Volta ao app depois de copiar arquivos: lê sozinho.
    await por('Djavan - Outra.mp3', '03 oceano.mp3');
    await p.evaluate(() => { const d = Date.now; Date.now = () => d() + 20000; window.dispatchEvent(new Event('focus')); });
    await p.waitForFunction(() => document.querySelector('[role=tab] sup')?.textContent === '7');
  });
  await passo('reabre com a pasta fechada: explica, libera no toque e volta a fila', async () => {
    await p.waitForTimeout(500);
    await p.evaluate(() => localStorage.setItem('teste-fechada', '1'));
    await p.goto('http://localhost:4199/');
    await p.getByRole('button', { name: 'Liberar a pasta' }).waitFor();
    await p.locator('.mini').waitFor();
    await foto('12-pasta-fechada');
    await p.getByRole('button', { name: 'Tocar', exact: true }).last().click(); // tocar já pede a permissão
    await tocando();
    assert.equal(await p.evaluate(() => window.pediu), 1);
    assert.equal(await p.getByRole('button', { name: 'Liberar a pasta' }).count(), 0);
  });
  await passo('sem internet: abre e toca o que foi guardado, com a pasta fechada', async () => {
    await p.evaluate(() => navigator.serviceWorker.ready);
    await p.waitForTimeout(1500);
    await p.evaluate(() => localStorage.setItem('teste-fechada', '1'));
    await ctx.setOffline(true);
    await p.reload();
    await p.locator('.faixa', { hasText: 'Oceano', has: p.getByLabel('Guardada no app') }).locator('.corpo').click();
    await tocando();
    assert.equal(await p.evaluate(() => window.pediu), undefined);
    await ctx.setOffline(false);
  });
  await passo('IA analisa no aparelho', async () => {
    await p.evaluate(() => localStorage.removeItem('teste-fechada'));
    await p.goto('http://localhost:4199/#/ajustes'); await p.reload();
    const t = Date.now();
    await p.getByRole('button', { name: /^Analisar/ }).click();
    await p.getByText(/Ouvindo os arquivos/).waitFor({ timeout: 40000 });
    await p.waitForFunction(() => !document.querySelector('.barra-anda'), null, { timeout: 60000 });
    console.log('   análise em', ((Date.now() - t) / 1000).toFixed(1), 's');
    const ia = await p.evaluate(() => new Promise((ok) => { const q = indexedDB.open('meu-player:local'); q.onsuccess = () => { const r = q.result.transaction('faixas').objectStore('faixas').getAll(); r.onsuccess = () => ok(r.result.map((f) => [f.titulo, f.tipo, f.ia && { m: f.ia.musica, v: f.ia.voz, f: f.ia.falhou, s: Object.keys(f.ia.sons).slice(0, 3) }])); }; }));
    console.log(JSON.stringify(ia));
    assert.ok(ia.filter(([, , x]) => x && !x.f).length >= 5);
  });
  await passo('computador', async () => {
    await p.setViewportSize({ width: 1280, height: 800 });
    await p.goto('http://localhost:4199/#/'); await p.waitForTimeout(500);
    await foto('13-computador');
    await p.locator('.mini').getByLabel('Volume').fill('0.4');
    await p.locator('.mini').getByRole('button', { name: 'Parar e fechar' }).click();
    await p.locator('.mini').waitFor({ state: 'detached' });
  });
  assert.deepEqual(erros, []);
  console.log('tudo passou');
} catch (e) {
  await foto('99-falha');
  console.error(e, erros);
  process.exitCode = 1;
} finally {
  await nav.close();
  await servidor.close();
}

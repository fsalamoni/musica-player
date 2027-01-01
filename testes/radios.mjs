// A aba Descobrir em um celular simulado, com catálogo e rádios simulados: npm run build && npm run test:radios
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { preview } from 'vite';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const SONS = process.env.SONS || '/tmp/sons', FOTOS = process.env.FOTOS || '/tmp/fotos';
mkdirSync(FOTOS, { recursive: true });
const servidor = await preview({ preview: { port: 4198 } });
const nav = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const ctx = await nav.newContext({ ...devices['Pixel 7'], locale: 'pt-BR', colorScheme: process.env.TEMA || 'light' });
const p = await ctx.newPage();
p.setDefaultTimeout(8000);
const erros = [];
p.on('pageerror', (e) => erros.push(e.message));
const foto = async (n) => { await p.waitForTimeout(350); await p.screenshot({ path: `${FOTOS}/${n}.png` }); };
const tocando = () => p.waitForFunction(() => document.querySelector('.mini button[aria-label="Pausar"], .tocando button[aria-label="Pausar"]'));

try {
  await p.goto('http://localhost:4198/');
  // Catálogo simulado: o primeiro servidor está fora do ar, para provar a troca.
  const pediu = async (f) => { for (let i = 0; i < 30 && !pedidos.some(f); i++) await p.waitForTimeout(100); assert.ok(pedidos.some(f), pedidos.join(' ')); };
  const pedidos = [], cors = { 'access-control-allow-origin': '*' };
  const radio = (n, x) => ({ stationuuid: `u${n}`, name: `Rádio ${n}`, url_resolved: `https://som.teste/${n}`, favicon: '', tags: 'mpb,samba', country: 'Brazil', state: 'São Paulo', hls: 0, ...x });
  await ctx.route(/radio-browser\.info/, (rota) => {
    const u = new URL(rota.request().url());
    if (u.pathname === '/json/servers') return rota.fulfill({ headers: cors, json: [{ name: 'x1.api.radio-browser.info' }] });
    if (u.hostname.startsWith('x1')) return rota.abort();
    pedidos.push(u.pathname + u.search);
    if (u.pathname.startsWith('/json/url/')) return rota.fulfill({ headers: cors, json: { ok: true } });
    const n = u.searchParams.get('name');
    return rota.fulfill({ headers: cors, json: n ? [] : [radio(1), radio(2), radio(3, { url_resolved: 'http://inseguro/3' })] });
  });
  await ctx.route(/som\.teste/, (rota) => (rota.request().url().endsWith('/1') ? rota.fulfill({ contentType: 'audio/mpeg', body: readFileSync(join(SONS, 'Music/Djavan/sina.mp3')) }) : rota.abort()));
  await p.getByRole('link', { name: 'Descobrir' }).click();
  await p.locator('.faixa', { hasText: 'Rádio 1' }).waitFor();
  assert.equal(await p.locator('.faixa').count(), 2); // a sem https não aparece
  await p.locator('.faixa', { hasText: 'Rádio 1' }).locator('.corpo').click();
  await tocando();
  await p.getByText('Ao vivo', { exact: true }).waitFor();
  await pediu((x) => x === '/json/url/u1');
  await p.getByRole('button', { name: 'Favorita: Rádio 1' }).click();
  await p.getByRole('region', { name: 'Minhas rádios' }).getByText('Rádio 1').waitFor();
  await foto('14-descobrir');
  await p.locator('.mini .abrir').click();
  assert.equal(await p.getByRole('button', { name: 'Favorita', exact: true }).getAttribute('aria-pressed'), 'true');
  assert.equal(await p.locator('.tocando').getByRole('slider').count(), 0);
  await foto('15-radio');
  await p.locator('.tocando').getByRole('button', { name: 'Pausar' }).click();
  await p.locator('.tocando').getByRole('button', { name: 'Tocar' }).click();
  await tocando();
  await p.locator('.tocando').getByRole('button', { name: 'Próxima' }).click();
  await p.locator('.tocando').getByRole('alert').getByText(/não respondeu/).waitFor();
  await foto('16-radio-fora');
  await p.goBack();
  await p.getByRole('button', { name: 'MPB', exact: true }).click();
  await p.waitForFunction(() => document.querySelectorAll('.faixa').length === 2);
  await pediu((x) => /tag=mpb&countrycode=BR/.test(x));
  await p.getByRole('button', { name: 'Forró', exact: true }).click();
  await p.getByRole('button', { name: 'Procurar no mundo todo' }).click();
  await p.waitForFunction(() => document.querySelectorAll('.faixa').length === 2); // as duas grafias, sem repetir rádio
  for (const tag of ['forro', 'forr%C3%B3']) await pediu((x) => x.includes(`tag=${tag}`) && !x.includes('countrycode'));
  await p.getByRole('button', { name: 'Todos', exact: true }).click();
  await p.getByRole('searchbox').fill('xyz');
  await p.getByText('Nenhuma rádio encontrada').waitFor();
  await p.reload();
  await p.getByRole('region', { name: 'Minhas rádios' }).getByText('Rádio 1').waitFor();
  await p.locator('.mini').getByText('Rádio 1').waitFor(); // a última que tocou, não a que falhou
  // Da rádio para uma música do aparelho: os controles de faixa voltam.
  await p.getByRole('link', { name: 'Biblioteca' }).click();
  await p.locator('input[type=file]').first().setInputFiles(join(SONS, 'Music/Djavan/03 oceano.mp3'));
  await p.locator('.faixa', { hasText: 'Oceano' }).locator('.corpo').click();
  await tocando();
  await p.locator('.mini').getByLabel('Posição na faixa').waitFor();
  assert.deepEqual(erros, []);
  console.log('tudo passou');
} catch (e) {
  await foto('99-falha-radios');
  console.error(e, erros);
  process.exitCode = 1;
} finally {
  await nav.close();
  await servidor.close();
}

// Contas, sincronização, painel do admin e Drive (simulado), contra os emuladores: npm run test:conta
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { preview } from 'vite';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const SONS = process.env.SONS || '/tmp/sons', FOTOS = process.env.FOTOS || '/tmp/fotos', URL_APP = 'http://localhost:4198/';
mkdirSync(FOTOS, { recursive: true });
const servidor = await preview({ preview: { port: 4198 }, build: { outDir: '/tmp/dist-emulador' } });
const nav = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--disable-features=WebRtcHideLocalIpsWithMdns'] });
const erros = [], paginas = {};
const passo = async (nome, f) => { await f(); console.log('ok', nome); };

async function aparelho(nome) {
  const ctx = await nav.newContext({ ...devices['Pixel 7'], locale: 'pt-BR', colorScheme: 'dark' });
  const p = paginas[nome] = await ctx.newPage();
  p.on('pageerror', (e) => erros.push(`${nome}: ${e.message}`));
  await p.goto(URL_APP);
  await p.getByRole('button', { name: 'Entrar com Google' }).waitFor();
  p.setDefaultTimeout(12000);
  p.foto = (n) => p.waitForTimeout(400).then(() => p.screenshot({ path: `${FOTOS}/${n}.png` }));
  p.ir = (h) => p.evaluate((x) => { location.hash = x; }, h);
  p.entrar = (email) => p.evaluate((e) => window.__entrarTeste(e), email);
  p.enviar = async (lista) => {
    await p.locator('input[type=file]').first().setInputFiles(lista.map((x) => `${SONS}/${x}`));
    await p.waitForFunction(() => !document.querySelector('.barra-anda') && document.querySelector('.faixa'));
  };
  return p;
}
const ate = async (f, o, ms = 15000) => { const fim = Date.now() + ms; for (;;) { if (await f().catch(() => false)) return; if (Date.now() > fim) throw new Error(`não aconteceu: ${o}`); await new Promise((ok) => setTimeout(ok, 200)); } };

// Um Google Drive de mentira, com as mesmas chamadas que o app faz.
function driveFalso(ctx, som) {
  const arq = new Map(som ? [['d1', { id: 'd1', name: 'velha.mp3', parents: ['raiz'], corpo: som }]] : []);
  let n = 0, pendente = null;
  const json = (r, o, extra = {}) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'Location', ...extra }, body: JSON.stringify(o) });
  ctx.route('https://www.googleapis.com/**', async (r) => {
    const q = r.request(), u = new URL(q.url()), m = q.method(), corpo = () => JSON.parse(q.postData() || '{}');
    if (m === 'OPTIONS') return r.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' } });
    if (!u.pathname.endsWith('/sessao')) assert.equal(q.headers().authorization, 'Bearer teste');
    if (u.pathname.startsWith('/upload/')) {
      if (m === 'POST') { pendente = corpo(); return json(r, {}, { Location: 'https://www.googleapis.com/upload/sessao' }); }
      const id = `n${++n}`; arq.set(id, { id, ...pendente, corpo: q.postDataBuffer() }); return json(r, { id });
    }
    const id = u.pathname.split('/files/')[1]?.split('/')[0];
    if (!id && m === 'GET') {
      const s = u.searchParams.get('q'), mp = s.match(/value='(.*?)'/)?.[1];
      if (s.includes('mimeType !=')) return json(r, { files: [...arq.values()].filter((a) => !a.mimeType && !a.trashed).map((a) => ({ id: a.id, name: a.name, size: '1', md5Checksum: a.appProperties?.mp, appProperties: a.appProperties })) });
      if (mp && mp !== 'raiz') return json(r, { files: [...arq.values()].filter((a) => !a.trashed && a.appProperties?.mp === mp).map((a) => ({ id: a.id })) });
      const nome = s.match(/name = '(.*?)'/)[1], pai = s.match(/'([^']+)' in parents/)?.[1];
      return json(r, { files: [...arq.values()].filter((a) => a.name === nome && a.mimeType && (!pai || a.parents?.includes(pai))).map((a) => ({ id: a.id })) });
    }
    if (!id) { const novo = `n${++n}`; arq.set(novo, { id: novo, ...corpo() }); return json(r, { id: novo }); }
    const a = arq.get(id);
    if (m === 'GET' && u.searchParams.get('alt')) return r.fulfill({ status: 200, contentType: 'audio/mpeg', headers: { 'Access-Control-Allow-Origin': '*' }, body: a.corpo });
    if (m === 'GET') return json(r, { name: a.name, parents: a.parents });
    const tira = (u.searchParams.get('removeParents') || '').split(','), poe = u.searchParams.get('addParents');
    Object.assign(a, corpo());
    if (poe) a.parents = [...a.parents.filter((x) => !tira.includes(x)), ...poe.split(',')];
    return json(r, { id });
  });
  ctx.route('https://apis.google.com/js/api.js', (r) => r.fulfill({ contentType: 'text/javascript', body: `
    window.gapi = { load: (n, o) => o.callback() };
    const enc = new Proxy({}, { get: (_, k) => (...a) => { if (k === 'setCallback') enc.cb = a[0]; if (k === 'build') return { setVisible: () => setTimeout(() => cb({ action: 'picked', docs: [{ id: 'd1', name: 'velha.mp3' }] })), dispose() {} }; return enc; }, set: (_, k, v) => { cb = v; return true; } });
    let cb;
    window.google = { picker: { DocsView: function () { return enc; }, PickerBuilder: function () { return enc; }, ViewId: {}, DocsViewMode: {}, Feature: {}, Action: { PICKED: 'picked', CANCEL: 'cancel' } } };` }));
  const caminho = (a) => { const pai = arq.get(a.parents?.[0]); return (pai ? `${caminho(pai)}/` : '') + a.name; };
  return { copiar: (nome) => { const a = [...arq.values()].find((x) => x.name === nome); arq.set('copia', { ...a, id: 'copia' }); }, caminhos: () => [...arq.values()].filter((a) => !a.mimeType && !a.trashed).map(caminho).sort() };
}

try {
  let dono, ana, ana2, bia;
  await passo('sem conta, depois traz o acervo para a conta; o dono vira admin', async () => {
    dono = await aparelho('dono');
    await dono.foto('20-entrada');
    await dono.getByRole('button', { name: 'Usar sem conta neste aparelho' }).click();
    await dono.getByRole('heading', { name: 'Traga suas músicas' }).waitFor();
    await dono.enviar(['Music/Djavan/sina.mp3']);
    await dono.entrar('dono@x.com');
    await dono.getByRole('button', { name: 'Trazer para a minha conta' }).click();
    await dono.locator('.faixa', { hasText: 'Sina' }).waitFor();
    await dono.ir('/ajustes');
    await dono.getByRole('link', { name: 'Painel do admin' }).click();
    await dono.getByText('dono@x.com').waitFor();
  });
  await passo('sem convite espera; aprovação abre a tela sozinha', async () => {
    ana = await aparelho('ana');
    await ana.entrar('ana@x.com');
    await ana.getByRole('heading', { name: 'Falta só a aprovação' }).waitFor();
    await ana.foto('21-espera');
    await dono.reload();
    await dono.getByRole('button', { name: 'Aprovar' }).waitFor();
    await dono.foto('22-admin');
    await dono.getByRole('button', { name: 'Aprovar' }).click();
    await ana.getByRole('heading', { name: 'Traga suas músicas' }).waitFor();
    await ana.ir('/admin');
    await ana.waitForTimeout(500);
    assert.equal(await ana.getByRole('heading', { name: 'Painel do admin' }).count(), 0);
    await ana.ir('/');
  });
  await passo('convidada entra direto e não vê nada dos outros', async () => {
    await ana.enviar(['Music/Djavan/03 oceano.mp3', 'Music/Baixadas/Tim Maia - Azul da Cor do Mar.mp3']);
    await dono.getByRole('tab', { name: 'Convites' }).click();
    await dono.getByLabel('E-mail da conta Google da pessoa').fill('Bia@x.com');
    await dono.getByRole('button', { name: 'Convidar' }).click();
    await dono.getByText('Ainda não entrou').waitFor();
    bia = await aparelho('bia');
    await bia.entrar('bia@x.com');
    await bia.getByRole('heading', { name: 'Traga suas músicas' }).waitFor();
    await bia.waitForTimeout(1500);
    assert.equal(await bia.locator('.faixa').count(), 0);
  });
  await passo('o segundo aparelho da mesma conta recebe acervo, favorita e playlist', async () => {
    await ana.getByRole('button', { name: 'Opções de Oceano' }).click();
    await ana.foto('23-menu');
    await ana.getByRole('button', { name: 'Marcar como favorita' }).click();
    ana2 = await aparelho('ana2');
    await ana2.entrar('ana@x.com');
    await ana2.locator('.faixa', { hasText: 'Oceano' }).getByLabel('Favorita').waitFor({ timeout: 15000 });
    assert.equal(await ana2.locator('.faixa').count(), 2);
    await ana2.locator('.faixa', { hasText: 'Oceano' }).locator('.corpo').click();
    await ana2.locator('.faixa-aviso').first().waitFor();
    await ana2.foto('24-outro-aparelho');
    // Do celular, puxa do aparelho aberto que tem os arquivos.
    await ana2.locator('main').getByRole('button', { name: 'Trazer para cá', exact: true }).click();
    await ana2.locator('.mini').getByRole('button', { name: 'Pausar' }).waitFor({ timeout: 20000 });
    await ana2.locator('.faixa', { hasText: 'Oceano' }).getByLabel('Guardada no app').waitFor();
    assert.equal(await ana2.locator('.faixa').getByLabel('Guardada no app').count(), 1);
    await ana2.locator('.mini').getByRole('button', { name: 'Pausar' }).click();
    await ana2.ir('/ajustes/drive');
    await ana2.getByText('1 faixa está só em outro aparelho seu').waitFor();
    await ana2.foto('28-ponte');
    // Do celular, manda o outro aparelho enviar ao Drive. Só o celular entrou no Drive.
    const nuvem = driveFalso(ana.context());
    await ana2.evaluate(() => { const uid = Object.keys(localStorage).find((k) => k.startsWith('conta:')).slice(6); sessionStorage.setItem('drive', JSON.stringify({ token: 'teste', uid, ate: Date.now() + 3e6 })); });
    await ana2.reload();
    await ana2.getByRole('button', { name: 'Enviar de lá para o Drive' }).click();
    await ana2.getByText(/1 faixa sairá do outro aparelho/).waitFor();
    await ana2.foto('29-de-la');
    // Dois toques seguidos: era assim que tudo podia subir em dobro.
    await ana2.getByRole('button', { name: 'Aprovar e organizar' }).evaluate((b) => { b.click(); b.click(); });
    await ana2.getByText('1 arquivo organizado no Drive.').waitFor({ timeout: 20000 });
    assert.equal(nuvem.caminhos().length, 1);
    await ana2.getByText('só em outro aparelho').waitFor({ state: 'detached' });
    assert.equal(await ana.evaluate(() => sessionStorage.getItem('drive')), null);
    await ana.ir('/ajustes/drive');
    await ana.getByRole('button', { name: 'Desfazer' }).waitFor();
    await ana.getByRole('button', { name: 'Desfazer' }).click();
    await ate(async () => nuvem.caminhos().length === 0, 'desfazer o envio pedido');
    await ana2.getByText('1 faixa está só em outro aparelho seu').waitFor();
    // Dois envios ao mesmo tempo do próprio aparelho: um passa, o outro para.
    await ana.getByRole('button', { name: 'Organizar no Drive' }).click();
    await ana.getByRole('button', { name: 'Aprovar e organizar' }).evaluate((b) => { b.click(); b.click(); });
    await ate(async () => nuvem.caminhos().length === 2, 'enviar uma vez só');
    await ana.waitForTimeout(1500);
    assert.equal(nuvem.caminhos().length, 2);
    // O acervo esqueceu que já enviou: acha no Drive e não envia de novo.
    await ana.getByRole('button', { name: 'Desfazer' }).click();
    await ate(async () => nuvem.caminhos().length === 0, 'desfazer o envio dobrado');
    await ana.waitForTimeout(500);
    await ana.context().unrouteAll();
    await ana.ir('/');
    await ana2.getByRole('button', { name: /^Trazer para cá/ }).click();
    await ana2.getByText('só em outro aparelho').waitFor({ state: 'detached', timeout: 20000 });
    await ana2.getByRole('button', { name: 'Organizar no Drive' }).click();
    await ana2.getByText(/2 arquivos serão enviados/).waitFor();
    await ana2.ir('/playlists');
    await ana2.getByRole('button', { name: 'Nova' }).click();
    await ana2.getByLabel('Nome').fill('Praia');
    await ana2.getByRole('button', { name: 'Criar playlist' }).click();
    await ana.ir('/playlists');
    await ana.getByRole('link', { name: /Praia/ }).waitFor({ timeout: 15000 });
  });
  await passo('Drive: prévia, organizar, trazer e desfazer', async () => {
    const drive = driveFalso(ana.context(), (await import('node:fs')).readFileSync(`${SONS}/Music/Baixadas/sina (1).mp3`));
    await ana.evaluate(() => { const uid = Object.keys(localStorage).find((k) => k.startsWith('conta:')).slice(6); sessionStorage.setItem('drive', JSON.stringify({ token: 'teste', uid, ate: Date.now() + 3e6 })); });
    await ana.reload();
    await ana.ir('/ajustes/drive');
    await ana.getByRole('button', { name: 'Trazer músicas do Drive' }).click();
    await ate(async () => /1 faixa do acervo está/.test(await ana.locator('main').innerText()), 'trazer do Drive');
    await ana.getByRole('button', { name: 'Organizar no Drive' }).click();
    await ana.getByText('Prévia: nada mudou ainda').waitFor();
    await ana.foto('25-previa');
    assert.deepEqual(drive.caminhos(), ['velha.mp3']);
    await ana.getByRole('button', { name: 'Aprovar e organizar' }).click();
    await ate(async () => drive.caminhos().every((c) => c.startsWith('Meu Player/')) && drive.caminhos().length === 3, 'organizar');
    console.log('  ', drive.caminhos());
    // Cópia repetida: some só a sobra.
    drive.copiar('Oceano.mp3');
    assert.equal(drive.caminhos().length, 4);
    await ana.getByRole('button', { name: 'Procurar cópias repetidas' }).click();
    await ana.getByText(/1 arquivo repetido/).waitFor();
    await ana.foto('30-copias');
    await ana.getByRole('button', { name: 'Mover para a lixeira' }).click();
    await ate(async () => drive.caminhos().length === 3, 'tirar a cópia');
    await ana.getByRole('button', { name: 'Desfazer' }).click();
    await ate(async () => drive.caminhos().join() === 'velha.mp3', 'desfazer');
  });
  await passo('bloquear tira o acesso na hora', async () => {
    await dono.getByRole('tab', { name: 'Contas' }).click();
    await dono.locator('.linha-ajuste', { hasText: 'bia@x.com' }).getByRole('button', { name: 'Bloquear' }).click();
    await dono.getByLabel('Motivo').fill('teste');
    await dono.foto('26-bloquear');
    await dono.locator('dialog').getByRole('button', { name: 'Bloquear' }).click();
    await bia.getByRole('heading', { name: 'Conta bloqueada' }).waitFor();
    await dono.getByRole('tab', { name: 'Histórico' }).click();
    await dono.getByText('Bloqueou bia@x.com').waitFor();
  });
  await passo('sair fecha o acervo', async () => {
    await ana.ir('/ajustes');
    await ana.foto('27-ajustes');
    await ana.getByRole('button', { name: /Sair da conta/ }).click();
    await ana.getByRole('button', { name: 'Entrar com Google' }).waitFor();
    assert.equal(await ana.locator('.faixa').count(), 0);
  });
  assert.deepEqual(erros, []);
  console.log('tudo passou');
} catch (e) {
  for (const [n, p] of Object.entries(paginas)) await p.screenshot({ path: `${FOTOS}/99-${n}.png` }).catch(() => {});
  console.error(e, erros);
  process.exitCode = 1;
} finally {
  await nav.close();
  await servidor.close();
}

/**
 * Google Drive da própria pessoa. O app só alcança o que criou ou o que ela
 * marcou na tela do Google (drive.file). Nada muda sem prévia aprovada, e cada
 * organização pode ser desfeita. Os arquivos vão direto do Drive para o aparelho.
 */
import { emOutroAparelho, faixa, lerAcervo, mostrarImportacao, mudarFaixas, porFaixas } from './acervo';
import { ler, por } from './db';
import { arquivoDaPasta, identidade, lerFaixa } from './importar';
import { VEZ_VENCE, autorizarDrive, chaveDoGoogle, lerConta, pegarVez, soltarVez } from './nuvem';
import { destinoNoDrive, normalizar } from './organizar';

const API = 'https://www.googleapis.com/drive/v3/files';
const ENVIO = 'https://www.googleapis.com/upload/drive/v3/files';
const PASTA = 'application/vnd.google-apps.folder';
const erro = (nome, texto) => Object.assign(new Error(texto), { name: nome });

let acesso = JSON.parse(sessionStorage.getItem('drive') || 'null');
export const driveAberto = () => acesso && acesso.uid === lerConta().usuario?.uid && acesso.ate > Date.now();
/** O acesso do Google dura 1 hora; depois, um toque abre a janela para renovar. */
export async function abrirDrive() {
  if (driveAberto()) return acesso.token;
  const token = await autorizarDrive();
  acesso = { token, uid: lerConta().usuario.uid, ate: Date.now() + 55 * 6e4 };
  sessionStorage.setItem('drive', JSON.stringify(acesso));
  return token;
}
/** Outro aparelho da mesma pessoa emprestou o acesso dele. Fica só na memória. */
export const emprestimo = async () => { await abrirDrive(); return JSON.stringify({ token: acesso.token, ate: acesso.ate }); };
export const usarEmprestimo = (texto) => { acesso = { ...JSON.parse(texto), uid: lerConta().usuario.uid }; };
export async function desconectarDrive() {
  if (driveAberto()) await fetch(`https://oauth2.googleapis.com/revoke?token=${acesso.token}`, { method: 'POST' }).catch(() => {});
  acesso = null;
  sessionStorage.removeItem('drive');
}

async function chamar(url, { metodo = 'GET', corpo, params = {}, cru } = {}) {
  if (!driveAberto()) throw erro('DriveFechado', 'É preciso entrar de novo no Google Drive.');
  const q = new URLSearchParams(params);
  const cabecalhos = { Authorization: `Bearer ${acesso.token}` };
  if (corpo) cabecalhos['Content-Type'] = 'application/json; charset=UTF-8';
  for (let tentativa = 0; ; tentativa++) {
    const r = await fetch(`${url}?${q}`, { method: metodo, headers: cabecalhos, body: corpo && JSON.stringify(corpo) })
      .catch(() => { throw erro('SemInternet', 'Sem conexão com o Google Drive.'); });
    if (r.ok) return cru ? r : r.status === 204 ? null : r.json();
    const detalhe = (await r.json().catch(() => ({}))).error;
    const motivo = detalhe?.errors?.[0]?.reason || '';
    if ((r.status === 429 || r.status >= 500 || /rateLimit/i.test(motivo)) && tentativa < 3) { await new Promise((ok) => setTimeout(ok, 1000 * 2 ** tentativa)); continue; }
    if (r.status === 401) { acesso = null; throw erro('DriveFechado', 'É preciso entrar de novo no Google Drive.'); }
    if (r.status === 404) throw erro('NotFoundError', 'O arquivo não está mais no Drive.');
    if (motivo === 'storageQuotaExceeded') throw erro('DriveCheio', 'O seu Google Drive está sem espaço.');
    if (motivo === 'accessNotConfigured') throw erro('DriveDesligado', 'O acesso ao Google Drive ainda não foi ligado no projeto do Google.');
    throw Object.assign(erro('ErroDrive', 'O Google Drive recusou a ação.'), { status: r.status, code: `drive-${r.status}-${motivo}` });
  }
}

export async function baixarDoDrive(id, comToque = false) {
  if (!navigator.onLine) throw erro('SemInternet', 'Sem internet.');
  if (!driveAberto() && comToque) await abrirDrive();
  return (await chamar(`${API}/${id}`, { params: { alt: 'media' }, cru: true })).blob();
}

/* ---------- pastas do app ---------- */
const conhecidas = new Map(); // caminho -> promessa do id
async function acharOuCriar(nome, pai, raiz) {
  const q = [`name = '${nome.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`, `mimeType = '${PASTA}'`, 'trashed = false', raiz ? "appProperties has { key='mp' and value='raiz' }" : `'${pai}' in parents`].join(' and ');
  const { files } = await chamar(API, { params: { q, fields: 'files(id)', pageSize: '1' } });
  if (files[0]) return files[0].id;
  return (await chamar(API, { metodo: 'POST', params: { fields: 'id' }, corpo: { name: nome, mimeType: PASTA, ...(raiz ? { appProperties: { mp: 'raiz' } } : { parents: [pai] }) } })).id;
}
async function pastaNoDrive(partes) {
  const chave = [lerConta().usuario.uid, ...partes].join('/');
  if (!conhecidas.has(chave)) {
    const id = partes.length ? pastaNoDrive(partes.slice(0, -1)).then((pai) => acharOuCriar(partes.at(-1), pai)) : acharOuCriar('Meu Player', null, true);
    conhecidas.set(chave, id);
    id.catch(() => conhecidas.delete(chave));
  }
  return conhecidas.get(chave);
}

/* ---------- trazer o que já está no Drive ---------- */
let seletor = null;
const carregarSeletor = () => (seletor ??= new Promise((ok, ruim) => {
  const s = document.createElement('script');
  s.src = 'https://apis.google.com/js/api.js';
  s.onload = () => window.gapi.load('picker', { callback: ok, onerror: ruim });
  s.onerror = () => { seletor = null; ruim(erro('SemInternet', 'Não foi possível abrir a tela do Google.')); };
  document.head.append(s);
}));

/** Tela do Google mostrando só áudios. Devolve os arquivos marcados. */
export async function escolherNoDrive() {
  const token = await abrirDrive();
  await carregarSeletor();
  const { picker } = window.google, { chave, projeto } = chaveDoGoogle();
  const vista = new picker.DocsView(picker.ViewId.DOCS).setMode(picker.DocsViewMode.LIST).setIncludeFolders(true).setSelectFolderEnabled(false)
    .setMimeTypes('audio/mpeg,audio/mp3,audio/mp4,audio/x-m4a,audio/aac,audio/flac,audio/x-flac,audio/ogg,audio/opus,audio/wav,audio/x-wav,audio/amr,audio/webm,application/ogg');
  return new Promise((ok) => {
    const p = new picker.PickerBuilder().addView(vista).enableFeature(picker.Feature.MULTISELECT_ENABLED)
      .setOAuthToken(token).setDeveloperKey(chave).setAppId(projeto).setLocale('pt-BR').setTitle('Marque as músicas e os áudios')
      .setSize(Math.min(window.innerWidth, 900), Math.min(window.innerHeight, 640))
      .setCallback((d) => {
        if (d.action === picker.Action.PICKED) { p.dispose(); ok(d.docs); }
        if (d.action === picker.Action.CANCEL) { p.dispose(); ok([]); }
      }).build();
    p.setVisible(true);
  });
}

export async function trazerDoDrive(docs) {
  const r = { novas: 0, falhas: 0, total: docs.length };
  try {
    for (const [i, d] of docs.entries()) {
      mostrarImportacao({ nome: 'Google Drive', feito: i, total: docs.length });
      try {
        const blob = await baixarDoDrive(d.id);
        const id = await identidade(blob), existente = faixa(id);
        if (existente) await mudarFaixas(id, { removida: false, semPasta: false, ...(existente.driveId ? {} : { driveId: d.id }) });
        else { await porFaixas([{ ...await lerFaixa(blob, d.name), id, driveId: d.id }]); r.novas++; }
        if (lerAcervo().ajustes.guardarDoDrive && !existente?.offline) {
          await por('audios', id, blob);
          await mudarFaixas(id, { offline: true }, { local: true });
        }
      } catch (e) { if (['DriveFechado', 'SemInternet', 'QuotaExceededError', 'DriveDesligado'].includes(e.name)) throw e; r.falhas++; }
    }
    return r;
  } finally { mostrarImportacao(null); }
}

/* ---------- organizar: prévia, execução e desfazer ---------- */
/** "Djavan" e "djavan" viram uma pasta só; vale a grafia que já está no Drive ou a primeira que aparecer. */
function lugares(faixas) {
  const grafias = new Map();
  const igual = (p) => { const k = normalizar(p) || p; if (!grafias.has(k)) grafias.set(k, p); return grafias.get(k); };
  faixas.forEach((f) => f.driveId && f.driveLugar?.split('/').slice(0, -1).forEach(igual));
  return (f) => { const d = destinoNoDrive(f); return [...d.pastas.map(igual), d.nome].join('/'); };
}

/** A prévia. Não toca em nada: só diz o que aconteceria. */
export function planejar(faixas, { enviar = true } = {}) {
  const plano = [], lugarDe = lugares(faixas);
  for (const f of faixas) {
    const para = lugarDe(f);
    if (f.driveId) { if (f.driveLugar !== para) plano.push({ id: f.id, acao: 'mover', de: f.driveLugar || f.nome, para }); }
    else if (enviar) plano.push({ id: f.id, acao: 'enviar', de: f.nome, para, tamanho: f.tamanho, longe: emOutroAparelho(f) }); // longe: quem envia é o outro aparelho
  }
  return plano;
}

async function enviarArquivo(f, blob, pai, nome) {
  if (!driveAberto()) throw erro('DriveFechado', 'É preciso entrar de novo no Google Drive.');
  const inicio = await fetch(`${ENVIO}?uploadType=resumable&fields=id`, {
    method: 'POST', headers: { Authorization: `Bearer ${acesso.token}`, 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': blob.type || 'audio/mpeg' },
    body: JSON.stringify({ name: nome, parents: [pai], appProperties: { mp: f.id } }),
  }).catch(() => { throw erro('SemInternet', 'Sem conexão com o Google Drive.'); });
  if (inicio.status === 401) { acesso = null; throw erro('DriveFechado', 'É preciso entrar de novo no Google Drive.'); }
  if (!inicio.ok) {
    const motivo = (await inicio.json().catch(() => ({}))).error?.errors?.[0]?.reason;
    throw motivo === 'storageQuotaExceeded' ? erro('DriveCheio', 'O seu Google Drive está sem espaço.') : erro('ErroDrive', 'O Google Drive recusou o envio.');
  }
  const fim = await fetch(inicio.headers.get('Location'), { method: 'PUT', body: blob }).catch(() => { throw erro('SemInternet', 'A conexão caiu durante o envio.'); });
  if (!fim.ok) throw erro('ErroDrive', 'O envio não terminou.');
  return (await fim.json()).id;
}

/** A mesma faixa pode já ter sido enviada por outro aparelho sem este saber. */
const jaNoDrive = async (id) => (await chamar(API, { params: { q: `appProperties has { key='mp' and value='${id}' } and trashed = false`, orderBy: 'createdTime', fields: 'files(id)', pageSize: '1' } })).files[0]?.id;

async function moverArquivo(f, pai, nome) {
  const antes = await chamar(`${API}/${f.driveId}`, { params: { fields: 'name,parents' } }), pais = antes.parents || [];
  const troca = { ...(pais.includes(pai) ? {} : { addParents: pai }), removeParents: pais.filter((p) => p !== pai).join(','), fields: 'id' };
  try {
    await chamar(`${API}/${f.driveId}`, { metodo: 'PATCH', params: troca, corpo: { name: nome, appProperties: { mp: f.id } } });
    return { acao: 'mover', driveId: f.driveId, pais, nome: antes.name };
  } catch (e) {
    // O Google pode negar a mudança de lugar de um arquivo escolhido: copia e deixa o original intacto.
    if (e.status !== 403) throw e;
    const { id } = await chamar(`${API}/${f.driveId}/copy`, { metodo: 'POST', params: { fields: 'id' }, corpo: { name: nome, parents: [pai], appProperties: { mp: f.id } } });
    return { acao: 'copiar', driveId: id, anterior: f.driveId };
  }
}

const FATAIS = ['DriveFechado', 'DriveCheio', 'DriveDesligado', 'SemInternet', 'Parado'];
/** Executa o plano aprovado. Para no primeiro problema geral, guardando o que já foi feito para poder desfazer. */
export async function executar(plano, aoAndar) {
  const dono = crypto.randomUUID();
  if (!await pegarVez(dono)) throw erro('Ocupado', 'Já há um envio ao Drive em andamento. Se o app foi fechado no meio dele, tente de novo em 5 minutos.');
  const manter = setInterval(() => pegarVez(dono).catch(() => {}), VEZ_VENCE / 5);
  try { return await seguirPlano(plano, aoAndar); } finally { clearInterval(manter); soltarVez().catch(() => {}); }
}
async function seguirPlano(plano, aoAndar) {
  const feitos = [];
  let falhas = 0, parou = null;
  try {
    for (const [i, p] of plano.entries()) {
      mostrarImportacao({ nome: 'Google Drive', enviando: true, feito: i, total: plano.length });
      const f = faixa(p.id);
      try {
        await aoAndar?.(i);
        if (p.acao === 'enviar' && f.driveId) continue; // chegou lá depois da prévia
        const partes = p.para.split('/'), nome = partes.pop(), pai = await pastaNoDrive(partes);
        let passo;
        const existe = p.acao === 'enviar' && await jaNoDrive(f.id);
        if (existe) passo = await moverArquivo({ ...f, driveId: existe }, pai, nome);
        else if (p.acao === 'enviar') {
          const blob = await ler('audios', f.id) || await arquivoDaPasta(f);
          passo = { acao: 'enviar', driveId: await enviarArquivo(f, blob, pai, nome) };
        } else passo = await moverArquivo(f, pai, nome);
        feitos.push({ ...passo, id: f.id, lugar: f.driveLugar || null });
        await mudarFaixas(f.id, { driveId: passo.driveId, driveLugar: p.para });
      } catch (e) { if (FATAIS.includes(e.name)) { parou = e; break; } falhas++; }
    }
  } finally {
    if (feitos.length) await por('kv', 'organizacoes', [{ quando: Date.now(), feitos }, ...(await ler('kv', 'organizacoes') || [])].slice(0, 10));
    mostrarImportacao(null); // só depois de gravar: a tela relê o histórico neste momento
  }
  return { feitos: feitos.length, falhas, parou };
}

export const organizacoes = async () => await ler('kv', 'organizacoes') || [];
export async function desfazer(quando) {
  const todas = await organizacoes(), alvo = todas.find((o) => o.quando === quando), sobrou = [];
  try {
    for (const [i, p] of alvo.feitos.entries()) {
      mostrarImportacao({ nome: 'Desfazendo no Google Drive', enviando: true, feito: i, total: alvo.feitos.length });
      try {
        if (p.acao === 'mover') {
          const agora = await chamar(`${API}/${p.driveId}`, { params: { fields: 'parents' } });
          await chamar(`${API}/${p.driveId}`, { metodo: 'PATCH', params: { addParents: p.pais.join(','), removeParents: (agora.parents || []).join(','), fields: 'id' }, corpo: { name: p.nome } });
          await mudarFaixas(p.id, { driveLugar: p.lugar });
        } else {
          await paraLixeira(p.driveId);
          await mudarFaixas(p.id, { driveId: p.anterior || null, driveLugar: p.lugar });
        }
      } catch { sobrou.push(p); }
    }
  } finally { mostrarImportacao(null); }
  await por('kv', 'organizacoes', todas.flatMap((o) => (o !== alvo ? [o] : sobrou.length ? [{ ...o, feitos: sobrou }] : [])));
  return { desfeitos: alvo.feitos.length - sobrou.length, falhas: sobrou.length };
}
/** Nunca apaga de vez: a lixeira do Drive guarda por 30 dias. */
export const paraLixeira = (driveId) => chamar(`${API}/${driveId}`, { metodo: 'PATCH', params: { fields: 'id' }, corpo: { trashed: true } });

/** Cópias da mesma faixa que o app enviou mais de uma vez. Fica a que o acervo usa, ou a mais antiga; só sobra quem tem conteúdo idêntico. */
export async function copiasNoDrive() {
  const grupos = new Map();
  let pageToken;
  do {
    const r = await chamar(API, { params: { q: `trashed = false and mimeType != '${PASTA}'`, orderBy: 'createdTime', pageSize: '1000', fields: 'nextPageToken,files(id,name,size,md5Checksum,appProperties)', ...(pageToken && { pageToken }) } });
    for (const a of r.files) if (a.appProperties?.mp && a.md5Checksum) grupos.set(a.appProperties.mp, [...(grupos.get(a.appProperties.mp) || []), a]);
    pageToken = r.nextPageToken;
  } while (pageToken);
  return [...grupos].flatMap(([id, g]) => {
    const fica = g.find((a) => a.id === faixa(id)?.driveId) || g[0];
    return g.filter((a) => a !== fica && a.md5Checksum === fica.md5Checksum);
  });
}
export async function tirarCopias(copias) {
  try {
    for (const [i, a] of copias.entries()) {
      mostrarImportacao({ nome: 'cópias repetidas no Drive', enviando: true, feito: i, total: copias.length });
      await paraLixeira(a.id);
    }
  } finally { mostrarImportacao(null); }
}

/** O player: fila, troca de faixa, tela bloqueada, velocidade e timer. */
import { useSyncExternalStore } from 'react';
import { faixa, lerAcervo, liberarPastas, mudarFaixas, porRadios, viva } from './acervo';
import { ler, por } from './db';
import { arquivoDaPasta } from './importar';
import { contarOuvinte } from './radios';

export const audio = new Audio();
audio.preload = 'auto';
audio.volume = +(localStorage.volume ?? 1);

const VAZIO = { fila: [], pos: -1, atual: null, tocando: false, carregando: false, aleatorio: false, repetir: 'nao', velocidade: 1, erro: null, dormir: null, trecho: null };
let estado = VAZIO;
let instante = { t: 0, d: 0 };
const ouvintes = new Set(), ouvintesTempo = new Set();
const emitir = (parte) => { estado = { ...estado, ...parte }; ouvintes.forEach((f) => f()); };
const emitirTempo = () => { instante = { t: audio.currentTime || 0, d: isFinite(audio.duration) ? audio.duration : faixa(estado.atual)?.duracao || 0 }; ouvintesTempo.forEach((f) => f()); };
export const usePlayer = () => useSyncExternalStore((f) => { ouvintes.add(f); return () => ouvintes.delete(f); }, () => estado);
export const useInstante = () => useSyncExternalStore((f) => { ouvintesTempo.add(f); return () => ouvintesTempo.delete(f); }, () => instante);
export const lerPlayer = () => estado;

let original = []; // a fila antes do aleatório
let url = null, pronta = null, vez = 0, escutados = 0, contada = false, ultimoT = 0, capaUrl = null;

/** Onde estiver mais perto: guardada no app, na pasta do aparelho ou no Drive. */
async function obter(f, comToque) {
  const guardado = await ler('audios', f.id);
  if (guardado) return guardado;
  try {
    const daPasta = await arquivoDaPasta(f);
    if (daPasta) return daPasta;
  } catch (e) {
    // O Chrome esquece a permissão ao fechar o app. Num toque, dá para pedir na hora.
    if (e.name === 'PastaFechada' && comToque && await liberarPastas([e.pasta])) return obter(f, false);
    if (!f.driveId) throw e;
  }
  if (f.driveId) {
    const { baixarDoDrive } = await import('./drive');
    const blob = await baixarDoDrive(f.driveId, comToque);
    if (lerAcervo().ajustes.guardarDoDrive) {
      por('audios', f.id, blob).then(() => mudarFaixas(f.id, { offline: true }, { local: true })).catch(() => {});
    }
    return blob;
  }
  throw Object.assign(new Error('arquivo não encontrado'), { name: f.locais?.length ? 'NotFoundError' : 'OutroAparelho' });
}

const MENSAGENS = {
  PastaFechada: { texto: 'O celular fechou o acesso à pasta de músicas.', acao: 'liberar' },
  NotAllowedError: { texto: 'Toque em tocar para continuar.', acao: null },
  OutroAparelho: { texto: 'O arquivo desta faixa está em outro aparelho seu.', acao: 'buscar' },
  NotFoundError: { texto: 'Este arquivo não está mais na pasta.', acao: null },
  DriveFechado: { texto: 'É preciso entrar de novo no Google Drive.', acao: 'drive' },
  SemInternet: { texto: 'Esta faixa está só no Drive e o aparelho está sem internet.', acao: null },
};
const ehRadio = () => !!faixa(estado.atual)?.radio;
const erroDaRadio = () => ({ texto: navigator.onLine ? 'Esta rádio não respondeu. Tente de novo ou escolha outra.' : 'O aparelho está sem internet, e as rádios precisam dela.', acao: null });
const mensagem = (e) => MENSAGENS[e.name] || { texto: 'Este arquivo não pôde ser tocado.', acao: null };
/** Problemas que se repetiriam em todas as faixas: parar e explicar, em vez de pular a fila inteira. */
const PARA_TUDO = ['PastaFechada', 'NotAllowedError', 'DriveFechado'];

/** Há rádios que aceitam a ligação e nunca mandam som: sem prazo, a tela esperaria para sempre. */
const comPrazo = (p) => { let t; return Promise.race([p, new Promise((_, ruim) => { t = setTimeout(() => ruim(new Error('sem resposta')), 15000); })]).finally(() => clearTimeout(t)); };
/** Solta a ligação da rádio: mesmo pausada, ela continuaria gastando internet. */
function desligar() { audio.removeAttribute('src'); audio.load(); url = null; }

function largarPronta() { if (pronta && pronta.url !== url) URL.revokeObjectURL(pronta.url); pronta = null; }

async function carregar(pos, { tocar = true, toque = false, seguidas = 0, sentido = 1 } = {}) {
  const f = faixa(estado.fila[pos]);
  if (!viva(f)) { if (estado.fila[pos + sentido] && seguidas < estado.fila.length) return carregar(pos + sentido, { tocar, toque, seguidas: seguidas + 1, sentido }); return parar(); }
  const minha = ++vez;
  guardarPosicao();
  emitir({ pos, atual: f.id, carregando: true, erro: null, trecho: null });
  try {
    // A próxima já fica aberta: com a tela bloqueada, a troca não espera nada.
    const novo = f.radio || (pronta?.id === f.id ? pronta.url : URL.createObjectURL(await obter(f, toque)));
    if (minha !== vez) { URL.revokeObjectURL(novo); return; }
    if (pronta?.url === novo) pronta = null; else largarPronta();
    const velha = url;
    url = novo;
    audio.src = url;
    if (velha) URL.revokeObjectURL(velha);
    escutados = 0; contada = false; ultimoT = 0;
    const continua = f.tipo === 'audio' || f.duracao > 1200;
    audio.playbackRate = audio.defaultPlaybackRate = continua ? estado.velocidade : 1;
    if (continua && f.posicao > 5 && f.posicao < f.duracao - 10) audio.currentTime = f.posicao;
    mostrarNaTelaBloqueada(f);
    emitirTempo();
    if (tocar) await (f.radio ? comPrazo(audio.play()) : audio.play());
    if (minha !== vez) return;
    if (f.radio && tocar) contarOuvinte(f);
    emitir({ carregando: false });
    lembrarFila();
    prepararProxima();
  } catch (e) {
    if (minha !== vez || e.name === 'AbortError') return;
    if (f.radio) {
      desligar();
      return emitir({ carregando: false, tocando: false, erro: { ...(e.name === 'NotAllowedError' ? mensagem(e) : erroDaRadio()), id: f.id } });
    }
    emitir({ carregando: false, tocando: false, erro: { ...mensagem(e), id: f.id } });
    if (!PARA_TUDO.includes(e.name) && tocar && seguidas < Math.min(estado.fila.length - 1, 20) && estado.fila[pos + sentido]) {
      return carregar(pos + sentido, { tocar, seguidas: seguidas + 1, sentido });
    }
  }
}

function posicaoSeguinte() {
  if (estado.repetir === 'uma') return estado.pos;
  if (estado.pos + 1 < estado.fila.length) return estado.pos + 1;
  return estado.repetir === 'todas' ? 0 : -1;
}

async function prepararProxima() {
  const f = faixa(estado.fila[posicaoSeguinte()]);
  if (!f || f.radio || pronta?.id === f.id || f.id === estado.atual) return;
  largarPronta();
  const minha = vez;
  try {
    const blob = await obter(f, false);
    if (minha === vez) pronta = { id: f.id, url: URL.createObjectURL(blob) };
  } catch { /* o erro aparece quando chegar a vez dela */ }
}

export function tocar(ids, pos = 0, { misturar = false } = {}) {
  if (!ids.length) return;
  original = [...ids];
  let fila = [...ids];
  if (misturar || estado.aleatorio) {
    const [primeira] = misturar && pos === 0 ? embaralhar(fila).slice(0, 1) : [fila[pos]];
    fila = [primeira, ...embaralhar(fila.filter((x) => x !== primeira))];
    pos = 0;
  }
  emitir({ fila, aleatorio: misturar || estado.aleatorio });
  return carregar(pos, { toque: true });
}
function embaralhar(l) {
  l = [...l];
  for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; }
  return l;
}

export function alternar() {
  if (estado.atual === null) return;
  if (!audio.paused) return audio.pause();
  if (!url || estado.erro) return carregar(estado.pos, { toque: true });
  return audio.play().catch((e) => emitir({ erro: mensagem(e) }));
}
export const irPara = (pos) => carregar(pos, { toque: true });
export function proxima(toque = true) {
  const p = estado.pos + 1 < estado.fila.length ? estado.pos + 1 : estado.repetir === 'todas' ? 0 : -1;
  if (p >= 0) return carregar(p, { toque });
}
export function anterior() {
  if (ehRadio() ? estado.pos <= 0 : audio.currentTime > 4 || estado.pos <= 0) return irAoTempo(0);
  return carregar(estado.pos - 1, { toque: true, sentido: -1 });
}
export function irAoTempo(t) {
  if (!url || ehRadio()) return;
  audio.currentTime = Math.max(0, Math.min(t, audio.duration || t));
  ultimoT = audio.currentTime;
  emitirTempo();
}
export function parar() {
  vez++;
  guardarPosicao();
  audio.pause(); audio.removeAttribute('src'); audio.load();
  if (url) URL.revokeObjectURL(url);
  url = null; largarPronta(); original = [];
  const { aleatorio, repetir, velocidade } = estado;
  clearTimeout(relogio);
  emitir({ ...VAZIO, aleatorio, repetir, velocidade });
  lembrarFila();
  if ('mediaSession' in navigator) navigator.mediaSession.metadata = null;
}

export function mudarAleatorio() {
  const aleatorio = !estado.aleatorio, atual = estado.atual;
  const resto = original.filter((x) => x !== atual);
  const fila = aleatorio ? [atual, ...embaralhar(resto)] : [...original];
  emitir({ aleatorio, ...(atual ? { fila, pos: fila.indexOf(atual) } : {}) });
  lembrarFila(); prepararProxima();
}
export function mudarRepetir() {
  emitir({ repetir: { nao: 'todas', todas: 'uma', uma: 'nao' }[estado.repetir] });
  lembrarFila(); prepararProxima();
}
/** Um toque marca o começo, outro marca o fim e o trecho passa a se repetir; mais um desliga. */
export function marcarTrecho() {
  if (!url) return;
  const { trecho } = estado, t = audio.currentTime;
  if (!trecho) return emitir({ trecho: { a: t, b: null } });
  if (trecho.b !== null) return emitir({ trecho: null });
  if (Math.abs(t - trecho.a) < 1) return; // curto demais para ser de propósito
  emitir({ trecho: { a: Math.min(t, trecho.a), b: Math.max(t, trecho.a) } });
  if (t > trecho.a) irAoTempo(trecho.a);
}
export function mudarVolume(v) { audio.volume = v; localStorage.volume = v; }
export function mudarVelocidade(velocidade) {
  emitir({ velocidade });
  audio.playbackRate = audio.defaultPlaybackRate = velocidade;
  lembrarFila();
}

export function tocarDepois(ids) {
  if (!estado.fila.length) return tocar(ids);
  const novas = ids.filter((x) => x !== estado.atual);
  const antes = estado.fila.slice(0, estado.pos + 1).filter((x) => !novas.includes(x));
  const depois = estado.fila.slice(estado.pos + 1).filter((x) => !novas.includes(x));
  original = [...original.filter((x) => !novas.includes(x)), ...novas];
  emitir({ fila: [...antes, ...novas, ...depois], pos: antes.indexOf(estado.atual) });
  lembrarFila(); prepararProxima();
}
export function mudarFila(fila) {
  original = estado.aleatorio ? original.filter((x) => fila.includes(x)) : fila;
  emitir({ fila, pos: fila.indexOf(estado.atual) });
  lembrarFila(); prepararProxima();
}

/* ---------- timer para dormir ---------- */
let relogio;
/** minutos, 'faixa' (até acabar a atual) ou null. */
export function dormirEm(quando) {
  clearTimeout(relogio);
  if (quando === null || quando === 'faixa') return emitir({ dormir: quando });
  emitir({ dormir: Date.now() + quando * 6e4 });
  relogio = setTimeout(() => { audio.pause(); emitir({ dormir: null }); }, quando * 6e4);
}

/* ---------- lembrar entre aberturas ---------- */
const lembrarFila = () => { if (lerAcervo().pronto) por('kv', 'fila', { radios: estado.fila.map(faixa).filter((f) => f?.radio), fila: estado.fila, pos: estado.pos, original, aleatorio: estado.aleatorio, repetir: estado.repetir, velocidade: estado.velocidade }).catch(() => {}); };
function guardarPosicao() {
  const f = faixa(estado.atual);
  if (!f || !url || !(f.tipo === 'audio' || f.duracao > 1200)) return;
  const t = Math.floor(audio.currentTime);
  if (Math.abs(t - (f.posicao || 0)) > 3) mudarFaixas(f.id, { posicao: t });
}
/** Ao abrir o app: a última fila volta parada, pronta para um toque. */
export async function restaurarFila() {
  const { original: antes, radios = [], ...r } = await ler('kv', 'fila') || {}; // ler antes: parar() grava a fila vazia
  parar();
  porRadios(radios);
  if (!r.fila?.length) return emitirTempo();
  const existe = (id) => viva(faixa(id));
  const atual = r.fila[r.pos], fila = r.fila.filter(existe);
  original = (antes || fila).filter(existe);
  const pos = Math.max(0, fila.indexOf(atual));
  emitir({ ...VAZIO, ...r, fila, pos: fila.length ? pos : -1, atual: fila[pos] ?? null });
  lembrarFila();
  emitirTempo();
}

/* ---------- tela bloqueada ---------- */
async function mostrarNaTelaBloqueada(f) {
  if (!('mediaSession' in navigator)) return;
  const dados = { title: f.titulo, artist: f.artista || 'Meu Player', album: f.album };
  const por_ = (src, type, sizes) => { navigator.mediaSession.metadata = new MediaMetadata({ ...dados, artwork: [{ src, type, sizes }] }); };
  por_(new URL('icone-512.png', document.baseURI).href, 'image/png', '512x512');
  if (f.imagem) return por_(f.imagem);
  const capa = f.capa && await ler('capas', f.capa);
  if (capa && estado.atual === f.id) {
    if (capaUrl) URL.revokeObjectURL(capaUrl);
    capaUrl = URL.createObjectURL(capa);
    por_(capaUrl, capa.type, '400x400');
  }
}
function botao(nome, f) { try { navigator.mediaSession.setActionHandler(nome, f); } catch { /* botão sem suporte */ } }
if ('mediaSession' in navigator) {
  botao('play', () => alternar());
  botao('pause', () => audio.pause());
  botao('nexttrack', () => proxima(false));
  botao('stop', () => parar());
  botao('previoustrack', () => anterior());
  botao('seekto', (d) => irAoTempo(d.seekTime));
  botao('seekbackward', (d) => irAoTempo(audio.currentTime - (d.seekOffset || 10)));
  botao('seekforward', (d) => irAoTempo(audio.currentTime + (d.seekOffset || 10)));
}

audio.addEventListener('play', () => emitir({ tocando: true, erro: null }));
audio.addEventListener('pause', () => { emitir({ tocando: false }); guardarPosicao(); if (ehRadio() && !estado.carregando) desligar(); });
/** A transmissão caiu. Se vinha tocando, liga de novo (troca de Wi-Fi para dados, por exemplo); senão, explica. */
function radioCaiu() {
  if (escutados > 10) return carregar(estado.pos);
  desligar();
  emitir({ tocando: false, erro: { ...erroDaRadio(), id: estado.atual } });
}
audio.addEventListener('ended', () => {
  if (ehRadio()) return estado.carregando ? undefined : radioCaiu();
  if (estado.trecho && estado.trecho.b !== null) { irAoTempo(estado.trecho.a); audio.play(); return; }
  const f = faixa(estado.atual);
  if (f?.posicao) mudarFaixas(f.id, { posicao: 0 });
  if (estado.dormir === 'faixa') return emitir({ dormir: null, tocando: false });
  const p = posicaoSeguinte();
  if (p === estado.pos) { audio.currentTime = 0; escutados = 0; contada = false; ultimoT = 0; audio.play(); return; }
  if (p >= 0) carregar(p);
  else emitir({ tocando: false });
});
audio.addEventListener('error', () => {
  if (!url || estado.carregando) return; // no carregamento, quem trata é carregar()
  if (ehRadio()) return radioCaiu();
  emitir({ tocando: false, erro: { texto: 'A reprodução parou por um problema no arquivo.', acao: null } });
});
audio.addEventListener('timeupdate', () => {
  const { trecho } = estado;
  if (trecho && trecho.b !== null && audio.currentTime >= trecho.b) audio.currentTime = trecho.a;
  const passo = audio.currentTime - ultimoT;
  ultimoT = audio.currentTime;
  if (passo > 0 && passo < 2) escutados += passo;
  const f = faixa(estado.atual);
  if (f && !contada && escutados >= Math.min(30, (audio.duration || 60) / 2)) {
    contada = true;
    mudarFaixas(f.id, (x) => ({ tocadas: (x.tocadas || 0) + 1, ultima: Date.now() }));
  }
  emitirTempo();
  if (navigator.mediaSession?.setPositionState && isFinite(audio.duration) && audio.duration > 0) {
    try { navigator.mediaSession.setPositionState({ duration: audio.duration, position: Math.min(audio.currentTime, audio.duration), playbackRate: audio.playbackRate }); } catch { /* valores em transição */ }
  }
});
document.addEventListener('visibilitychange', () => { if (document.hidden) guardarPosicao(); });

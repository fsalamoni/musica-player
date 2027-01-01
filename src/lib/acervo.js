/** O acervo na memória, espelhado no banco do aparelho. Toda mudança passa por aqui. */
import { useSyncExternalStore } from 'react';
import { chaves, gravar, ler, lerTudo, por, tirar, usarBanco } from './db';

const AJUSTES = { manterOffline: false, ia: false, guardarDoDrive: true, radios: [] };
let estado = { dono: null, pronto: false, faixas: [], removidas: [], listas: [], pastas: [], ajustes: AJUSTES, importando: null };
const mapa = new Map();
const mapaListas = new Map();
const radios = new Map(); // da aba Descobrir: tocam, mas não entram no acervo nem na nuvem
const ouvintes = new Set();
let aoMudar = () => {}; // a nuvem se inscreve para enviar o que mudou

function emitir(parte = {}) {
  estado = { ...estado, ...parte };
  ouvintes.forEach((f) => f());
}
const assinar = (f) => { ouvintes.add(f); return () => ouvintes.delete(f); };
export const useAcervo = () => useSyncExternalStore(assinar, () => estado);
export const lerAcervo = () => estado;
export const faixa = (id) => mapa.get(id) || radios.get(id);
export const porRadios = (lista) => lista.forEach((r) => radios.set(r.id, r));
export const registrarNuvem = (f) => { aoMudar = f; };

/** `semPasta`: a pasta dela foi tirada neste aparelho. Some daqui, volta com a pasta, e os outros aparelhos nem ficam sabendo. */
export const viva = (f) => !!f && !f.removida && (!f.semPasta || !!f.driveId || !!f.offline);
// Até esta hora, tirar uma pasta marcava as faixas dela como removidas, e recolocar a pasta não as trazia de volta.
const CONSERTO = Date.UTC(2026, 11, 28, 22, 45);
export const perdidaAoTirar = (f) => !!f.removida && (f.u || 0) < CONSERTO;
/** Traz de volta quem ficou escondido por isso e tem arquivo em uma pasta deste aparelho. */
export const consertarRemovidas = () => mudarFaixas([...mapa.values()].filter((f) => perdidaAoTirar(f) && f.locais?.length).map((f) => f.id), { removida: false });

/** O arquivo não está na pasta, nem guardado aqui, nem no Drive: só outro aparelho da pessoa tem. */
export const emOutroAparelho = (f) => !f.offline && !f.locais?.length && !f.driveId;

function refazerFaixas() {
  const vivas = [], removidas = [];
  for (const f of mapa.values()) if (f.removida) removidas.push(f); else if (viva(f)) vivas.push(f);
  return { faixas: vivas, removidas };
}
const refazerListas = () => ({ listas: [...mapaListas.values()].filter((l) => !l.removida).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')) });

export async function abrirAcervo(dono) {
  if (estado.dono === dono && estado.pronto) return;
  emitir({ dono, pronto: false, faixas: [], removidas: [], listas: [], pastas: [], importando: null });
  await usarBanco(dono);
  mapa.clear(); mapaListas.clear(); radios.clear();
  const [faixas, listas, pastas, ajustes] = await Promise.all([lerTudo('faixas'), lerTudo('listas'), lerTudo('pastas'), ler('kv', 'ajustes')]);
  faixas.forEach((f) => mapa.set(f.id, f));
  listas.forEach((l) => mapaListas.set(l.id, l));
  for (const p of pastas) p.liberada = (await p.handle.queryPermission({ mode: 'read' }).catch(() => 'denied')) === 'granted';
  emitir({ pronto: true, ...refazerFaixas(), ...refazerListas(), pastas, ajustes: { ...AJUSTES, ...ajustes } });
}

/**
 * Muda uma ou várias faixas. `local: true` é para dados só deste aparelho
 * (offline, locais, análise): não marcam a faixa para envio à nuvem.
 */
export async function mudarFaixas(ids, mudanca, { local = false } = {}) {
  const agora = Date.now(), pares = [];
  for (const id of [ids].flat()) {
    const antiga = mapa.get(id);
    if (!antiga) continue;
    const nova = { ...antiga, ...(typeof mudanca === 'function' ? mudanca(antiga) : mudanca) };
    if (!local) nova.u = agora;
    mapa.set(id, nova);
    pares.push([id, nova]);
  }
  if (!pares.length) return;
  emitir(refazerFaixas());
  await gravar('faixas', pares);
  if (!local) aoMudar();
}

export async function porFaixas(novas, { daNuvem = false } = {}) {
  if (!novas.length) return;
  novas.forEach((f) => mapa.set(f.id, f));
  emitir(refazerFaixas());
  await gravar('faixas', novas.map((f) => [f.id, f]));
  if (!daNuvem) aoMudar();
}
export const todasAsFaixas = () => [...mapa.values()];
export const todasAsListas = () => [...mapaListas.values()];

export async function porListas(novas, { daNuvem = false } = {}) {
  if (!novas.length) return;
  novas.forEach((l) => mapaListas.set(l.id, l));
  emitir(refazerListas());
  await gravar('listas', novas.map((l) => [l.id, l]));
  if (!daNuvem) aoMudar();
}
export const criarLista = async (nome, ids = []) => {
  const l = { id: crypto.randomUUID().slice(0, 8), nome: nome.trim().slice(0, 80), ids: [...new Set(ids)], criada: Date.now(), u: Date.now() };
  await porListas([l]);
  return l;
};
export const mudarLista = (id, mudanca) => {
  const l = mapaListas.get(id);
  return porListas([{ ...l, ...(typeof mudanca === 'function' ? mudanca(l) : mudanca), u: Date.now() }]);
};
/** Some da tela, mas deixa a marca para os outros aparelhos também removerem. */
export const apagarLista = (id) => mudarLista(id, { removida: true, ids: [] });
export const porNaLista = (id, ids) => mudarLista(id, (l) => ({ ids: [...new Set([...l.ids, ...ids])] }));

/** Tira da tela. Se a cópia do app for a única, ela fica até a pessoa apagar de vez em Itens removidos. */
export async function removerDoAcervo(ids) {
  const temOutra = (f) => f.locais?.length || f.driveId;
  await gravar('audios', ids.map(faixa).filter((f) => f && temOutra(f)).map((f) => [f.id, undefined]));
  await mudarFaixas(ids, (f) => ({ removida: true, offline: !!f.offline && !temOutra(f) }));
}
export async function apagarDeVez(ids) {
  await gravar('audios', ids.map((id) => [id, undefined]));
  await mudarFaixas(ids, { offline: false }, { local: true });
}
export const devolverAoAcervo = (ids) => mudarFaixas(ids, { removida: false, semPasta: false });

export function mudarAjustes(parte) {
  const ajustes = { ...estado.ajustes, ...parte };
  emitir({ ajustes });
  return por('kv', 'ajustes', ajustes);
}

/** Rádios marcadas com o coração. Ficam só neste aparelho. */
export const radioSalva = (id) => estado.ajustes.radios.some((r) => r.id === id);
export const alternarRadio = (r) => mudarAjustes({ radios: radioSalva(r.id) ? estado.ajustes.radios.filter((x) => x.id !== r.id) : [r, ...estado.ajustes.radios] });

export async function porPasta(pasta) {
  const { liberada, ...dados } = pasta;
  await por('pastas', pasta.id, dados);
  emitir({ pastas: [...estado.pastas.filter((p) => p.id !== pasta.id), pasta] });
}
export const mostrarImportacao = (importando) => emitir({ importando });

/** Pede de novo o acesso às pastas. Precisa ser chamado dentro de um toque da pessoa. */
export async function liberarPastas(ids = estado.pastas.map((p) => p.id)) {
  let todas = true;
  for (const p of estado.pastas.filter((x) => ids.includes(x.id) && !x.liberada)) {
    const r = await p.handle.requestPermission({ mode: 'read' }).catch(() => 'denied');
    if (r === 'granted') emitir({ pastas: estado.pastas.map((x) => (x.id === p.id ? { ...x, liberada: true } : x)) });
    else todas = false;
  }
  return todas;
}

/** Deixa de ler a pasta. O que foi guardado para ouvir sem internet ou está no Drive continua. */
export async function esquecerPasta(id) {
  await tirar('pastas', id);
  emitir({ pastas: estado.pastas.filter((p) => p.id !== id) });
  const presas = todasAsFaixas().filter((f) => f.locais?.some((l) => l.pasta === id));
  const semLugar = (f) => !f.offline && !f.driveId && !f.locais.some((l) => l.pasta !== id);
  await mudarFaixas(presas.map((f) => f.id), (f) => ({ semPasta: semLugar(f), locais: f.locais.filter((l) => l.pasta !== id) }), { local: true });
  await gravar('arquivos', (await chaves('arquivos')).filter((k) => k.startsWith(`${id}|`)).map((k) => [k, undefined]));
}

/** Banco do aparelho (IndexedDB). Um banco por conta: quem entra não enxerga o acervo de outra conta. */

const LOJAS = ['faixas', 'listas', 'pastas', 'arquivos', 'audios', 'capas', 'ondas', 'kv'];
let atual = null;

const nomeDo = (dono) => `meu-player:${dono}`;
const pedido = (q) => new Promise((ok, ruim) => { q.onsuccess = () => ok(q.result); q.onerror = () => ruim(q.error); });

async function abrir(dono) {
  const q = indexedDB.open(nomeDo(dono), 1);
  q.onupgradeneeded = () => LOJAS.forEach((l) => q.result.createObjectStore(l));
  const db = await pedido(q);
  db.onversionchange = () => db.close();
  return db;
}

export async function usarBanco(dono) {
  atual?.close();
  atual = await abrir(dono);
}

export const ler = (loja, chave) => pedido(atual.transaction(loja).objectStore(loja).get(chave));
export const lerTudo = (loja) => pedido(atual.transaction(loja).objectStore(loja).getAll());
export const chaves = (loja) => pedido(atual.transaction(loja).objectStore(loja).getAllKeys());

/** Tudo o que começa com o prefixo, de uma vez: chave -> valor. */
export async function lerPrefixo(loja, prefixo) {
  const s = atual.transaction(loja).objectStore(loja), faixa = IDBKeyRange.bound(prefixo, `${prefixo}\uffff`);
  const [ids, valores] = await Promise.all([pedido(s.getAllKeys(faixa)), pedido(s.getAll(faixa))]);
  return new Map(ids.map((k, i) => [k, valores[i]]));
}

/** Grava vários pares [chave, valor] de uma vez; valor undefined apaga. */
export function gravar(loja, pares, db = atual) {
  const t = db.transaction(loja, 'readwrite');
  const s = t.objectStore(loja);
  for (const [chave, valor] of pares) valor === undefined ? s.delete(chave) : s.put(valor, chave);
  return new Promise((ok, ruim) => { t.oncomplete = ok; t.onerror = t.onabort = () => ruim(t.error || new Error('gravação interrompida')); });
}
export const por = (loja, chave, valor) => gravar(loja, [[chave, valor]]);
export const tirar = (loja, chave) => gravar(loja, [[chave, undefined]]);

/** Leva o que foi montado sem conta para a conta que acabou de entrar. Copia uma loja por vez e só então apaga a origem. */
export async function mudarDono(de, para) {
  const origem = await abrir(de);
  const destino = await abrir(para);
  for (const loja of LOJAS) {
    const ids = await pedido(origem.transaction(loja).objectStore(loja).getAllKeys());
    // Um registro por vez: os áudios são grandes e não cabem todos na memória.
    for (const id of ids) await gravar(loja, [[id, await pedido(origem.transaction(loja).objectStore(loja).get(id))]], destino);
  }
  origem.close(); destino.close();
  await apagarBanco(de);
}

export async function temAcervo(dono) {
  const db = await abrir(dono);
  const n = await pedido(db.transaction('faixas').objectStore('faixas').count());
  db.close();
  return n > 0;
}

export function apagarBanco(dono) {
  if (atual?.name === nomeDo(dono)) { atual.close(); atual = null; }
  return pedido(indexedDB.deleteDatabase(nomeDo(dono)));
}

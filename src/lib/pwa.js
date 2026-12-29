/** Instalação e atualização. O convite de instalar chega uma vez só, então é guardado desde a abertura (ideia do pickleball). */
import { useSyncExternalStore } from 'react';
import { registerSW } from 'virtual:pwa-register';

let estado = { pedido: null, instalado: matchMedia('(display-mode: standalone)').matches || navigator.standalone === true, atualizar: null };
const ouvintes = new Set();
const emitir = (p) => { estado = { ...estado, ...p }; ouvintes.forEach((f) => f()); };
export const usePwa = () => useSyncExternalStore((f) => { ouvintes.add(f); return () => ouvintes.delete(f); }, () => estado);
export const ehIphone = /iphone|ipad|ipod/i.test(navigator.userAgent) || (/macintosh/i.test(navigator.userAgent) && 'ontouchend' in document);

export function iniciarPwa() {
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); emitir({ pedido: e }); });
  addEventListener('appinstalled', () => emitir({ instalado: true, pedido: null }));
  // A versão nova espera a pessoa tocar: recarregar sozinho cortaria a música.
  const atualizar = registerSW({ onNeedRefresh: () => emitir({ atualizar: () => atualizar(true) }) });
}
export async function instalar() {
  const p = estado.pedido;
  if (!p) return;
  emitir({ pedido: null });
  p.prompt();
  await p.userChoice.catch(() => null);
}

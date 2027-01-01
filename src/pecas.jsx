/** Peças da tela usadas em mais de um lugar. */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowLeft, Check, CloudOff, EllipsisVertical, HardDriveDownload, Heart } from 'lucide-react';
import { ler } from './lib/db';
import { tempo } from './lib/organizar';
import { tocar, usePlayer } from './lib/player';

/* ---------- caminho (o botão voltar do celular funciona) ---------- */
const lerCaminho = () => location.hash.replace(/^#\/?/, '');
export const useCaminho = () => useSyncExternalStore((f) => { addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, lerCaminho).split('/').map(decodeURIComponent);
export const ir = (...partes) => { location.hash = `/${partes.map(encodeURIComponent).join('/')}`; };
export const link = (...partes) => `#/${partes.map(encodeURIComponent).join('/')}`;
export const voltar = () => (history.length > 1 ? history.back() : ir(''));

/* ---------- recados curtos ---------- */
let recado = null, some;
const ouvintes = new Set();
export function avisar(texto, acao, rotulo) {
  clearTimeout(some);
  recado = { texto, acao, rotulo };
  ouvintes.forEach((f) => f());
  some = setTimeout(() => { recado = null; ouvintes.forEach((f) => f()); }, acao ? 8000 : 4500);
}
export function Recado() {
  const r = useSyncExternalStore((f) => { ouvintes.add(f); return () => ouvintes.delete(f); }, () => recado);
  return (
    <div role="status">
      {r && <div className="recado"><span className="flex-1">{r.texto}</span>{r.acao && <button onClick={() => { recado = null; ouvintes.forEach((f) => f()); r.acao(); }}>{r.rotulo}</button>}</div>}
    </div>
  );
}

/* ---------- folha (dialog nativo: foco, Esc e leitor de tela já resolvidos) ---------- */
export function Folha({ titulo, aoFechar, children }) {
  const ref = useRef();
  useEffect(() => { const d = ref.current; d.showModal(); return () => d.close(); }, []);
  return (
    <dialog ref={ref} className="folha" aria-label={titulo} onCancel={(e) => { e.preventDefault(); aoFechar(); }} onClick={(e) => e.target === ref.current && aoFechar()}>
      <div onClick={(e) => e.stopPropagation()}>
        {titulo && <h2 className="mb-3 pr-2">{titulo}</h2>}
        {children}
      </div>
    </dialog>
  );
}
export function Confirmar({ titulo, texto, rotulo, perigo, aoConfirmar, aoFechar, children }) {
  const [fazendo, setFazendo] = useState(false);
  return (
    <Folha titulo={titulo} aoFechar={aoFechar}>
      <p className="sub mb-4">{texto}</p>
      {children}
      <div className="flex flex-wrap gap-2 mt-4">
        <button className={`bt ${perigo ? 'perigo' : ''}`} disabled={fazendo} onClick={async () => { setFazendo(true); try { await aoConfirmar(); } finally { aoFechar(); } }}>{rotulo}</button>
        <button className="bt leve" onClick={aoFechar}>Cancelar</button>
      </div>
    </Folha>
  );
}

/* ---------- capa ---------- */
const urls = new Map(); // chave da capa -> endereço; poucas dezenas de KB cada
export function useCapa(chave) {
  const [url, setUrl] = useState(urls.get(chave));
  useEffect(() => {
    let vivo = true;
    setUrl(urls.get(chave));
    if (chave && !urls.has(chave)) ler('capas', chave).then((b) => { if (!b) return; if (!urls.has(chave)) urls.set(chave, URL.createObjectURL(b)); if (vivo) setUrl(urls.get(chave)); }).catch(() => {});
    return () => { vivo = false; };
  }, [chave]);
  return url;
}
const TONS = [['#14342b', '#f58a93'], ['#f58a93', '#14342b'], ['#bfe3d0', '#14342b'], ['#2f6b57', '#ffd9dc'], ['#ffd9dc', '#b8283f'], ['#7fbf9f', '#ffffff']];
/** Sem capa no arquivo, uma fruta própria: cor e corte saem do nome do álbum ou do artista. */
export function Capa({ faixa, nome, className = '' }) {
  const url = useCapa(faixa?.capa), [falhou, setFalhou] = useState(null);
  if (faixa?.imagem && falhou !== faixa.imagem) return <img className={`capa ${className}`} src={faixa.imagem} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFalhou(faixa.imagem)} />;
  if (url) return <img className={`capa ${className}`} src={url} alt="" />;
  const base = nome || faixa?.album || faixa?.artista || faixa?.titulo || '?';
  let n = 7;
  for (const c of base) n = (n * 31 + c.charCodeAt(0)) >>> 0;
  const [c1, c2] = TONS[n % TONS.length];
  return <span aria-hidden className={`capa ${className}`} style={{ '--c1': c1, '--c2': c2, '--x': `${(n >> 4) % 60 - 15}%`, '--y': `${(n >> 9) % 60 - 15}%` }} />;
}

/* ---------- lista de faixas ---------- */
export const disponivel = (f) => (f.radio ? navigator.onLine : f.offline || f.locais?.length || (f.driveId && navigator.onLine));

export function LinhaFaixa({ faixa: f, atual, aoTocar, aoMenu, marcada, children }) {
  return (
    <li className={`faixa ${atual ? 'atual' : ''}`} aria-current={atual || undefined}>
      <button className={`corpo ${disponivel(f) ? '' : 'fora'}`} onClick={aoTocar} aria-pressed={marcada}>
        {marcada === undefined ? <Capa faixa={f} /> : <span className="capa" style={{ '--c1': marcada ? 'var(--casca)' : 'var(--folha)', '--c2': 'transparent' }}>{marcada && <Check color="var(--sobre-casca)" />}</span>}
        <span className="min-w-0 flex-1">
          <span className="nome uma-linha">{f.titulo}</span>
          <span className="sub uma-linha">
            {f.favorita && <Heart size={13} className="inline -mt-0.5 mr-1" fill="currentColor" aria-label="Favorita" />}
            {f.offline && <HardDriveDownload size={13} className="inline -mt-0.5 mr-1" aria-label="Guardada no app" />}
            {!disponivel(f) && <CloudOff size={13} className="inline -mt-0.5 mr-1" aria-label="Indisponível agora" />}
            {f.artista || (f.tipo === 'audio' ? new Date(f.adicionada).toLocaleDateString('pt-BR') : 'Artista desconhecido')}
          </span>
        </span>
        <span className="sub numero">{f.duracao ? tempo(f.duracao) : ''}</span>
      </button>
      {children}
      {aoMenu && <button className="so-icone" onClick={aoMenu} aria-label={`Opções de ${f.titulo}`}><EllipsisVertical size={20} /></button>}
    </li>
  );
}

/** Mostra aos poucos: milhares de linhas de uma vez travariam um celular simples. */
export function Lista({ faixas, aoMenu, selecao, aoMarcar }) {
  const { atual } = usePlayer();
  const [ate, setAte] = useState(80);
  const fim = useRef();
  const ids = useMemo(() => faixas.map((f) => f.id), [faixas]);
  useEffect(() => {
    if (!fim.current) return;
    const o = new IntersectionObserver(([e]) => e.isIntersecting && setAte((n) => n + 120), { rootMargin: '800px' });
    o.observe(fim.current);
    return () => o.disconnect();
  }, [ate, faixas.length]);
  return (
    <>
      <ul>
        {faixas.slice(0, ate).map((f, i) => (
          <LinhaFaixa key={f.id} faixa={f} atual={f.id === atual} marcada={selecao?.has(f.id)}
            aoTocar={() => (selecao ? aoMarcar(f.id) : tocar(ids, i))} aoMenu={selecao ? null : () => aoMenu(f)} />
        ))}
      </ul>
      {ate < faixas.length && <div ref={fim} className="h-10" />}
    </>
  );
}

export const Topo = ({ titulo, children }) => (
  <header className="flex items-center gap-2 mb-4 -ml-2">
    <button className="so-icone" onClick={voltar} aria-label="Voltar"><ArrowLeft /></button>
    <h1 className="flex-1 min-w-0">{titulo}</h1>
    {children}
  </header>
);
export const Vazio = ({ titulo, children }) => (
  <div className="py-10 max-w-md">
    <h2 className="mb-1">{titulo}</h2>
    <div className="sub">{children}</div>
  </div>
);
export const Chave = ({ titulo, texto, ...p }) => (
  <label className="linha-ajuste"><span><span className="block font-medium">{titulo}</span>{texto && <span className="sub block">{texto}</span>}</span><input type="checkbox" role="switch" className="chave" {...p} /></label>
);

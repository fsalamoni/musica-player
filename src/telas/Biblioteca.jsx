import { useEffect, useMemo, useState } from 'react';
import { ArrowDownUp, CheckCheck, FolderOpen, HardDriveDownload, ListPlus, Mic, Music, Play, Shuffle, Trash2, X } from 'lucide-react';
import { mudarAjustes, useAcervo } from '../lib/acervo';
import { escolherPasta, importarArquivos, podeLerPastas } from '../lib/importar';
import { lerConta, registrarErro, useConta } from '../lib/nuvem';
import { ORDENS, agrupar, buscar, filtrarOrdenar, plural } from '../lib/organizar';
import { tocar, usePlayer } from '../lib/player';
import { analisarAcervo } from '../lib/som';
import { ehIphone } from '../lib/pwa';
import { abrirFolha, guardar, mudarTipo } from '../acoes';
import { Capa, Folha, LinhaFaixa, Lista, Topo, Vazio, avisar, ir, link } from '../pecas';

/* ---------- trazer músicas ---------- */
export async function abrirPasta() {
  try {
    const r = await escolherPasta();
    if (!r) return;
    if (!r.total) return avisar('Não achei músicas nem áudios nessa pasta. Escolha outra.');
    avisar(`${plural(r.novas, 'faixa nova', 'faixas novas')} de ${plural(r.total, 'arquivo', 'arquivos')}.${r.falhas ? ` ${plural(r.falhas, 'não pôde ser lido', 'não puderam ser lidos')}.` : ''}`);
    ir('');
  } catch (e) { registrarErro('pasta', e); avisar('O celular não deixou abrir essa pasta. Escolha outra, ou selecione os arquivos.'); }
}
export function BotaoArquivos({ className = 'bt leve', children = 'Escolher arquivos' }) {
  return (
    <label className={className}>{children}
      <input type="file" multiple accept="audio/*,.mp3,.m4a,.flac,.ogg,.opus,.wav,.aac,.amr" className="sr-only" onChange={async (e) => {
        const arquivos = [...e.target.files];
        e.target.value = '';
        if (!arquivos.length) return;
        try {
          const r = await importarArquivos(arquivos);
          avisar(`${plural(r.novas, 'faixa nova', 'faixas novas')} dentro do app.${r.falhas ? ` ${plural(r.falhas, 'arquivo não é', 'arquivos não são')} de áudio.` : ''}`);
          ir('');
        } catch { avisar('Acabou o espaço do aparelho para o app.'); }
      }} />
    </label>
  );
}

export function Comeco() {
  const pasta = podeLerPastas();
  return (
    <div className="py-6 max-w-md">
      <h1 className="mb-3">Traga suas músicas</h1>
      <p className="sub mb-6">{pasta
        ? 'Escolha a pasta onde elas ficam. O app lê tudo o que há dentro, separa músicas de áudios e avisa quando houver novidades. Nada é copiado para fora do aparelho.'
        : 'Selecione os arquivos de áudio. Este navegador não deixa ler uma pasta inteira, então o app guarda uma cópia de cada um para tocar sem internet.'}</p>
      <div className="grid gap-2">
        {pasta && <button className="bt" onClick={abrirPasta}><FolderOpen size={20} />Escolher pasta</button>}
        <BotaoArquivos className={pasta ? 'bt leve' : 'bt'} />
        {lerConta().fase === 'dentro' && lerConta().config.recursos.drive && <a className="bt leve" href={link('ajustes', 'drive')}>Trazer do Google Drive</a>}
      </div>
      {pasta && <p className="sub mt-6">O Android não abre a pasta Download inteira. Se as músicas estiverem lá, use “Escolher arquivos” ou passe-as para a pasta Music.</p>}
      {ehIphone && <p className="sub mt-6">No iPhone, a música pode parar com a tela bloqueada. O app funciona melhor no Android.</p>}
    </div>
  );
}

/* ---------- IA ---------- */
let andamento = null;
const ouvintes = new Set();
export async function ligarIa() {
  await mudarAjustes({ ia: true });
  const ouvir = (a) => { andamento = a; ouvintes.forEach((f) => f(a)); };
  ouvir({ feito: 0, total: 0 });
  try { await analisarAcervo(ouvir); } catch (e) {
    registrarErro('ia', e);
    ouvir(null);
    avisar('A análise precisa de internet na primeira vez. Tente de novo quando houver conexão.');
  }
}
export function useIa() {
  const [a, setA] = useState(andamento);
  useEffect(() => { ouvintes.add(setA); return () => ouvintes.delete(setA); }, []);
  return a;
}
export function CartaoIa({ faixas }) {
  const { ajustes } = useAcervo(), { config } = useConta(), a = useIa();
  const falta = faixas.filter((f) => !f.ia && (f.offline || f.locais?.length)).length;
  if (!config.recursos.ia || (!falta && !a)) return null;
  if (a) return (
    <div className="faixa-aviso"><div>
      <p className="font-semibold mb-2">{a.total ? `Ouvindo os arquivos: ${a.feito} de ${a.total}` : 'Preparando a análise'}</p>
      <div className="barra-anda"><i style={{ width: `${a.total ? (a.feito / a.total) * 100 : 4}%` }} /></div>
      <p className="sub mt-2">Deixe o app aberto. Pode continuar usando.</p></div></div>
  );
  return (
    <div className="faixa-aviso">
      <div><p className="font-semibold">O app pode ouvir e separar por você</p>
        <p className="sub">A análise roda no aparelho e nenhum som sai dele. {!ajustes.ia && 'Na primeira vez baixa cerca de 11 MB.'}</p></div>
      <button className="bt" onClick={ligarIa}>Analisar {plural(falta, 'faixa', 'faixas')}</button>
    </div>
  );
}

/* ---------- a biblioteca ---------- */
const VISTAS = [['', 'Faixas'], ['artista', 'Artistas'], ['album', 'Álbuns'], ['genero', 'Gêneros'], ['pasta', 'Pastas']];
let guardada = { tipo: 'musica', vista: '', ordem: 'titulo', inverter: false, favoritas: false, offline: false, drive: false };

export default function Biblioteca() {
  const { faixas } = useAcervo();
  const [v, setV] = useState(guardada);
  const [filtro, setFiltro] = useState(false);
  const mudar = (p) => { guardada = { ...guardada, ...p }; setV(guardada); };
  const conta = useMemo(() => faixas.reduce((c, f) => { c[f.tipo]++; return c; }, { musica: 0, audio: 0, duvida: 0 }), [faixas]);
  const tipo = v.tipo === 'duvida' && !conta.duvida ? 'musica' : v.tipo;
  const lista = useMemo(() => filtrarOrdenar(faixas, { ...v, tipo }), [faixas, v, tipo]);
  const filtros = [v.favoritas && 'favoritas', v.offline && 'sem internet', v.drive && 'no Drive'].filter(Boolean);

  if (!faixas.length) return <Comeco />;
  return (
    <>
      <div className="abas-titulo mb-2" role="tablist" aria-label="Tipo">
        {[['musica', 'Músicas'], ['audio', 'Áudios'], ['duvida', 'A classificar']].filter(([t]) => t !== 'duvida' || conta.duvida).map(([t, nome]) => (
          <button key={t} role="tab" aria-selected={tipo === t} onClick={() => mudar({ tipo: t })}>{nome} <sup className="numero">{conta[t].toLocaleString('pt-BR')}</sup></button>
        ))}
      </div>
      {tipo === 'duvida' ? <Duvidas faixas={lista} /> : (
        <>
          <div className="chips mb-3" role="group" aria-label="Ver por">
            {VISTAS.filter(([c]) => tipo === 'musica' || !c || c === 'pasta').map(([c, nome]) => <button key={c} className="chip" aria-pressed={v.vista === c} onClick={() => mudar({ vista: c })}>{nome}</button>)}
          </div>
          {v.vista && (tipo === 'musica' || v.vista === 'pasta') ? <Grupos faixas={lista} campo={v.vista} tipo={tipo} /> : (
            <ListaCompleta faixas={lista} vazio={filtros.length
              ? <Vazio titulo="Nada com estes filtros"><button className="bt leve mt-3" onClick={() => mudar({ favoritas: false, offline: false, drive: false })}>Limpar filtros</button></Vazio>
              : <Vazio titulo={tipo === 'musica' ? 'Nenhuma música ainda' : 'Nenhum áudio ainda'}>{tipo === 'audio' ? 'Gravações, mensagens de voz e podcasts aparecem aqui.' : 'Se algo foi parar em Áudios por engano, abra as opções da faixa e toque em “Isto é música”.'}</Vazio>}>
              <button className="chip ml-auto flex items-center gap-1.5" onClick={() => setFiltro(true)}><ArrowDownUp size={16} />{ORDENS[v.ordem]}{filtros.length > 0 && `, só ${filtros.join(', ')}`}</button>
            </ListaCompleta>
          )}
        </>
      )}
      {filtro && (
        <Folha titulo="Ordenar e filtrar" aoFechar={() => setFiltro(false)}>
          <fieldset><legend className="rotulo">Ordenar por</legend>
            <div className="flex flex-wrap gap-1">{Object.entries(ORDENS).map(([k, nome]) => <button key={k} className="chip" aria-pressed={v.ordem === k} onClick={() => mudar({ ordem: k })}>{nome}</button>)}</div></fieldset>
          <label className="linha-ajuste"><span>Ordem inversa</span><input type="checkbox" role="switch" className="chave" checked={v.inverter} onChange={(e) => mudar({ inverter: e.target.checked })} /></label>
          <p className="rotulo">Mostrar só</p>
          {[['favoritas', 'Favoritas'], ['offline', 'Guardadas para ouvir sem internet'], ['drive', 'Que estão no Google Drive']].map(([k, nome]) => (
            <label key={k} className="linha-ajuste"><span>{nome}</span><input type="checkbox" role="switch" className="chave" checked={v[k]} onChange={(e) => mudar({ [k]: e.target.checked })} /></label>
          ))}
          <button className="bt largo mt-4" onClick={() => setFiltro(false)}>Ver {plural(lista.length, 'faixa', 'faixas')}</button>
        </Folha>
      )}
    </>
  );
}

/** Lista com tocar, misturar e seleção de várias. */
export function ListaCompleta({ faixas, vazio, lista, children }) {
  const [sel, setSel] = useState(null);
  if (!faixas.length) return <>{children && <div className="flex mb-2">{children}</div>}{vazio}</>;
  const ids = faixas.map((f) => f.id), marcadas = sel ? ids.filter((i) => sel.has(i)) : [];
  const fim = () => setSel(null);
  const marcar = (id) => setSel((s) => { s = new Set(s); s.has(id) ? s.delete(id) : s.add(id); return s; });
  const acao = (Icone, nome, fazer) => <button className="so-icone" disabled={!marcadas.length} style={{ opacity: marcadas.length ? 1 : 0.4 }} onClick={fazer} aria-label={nome} title={nome}><Icone size={21} /></button>;
  return (
    <>
      {sel ? (
        <div className="sticky top-0 z-10 flex items-center flex-wrap py-1 mb-2 -mx-2" style={{ background: 'var(--fundo)' }}>
          <button className="so-icone" onClick={fim} aria-label="Sair da seleção"><X /></button>
          <span className="font-semibold flex-1 px-1" role="status" aria-label={plural(marcadas.length, 'escolhida', 'escolhidas')}>{marcadas.length}</span>
          {acao(ListPlus, 'Adicionar a uma playlist', () => abrirFolha({ tipo: 'lista', ids: marcadas, aoFim: fim }))}
          {acao(HardDriveDownload, 'Guardar para ouvir sem internet', () => { guardar(marcadas); fim(); })}
          {acao(Music, 'São músicas', () => { mudarTipo(marcadas, 'musica'); fim(); })}
          {acao(Mic, 'São áudios', () => { mudarTipo(marcadas, 'audio'); fim(); })}
          {acao(Trash2, 'Remover do app', () => abrirFolha({ tipo: 'remover', ids: marcadas, aoFim: fim }))}
          <button className="so-icone" onClick={() => setSel(new Set(marcadas.length === ids.length ? [] : ids))} aria-label="Escolher todas" title="Escolher todas"><CheckCheck size={21} /></button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2 mb-3">
          <button className="bt" onClick={() => tocar(ids)}><Play size={18} fill="currentColor" />Tocar</button>
          <button className="bt leve" onClick={() => tocar(ids, 0, { misturar: true })}><Shuffle size={18} />Misturar</button>
          <button className="so-icone" onClick={() => setSel(new Set())} aria-label="Escolher várias" title="Escolher várias"><CheckCheck size={21} /></button>
          {children}
        </div>
      )}
      <Lista faixas={faixas} selecao={sel} aoMarcar={marcar} aoMenu={(faixa) => abrirFolha({ tipo: 'menu', faixa, lista })} />
    </>
  );
}

function Grupos({ faixas, campo, tipo }) {
  const grupos = useMemo(() => agrupar(faixas, campo), [faixas, campo]);
  return (
    <ul className="grade">
      {grupos.map((g) => (
        <li key={g.chave}><a href={link('grupo', tipo, campo, g.chave || '-')}>
          <Capa faixa={g.faixas.find((f) => f.capa)} nome={g.nome} />
          <span className="uma-linha font-semibold">{campo === 'pasta' ? g.nome.split('/').at(-1) : g.nome}</span>
          <span className="sub uma-linha">{g.sub || plural(g.faixas.length, 'faixa', 'faixas')}</span>
        </a></li>
      ))}
    </ul>
  );
}
export function Grupo({ tipo, campo, chave }) {
  const { faixas } = useAcervo();
  const g = useMemo(() => agrupar(filtrarOrdenar(faixas, { tipo }), campo).find((x) => x.chave === (chave === '-' ? '' : chave)), [faixas, tipo, campo, chave]);
  if (!g) return <><Topo titulo="Nada aqui" /><Vazio titulo="Estas faixas mudaram de lugar">Volte para a biblioteca para encontrá-las.</Vazio></>;
  return <><Topo titulo={g.nome} />{g.sub && <p className="sub -mt-2 mb-4">{g.sub}</p>}<ListaCompleta faixas={g.faixas} /></>;
}

function Duvidas({ faixas }) {
  const { atual } = usePlayer();
  const ids = faixas.map((f) => f.id);
  return (
    <>
      <p className="sub mb-4 max-w-prose">Faltaram pistas para saber se estas faixas são música ou áudio. Toque para ouvir e escolha. Sua escolha sempre vale mais que a do app.</p>
      <CartaoIa faixas={faixas} />
      <ul>{faixas.slice(0, 200).map((f, i) => (
        <LinhaFaixa key={f.id} faixa={f} atual={f.id === atual} aoTocar={() => tocar(ids, i)}>
          <button className="so-icone" onClick={() => mudarTipo([f.id], 'musica')} aria-label={`${f.titulo} é música`} title="É música"><Music size={20} /></button>
          <button className="so-icone" onClick={() => mudarTipo([f.id], 'audio')} aria-label={`${f.titulo} é áudio`} title="É áudio"><Mic size={20} /></button>
        </LinhaFaixa>
      ))}</ul>
    </>
  );
}

export function Buscar() {
  const { faixas, listas } = useAcervo();
  const [q, setQ] = useState(sessionStorage.getItem('busca') || '');
  useEffect(() => { sessionStorage.setItem('busca', q); }, [q]);
  const achadas = useMemo(() => (q.trim() ? filtrarOrdenar(buscar(faixas, q)) : []), [faixas, q]);
  const nomes = q.trim() ? listas.filter((l) => l.nome.toLowerCase().includes(q.trim().toLowerCase())) : [];
  return (
    <>
      <h1 className="mb-3">Buscar</h1>
      <input type="search" className="campo mb-4" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nome, artista, álbum ou estilo" aria-label="Buscar no acervo" enterKeyHint="search" />
      {nomes.map((l) => <a key={l.id} className="linha-ajuste" href={link('playlist', l.id)}><span className="font-medium">{l.nome}</span><span className="sub">Playlist</span></a>)}
      {q.trim() ? <ListaCompleta faixas={achadas} vazio={!nomes.length && <Vazio titulo={`Nada com “${q}”`}>Confira a grafia ou busque só uma parte do nome.</Vazio>} /> : <p className="sub">A busca não liga para acentos nem para a ordem das palavras.</p>}
    </>
  );
}

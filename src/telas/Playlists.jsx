import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, HardDriveDownload, Pencil, Plus, SquarePen, Trash2, X } from 'lucide-react';
import { apagarLista, mudarLista, useAcervo } from '../lib/acervo';
import { automaticas, plural } from '../lib/organizar';
import { abrirFolha, guardar } from '../acoes';
import { Capa, LinhaFaixa, Topo, Vazio, avisar, ir, link } from '../pecas';
import { ListaCompleta } from './Biblioteca';

const Cartao = ({ href, nome, faixas }) => (
  <li><a href={href}><Capa faixa={faixas.find((f) => f.capa)} nome={nome} /><span className="uma-linha font-semibold">{nome}</span><span className="sub">{plural(faixas.length, 'faixa', 'faixas')}</span></a></li>
);
const faixasDe = (l, faixas) => { const m = new Map(faixas.map((f) => [f.id, f])); return l.ids.map((i) => m.get(i)).filter(Boolean); };

export default function Playlists() {
  const { listas, faixas } = useAcervo();
  const autos = useMemo(() => automaticas(faixas), [faixas]);
  return (
    <>
      <div className="flex items-center justify-between mb-5"><h1>Playlists</h1><button className="bt" onClick={() => abrirFolha({ tipo: 'nova' })}><Plus size={20} />Nova</button></div>
      {listas.length ? <ul className="grade">{listas.map((l) => <Cartao key={l.id} href={link('playlist', l.id)} nome={l.nome} faixas={faixasDe(l, faixas)} />)}</ul>
        : <Vazio titulo="Monte a primeira">Crie uma playlist aqui, ou abra as opções de qualquer música e toque em “Adicionar a uma playlist”.</Vazio>}
      {autos.length > 0 && <><h2 className="mt-9 mb-4">Montadas pelo app</h2><ul className="grade">{autos.map((l) => <Cartao key={l.id} href={link('auto', l.id)} nome={l.nome} faixas={l.faixas} />)}</ul></>}
    </>
  );
}

export function Automatica({ id }) {
  const { faixas } = useAcervo();
  const l = automaticas(faixas).find((x) => x.id === id);
  return <><Topo titulo={l?.nome || 'Playlist'} /><ListaCompleta faixas={l?.faixas || []} vazio={<Vazio titulo="Nada por aqui agora">Esta lista se enche conforme você ouve.</Vazio>} /></>;
}

export function Playlist({ id }) {
  const { listas, faixas } = useAcervo();
  const [editando, setEditando] = useState(false);
  const l = listas.find((x) => x.id === id);
  if (!l) return <><Topo titulo="Playlist" /><Vazio titulo="Esta playlist não existe mais">Volte para ver as outras.</Vazio></>;
  const minhas = faixasDe(l, faixas);
  const mover = (i, d) => { const ids = minhas.map((f) => f.id); [ids[i], ids[i + d]] = [ids[i + d], ids[i]]; mudarLista(id, { ids }); };
  const apagar = () => { const { ids } = l; apagarLista(id); ir('playlists'); avisar(`Playlist ${l.nome} apagada. As músicas continuam no acervo.`, () => mudarLista(id, { removida: false, ids }), 'Desfazer'); };
  return (
    <>
      <Topo titulo={l.nome}>
        <button className="so-icone" onClick={() => abrirFolha({ tipo: 'nova', lista: l })} aria-label="Renomear" title="Renomear"><Pencil size={20} /></button>
        <button className="so-icone" onClick={apagar} aria-label="Apagar playlist" title="Apagar playlist"><Trash2 size={20} /></button>
      </Topo>
      {editando ? (
        <>
          <button className="bt mb-3" onClick={() => setEditando(false)}>Concluir</button>
          <ol>{minhas.map((f, i) => (
            <LinhaFaixa key={f.id} faixa={f} aoTocar={() => {}}>
              <button className="so-icone" disabled={!i} style={{ opacity: i ? 1 : 0.3 }} onClick={() => mover(i, -1)} aria-label={`Subir ${f.titulo}`}><ArrowUp size={20} /></button>
              <button className="so-icone" disabled={i === minhas.length - 1} style={{ opacity: i < minhas.length - 1 ? 1 : 0.3 }} onClick={() => mover(i, 1)} aria-label={`Descer ${f.titulo}`}><ArrowDown size={20} /></button>
              <button className="so-icone" onClick={() => mudarLista(id, { ids: minhas.map((x) => x.id).filter((x) => x !== f.id) })} aria-label={`Tirar ${f.titulo}`}><X size={20} /></button>
            </LinhaFaixa>
          ))}</ol>
        </>
      ) : (
        <ListaCompleta faixas={minhas} lista={l} vazio={<Vazio titulo="Playlist vazia">Na biblioteca, toque em “Escolher várias” e adicione as músicas de uma vez. <a className="bt leve mt-4 flex! w-fit" href={link('')}>Abrir biblioteca</a></Vazio>}>
          <button className="so-icone" onClick={() => setEditando(true)} aria-label="Mudar a ordem" title="Mudar a ordem"><SquarePen size={20} /></button>
          {minhas.some((f) => !f.offline) && <button className="so-icone" onClick={() => guardar(l.ids)} aria-label="Guardar para ouvir sem internet" title="Guardar para ouvir sem internet"><HardDriveDownload size={20} /></button>}
        </ListaCompleta>
      )}
    </>
  );
}

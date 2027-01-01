import { useEffect, useRef, useState } from 'react';
import { Heart } from 'lucide-react';
import { alternarRadio, porRadios, radioSalva, useAcervo } from '../lib/acervo';
import { POR_VEZ, buscarRadios } from '../lib/radios';
import { tocar, usePlayer } from '../lib/player';
import { LinhaFaixa, Vazio } from '../pecas';

const ESTILOS = [['', 'Todos'], ['sertanejo', 'Sertanejo'], ['mpb', 'MPB'], ['samba', 'Samba'], ['pagode', 'Pagode'], ['forro,forró', 'Forró'], ['gospel', 'Gospel'], ['rock', 'Rock'], ['pop', 'Pop'], ['80s', 'Anos 80'], ['jazz', 'Jazz'], ['classical', 'Clássica'], ['electronic,eletronica,eletrônica', 'Eletrônica'], ['news,noticias,notícias,jornalismo', 'Notícias']];
const nomeDoPais = new Intl.DisplayNames('pt-BR', { type: 'region' });
const PAISES = ['AR', 'AU', 'CA', 'CL', 'CO', 'CU', 'DE', 'ES', 'FR', 'GB', 'IE', 'IT', 'JM', 'JP', 'MX', 'PT', 'US', 'UY'].map((c) => [c, nomeDoPais.of(c)]).sort((a, b) => a[1].localeCompare(b[1], 'pt-BR'));
let guardado = { nome: '', estilo: '', pais: 'BR' };

function Radios({ radios }) {
  const { atual } = usePlayer(), ids = radios.map((r) => r.id);
  return (
    <ul>{radios.map((r, i) => {
      const salva = radioSalva(r.id);
      return (
        <LinhaFaixa key={r.id} faixa={r} atual={r.id === atual} aoTocar={() => { porRadios(radios); tocar(ids, i); }}>
          <button className="so-icone" onClick={() => alternarRadio(r)} aria-pressed={salva} aria-label={`Favorita: ${r.titulo}`}><Heart size={20} fill={salva ? 'currentColor' : 'none'} /></button>
        </LinhaFaixa>
      );
    })}</ul>
  );
}

export default function Descobrir() {
  const { ajustes } = useAcervo();
  const [v, setV] = useState(guardado);
  const [r, setR] = useState({ radios: [], fase: 'buscando' }); // fase: buscando | pronto | erro
  const vez = useRef(0);
  const mudar = (p) => { guardado = { ...guardado, ...p }; setV(guardado); };
  const buscar = async (pular = 0) => {
    const minha = ++vez.current;
    setR((x) => ({ ...x, radios: pular ? x.radios : [], fase: 'buscando' }));
    try {
      const n = await buscarRadios({ ...v, nome: v.nome.trim(), pular });
      if (minha !== vez.current) return;
      // O catálogo muda enquanto a pessoa navega: a mesma rádio pode vir em duas páginas.
      setR((x) => ({ radios: [...new Map([...(pular ? x.radios : []), ...n.radios].map((f) => [f.id, f])).values()], tem: n.tem, pular, fase: 'pronto' }));
    } catch { if (minha === vez.current) setR((x) => ({ ...x, pular, fase: 'erro' })); }
  };
  useEffect(() => {
    const t = setTimeout(buscar, v.nome.trim() ? 500 : 0); // espera a pessoa terminar de digitar
    return () => { clearTimeout(t); vez.current++; };
  }, [v]);
  const procurando = v.nome.trim() || v.estilo;
  return (
    <>
      <h1 className="mb-1">Descobrir</h1>
      <p className="sub mb-4">Rádios ao vivo, de graça. Elas usam a internet do aparelho enquanto tocam.</p>
      <div className="flex flex-wrap gap-2 mb-3">
        <input type="search" className="campo flex-1 basis-44" value={v.nome} onChange={(e) => mudar({ nome: e.target.value })} placeholder="Nome da rádio" aria-label="Buscar rádio pelo nome" enterKeyHint="search" maxLength={80} />
        <select className="campo flex-1 basis-32" value={v.pais} onChange={(e) => mudar({ pais: e.target.value })} aria-label="País">
          <option value="BR">Brasil</option><option value="">Mundo todo</option>
          {PAISES.map(([c, nome]) => <option key={c} value={c}>{nome}</option>)}
        </select>
      </div>
      <div className="chips mb-4" role="group" aria-label="Estilo">{ESTILOS.map(([k, nome]) => <button key={k} className="chip" aria-pressed={v.estilo === k} onClick={() => mudar({ estilo: k })}>{nome}</button>)}</div>

      {!procurando && ajustes.radios.length > 0 && <section className="mb-6" aria-label="Minhas rádios"><h2 className="mb-2">Minhas rádios</h2><Radios radios={ajustes.radios} /></section>}
      <section aria-label="Rádios encontradas">
        <h2 className="mb-2">{procurando ? 'Rádios encontradas' : 'Mais ouvidas'}</h2>
        <Radios radios={r.radios} />
        {r.fase === 'buscando' && <p className="sub py-3" role="status">Procurando rádios</p>}
        {r.fase === 'erro' && <Vazio titulo={navigator.onLine ? 'O catálogo de rádios não respondeu' : 'Sem internet'}>{navigator.onLine ? 'Costuma voltar em instantes.' : 'As rádios precisam de internet. Suas músicas guardadas continuam tocando.'}<br /><button className="bt mt-3" onClick={() => buscar(r.pular)}>Tentar de novo</button></Vazio>}
        {r.fase === 'pronto' && !r.radios.length && !r.tem && <Vazio titulo="Nenhuma rádio encontrada">Confira o nome ou tente outro estilo.</Vazio>}
        {r.fase === 'pronto' && !r.tem && r.radios.length < 15 && v.pais && <button className="bt leve largo mt-3" onClick={() => mudar({ pais: '' })}>Procurar no mundo todo</button>}
        {r.fase === 'pronto' && r.tem && <button className="bt leve largo mt-3" onClick={() => buscar(r.pular + POR_VEZ)}>Mostrar mais</button>}
      </section>
    </>
  );
}

import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, EllipsisVertical, Gauge, Heart, ListMusic, Moon, Pause, Play, Repeat, Repeat1, RotateCcw, RotateCw, Shuffle, SkipBack, SkipForward, Square, Volume2, X } from 'lucide-react';
import { alternarRadio, faixa as acharFaixa, liberarPastas, mudarFaixas, radioSalva, useAcervo } from '../lib/acervo';
import { plural, tempo } from '../lib/organizar';
import { alternar, anterior, audio, dormirEm, irAoTempo, irPara, marcarTrecho, mudarAleatorio, mudarFila, mudarRepetir, mudarVelocidade, mudarVolume, parar, proxima, useInstante, usePlayer } from '../lib/player';
import { useOnda } from '../lib/som';
import { abrirFolha, guardar } from '../acoes';
import { Capa, Folha, LinhaFaixa, avisar, link, voltar } from '../pecas';

/** O que fazer com cada problema: sempre um texto e, quando dá, um botão que resolve. */
export function AvisoDoPlayer({ className = 'erro-tocando' }) {
  const { erro } = usePlayer();
  if (!erro) return null;
  const resolver = { buscar: ['Trazer para cá', async () => { if (await guardar([erro.id])) alternar(); }], liberar: ['Liberar a pasta', async () => { if (await liberarPastas()) alternar(); else avisar('O acesso não foi liberado. Toque em permitir na janela do celular.'); }], drive: ['Entrar no Drive', async () => { try { await (await import('../lib/drive')).abrirDrive(); alternar(); } catch { avisar('Não foi possível entrar no Drive.'); } }] }[erro.acao];
  return <div className={className} role="alert"><span className="flex-1">{erro.texto}</span>{resolver && <button className="bt" onClick={resolver[1]}>{resolver[0]}</button>}</div>;
}

function Repetir({ size = 22 }) {
  const { repetir } = usePlayer();
  const nome = { nao: 'Repetir: desligado', todas: 'Repetir a fila', uma: 'Repetir esta faixa' }[repetir];
  return <button className={`so-icone ${repetir !== 'nao' ? 'aceso' : ''}`} onClick={mudarRepetir} aria-label={nome} title={nome}>{repetir === 'uma' ? <Repeat1 size={size} /> : <Repeat size={size} />}</button>;
}
function Posicao(props) {
  const { t, d } = useInstante();
  return <input type="range" min="0" max={Math.floor(d) || 1} value={Math.floor(t)} onChange={(e) => irAoTempo(+e.target.value)} aria-label="Posição na faixa" aria-valuetext={`${tempo(t)} de ${tempo(d)}`} {...props} />;
}

export function Mini() {
  const p = usePlayer(), { t, d } = useInstante();
  useAcervo();
  const f = acharFaixa(p.atual);
  if (!f) return null;
  return (
    <section className="mini" aria-label="Player">
      <a className="abrir" href={link('tocando')} aria-label={`Abrir player: ${f.titulo}`}>
        <Capa faixa={f} />
        <span className="min-w-0"><span className="uma-linha font-semibold">{f.titulo}</span><span className="uma-linha text-sm">{p.erro ? p.erro.texto : p.carregando && f.radio ? 'Ligando a rádio' : f.artista || 'Áudio'}</span></span>
      </a>
      {!f.radio && <Repetir />}
      <button className="so-icone" onClick={parar} aria-label="Parar e fechar" title="Parar e fechar"><Square fill="currentColor" size={18} /></button>
      <div className="comandos">
        <button className="so-icone" onClick={anterior} aria-label="Anterior"><SkipBack fill="currentColor" size={22} /></button>
        <button className="so-icone" onClick={alternar} aria-label={p.tocando ? 'Pausar' : 'Tocar'}>{p.tocando ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}</button>
        <button className="so-icone" onClick={() => proxima()} aria-label="Próxima"><SkipForward fill="currentColor" size={22} /></button>
        {f.radio ? <span className="flex-1 text-sm px-2">Ao vivo</span> : <><span className="numero text-xs">{tempo(t)}</span><Posicao /><span className="numero text-xs mr-2">{tempo(d)}</span></>}
      </div>
      <label className="volume"><Volume2 size={20} aria-hidden /><input type="range" min="0" max="1" step="0.05" defaultValue={audio.volume} onChange={(e) => mudarVolume(+e.target.value)} aria-label="Volume" /></label>
    </section>
  );
}

function Onda({ id, pulos }) {
  const { trecho } = usePlayer(), { t, d } = useInstante(), onda = useOnda(id);
  const barras = onda || new Uint8Array(72).fill(8);
  const ate = d ? (t / d) * barras.length : 0;
  return (
    <div>
      <div className="onda">
        {trecho && d > 0 && <i className="trecho" style={{ left: `${(trecho.a / d) * 100}%`, width: `${((trecho.b ?? Math.max(t, trecho.a)) - trecho.a) / d * 100}%` }} />}
        <svg viewBox={`0 0 ${barras.length * 4} 100`} preserveAspectRatio="none" aria-hidden>
          {Array.from(barras, (h, i) => { const a = Math.max(5, h * 0.96); return <rect key={i} x={i * 4 + 0.6} width="2.8" rx="1.4" y={50 - a / 2} height={a} fill="#14342b" opacity={i < ate ? 1 : 0.3} />; })}
        </svg>
        <Posicao />
      </div>
      <div className="flex items-center justify-between numero text-sm mt-1"><span>{tempo(t)}</span>
        <span className="flex gap-4">
          <button className="chip flex items-center gap-1.5" onClick={() => irAoTempo(audio.currentTime - pulos[0])} aria-label={`Voltar ${pulos[0]} segundos`}><RotateCcw size={18} />{pulos[0]} s</button>
          <button className="chip flex items-center gap-1.5" onClick={() => irAoTempo(audio.currentTime + pulos[1])} aria-label={`Avançar ${pulos[1]} segundos`}>{pulos[1]} s<RotateCw size={18} /></button>
        </span><span>{tempo(d)}</span></div>
    </div>
  );
}

export default function Tocando() {
  const p = usePlayer();
  useAcervo();
  const [folha, setFolha] = useState(null);
  const ref = useRef();
  const f = acharFaixa(p.atual);
  useEffect(() => { ref.current?.focus(); if (!f) voltar(); }, [!f]);
  if (!f) return null;
  const favorita = f.radio ? radioSalva(f.id) : !!f.favorita;
  const longo = f.tipo === 'audio' || f.duracao > 1200;
  return (
    <section className="tocando" aria-label="Tocando agora" ref={ref} tabIndex={-1}>
      <div className="miolo">
        <div className="flex justify-between -mx-2">
          <button className="so-icone" onClick={voltar} aria-label="Fechar player"><ChevronDown size={28} /></button>
          <span className="flex"><button className="so-icone" onClick={parar} aria-label="Parar e fechar" title="Parar e fechar"><Square fill="currentColor" size={18} /></button>
            {!f.radio && <button className="so-icone" onClick={() => abrirFolha({ tipo: 'menu', faixa: f })} aria-label="Opções da faixa"><EllipsisVertical /></button>}</span>
        </div>
        <div className="flex-1 grid py-4"><Capa faixa={f} /></div>
        <div className="flex items-start gap-2 mb-4">
          <div className="flex-1 min-w-0"><h1 className="line-clamp-2">{f.titulo}</h1><p className="sub text-lg! uma-linha">{f.artista || (longo ? 'Áudio' : 'Artista desconhecido')}</p></div>
          <button className="so-icone" onClick={() => (f.radio ? alternarRadio(f) : mudarFaixas(f.id, { favorita: !f.favorita }))} aria-pressed={favorita} aria-label="Favorita"><Heart fill={favorita ? 'currentColor' : 'none'} /></button>
        </div>
        {f.radio ? <p className="font-semibold text-center" role="status">{p.carregando ? 'Ligando a rádio' : p.tocando ? 'Ao vivo' : 'Parada'}</p> : <Onda id={f.id} pulos={longo ? [15, 30] : [10, 10]} />}
        <div className={`flex items-center my-4 ${f.radio ? 'justify-center gap-8' : 'justify-between'}`}>
          {!f.radio && <button className={`so-icone ${p.aleatorio ? 'aceso' : ''}`} onClick={mudarAleatorio} aria-pressed={p.aleatorio} aria-label="Misturar"><Shuffle size={22} /></button>}
          <button className="so-icone" onClick={anterior} aria-label="Anterior"><SkipBack fill="currentColor" size={28} /></button>
          <button className="so-icone grande" onClick={alternar} aria-label={p.tocando ? 'Pausar' : 'Tocar'} aria-busy={p.carregando}>{p.tocando ? <Pause fill="currentColor" size={32} /> : <Play fill="currentColor" size={32} />}</button>
          <button className="so-icone" onClick={() => proxima()} aria-label="Próxima"><SkipForward fill="currentColor" size={28} /></button>
          {!f.radio && <Repetir />}
        </div>
        <AvisoDoPlayer />
        <div className="flex justify-center flex-wrap gap-2 mt-2">
          {!f.radio && <><button className="chip flex items-center gap-1.5" onClick={() => setFolha('fila')}><ListMusic size={18} />Fila</button>
          <button className="chip flex items-center gap-1.5" aria-pressed={!!p.trecho} aria-label={!p.trecho ? 'Repetir trecho' : p.trecho.b === null ? 'Marcar o fim do trecho' : 'Desligar a repetição do trecho'}
            onClick={() => { if (!p.trecho) avisar('Começo marcado. Toque de novo onde o trecho termina.'); marcarTrecho(); }}><Repeat size={18} />{!p.trecho ? 'Trecho' : `${tempo(p.trecho.a)} a ${p.trecho.b === null ? '…' : tempo(p.trecho.b)}`}</button></>}
          <button className="chip flex items-center gap-1.5" onClick={() => setFolha('dormir')}><Moon size={18} />{p.dormir === 'faixa' ? 'Até o fim da faixa' : p.dormir ? `Até ${new Date(p.dormir).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : 'Dormir'}</button>
          {longo && <button className="chip flex items-center gap-1.5" onClick={() => setFolha('velocidade')}><Gauge size={18} />{String(p.velocidade).replace('.', ',')}x</button>}
        </div>
      </div>
      {folha === 'fila' && <Fila aoFechar={() => setFolha(null)} />}
      {folha === 'dormir' && <Folha titulo="Parar de tocar em" aoFechar={() => setFolha(null)}>
        {[[15, '15 minutos'], [30, '30 minutos'], [45, '45 minutos'], [60, '1 hora'], ...(f.radio ? [] : [['faixa', 'Quando esta faixa acabar']]), ...(p.dormir ? [[null, 'Desligar o timer']] : [])].map(([v, nome]) => <button key={nome} className="opcao" onClick={() => { dormirEm(v); setFolha(null); }}>{nome}</button>)}
      </Folha>}
      {folha === 'velocidade' && <Folha titulo="Velocidade" aoFechar={() => setFolha(null)}><div className="flex flex-wrap gap-2">
        {[0.75, 1, 1.25, 1.5, 1.75, 2, 2.5].map((v) => <button key={v} className="chip" aria-pressed={p.velocidade === v} onClick={() => { mudarVelocidade(v); setFolha(null); }}>{String(v).replace('.', ',')}x</button>)}
      </div></Folha>}
    </section>
  );
}

function Fila({ aoFechar }) {
  const { fila, pos } = usePlayer();
  const depois = fila.slice(pos + 1);
  const mover = (i, d) => { const l = [...fila]; [l[i], l[i + d]] = [l[i + d], l[i]]; mudarFila(l); };
  return (
    <Folha titulo={depois.length ? `Depois desta, ${plural(depois.length, 'faixa', 'faixas')}` : 'Esta é a última da fila'} aoFechar={aoFechar}>
      <ol>{depois.slice(0, 60).map((id, n) => {
        const f = acharFaixa(id), i = pos + 1 + n;
        return f && <LinhaFaixa key={id} faixa={f} aoTocar={() => irPara(i)}>
          {n > 0 && <button className="so-icone" onClick={() => mover(i, -1)} aria-label={`Subir ${f.titulo}`}><ArrowUp size={18} /></button>}
          {n < depois.length - 1 && n === 0 && <button className="so-icone" onClick={() => mover(i, 1)} aria-label={`Descer ${f.titulo}`}><ArrowDown size={18} /></button>}
          <button className="so-icone" onClick={() => mudarFila(fila.filter((x) => x !== id))} aria-label={`Tirar ${f.titulo} da fila`}><X size={18} /></button>
        </LinhaFaixa>;
      })}</ol>
    </Folha>
  );
}

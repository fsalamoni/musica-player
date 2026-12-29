/** Menu de uma faixa, ações em grupo, edição e escolha de playlist. Uma folha por vez, aberta de qualquer tela. */
import { useState, useSyncExternalStore } from 'react';
import { AudioLines, Disc3, Heart, HardDriveDownload, ListEnd, ListPlus, ListX, Mic, Music, Pencil, Plus, Trash2 } from 'lucide-react';
import { criarLista, devolverAoAcervo, emOutroAparelho, lerAcervo, mudarFaixas, mudarLista, porNaLista, removerDoAcervo, useAcervo } from './lib/acervo';
import { guardarCapa, guardarOffline, tirarOffline } from './lib/importar';
import { useConta } from './lib/nuvem';
import { espaco, parecidas, plural, tempo } from './lib/organizar';
import { tocar, tocarDepois } from './lib/player';
import { Capa, Folha, avisar } from './pecas';

let folha = null;
const ouvintes = new Set();
export const abrirFolha = (f) => { folha = f; ouvintes.forEach((o) => o()); };
const fechar = () => abrirFolha(null);
export function FolhaAberta() {
  const f = useSyncExternalStore((o) => { ouvintes.add(o); return () => ouvintes.delete(o); }, () => folha);
  if (!f) return null;
  const T = { menu: Menu, lista: EscolherLista, editar: Editar, remover: Remover, nova: NovaLista }[f.tipo];
  return <T key={f.tipo} {...f} />;
}

const n = (ids) => plural(ids.length, 'faixa', 'faixas');
/** Devolve quantas ficaram prontas. */
export async function guardar(ids) {
  try {
    const r = await guardarOffline(ids);
    const prontas = `${plural(r.feitas, 'faixa pronta', 'faixas prontas')} para ouvir sem internet.`;
    if (r.aviso) avisar(r.feitas ? `${prontas} ${r.aviso}` : r.aviso);
    else avisar(r.falhas ? `${prontas} ${plural(r.falhas, 'não pôde ser lida', 'não puderam ser lidas')}.` : prontas);
    return r.feitas;
  } catch (e) { avisar(e.message); return 0; }
}
/** Aparece quando há músicas da conta que só existem em outro aparelho. */
export function EmOutroAparelho({ enviar }) {
  const { faixas, importando } = useAcervo(), { fase } = useConta();
  const longe = faixas.filter(emOutroAparelho);
  if (!longe.length || fase !== 'dentro') return null;
  return (
    <div className="faixa-aviso"><div><p className="font-semibold">{plural(longe.length, 'faixa está', 'faixas estão')} só em outro aparelho seu</p>
      <p className="sub">Abra o app no aparelho que tem as músicas, com esta mesma conta, e deixe a janela aberta. {enviar && 'Você pode mandar que ele envie tudo ao Drive, de qualquer lugar. '}Para trazer as músicas para cá, deixe os dois no mesmo Wi-Fi.</p></div>
      {enviar && <button className="bt" disabled={!!importando} onClick={enviar}>Enviar de lá para o Drive</button>}
      <button className={enviar ? 'bt leve' : 'bt'} disabled={!!importando} onClick={() => guardar(longe.map((f) => f.id))}>Trazer para cá ({espaco(longe.reduce((s, f) => s + f.tamanho, 0))})</button></div>
  );
}
export async function mudarTipo(ids, tipo) {
  const antes = lerAcervo().faixas.filter((f) => ids.includes(f.id)).map(({ id, tipo: t, tipoFixo, motivo }) => ({ id, tipo: t, tipoFixo, motivo }));
  await mudarFaixas(ids, { tipo, tipoFixo: true, motivo: 'você escolheu' });
  avisar(`${n(ids)} em ${tipo === 'musica' ? 'Músicas' : 'Áudios'}.`, () => antes.forEach(({ id, ...x }) => mudarFaixas(id, { ...x, tipoFixo: !!x.tipoFixo })), 'Desfazer');
}

function Menu({ faixa, lista }) {
  const f = useAcervo().faixas.find((x) => x.id === faixa.id) || faixa;
  const op = (Icone, texto, fazer, fica) => <button className="opcao" onClick={() => { if (!fica) fechar(); fazer(); }}><Icone size={20} />{texto}</button>;
  const iguais = parecidas(f, lerAcervo().faixas);
  return (
    <Folha aoFechar={fechar}>
      <div className="flex items-center gap-3 mb-3">
        <Capa faixa={f} className="w-14!" />
        <div className="min-w-0"><h2>{f.titulo}</h2><p className="sub">{[f.artista, f.album].filter(Boolean).join(', ')}</p></div>
      </div>
      {op(ListEnd, 'Tocar em seguida', () => { tocarDepois([f.id]); avisar('Vai tocar em seguida.'); })}
      {op(ListPlus, 'Adicionar a uma playlist', () => abrirFolha({ tipo: 'lista', ids: [f.id] }), true)}
      {op(Heart, f.favorita ? 'Tirar das favoritas' : 'Marcar como favorita', () => mudarFaixas(f.id, { favorita: !f.favorita }))}
      {f.offline
        ? (f.locais?.length || f.driveId) && op(HardDriveDownload, 'Tirar a cópia guardada no app', async () => { await tirarOffline([f.id]); avisar('Cópia retirada. O arquivo original continua no lugar.'); })
        : op(HardDriveDownload, 'Guardar para ouvir sem internet', () => guardar([f.id]))}
      {f.tipo === 'musica' && iguais.length > 0 && op(AudioLines, 'Tocar músicas parecidas', () => tocar([f.id, ...iguais.map((x) => x.id)]))}
      {f.tipo !== 'musica' && op(Music, 'Isto é música', () => mudarTipo([f.id], 'musica'))}
      {f.tipo !== 'audio' && op(Mic, 'Isto é áudio, não música', () => mudarTipo([f.id], 'audio'))}
      {op(Pencil, 'Corrigir nome, artista e capa', () => abrirFolha({ tipo: 'editar', faixa: f }), true)}
      {lista && op(ListX, 'Tirar desta playlist', () => { const antes = lista.ids; mudarLista(lista.id, { ids: antes.filter((x) => x !== f.id) }); avisar('Retirada da playlist.', () => mudarLista(lista.id, { ids: antes }), 'Desfazer'); })}
      {op(Trash2, 'Remover do app', () => abrirFolha({ tipo: 'remover', ids: [f.id] }), true)}
      <p className="sub mt-3 text-sm">{[f.nome, espaco(f.tamanho), tempo(f.duracao), f.ia?.estilos?.join(' e ')].filter(Boolean).join(', ')}. {f.motivo && f.tipo !== 'duvida' && `Está em ${f.tipo === 'musica' ? 'Músicas' : 'Áudios'} porque ${f.motivo}.`}</p>
    </Folha>
  );
}

function EscolherLista({ ids, aoFim }) {
  const { listas } = useAcervo();
  const por = async (l) => { await porNaLista(l.id, ids); fechar(); aoFim?.(); avisar(`${n(ids)} em ${l.nome}.`); };
  return (
    <Folha titulo="Adicionar à playlist" aoFechar={fechar}>
      <button className="opcao font-semibold" onClick={() => abrirFolha({ tipo: 'nova', ids, aoFim })}><Plus size={20} />Nova playlist</button>
      {listas.map((l) => <button key={l.id} className="opcao" onClick={() => por(l)}><Disc3 size={20} /><span className="flex-1 min-w-0 uma-linha">{l.nome}</span><span className="sub">{l.ids.length}</span></button>)}
    </Folha>
  );
}

function NovaLista({ ids = [], lista, aoFim }) {
  const [nome, setNome] = useState(lista?.nome || '');
  const salvar = async (e) => {
    e.preventDefault();
    if (!nome.trim()) return;
    if (lista) await mudarLista(lista.id, { nome: nome.trim() });
    else { const l = await criarLista(nome, ids); avisar(ids.length ? `${n(ids)} em ${l.nome}.` : `Playlist ${l.nome} criada.`); }
    fechar(); aoFim?.();
  };
  return (
    <Folha titulo={lista ? 'Renomear playlist' : 'Nova playlist'} aoFechar={fechar}>
      <form onSubmit={salvar}>
        <label className="rotulo mt-0!" htmlFor="nome-lista">Nome</label>
        <input id="nome-lista" className="campo" value={nome} onChange={(e) => setNome(e.target.value)} maxLength={80} autoFocus />
        <button className="bt largo mt-4" disabled={!nome.trim()}>{lista ? 'Salvar nome' : 'Criar playlist'}</button>
      </form>
    </Folha>
  );
}

function Editar({ faixa: f }) {
  const [d, setD] = useState({ titulo: f.titulo, artista: f.artista, album: f.album, genero: f.genero, numero: f.numero || '' });
  const [capa, setCapa] = useState(f.capa);
  const [album, setAlbum] = useState(false);
  const irmas = f.album ? lerAcervo().faixas.filter((x) => x.id !== f.id && x.album === f.album && x.artista === f.artista) : [];
  const campo = (k, rotulo, extra) => (<><label className="rotulo" htmlFor={k}>{rotulo}</label><input id={k} className="campo" value={d[k]} onChange={(e) => setD({ ...d, [k]: e.target.value })} maxLength={200} {...extra} /></>);
  const salvar = async (e) => {
    e.preventDefault();
    const limpo = Object.fromEntries(Object.entries(d).map(([k, v]) => [k, String(v).trim()]));
    await mudarFaixas(f.id, { ...limpo, titulo: limpo.titulo || f.titulo, numero: +limpo.numero || 0 });
    if (capa !== f.capa) await mudarFaixas([f.id, ...(album ? irmas.map((x) => x.id) : [])], { capa }, { local: true });
    fechar(); avisar('Dados corrigidos.');
  };
  return (
    <Folha titulo="Corrigir dados" aoFechar={fechar}>
      <form onSubmit={salvar}>
        <div className="flex items-center gap-4">
          <Capa faixa={{ ...f, capa }} className="w-20!" />
          <label className="bt leve">Trocar capa<input type="file" accept="image/*" className="sr-only" onChange={async (e) => { const c = e.target.files[0] && await guardarCapa(e.target.files[0]); c ? setCapa(c) : avisar('Esta imagem não pôde ser lida.'); }} /></label>
        </div>
        {capa !== f.capa && irmas.length > 0 && <label className="flex items-center gap-2 mt-3"><input type="checkbox" className="size-5" checked={album} onChange={(e) => setAlbum(e.target.checked)} />Usar esta capa no álbum inteiro</label>}
        {campo('titulo', 'Nome')}{campo('artista', 'Artista')}{campo('album', 'Álbum')}{campo('genero', 'Gênero')}{campo('numero', 'Número no álbum', { type: 'number', min: 0, max: 999, inputMode: 'numeric' })}
        <p className="sub mt-3">A correção vale dentro do app. O arquivo original não é alterado.</p>
        <button className="bt largo mt-3">Salvar correção</button>
      </form>
    </Folha>
  );
}

function Remover({ ids, aoFim }) {
  const comDrive = lerAcervo().faixas.filter((f) => ids.includes(f.id) && f.driveId);
  const [lixeira, setLixeira] = useState(false);
  const [fazendo, setFazendo] = useState(false);
  const remover = async () => {
    setFazendo(true);
    let falhou = 0;
    if (lixeira) {
      const { abrirDrive, paraLixeira } = await import('./lib/drive');
      try {
        await abrirDrive();
        for (const f of comDrive) await paraLixeira(f.driveId).then(() => mudarFaixas(f.id, { driveId: null, driveLugar: null })).catch(() => { falhou++; });
      } catch { setFazendo(false); return avisar('Não foi possível entrar no Drive. Nada foi removido.'); }
    }
    await removerDoAcervo(ids);
    fechar(); aoFim?.();
    avisar(falhou ? `Removidas do app. ${plural(falhou, 'arquivo continua', 'arquivos continuam')} no Drive.` : `${n(ids)} fora do app.`, () => devolverAoAcervo(ids), 'Desfazer');
  };
  return (
    <Folha titulo={`Remover ${n(ids)} do app?`} aoFechar={fechar}>
      <p className="sub">Os arquivos da pasta do celular não são apagados. Você pode trazer de volta em Ajustes, Itens removidos.</p>
      {comDrive.length > 0 && <label className="flex items-center gap-3 mt-4"><input type="checkbox" className="size-5" checked={lixeira} onChange={(e) => setLixeira(e.target.checked)} />Mandar também para a lixeira do Google Drive</label>}
      <div className="flex gap-2 mt-5"><button className="bt perigo" disabled={fazendo} onClick={remover}>Remover</button><button className="bt leve" onClick={fechar}>Cancelar</button></div>
    </Folha>
  );
}

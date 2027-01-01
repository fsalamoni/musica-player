import { useEffect, useMemo, useState } from 'react';
import { ChevronRight, FolderOpen } from 'lucide-react';
import { apagarDeVez, devolverAoAcervo, esquecerPasta, lerAcervo, liberarPastas, mudarAjustes, mudarFaixas, removerDoAcervo, useAcervo } from '../lib/acervo';
import { apagarBanco } from '../lib/db';
import { abrirDrive, copiasNoDrive, desconectarDrive, desfazer, driveAberto, escolherNoDrive, executar, organizacoes, planejar, tirarCopias, trazerDoDrive } from '../lib/drive';
import { podeLerPastas, resumo, tirarOffline, varrerPasta } from '../lib/importar';
import { excluirMinhaConta, registrarErro, sair, textoDoErro, useConta } from '../lib/nuvem';
import { espaco, plural, repetidas } from '../lib/organizar';
import { parar } from '../lib/player';
import { ehIphone, instalar, usePwa } from '../lib/pwa';
import { Chave, Confirmar, LinhaFaixa, Topo, Vazio, avisar, link } from '../pecas';
import { EmOutroAparelho, guardar } from '../acoes';
import { BotaoArquivos, CartaoIa, abrirPasta, ligarIa } from './Biblioteca';

const Ir = ({ href, titulo, texto }) => <a className="linha-ajuste" href={href}><span><span className="block font-medium">{titulo}</span>{texto && <span className="sub block">{texto}</span>}</span><ChevronRight size={20} /></a>;
const Secao = ({ titulo, children }) => <section className="mt-8"><h2 className="mb-1">{titulo}</h2>{children}</section>;

function baixarJson(dados, nome) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(dados, null, 2)], { type: 'application/json' }));
  a.download = nome;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function exportar() {
  const { faixas, listas } = lerAcervo(), nome = new Map(faixas.map((f) => [f.id, f]));
  baixarJson({
    playlists: listas.map((l) => ({ nome: l.nome, faixas: l.ids.map((i) => nome.get(i)).filter(Boolean).map((f) => ({ titulo: f.titulo, artista: f.artista, arquivo: f.nome })) })),
    faixas: faixas.map(({ titulo, artista, album, genero, tipo, favorita, tocadas, nome: arquivo }) => ({ titulo, artista, album, genero, tipo, favorita: !!favorita, tocadas: tocadas || 0, arquivo })),
  }, 'meu-player.json');
}

export default function Ajustes() {
  const { faixas, removidas, pastas, ajustes, importando } = useAcervo(), conta = useConta(), pwa = usePwa();
  const [uso, setUso] = useState(null), [tema, setTema] = useState(localStorage.getItem('tema') || 'sistema'), [excluir, setExcluir] = useState(false);
  const guardadas = faixas.filter((f) => f.offline);
  const rep = useMemo(() => { const r = repetidas(faixas); return r.iguais.length + r.parecidas.length; }, [faixas]);
  useEffect(() => { navigator.storage?.estimate?.().then(setUso); }, [guardadas.length]);
  const mudarTema = (t) => { localStorage.setItem('tema', t); document.documentElement.dataset.tema = t; setTema(t); };
  const u = conta.usuario;
  return (
    <>
      <h1>Ajustes</h1>
      {u ? <div className="faixa-aviso mt-4"><div className="min-w-0"><p className="font-semibold">{u.nome}</p><p className="sub">{u.email}</p></div>{conta.admin && <a className="bt" href={link('admin')}>Painel do admin</a>}</div>
        : conta.fase === 'fora' && <div className="faixa-aviso mt-4"><div><p className="font-semibold">Usando sem conta</p><p className="sub">Tudo fica só neste aparelho.</p></div><button className="bt" onClick={() => { localStorage.removeItem('semConta'); location.reload(); }}>Entrar</button></div>}

      <Secao titulo="Suas músicas">
        {pastas.map((p) => (
          <div key={p.id} className="linha-ajuste"><span className="min-w-0"><span className="block font-medium">{p.nome}</span><span className="sub block">{importando?.pasta === p.id ? (importando.total ? `Lendo ${importando.feito} de ${importando.total}` : 'Procurando músicas novas') : p.liberada ? plural(p.total || 0, 'arquivo', 'arquivos') : 'O aparelho fechou o acesso'}</span></span>
            {p.liberada ? <button className="bt leve" disabled={!!importando} onClick={async () => { avisar(resumo(await varrerPasta(p).catch(() => null))); }}>{importando?.pasta === p.id ? 'Atualizando' : 'Atualizar'}</button>
              : <button className="bt" onClick={() => liberarPastas([p.id])}>Liberar</button>}
            <button className="bt leve" disabled={!!importando} onClick={() => { if (window.confirm(`Deixar de ler a pasta ${p.nome}? As faixas que só existem nela saem da tela e voltam se você escolher a pasta de novo.`)) esquecerPasta(p.id); }}>Tirar</button></div>
        ))}
        <div className="flex flex-wrap gap-2 py-3">{podeLerPastas() && <button className="bt" onClick={abrirPasta}><FolderOpen size={20} />Escolher pasta</button>}<BotaoArquivos /></div>
        {conta.fase === 'dentro' && conta.config.recursos.drive && <Ir href={link('ajustes', 'drive')} titulo="Google Drive" texto="Trazer, enviar e organizar em pastas" />}
        <Ir href={link('ajustes', 'repetidas')} titulo="Repetidas" texto={rep ? plural(rep, 'caso para conferir', 'casos para conferir') : 'Nenhuma encontrada'} />
        <Ir href={link('ajustes', 'removidas')} titulo="Itens removidos" texto={plural(removidas.length, 'faixa', 'faixas')} />
      </Secao>

      <Secao titulo="Ouvir sem internet">
        <EmOutroAparelho />
        <p className="sub py-2">{plural(guardadas.length, 'faixa guardada', 'faixas guardadas')}, {espaco(guardadas.reduce((s, f) => s + f.tamanho, 0))}.{uso?.quota ? ` Ainda cabem ${espaco(uso.quota - uso.usage)}.` : ''}</p>
        <Chave titulo="Guardar tudo automaticamente" texto="Copia as faixas novas para dentro do app. Elas tocam mesmo se o celular fechar o acesso à pasta." checked={ajustes.manterOffline} onChange={(e) => mudarAjustes({ manterOffline: e.target.checked })} />
        <Chave titulo="Guardar o que eu ouvir do Drive" texto="Na segunda vez, a faixa não gasta internet." checked={ajustes.guardarDoDrive} onChange={(e) => mudarAjustes({ guardarDoDrive: e.target.checked })} />
        <div className="flex flex-wrap gap-2 py-3">
          <button className="bt leve" disabled={guardadas.length === faixas.length || !!importando} onClick={() => guardar(faixas.map((f) => f.id))}>Guardar tudo agora ({espaco(faixas.filter((f) => !f.offline).reduce((s, f) => s + f.tamanho, 0))})</button>
          {guardadas.length > 0 && <button className="bt leve" onClick={async () => { const n = await tirarOffline(guardadas.map((f) => f.id)); avisar(n < guardadas.length ? `${n} liberadas. As outras só existem no app e foram mantidas.` : 'Espaço liberado. Os originais continuam no lugar.'); }}>Liberar espaço</button>}
        </div>
      </Secao>

      {conta.config.recursos.ia && <Secao titulo="Análise do som">
        <Chave titulo="Separar e descobrir estilos ouvindo os arquivos" texto="Roda no aparelho. Nenhum som sai dele." checked={ajustes.ia} onChange={(e) => (e.target.checked ? ligarIa() : mudarAjustes({ ia: false }))} />
        <div className="mt-3"><CartaoIa faixas={faixas} /></div>
      </Secao>}

      <Secao titulo="Aparência e instalação">
        <div className="flex flex-wrap gap-1 py-3" role="group" aria-label="Tema">{[['sistema', 'Igual ao celular'], ['claro', 'Claro'], ['escuro', 'Escuro']].map(([t, nome]) => <button key={t} className="chip" aria-pressed={tema === t} onClick={() => mudarTema(t)}>{nome}</button>)}</div>
        {pwa.instalado ? <p className="sub">O app está instalado neste aparelho.</p> : pwa.pedido ? <button className="bt" onClick={instalar}>Instalar no aparelho</button>
          : <p className="sub">{ehIphone ? 'Para instalar no iPhone, abra no Safari, toque em Compartilhar e depois em “Adicionar à Tela de Início”.' : 'Para instalar, abra o menu do navegador e toque em “Instalar app” ou “Adicionar à tela inicial”.'}</p>}
      </Secao>

      <Secao titulo="Seus dados">
        <Ir href={link('privacidade')} titulo="Privacidade e termos" />
        <button className="linha-ajuste" onClick={exportar}><span><span className="block font-medium">Exportar playlists e acervo</span><span className="sub block">Baixa um arquivo com as listas e os nomes. Não inclui os sons.</span></span></button>
        {u && <>
          <button className="linha-ajuste" onClick={() => { parar(); sair(); }}><span><span className="block font-medium">Sair da conta</span><span className="sub block">O acervo fica guardado neste aparelho para quando você voltar.</span></span></button>
          <button className="linha-ajuste" onClick={() => setExcluir(true)}><span className="font-medium" style={{ color: 'var(--marca)' }}>Excluir minha conta</span></button>
        </>}
      </Secao>
      {excluir && <Confirmar titulo="Excluir sua conta?" perigo rotulo="Excluir conta" aoFechar={() => setExcluir(false)}
        texto="Playlists, favoritas, dados do acervo e as cópias guardadas neste aparelho serão apagados e não voltam. Os arquivos da pasta do celular e do Google Drive continuam seus. O Google vai pedir para confirmar quem você é."
        aoConfirmar={async () => { try { parar(); await excluirMinhaConta(); await apagarBanco(u.uid); location.hash = ''; location.reload(); } catch (e) { avisar(textoDoErro(e)); } }} />}
    </>
  );
}

/* ---------- Google Drive ---------- */
const mensagem = (e) => (e?.code?.startsWith?.('auth/') ? textoDoErro(e) : ['DriveFechado', 'DriveCheio', 'DriveDesligado', 'SemInternet', 'NotFoundError', 'ErroDrive', 'Ocupado'].includes(e?.name) ? e.message : 'Não deu certo. Tente de novo.');
export function TelaDrive() {
  const { faixas, importando } = useAcervo();
  const [aberto, setAberto] = useState(driveAberto()), [plano, setPlano] = useState(null), [enviar, setEnviar] = useState(true), [feitas, setFeitas] = useState([]), [copias, setCopias] = useState(null);
  useEffect(() => { organizacoes().then(setFeitas); }, [importando]);
  const tentar = (f) => async () => { try { await f(); } catch (e) { registrarErro('drive', e); avisar(mensagem(e)); } finally { setAberto(driveAberto()); } };
  const noDrive = faixas.filter((f) => f.driveId).length;
  const trazer = tentar(async () => {
    const docs = await escolherNoDrive();
    setAberto(true);
    if (!docs.length) return;
    const r = await trazerDoDrive(docs);
    avisar(`${plural(r.novas, 'faixa nova', 'faixas novas')} do Drive.${r.falhas ? ` ${r.falhas} não puderam ser lidas.` : ''}`);
  });
  const total = plano?.reduce((s, p) => s + (p.tamanho || 0), 0);
  return (
    <>
      <Topo titulo="Google Drive" />
      {plano ? <Previa plano={plano} total={total} enviar={enviar} mudarEnviar={(v) => { setEnviar(v); setPlano(planejar(faixas, { enviar: v })); }} aoFechar={() => setPlano(null)}
        aoAprovar={tentar(async () => {
          await abrirDrive();
          const p = plano;
          setPlano(null);
          const aqui = p.filter((x) => !x.longe), longe = p.filter((x) => x.longe);
          const r = aqui.length ? await executar(aqui) : { feitos: 0, falhas: 0 };
          if (longe.length && !r.parou) {
            try {
              const l = await (await import('../lib/ponte')).mandarAoDrive(longe.map((x) => x.id));
              r.feitos += l.feito; r.falhas += l.falhas;
              if (l.aviso) r.parou = { name: 'ErroDrive', message: l.aviso };
            } catch (e) { r.parou = { name: 'ErroDrive', message: e.message }; }
          }
          avisar(r.parou ? `${mensagem(r.parou)} ${plural(r.feitos, 'arquivo ficou pronto', 'arquivos ficaram prontos')}.` : `${plural(r.feitos, 'arquivo organizado', 'arquivos organizados')} no Drive.${r.falhas ? ` ${plural(r.falhas, 'falhou', 'falharam')}.` : ''}`);
        })} /> : (
        <>
          <p className="sub max-w-prose mb-5">O app só enxerga os arquivos que ele mesmo criou e os que você marcar. O resto do seu Drive continua fechado para ele. {noDrive > 0 && `${plural(noDrive, 'faixa do acervo está', 'faixas do acervo estão')} no Drive.`}</p>
          <EmOutroAparelho enviar={() => setPlano(planejar(faixas).filter((p) => p.longe))} />
          <div className="grid gap-3 max-w-md">
            <button className="bt" disabled={!!importando} onClick={trazer}>Trazer músicas do Drive</button>
            <button className="bt leve" disabled={!!importando || !faixas.length} onClick={() => setPlano(planejar(faixas, { enviar }))}>Organizar no Drive</button>
            <button className="bt leve" disabled={!!importando} onClick={tentar(async () => { await abrirDrive(); const c = await copiasNoDrive(); if (c.length) setCopias(c); else avisar('Nenhuma cópia repetida no Drive.'); })}>Procurar cópias repetidas</button>
          </div>
          {copias && <Confirmar titulo="Tirar as cópias repetidas?" rotulo="Mover para a lixeira" aoFechar={() => setCopias(null)}
            texto={`${plural(copias.length, 'arquivo repetido', 'arquivos repetidos')} (${espaco(copias.reduce((s, a) => s + Number(a.size), 0))}). Uma cópia de cada música fica no lugar. As outras vão para a lixeira do Drive, de onde dá para recuperar por 30 dias.`}
            aoConfirmar={tentar(async () => { await tirarCopias(copias); avisar(`${plural(copias.length, 'cópia foi', 'cópias foram')} para a lixeira do Drive.`); })} />}
          <p className="sub mt-3 max-w-prose">Ao trazer, o Google mostra seus áudios e você marca quais quer. Ao organizar, você vê uma prévia antes de qualquer mudança.</p>
          {feitas.length > 0 && <Secao titulo="Organizações feitas">{feitas.map((o) => (
            <div key={o.quando} className="linha-ajuste"><span><span className="block font-medium">{new Date(o.quando).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</span><span className="sub">{plural(o.feitos.length, 'arquivo', 'arquivos')}</span></span>
              <button className="bt leve" disabled={!!importando} onClick={tentar(async () => { await abrirDrive(); const r = await desfazer(o.quando); setFeitas(await organizacoes()); avisar(r.falhas ? `${r.desfeitos} voltaram ao lugar e ${r.falhas} não puderam ser desfeitos.` : 'Tudo voltou ao lugar de antes.'); })}>Desfazer</button></div>
          ))}</Secao>}
          {aberto && <button className="bt leve mt-8" onClick={async () => { await desconectarDrive(); setAberto(false); avisar('Drive desconectado. Os arquivos continuam lá.'); }}>Desconectar o Drive</button>}
        </>
      )}
    </>
  );
}
function Previa({ plano, total, enviar, mudarEnviar, aoAprovar, aoFechar }) {
  const longe = plano.filter((p) => p.longe).length, envios = plano.filter((p) => p.acao === 'enviar').length, mudancas = plano.length - envios;
  return (
    <>
      <h2 className="mb-1">Prévia: nada mudou ainda</h2>
      <p className="sub mb-3 max-w-prose">{plano.length ? [envios && `${plural(envios, 'arquivo será enviado', 'arquivos serão enviados')} (${espaco(total)})`, mudancas && `${plural(mudancas, 'arquivo do Drive vai mudar', 'arquivos do Drive vão mudar')} de pasta ou de nome`].filter(Boolean).join(' e ') + '. Se o Google não deixar mover um arquivo, o app faz uma cópia e não mexe no original. Nada é apagado.' + (longe ? ` ${plural(longe, 'faixa sairá', 'faixas sairão')} do outro aparelho, que precisa estar com o app aberto.` : '') : 'Tudo já está no lugar certo.'}</p>
      <Chave titulo="Enviar também as faixas que ainda não estão no Drive" checked={enviar} onChange={(e) => mudarEnviar(e.target.checked)} />
      <div className="flex flex-wrap gap-2 my-4">{plano.length > 0 && <button className="bt" onClick={aoAprovar}>Aprovar e organizar</button>}<button className="bt leve" onClick={aoFechar}>Voltar sem mudar nada</button></div>
      <ul>{plano.slice(0, 200).map((p) => <li key={p.id} className="py-2.5 border-b" style={{ borderColor: 'var(--linha)' }}><span className="sub block">{p.de}</span><span className="block font-medium">Meu Player/{p.para}</span></li>)}</ul>
      {plano.length > 200 && <p className="sub mt-3">E mais {plural(plano.length - 200, 'arquivo', 'arquivos')}.</p>}
    </>
  );
}

/* ---------- repetidas e removidas ---------- */
export function Repetidas() {
  const { faixas } = useAcervo();
  const { iguais, parecidas } = useMemo(() => repetidas(faixas), [faixas]);
  const manter = async (g, f) => {
    const fora = g.filter((x) => x.id !== f.id).map((x) => x.id);
    if (g.some((x) => x.favorita) && !f.favorita) await mudarFaixas(f.id, { favorita: true });
    await removerDoAcervo(fora);
    avisar(`${plural(fora.length, 'repetida saiu', 'repetidas saíram')} do app.`, () => devolverAoAcervo(fora), 'Desfazer');
  };
  return (
    <>
      <Topo titulo="Repetidas" />
      {!iguais.length && !parecidas.length && <Vazio titulo="Nenhuma repetida">O app compara nome, artista e duração.</Vazio>}
      {parecidas.length > 0 && <p className="sub mb-4 max-w-prose">Mesmo nome, artista e duração. A primeira de cada grupo é a maior, que costuma soar melhor. Escolher uma tira as outras do app, sem apagar arquivos.</p>}
      {parecidas.map((g) => (
        <section key={g[0].id} className="mb-6">{g.map((f) => (
          <LinhaFaixa key={f.id} faixa={f} aoTocar={() => import('../lib/player').then((p) => p.tocar([f.id]))}><button className="bt leve" onClick={() => manter(g, f)}>Manter ({espaco(f.tamanho)})</button></LinhaFaixa>
        ))}</section>
      ))}
      {iguais.length > 0 && <Secao titulo="O mesmo arquivo em mais de uma pasta"><p className="sub mb-3">No app elas já aparecem uma vez só. Para ganhar espaço, apague uma das cópias pelo gerenciador de arquivos do celular.</p>
        {iguais.map((f) => <div key={f.id} className="py-2.5 border-b" style={{ borderColor: 'var(--linha)' }}><p className="font-medium">{f.titulo}</p>{f.locais.map((l) => <p key={l.caminho} className="sub">{l.caminho}</p>)}</div>)}</Secao>}
    </>
  );
}
export function Removidas() {
  const { removidas } = useAcervo();
  const [apagar, setApagar] = useState(false);
  const soAqui = removidas.filter((f) => f.offline);
  return (
    <>
      <Topo titulo="Itens removidos" />
      {!removidas.length ? <Vazio titulo="Nada removido">O que você tirar do app aparece aqui e pode voltar.</Vazio> : <button className="bt leve mb-4" onClick={() => devolverAoAcervo(removidas.map((f) => f.id))}>Trazer tudo de volta</button>}
      {soAqui.length > 0 && <div className="faixa-aviso"><p>{plural(soAqui.length, 'faixa ainda ocupa', 'faixas ainda ocupam')} {espaco(soAqui.reduce((s, f) => s + f.tamanho, 0))} porque a única cópia está no app.</p><button className="bt perigo" onClick={() => setApagar(true)}>Apagar de vez</button></div>}
      <ul>{removidas.slice(0, 300).map((f) => <LinhaFaixa key={f.id} faixa={f} aoTocar={() => devolverAoAcervo([f.id])}><button className="bt leve" onClick={() => devolverAoAcervo([f.id])}>Devolver</button></LinhaFaixa>)}</ul>
      {apagar && <Confirmar titulo="Apagar de vez?" perigo rotulo="Apagar" texto={`${plural(soAqui.length, 'faixa será apagada', 'faixas serão apagadas')} do app e não ${soAqui.length === 1 ? 'volta' : 'voltam'}, a menos que você tenha o arquivo em outro lugar.`} aoConfirmar={() => apagarDeVez(soAqui.map((f) => f.id))} aoFechar={() => setApagar(false)} />}
    </>
  );
}

export const Privacidade = () => (
  <article className="max-w-prose grid gap-3">
    <Topo titulo="Privacidade e termos" />
    <h2>Suas músicas são suas</h2>
    <p>Os arquivos ficam no seu aparelho e, se você quiser, no seu Google Drive. Eles nunca passam pelo servidor do app. Outras pessoas não podem ver, ouvir nem baixar nada do seu acervo.</p>
    <h2>O que fica no servidor, se você entrar com uma conta</h2>
    <p>Nome, e-mail, data de cadastro e da última visita, quantidade e tamanho total das faixas. Para o acervo aparecer em outro aparelho, também ficam os nomes das faixas, artistas, playlists, favoritas e quantas vezes cada uma tocou. O painel do administrador mostra as contas e os totais, e não abre nomes de músicas nem playlists. Os dados ficam no Firebase, serviço do Google.</p>
    <h2>Google Drive</h2>
    <p>O app pede a permissão mais restrita do Google: só alcança arquivos que ele criou ou que você marcou. Ele usa esse acesso para tocar, enviar e organizar suas faixas, sempre a seu pedido, e não o usa para anúncios nem para treinar inteligência artificial. O acesso dura uma hora e você pode desconectar quando quiser.</p>
    <h2>Entre os seus aparelhos</h2>
    <p>Quando você traz músicas de um aparelho para outro, elas vão direto, cifradas, e só entre aparelhos da mesma conta. Quando você manda um aparelho enviar músicas ao Drive, ele recebe a sua autorização cifrada, usa só para esse envio e a perde em até uma hora. O servidor apenas apresenta um ao outro, e um serviço do Google ajuda a encontrar o caminho na rede.</p>
    <h2>Rádios</h2>
    <p>A aba Descobrir consulta o Radio Browser, um catálogo público de rádios, e conta ali, sem o seu nome, cada rádio que você liga. O som e a imagem vêm direto do site de cada rádio, que, como qualquer site, vê o endereço de internet do seu aparelho. Nada do seu acervo é enviado.</p>
    <h2>Análise do som</h2>
    <p>O reconhecimento de música, voz e estilo roda dentro do aparelho. Nenhum som é enviado.</p>
    <h2>Erros técnicos</h2>
    <p>Quando algo falha, o app envia o tipo do erro e o modelo do navegador, sem nomes de músicas.</p>
    <h2>Seus direitos</h2>
    <p>Em Ajustes você exporta seus dados e exclui a conta. A exclusão apaga o que está no servidor e neste aparelho, e não mexe nos seus arquivos.</p>
    <h2>Uso</h2>
    <p>Use o app com arquivos que você tem o direito de ouvir. O app é oferecido como está. Mantenha uma cópia do que for importante: o celular pode apagar dados de apps quando falta espaço.</p>
  </article>
);

import { StrictMode, lazy, Suspense, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Compass, Library, ListMusic, Search, Settings2 } from 'lucide-react';
import './estilo.css';
import { abrirAcervo, consertarRemovidas, lerAcervo, liberarPastas, useAcervo } from './lib/acervo';
import { mudarDono, temAcervo } from './lib/db';
import { varrerPasta } from './lib/importar';
import { entrar, iniciarNuvem, registrarErro, sair, sincronizar, textoDoErro, useConta } from './lib/nuvem';
import { plural } from './lib/organizar';
import { alternar, restaurarFila, usePlayer } from './lib/player';
import { iniciarPwa, usePwa } from './lib/pwa';
import { FolhaAberta } from './acoes';
import { Recado, avisar, link, useCaminho } from './pecas';
import Biblioteca, { Buscar, Grupo, ligarIa } from './telas/Biblioteca';
import Descobrir from './telas/Descobrir';
import Playlists, { Automatica, Playlist } from './telas/Playlists';
import Tocando, { AvisoDoPlayer, Mini } from './telas/Tocando';
import Ajustes, { Privacidade, Removidas, Repetidas, TelaDrive } from './telas/Ajustes';

const Admin = lazy(() => import('./telas/Admin'));

const Marca = ({ lado = 28 }) => <img src="./icone.svg" width={lado} height={lado} alt="" />;

let ultimaLeitura = 0;
async function atualizarPastas() {
  ultimaLeitura = Date.now();
  let novas = 0;
  for (const p of lerAcervo().pastas.filter((x) => x.liberada)) novas += (await varrerPasta(p, { quieta: true }).catch(() => null))?.novas || 0;
  if (novas) avisar(`${plural(novas, 'faixa nova', 'faixas novas')} na sua pasta.`);
  if (lerAcervo().ajustes.ia) ligarIa();
}

function Entrada({ conta, aoFicarSemConta }) {
  const [erro, setErro] = useState(''), [indo, setIndo] = useState(false);
  const caminho = useCaminho();
  if (caminho[0] === 'privacidade') return <main className="tela"><Privacidade /></main>;
  const { fase, motivo, usuario } = conta;
  return (
    <main className="entrada">
      <div className="fruta" aria-hidden><svg viewBox="0 0 184 212" fill="#14342b"><rect y="72" width="28" height="68" rx="14" /><rect x="46" y="26" width="28" height="160" rx="14" /><rect x="92" y="56" width="28" height="100" rx="14" /><rect x="138" width="28" height="212" rx="14" /></svg></div>
      <div className="texto">
        {fase === 'pendente' ? <><h1 className="mb-3">Falta só a aprovação</h1><p className="sub mb-5">Seu pedido com {usuario.email} chegou ao administrador. Assim que ele aprovar, esta tela abre sozinha.</p><button className="bt" onClick={sair}>Usar outra conta</button></>
          : fase === 'bloqueado' ? <><h1 className="mb-3">Conta bloqueada</h1><p className="sub mb-5">{motivo ? `Motivo: ${motivo}. ` : ''}Fale com o administrador se achar que é um engano. Seus arquivos no celular e no Drive não foram alterados.</p><button className="bt" onClick={sair}>Usar outra conta</button></>
            : <>
              <h1 className="mb-3">Suas músicas, no lugar certo</h1>
              <p className="sub mb-6">O app lê sua pasta, separa músicas de áudios e toca tudo, também sem internet.</p>
              <div className="grid gap-2">
                <button className="bt" disabled={indo} onClick={async () => { setErro(''); setIndo(true); try { await entrar(); } catch (e) { setErro(textoDoErro(e)); } setIndo(false); }}>Entrar com Google</button>
                <button className="bt leve" onClick={aoFicarSemConta}>Usar sem conta neste aparelho</button>
              </div>
              {(erro || motivo) && <p role="alert" className="mt-4 font-medium">{erro || motivo}</p>}
              <p className="sub mt-6 text-sm">Sem conta, playlists e favoritas ficam só aqui. <a className="underline" href={link('privacidade')}>Privacidade e termos</a></p>
            </>}
      </div>
    </main>
  );
}

function Trazer({ aoFim }) {
  const [fazendo, setFazendo] = useState(false);
  return (
    <main className="entrada"><div className="fruta" aria-hidden /><div className="texto">
      <h1 className="mb-3">Trazer o que já está aqui?</h1>
      <p className="sub mb-6">Este aparelho tem um acervo montado sem conta. Ele pode passar para a sua conta, com playlists e favoritas.</p>
      <div className="grid gap-2"><button className="bt" disabled={fazendo} onClick={() => { setFazendo(true); aoFim(true); }}>{fazendo ? 'Trazendo o acervo' : 'Trazer para a minha conta'}</button><button className="bt leve" disabled={fazendo} onClick={() => aoFim(false)}>Começar do zero</button></div>
    </div></main>
  );
}

function App() {
  const conta = useConta(), acervo = useAcervo();
  const [semConta, setSemConta] = useState(localStorage.getItem('semConta') === '1');
  const [perguntar, setPerguntar] = useState(false);
  const uid = conta.fase === 'dentro' ? conta.usuario.uid : null;
  const dono = uid || (conta.fase === 'semNuvem' || (conta.fase === 'fora' && semConta) ? 'local' : null);

  useEffect(() => {
    if (!dono) return;
    let vivo = true;
    const abrir = async () => {
      await abrirAcervo(dono);
      await consertarRemovidas();
      await restaurarFila();
      if (!vivo) return;
      if (uid) sincronizar();
      atualizarPastas();
    };
    (async () => {
      if (uid && localStorage.getItem('naoTrazer') !== uid && await temAcervo('local')) {
        const trazer = await new Promise((ok) => { if (vivo) setPerguntar(() => ok); });
        if (trazer) { await mudarDono('local', uid); localStorage.removeItem('semConta'); } else localStorage.setItem('naoTrazer', uid);
        setPerguntar(false);
      }
      if (vivo) await abrir();
    })().catch((e) => { registrarErro('abrir', e); avisar('O acervo deste aparelho não abriu. Feche o app e abra de novo.'); });
    return () => { vivo = false; };
  }, [dono]);

  if (conta.fase === 'carregando') return <main className="entrada"><div className="fruta" aria-hidden /></main>;
  if (!dono) return <><Entrada conta={conta} aoFicarSemConta={() => { localStorage.setItem('semConta', '1'); setSemConta(true); }} /><Recado /></>;
  if (perguntar) return <Trazer aoFim={perguntar} />;
  if (!acervo.pronto || acervo.dono !== dono) return <main className="tela" aria-busy="true" />;
  return <Casca conta={conta} />;
}

const NAV = [['', 'Biblioteca', Library], ['descobrir', 'Descobrir', Compass], ['playlists', 'Playlists', ListMusic], ['buscar', 'Buscar', Search], ['ajustes', 'Ajustes', Settings2]];
const SECAO = { grupo: '', playlist: 'playlists', auto: 'playlists', admin: 'ajustes', privacidade: 'ajustes' };

function Casca({ conta }) {
  const [tela, a, b, c] = useCaminho(), { atual } = usePlayer();
  const tocando = tela === 'tocando';
  const [ultima, setUltima] = useState(['', '', '', '']);
  // O player abre por cima: a tela de baixo continua onde estava.
  useEffect(() => { if (!tocando) { setUltima([tela, a, b, c]); window.scrollTo(0, 0); } }, [tela, a, b, c]);
  useEffect(() => {
    const espaco = (e) => { if (e.code === 'Space' && !e.target.closest('input,textarea,button,a,dialog')) { e.preventDefault(); alternar(); } };
    addEventListener('keydown', espaco);
    return () => removeEventListener('keydown', espaco);
  }, []);
  const [t, x, y, z] = tocando ? ultima : [tela, a, b, c];
  const secao = SECAO[t] ?? t;
  return (
    <>
      <div className={`casca ${atual ? 'com-player' : ''}`} inert={tocando && !!atual}>
        <nav className="navegar" aria-label="Principal">
          <span className="marca-lateral"><Marca />Meu Player</span>
          {NAV.map(([k, nome, Icone]) => <a key={k} href={link(k)} aria-current={secao === k ? 'page' : undefined}><Icone size={23} />{nome}</a>)}
        </nav>
        <main className="tela">
          <Avisos conta={conta} />
          <Suspense fallback={<p className="sub" role="status">Abrindo</p>}>
            {t === 'grupo' ? <Grupo tipo={x} campo={y} chave={z} />
              : t === 'descobrir' ? <Descobrir /> : t === 'playlists' ? <Playlists /> : t === 'playlist' ? <Playlist key={x} id={x} /> : t === 'auto' ? <Automatica id={x} />
                : t === 'buscar' ? <Buscar />
                  : t === 'ajustes' ? (x === 'drive' && conta.fase === 'dentro' ? <TelaDrive /> : x === 'repetidas' ? <Repetidas /> : x === 'removidas' ? <Removidas /> : <Ajustes />)
                    : t === 'privacidade' ? <Privacidade /> : t === 'admin' && conta.admin ? <Admin /> : <Biblioteca />}
          </Suspense>
        </main>
        <Mini />
      </div>
      {tocando && <Tocando />}
      <FolhaAberta />
      <Recado />
    </>
  );
}

function Avisos({ conta }) {
  const { pastas, importando } = useAcervo(), { erro } = usePlayer(), pwa = usePwa();
  const [visto, setVisto] = useState(localStorage.getItem('avisoVisto'));
  const fechadas = pastas.filter((p) => !p.liberada);
  const aviso = conta.config.aviso;
  return (
    <>
      {fechadas.length > 0 && (
        <div className="faixa-aviso forte">
          <div><p className="font-semibold">O celular fechou o acesso à sua pasta</p><p className="sub">Isso acontece quando o app fica fechado. Se aparecer “Permitir em todas as visitas”, escolha essa opção.</p></div>
          <button className="bt" onClick={async () => { if (await liberarPastas()) atualizarPastas(); else avisar('O acesso não foi liberado. Toque em permitir na janela do celular.'); }}>Liberar a pasta</button>
        </div>
      )}
      {erro && erro.acao !== 'liberar' && <AvisoDoPlayer className="faixa-aviso forte" />}
      {importando && (
        <div className="faixa-aviso" role="status"><div>
          <p className="font-semibold mb-2">{importando.total ? `${importando.guardando ? 'Guardando' : importando.enviando ? 'Trabalhando em' : importando.trazendo ? 'Trazendo' : 'Lendo'} ${importando.nome}: ${importando.feito} de ${importando.total}` : `Procurando em ${importando.nome}`}</p>
          <div className="barra-anda"><i style={{ transform: `scaleX(${importando.total ? importando.feito / importando.total : 0.03})` }} /></div>{importando.nota && <p className="sub mt-2">{importando.nota}</p>}</div>{importando.parar && <button className="bt leve" onClick={importando.parar}>Parar</button>}</div>
      )}
      {pwa.atualizar && <div className="faixa-aviso"><p>Há uma versão nova do app.</p><button className="bt" onClick={pwa.atualizar}>Atualizar agora</button></div>}
      {conta.erroSinc && <div className="faixa-aviso"><p>As últimas mudanças ainda não chegaram à sua conta. {conta.erroSinc} Elas estão guardadas neste aparelho.</p></div>}
      {aviso && visto !== aviso && <div className="faixa-aviso"><p>{aviso}</p><button className="bt leve" onClick={() => { localStorage.setItem('avisoVisto', aviso); setVisto(aviso); }}>Entendi</button></div>}
    </>
  );
}

// Quem copia músicas para a pasta e volta ao app já as encontra, sem procurar o botão.
document.addEventListener('visibilitychange', () => { if (!document.hidden && lerAcervo().pronto && Date.now() - ultimaLeitura > 15000) atualizarPastas(); });
addEventListener('focus', () => { if (lerAcervo().pronto && Date.now() - ultimaLeitura > 15000) atualizarPastas(); });
addEventListener('error', (e) => registrarErro(`tela ${e.filename?.split('/').at(-1) || ''}:${e.lineno}`, e.error));
addEventListener('unhandledrejection', (e) => registrarErro('promessa', e.reason));
iniciarPwa();
iniciarNuvem();
createRoot(document.getElementById('app')).render(<StrictMode><App /></StrictMode>);

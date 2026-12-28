import { useEffect, useState } from 'react';
import { convidar, excluirConta, listarContas, listarConvites, listarErros, listarHistorico, mudarConta, retirarConvite, salvarConfig, textoDoErro, useConta } from '../lib/nuvem';
import { espaco, normalizar, plural } from '../lib/organizar';
import { Chave, Confirmar, Topo, Vazio, avisar } from '../pecas';

const quando = (ms) => (ms ? new Date(ms).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : 'nunca');
const DIA = 864e5;
const ABAS = [['contas', 'Contas'], ['convites', 'Convites'], ['config', 'Configurações'], ['historico', 'Histórico'], ['erros', 'Erros']];

export default function Admin() {
  const { usuario, config } = useConta();
  const [aba, setAba] = useState('contas'), [d, setD] = useState(null), [falha, setFalha] = useState(null);
  const recarregar = async () => {
    try {
      const [contas, convites, historico, erros] = await Promise.all([listarContas(), listarConvites(), listarHistorico(), listarErros()]);
      setD({ contas, convites, historico, erros }); setFalha(null);
    } catch (e) { setFalha(textoDoErro(e)); }
  };
  useEffect(() => { recarregar(); }, []);
  const fazer = async (p, ok) => { try { await p; avisar(ok); } catch (e) { avisar(textoDoErro(e)); } await recarregar(); };
  if (falha) return <><Topo titulo="Painel do admin" /><Vazio titulo="O painel não abriu">{falha} <button className="bt mt-3" onClick={recarregar}>Tentar de novo</button></Vazio></>;
  if (!d) return <><Topo titulo="Painel do admin" /><p className="sub" role="status">Carregando contas</p></>;
  const soma = (k) => d.contas.reduce((s, c) => s + (c[k] || 0), 0);
  const ativos = d.contas.filter((c) => c.visto > Date.now() - 7 * DIA).length, espera = d.contas.filter((c) => c.status === 'pendente').length;
  return (
    <>
      <Topo titulo="Painel do admin" />
      <p className="mb-4 max-w-prose text-lg">{plural(d.contas.length, 'conta', 'contas')}, {plural(ativos, 'ativa', 'ativas')} nos últimos 7 dias. Os acervos somam {plural(soma('faixas'), 'faixa', 'faixas')} e {espaco(soma('bytes'))}.{espera > 0 && ` ${plural(espera, 'pessoa espera', 'pessoas esperam')} sua aprovação.`}</p>
      <div className="chips mb-4" role="tablist">{ABAS.map(([k, nome]) => <button key={k} role="tab" className="chip" aria-selected={aba === k} onClick={() => { setAba(k); recarregar(); }}>{nome}</button>)}</div>
      {aba === 'contas' && <Contas contas={d.contas} eu={usuario.uid} fazer={fazer} />}
      {aba === 'convites' && <Convites convites={d.convites} contas={d.contas} modo={config.modo} fazer={fazer} />}
      {aba === 'config' && <Config config={config} fazer={fazer} />}
      {aba === 'historico' && (d.historico.length ? d.historico.map((h) => <div key={h.id} className="linha-ajuste"><span><span className="block">{h.quem}: {h.acao} {h.alvo}</span><span className="sub">{quando(h.quando)}</span></span></div>) : <Vazio titulo="Nada registrado">Cada ação sua no painel fica guardada aqui e não pode ser apagada.</Vazio>)}
      {aba === 'erros' && (d.erros.length ? d.erros.map((e) => <div key={e.id} className="linha-ajuste"><span className="min-w-0"><span className="block font-medium">{e.onde}: {e.codigo}</span><span className="sub block">{d.contas.find((c) => c.id === e.uid)?.email || 'conta excluída'}, {quando(e.quando)}</span><span className="sub block text-sm">{e.aparelho}</span></span></div>) : <Vazio titulo="Nenhum erro">Falhas técnicas das contas aparecem aqui, sem nomes de músicas.</Vazio>)}
    </>
  );
}

const ESTADOS = { ativo: 'Ativa', pendente: 'Espera aprovação', bloqueado: 'Bloqueada' };
function Contas({ contas, eu, fazer }) {
  const [q, setQ] = useState(''), [alvo, setAlvo] = useState(null), [motivo, setMotivo] = useState('');
  const ordem = { pendente: 0, ativo: 1, bloqueado: 2 };
  const lista = contas.filter((c) => normalizar(`${c.nome} ${c.email}`).includes(normalizar(q))).sort((a, b) => ordem[a.status] - ordem[b.status] || b.visto - a.visto);
  return (
    <>
      <input type="search" className="campo mb-2" placeholder="Nome ou e-mail" aria-label="Buscar conta" value={q} onChange={(e) => setQ(e.target.value)} />
      {lista.map((c) => (
        <div key={c.id} className="linha-ajuste flex-wrap">
          <span className="basis-60 min-w-0"><span className="block font-medium">{c.nome}{c.id === eu && ' (você)'}</span><span className="sub block">{c.email}</span><span className="sub block text-sm">{ESTADOS[c.status]}{c.status === 'bloqueado' && c.motivo ? `: ${c.motivo}` : ''}. {plural(c.faixas || 0, 'faixa', 'faixas')}. Última visita: {quando(c.visto)}</span></span>
          {c.id !== eu && <span className="flex gap-2 flex-wrap">
            {c.status !== 'ativo' && <button className="bt" onClick={() => fazer(mudarConta(c, 'ativo'), `${c.nome} pode entrar.`)}>{c.status === 'pendente' ? 'Aprovar' : 'Reativar'}</button>}
            {c.status !== 'bloqueado' && <button className="bt leve" onClick={() => { setMotivo(''); setAlvo({ c, acao: 'bloquear' }); }}>Bloquear</button>}
            <button className="bt leve" onClick={() => setAlvo({ c, acao: 'excluir' })}>Excluir</button>
          </span>}
        </div>
      ))}
      {!lista.length && <Vazio titulo="Nenhuma conta com esse nome">Confira a grafia.</Vazio>}
      {alvo?.acao === 'bloquear' && <Confirmar titulo={`Bloquear ${alvo.c.nome}?`} perigo rotulo="Bloquear" texto="A pessoa perde o acesso na hora. Nada é apagado, e você pode reativar depois. Ela verá o motivo." aoFechar={() => setAlvo(null)}
        aoConfirmar={() => fazer(mudarConta(alvo.c, 'bloqueado', motivo.trim()), 'Conta bloqueada.')}>
        <label className="rotulo" htmlFor="motivo">Motivo</label><input id="motivo" className="campo" maxLength={300} value={motivo} onChange={(e) => setMotivo(e.target.value)} /></Confirmar>}
      {alvo?.acao === 'excluir' && <Confirmar titulo={`Excluir ${alvo.c.nome}?`} perigo rotulo="Excluir conta" texto={`O cadastro, as playlists e os dados de ${plural(alvo.c.faixas || 0, 'faixa', 'faixas')} saem do servidor e não voltam. Os arquivos da pessoa, no celular e no Drive, não são tocados. Para impedir que ela volte, prefira bloquear.`} aoFechar={() => setAlvo(null)}
        aoConfirmar={() => fazer(excluirConta(alvo.c), 'Conta excluída.')} />}
    </>
  );
}

function Convites({ convites, contas, modo, fazer }) {
  const [email, setEmail] = useState('');
  const endereco = location.origin + location.pathname;
  const compartilhar = async (para) => {
    const texto = `Você foi convidado para o Meu Player. Entre com a conta Google ${para}: ${endereco}`;
    try { await (navigator.share ? navigator.share({ text: texto }) : navigator.clipboard.writeText(texto).then(() => avisar('Convite copiado. Cole na conversa com a pessoa.'))); } catch { /* a pessoa desistiu */ }
  };
  return (
    <>
      <form className="flex flex-wrap items-end gap-2 mb-4" onSubmit={async (e) => { e.preventDefault(); await fazer(convidar(email), 'Convite criado. Agora envie o endereço para a pessoa.'); setEmail(''); }}>
        <span className="flex-1 basis-60"><label className="rotulo mt-0!" htmlFor="convite">E-mail da conta Google da pessoa</label><input id="convite" type="email" required className="campo" value={email} onChange={(e) => setEmail(e.target.value)} /></span>
        <button className="bt">Convidar</button>
      </form>
      <p className="sub mb-3">{modo === 'aberto' ? 'O cadastro está aberto: qualquer pessoa entra sem convite.' : 'Quem tem convite entra direto. Quem não tem fica esperando sua aprovação.'} O app não manda e-mail; use “Enviar” para mandar pelo WhatsApp ou outro app.</p>
      {convites.map((c) => <div key={c.id} className="linha-ajuste flex-wrap"><span className="basis-52 min-w-0"><span className="block font-medium">{c.id}</span><span className="sub">{contas.some((x) => x.email === c.id) ? 'Já entrou' : 'Ainda não entrou'}</span></span><span className="flex gap-2"><button className="bt leve" onClick={() => compartilhar(c.id)}>Enviar</button><button className="bt leve" onClick={() => fazer(retirarConvite(c.id), 'Convite retirado.')}>Retirar</button></span></div>)}
    </>
  );
}

function Config({ config, fazer }) {
  const [aviso, setAviso] = useState(config.aviso);
  const recurso = (k, nome) => (e) => fazer(salvarConfig({ recursos: { ...config.recursos, [k]: e.target.checked } }, `${nome} ${e.target.checked ? 'ligado' : 'desligado'}`), 'Configuração salva.');
  return (
    <>
      <fieldset className="mb-6"><legend className="rotulo">Quem pode entrar</legend>
        {[['convite', 'Só quem eu convidar ou aprovar', 'Recomendado'], ['aberto', 'Qualquer pessoa com conta Google', 'Sem aprovação']].map(([k, nome, sub]) => (
          <label key={k} className="linha-ajuste"><span><span className="block font-medium">{nome}</span><span className="sub">{sub}</span></span><input type="radio" name="modo" className="size-6 accent-[var(--casca)]" checked={config.modo === k} onChange={() => fazer(salvarConfig({ modo: k }, nome.toLowerCase()), 'Configuração salva.')} /></label>
        ))}</fieldset>
      <Chave titulo="Google Drive" texto="Trazer, enviar e organizar arquivos" checked={config.recursos.drive} onChange={recurso('drive', 'Google Drive')} />
      <Chave titulo="Análise do som no aparelho" texto="Separar música de voz e sugerir estilos" checked={config.recursos.ia} onChange={recurso('ia', 'análise do som')} />
      <label className="rotulo mt-6!" htmlFor="aviso">Aviso para todos</label>
      <textarea id="aviso" className="campo" rows={3} maxLength={300} value={aviso} onChange={(e) => setAviso(e.target.value)} />
      <div className="flex gap-2 mt-3"><button className="bt" disabled={aviso === config.aviso} onClick={() => fazer(salvarConfig({ aviso: aviso.trim() }, aviso.trim() ? 'publicou um aviso' : 'retirou o aviso'), aviso.trim() ? 'Aviso publicado.' : 'Aviso retirado.')}>{aviso.trim() ? 'Publicar aviso' : 'Retirar aviso'}</button></div>
      <p className="sub mt-2">Cada pessoa vê o aviso na próxima vez que abrir o app.</p>
    </>
  );
}

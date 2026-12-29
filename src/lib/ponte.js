/**
 * Passa músicas de um aparelho da pessoa para outro, direto e cifrado (WebRTC).
 * O banco só guarda, por instantes, o pedido e a resposta que apresentam os dois;
 * o som não passa por servidor nenhum.
 * ponytail: sem servidor de repasse (TURN, que é pago). Em redes diferentes a ligação pode falhar; o caminho então é o Drive.
 */
import { faixa, lerAcervo, mostrarImportacao, mudarFaixas } from './acervo';
import { ler, por } from './db';
import { arquivoDaPasta, identidade, juntar } from './importar';
import { apagarPedido, lerConta, mudarPedido, novoPedido, publicarPedido, registrarErro, responderPedido, seguirPedido } from './nuvem';

const GELO = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] };
const BLOCO = 64 * 1024, CHEIO = 4 * 1024 * 1024;
const POR_VEZ = 500; // ids em um pedido: cabe com folga em um documento
const erro = (nome, texto) => Object.assign(new Error(texto), { name: nome });
const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms));

/** Espera os endereços de rede ficarem prontos, para trocar uma mensagem só de cada lado. */
const pronto = (pc) => Promise.race([dormir(3000), new Promise((ok) => {
  const ver = () => pc.iceGatheringState === 'complete' && ok();
  pc.addEventListener('icegatheringstatechange', ver); ver();
})]);

/* ---------- quem tem as músicas ---------- */
const tenhoAqui = (f) => f && (f.offline || f.locais?.some((l) => lerAcervo().pastas.find((p) => p.id === l.pasta)?.liberada));
const abrir = async (id) => { const f = faixa(id); return await ler('audios', id) || (f && await arquivoDaPasta(f)); };

async function enviar(canal, ids) {
  canal.bufferedAmountLowThreshold = CHEIO / 4;
  const folga = () => canal.bufferedAmount < CHEIO || new Promise((ok, ruim) => {
    canal.addEventListener('bufferedamountlow', ok, { once: true });
    canal.addEventListener('close', () => ruim(erro('Caiu', 'a ligação caiu')), { once: true });
  });
  for (const id of ids) {
    try {
      const arq = await abrir(id);
      if (!arq) throw erro('NotFoundError', 'sem arquivo');
      canal.send(JSON.stringify({ comeca: id, tipo: arq.type, nome: arq.name || faixa(id).nome }));
      for (let i = 0; i < arq.size; i += BLOCO) { await folga(); canal.send(await arq.slice(i, i + BLOCO).arrayBuffer()); }
      canal.send(JSON.stringify({ fim: id }));
    } catch (e) {
      if (canal.readyState !== 'open') return;
      canal.send(JSON.stringify({ falhou: id }));
    }
  }
  canal.send(JSON.stringify({ acabou: true }));
}

/** Outro aparelho da mesma conta pediu músicas. Só responde quem tem alguma; o primeiro a responder fica com o pedido. */
export async function atender(quem, pedido) {
  if (pedido.tipo === 'drive') return atenderDrive(quem, pedido).catch((e) => registrarErro('ponte-drive', e));
  const ids = (pedido.ids || []).filter((id) => tenhoAqui(faixa(id)));
  if (!ids.length) return;
  const pc = new RTCPeerConnection(GELO);
  setTimeout(() => pc.connectionState !== 'connected' && pc.close(), 40000);
  pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed') pc.close(); };
  pc.ondatachannel = ({ channel }) => {
    const ir = () => enviar(channel, ids).catch((e) => registrarErro('ponte-enviar', e));
    channel.onclose = () => pc.close();
    if (channel.readyState === 'open') ir(); else channel.onopen = ir;
  };
  try {
    await pc.setRemoteDescription({ type: 'offer', sdp: pedido.oferta });
    await pc.setLocalDescription();
    await pronto(pc);
    if (!await responderPedido(quem, pedido.oferta, pc.localDescription.sdp)) pc.close();
  } catch (e) { pc.close(); registrarErro('ponte-atender', e); }
}

/* ---------- quem pede ---------- */
let emCurso = false;
/** Traz as faixas do aparelho que as tiver e guarda aqui. Devolve quantas chegaram e quantas faltaram. */
export async function buscar(ids) {
  if (lerConta().fase !== 'dentro') throw erro('SemConta', 'Entre com a mesma conta nos dois aparelhos para passar músicas entre eles.');
  if (!navigator.onLine) throw erro('SemInternet', 'Conecte à internet para achar o outro aparelho.');
  if (emCurso) throw erro('Ocupado', 'Já há músicas chegando. Espere terminar.');
  emCurso = true;
  const r = { feitas: 0, falhas: 0, parou: false }, total = ids.length;
  const mostrar = () => mostrarImportacao({ nome: 'do outro aparelho', trazendo: true, feito: r.feitas + r.falhas, total, parar: () => { r.parou = true; r.desligar?.(); } });
  const tela = await navigator.wakeLock?.request('screen').catch(() => null); // com a tela apagada, o celular corta a ligação
  try {
    mostrar();
    for (let i = 0; i < ids.length && !r.parou; i += POR_VEZ) await umPedido(ids.slice(i, i + POR_VEZ), r, mostrar);
    r.falhas = r.parou ? 0 : total - r.feitas;
    return r;
  } catch (e) {
    if (r.parou) return r;
    if (r.feitas) return { ...r, falhas: total - r.feitas, aviso: e.message };
    throw e;
  } finally { emCurso = false; tela?.release(); mostrarImportacao(null); }
}

async function umPedido(ids, r, mostrar) {
  const pc = new RTCPeerConnection(GELO), canal = pc.createDataChannel('musicas');
  canal.binaryType = 'arraybuffer';
  let calar = () => {}, relogio, fase = 'procurando';
  try {
    await new Promise((ok, ruim) => {
      r.desligar = ok;
      const prazo = (ms) => {
        clearTimeout(relogio);
        relogio = setTimeout(() => ruim(fase === 'procurando'
          ? erro('SemResposta', 'Nenhum aparelho seu respondeu. Abra o app no computador, com a mesma conta e a pasta liberada, e deixe a janela aberta.')
          : fase === 'ligando' ? erro('SemLigacao', 'O outro aparelho respondeu, mas a ligação não abriu. Deixe os dois no mesmo Wi-Fi e, se o navegador perguntar sobre a rede local, permita.')
            : erro('Caiu', 'A ligação com o outro aparelho caiu.')), ms);
      };
      let atual = null, fila = Promise.resolve();
      const guardar = async ({ id, tipo, nome, blocos }) => {
        const blob = new Blob(blocos, { type: tipo });
        if (!ids.includes(id) || !faixa(id) || await identidade(blob) !== id) { r.falhas++; return; }
        await por('audios', id, blob);
        await juntar(blob, nome, null); // aproveita a capa que vem no arquivo
        await mudarFaixas(id, { offline: true, semPasta: false }, { local: true });
        r.feitas++;
        mostrar();
      };
      canal.onmessage = ({ data }) => {
        prazo(30000);
        if (typeof data !== 'string') { atual?.blocos.push(data); return; }
        const m = JSON.parse(data);
        if (m.comeca) atual = { id: m.comeca, tipo: m.tipo, nome: m.nome, blocos: [] };
        else if (m.falhou) { atual = null; r.falhas++; mostrar(); }
        else if (m.fim && atual) {
          const chegou = atual; atual = null;
          fila = fila.then(() => guardar(chegou)).catch((e) => ruim(e.name === 'QuotaExceededError' ? erro(e.name, 'Acabou o espaço do aparelho para o app.') : e));
        } else if (m.acabou) fila.then(ok);
      };
      canal.onopen = () => { fase = 'passando'; prazo(30000); };
      canal.onclose = () => fila.then(() => ruim(erro('Caiu', 'A ligação com o outro aparelho caiu.')));
      prazo(30000);
      (async () => {
        await pc.setLocalDescription();
        await pronto(pc);
        await publicarPedido({ ids, oferta: pc.localDescription.sdp });
        calar = seguirPedido((d) => {
          if (fase !== 'procurando' || !d?.resposta || d.oferta !== pc.localDescription.sdp) return;
          fase = 'ligando'; prazo(25000);
          pc.setRemoteDescription({ type: 'answer', sdp: d.resposta }).catch(ruim);
        });
      })().catch(ruim);
    });
  } finally { clearTimeout(relogio); calar(); canal.onclose = null; pc.close(); apagarPedido().catch(() => {}); }
}

/* ---------- mandar o outro aparelho enviar ao Drive ----------
 * Os arquivos vão do aparelho que os tem para o Drive. Aqui só passam a ordem e o acesso ao
 * Drive, cifrado com uma chave combinada entre os dois. Não depende da mesma rede. */
const CURVA = { name: 'ECDH', namedCurve: 'P-256' };
const novoPar = () => crypto.subtle.generateKey(CURVA, false, ['deriveKey']);
const publica = async (par) => JSON.stringify(await crypto.subtle.exportKey('jwk', par.publicKey));
const segredo = async (par, dela) => crypto.subtle.deriveKey({ name: 'ECDH', public: await crypto.subtle.importKey('jwk', JSON.parse(dela), CURVA, false, []) },
  par.privateKey, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
async function cifrar(chave, texto) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return JSON.stringify([[...iv], [...new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, chave, new TextEncoder().encode(texto)))]]);
}
async function decifrar(chave, texto) {
  const [iv, dados] = JSON.parse(texto).map((x) => new Uint8Array(x));
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, chave, dados));
}

let enviandoAoDrive = false;
async function atenderDrive(quem, pedido) {
  const ids = new Set((pedido.ids || []).filter((id) => tenhoAqui(faixa(id))));
  if (!ids.size) return;
  const ocupado = enviandoAoDrive;
  enviandoAoDrive = true; // antes de qualquer espera, para dois pedidos juntos não passarem
  try {
    const par = await novoPar();
    if (!await responderPedido(quem, pedido.oferta, JSON.stringify(ocupado ? { ocupado } : { chave: await publica(par) })) || ocupado) return;
    const acesso = await new Promise((ok) => {
      const fim = (v) => { calar(); clearTimeout(prazo); ok(v); };
      const calar = seguirPedido((d) => { if (!d || d.acesso) queueMicrotask(() => fim(d?.acesso)); }, quem);
      const prazo = setTimeout(fim, 60000);
    });
    if (!acesso) return;
    const drive = await import('./drive');
    drive.usarEmprestimo(await decifrar(await segredo(par, pedido.oferta), acesso));
    const plano = drive.planejar(lerAcervo().faixas).filter((p) => p.acao === 'enviar' && ids.has(p.id));
    const contar = (a) => mudarPedido(quem, { acesso: null, andamento: JSON.stringify({ total: plano.length, ...a }) });
    const r = await drive.executar(plano, (feito) => contar({ feito }).catch((e) => {
      // Quem pediu tocou em Parar: o pedido some do banco.
      if (['not-found', 'permission-denied'].includes(e.code)) throw erro('Parado', 'Envio interrompido.');
    })).catch((e) => ({ feitos: 0, falhas: 0, parou: e }));
    await contar({ feito: r.feitos, fim: true, falhas: r.falhas, aviso: r.parou?.message || null }).catch(() => {});
  } finally { if (!ocupado) enviandoAoDrive = false; }
}

/** Manda o aparelho que tem as faixas enviá-las ao Drive. Depois que ele começa, este pode até ser fechado. */
export async function mandarAoDrive(ids) {
  if (emCurso) throw erro('Ocupado', 'Já há músicas chegando. Espere terminar.');
  emCurso = true;
  const quem = novoPedido(), par = await novoPar(), oferta = await publica(par);
  let calar = () => {}, relogio;
  try {
    return await new Promise((ok, ruim) => {
      const prazo = (ms, e) => { clearTimeout(relogio); relogio = setTimeout(() => ruim(e), ms); };
      let mandei = false, feito = 0;
      const mostrar = (total, nota) => mostrarImportacao({ nome: 'o envio do outro aparelho ao Drive', enviando: true, feito, total, nota, parar: () => ok({ feito, falhas: 0, aviso: 'Envio interrompido.' }) });
      mostrar(ids.length, 'Procurando o aparelho que tem as músicas.');
      prazo(30000, erro('SemResposta', 'Nenhum aparelho seu respondeu. Abra o app no computador, com a mesma conta e a pasta liberada, e deixe a janela aberta.'));
      publicarPedido({ tipo: 'drive', ids, oferta }, quem).then(() => {
        calar = seguirPedido(async (d) => {
          try {
            if (d?.resposta && !mandei) {
              mandei = true;
              const { ocupado, chave } = JSON.parse(d.resposta);
              if (ocupado) throw erro('Ocupado', 'O outro aparelho já está enviando músicas ao Drive. Espere terminar.');
              await mudarPedido(quem, { acesso: await cifrar(await segredo(par, chave), await (await import('./drive')).emprestimo()) });
            }
            if (!d?.andamento) return;
            const a = JSON.parse(d.andamento);
            if (a.fim) { ok(a); return; }
            feito = a.feito;
            prazo(15 * 6e4, erro('Caiu', 'O outro aparelho parou de responder. O que já foi enviado continua no Drive.'));
            mostrar(a.total, 'Pode fechar o app aqui. O envio continua no outro aparelho.');
          } catch (e) { ruim(e); }
        }, quem);
      }).catch(ruim);
    });
  } finally { emCurso = false; clearTimeout(relogio); calar(); mostrarImportacao(null); apagarPedido(quem).catch(() => {}); }
}

/**
 * Conta, separação entre usuários e sincronização.
 *
 * O servidor é só o Firebase (login e banco), no plano gratuito: quem decide o
 * que cada um pode é o firestore.rules, não esta tela. Os arquivos de áudio
 * nunca passam por aqui. O tratamento de erros de login veio do pickleball
 * (FirebaseAuthContext.jsx) e os estados de conta, do Sigo e do pickleball.
 */
import { useSyncExternalStore } from 'react';
import { consertarRemovidas, faixa, lerAcervo, porFaixas, porListas, registrarNuvem, todasAsFaixas, todasAsListas } from './acervo';

const CONFIG = { modo: 'convite', recursos: { drive: true, ia: true }, aviso: '' };
// fase: carregando | semNuvem | fora | pendente | bloqueado | dentro
let estado = { fase: 'carregando', usuario: null, admin: false, motivo: '', config: CONFIG, sincronizando: false, erroSinc: null };
const ouvintes = new Set();
const emitir = (parte) => { estado = { ...estado, ...parte }; ouvintes.forEach((f) => f()); };
export const useConta = () => useSyncExternalStore((f) => { ouvintes.add(f); return () => ouvintes.delete(f); }, () => estado);
export const lerConta = () => estado;

const EMULADOR = import.meta.env?.VITE_EMULADOR === '1';
let A, F, auth, db, configFirebase, provedor; // módulos do Firebase, carregados só quando há nuvem

/** No Firebase Hosting a configuração vem pronta neste endereço: nada fica escrito no repositório. */
async function lerConfiguracao() {
  if (EMULADOR) return { apiKey: 'demo', projectId: 'demo-player', authDomain: 'localhost', appId: 'demo' };
  try {
    const r = await fetch('/__/firebase/init.json', { signal: AbortSignal.timeout(6000) });
    if (r.ok && r.headers.get('content-type')?.includes('json')) {
      const c = await r.json();
      if (c.apiKey && c.projectId) { localStorage.setItem('firebase', JSON.stringify(c)); return c; }
    }
  } catch { /* sem internet: usa a última que funcionou */ }
  return JSON.parse(localStorage.getItem('firebase') || 'null');
}
export const chaveDoGoogle = () => ({ chave: configFirebase?.apiKey, projeto: configFirebase?.messagingSenderId });

export async function iniciarNuvem() {
  configFirebase = await lerConfiguracao();
  if (!configFirebase) return emitir({ fase: 'semNuvem' });
  const app = (await import('firebase/app')).initializeApp(configFirebase);
  [A, F] = await Promise.all([import('firebase/auth'), import('firebase/firestore')]);
  auth = A.getAuth(app);
  auth.languageCode = 'pt-BR';
  db = F.getFirestore(app);
  if (EMULADOR) {
    A.connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    F.connectFirestoreEmulator(db, '127.0.0.1', 8080);
    window.__entrarTeste = (email) => A.signInWithCredential(auth, A.GoogleAuthProvider.credential(JSON.stringify({ sub: email, email, email_verified: true, name: email.split('@')[0] })));
  }
  provedor = new A.GoogleAuthProvider();
  A.onAuthStateChanged(auth, (u) => (u ? abrirConta(u) : fecharConta()));
}

/* ---------- entrar e sair ---------- */
const ERROS = {
  'auth/popup-closed-by-user': 'A janela do Google foi fechada antes de terminar.',
  'auth/cancelled-popup-request': 'A janela do Google foi fechada antes de terminar.',
  'auth/popup-blocked': 'O navegador bloqueou a janela do Google. Libere os pop-ups e tente de novo.',
  'auth/network-request-failed': 'Sem conexão com o Google. Confira a internet.',
  'auth/unauthorized-domain': 'Este endereço ainda não está autorizado no Firebase.',
  'auth/operation-not-allowed': 'O login com Google ainda não foi ligado no Firebase.',
  'auth/configuration-not-found': 'O login com Google ainda não foi ligado no Firebase.',
  'auth/user-disabled': 'Esta conta foi desativada.',
  'auth/user-mismatch': 'Escolha a mesma conta Google com que você entrou no app.',
};
export const textoDoErro = (e) => ERROS[e?.code] || (e?.code === 'permission-denied' ? 'O banco de dados recusou esta ação.' : 'Não deu certo. Tente de novo.');

export async function entrar() {
  provedor.setCustomParameters({ prompt: 'select_account' });
  await A.signInWithPopup(auth, provedor);
}
export const sair = () => A.signOut(auth);

/** Permissão mínima do Drive (drive.file): só o que o app cria ou o que a pessoa escolhe. Vale 1 hora. */
export async function autorizarDrive() {
  const p = new A.GoogleAuthProvider();
  p.addScope('https://www.googleapis.com/auth/drive.file');
  p.setCustomParameters({ login_hint: auth.currentUser.email });
  const r = await A.reauthenticateWithPopup(auth.currentUser, p);
  return A.GoogleAuthProvider.credentialFromResult(r).accessToken;
}

let largar = []; // assinaturas ativas
function fecharConta() {
  largar.forEach((f) => f()); largar = [];
  registrarNuvem(() => {});
  emitir({ fase: 'fora', usuario: null, admin: false, motivo: '', sincronizando: false, erroSinc: null });
}

const existe = async (...caminho) => (await F.getDoc(F.doc(db, ...caminho))).exists();
async function lerConfig() {
  const c = (await F.getDoc(F.doc(db, 'config', 'app'))).data() || {};
  return { ...CONFIG, ...c, recursos: { ...CONFIG.recursos, ...c.recursos } };
}

async function abrirConta(u) {
  largar.forEach((f) => f()); largar = [];
  const usuario = { uid: u.uid, nome: u.displayName || u.email, email: u.email, foto: u.photoURL };
  const lembrada = JSON.parse(localStorage.getItem(`conta:${u.uid}`) || 'null');
  // Sem internet, vale o último estado conhecido: a música não pode depender da rede.
  if (lembrada?.fase === 'dentro') emitir({ ...lembrada, usuario });
  try {
    const eu = F.doc(db, 'users', u.uid), email = u.email.toLowerCase();
    let perfil = (await F.getDoc(eu)).data();
    const config = await lerConfig();
    if (!perfil) {
      // Só o e-mail definido na publicação consegue gravar isto; para os demais a regra recusa.
      await F.setDoc(F.doc(db, 'admins', u.uid), { desde: F.serverTimestamp() }).catch(() => {});
    }
    const admin = await existe('admins', u.uid);
    const podeEntrar = async () => admin || config.modo === 'aberto' || await existe('convites', email);
    if (!perfil) {
      perfil = { nome: usuario.nome, email, status: await podeEntrar() ? 'ativo' : 'pendente' };
      await F.setDoc(eu, { ...perfil, criado: F.serverTimestamp(), visto: F.serverTimestamp() });
    } else if (perfil.status === 'pendente' && await podeEntrar()) {
      perfil.status = 'ativo';
      await F.updateDoc(eu, { status: 'ativo' });
    }
    if (auth.currentUser?.uid !== u.uid) return;
    const fase = { ativo: 'dentro', pendente: 'pendente' }[perfil.status] || 'bloqueado';
    localStorage.setItem(`conta:${u.uid}`, JSON.stringify({ fase, admin, config, motivo: perfil.motivo || '' }));
    emitir({ fase, usuario, admin, config, motivo: perfil.motivo || '' });
    // Bloqueio e liberação valem na hora, sem esperar a pessoa reabrir o app.
    largar.push(F.onSnapshot(eu, (d) => {
      const s = d.data()?.status;
      if (s && s !== perfil.status) { perfil.status = s; abrirConta(u); }
    }, () => {}));
    if (fase === 'dentro') F.updateDoc(eu, { visto: F.serverTimestamp() }).catch(() => {});
  } catch (e) {
    if (auth.currentUser?.uid !== u.uid) return;
    if (!lembrada) emitir({ fase: 'fora', usuario: null, motivo: navigator.onLine ? textoDoErro(e) : 'Conecte à internet para entrar pela primeira vez.' });
    else emitir({ ...lembrada, usuario });
  }
}

/* ---------- sincronizar ---------- */
const CAMPOS = ['titulo', 'artista', 'album', 'genero', 'numero', 'ano', 'duracao', 'tamanho', 'nome', 'tipo', 'tipoFixo', 'motivo', 'favorita', 'tocadas', 'ultima', 'posicao', 'adicionada', 'driveId', 'driveLugar', 'removida', 'u'];
const CAMPOS_LISTA = ['id', 'nome', 'ids', 'criada', 'removida', 'u'];
const so = (campos, x) => Object.fromEntries(campos.filter((c) => x[c] !== undefined).map((c) => [c, x[c]]));
/** Um documento por música custaria milhares de leituras a cada abertura; 16 grupos custam 16. */
export const GRUPOS = [...'0123456789abcdef'].map((c) => `f${c}`);
export const DOCUMENTOS = [...GRUPOS, 'listas'];
const grupoDe = (id) => `f${id.at(-1)}`;

/** O que mudou aqui e ainda não foi enviado, dividido por documento. */
export function separarEnvio(faixas, listas) {
  const docs = {};
  const por = (doc, campo, id, valor) => { ((docs[doc] ??= { [campo]: {} })[campo])[id] = valor; };
  for (const f of faixas) if ((f.u || 0) > (f.s || 0)) por(grupoDe(f.id), 'faixas', f.id, so(CAMPOS, f));
  for (const l of listas) if ((l.u || 0) > (l.s || 0)) por('listas', 'listas', l.id, so(CAMPOS_LISTA, l));
  return docs;
}
/** Vale a mudança mais recente. O que é só deste aparelho (pasta, offline, capa) é preservado. */
export function juntarRecebidas(recebidas, atual) {
  return Object.entries(recebidas || {}).filter(([id, r]) => r.u > (atual(id)?.u || 0))
    .map(([id, r]) => ({ locais: [], ...atual(id), ...r, id, s: r.u }));
}

let enviando = false, relogio = null;
async function enviar() {
  if (enviando || estado.fase !== 'dentro' || !navigator.onLine || lerAcervo().dono !== estado.usuario.uid) return;
  const uid = estado.usuario.uid;
  const docs = separarEnvio(todasAsFaixas(), todasAsListas());
  if (!Object.keys(docs).length) return;
  enviando = true;
  emitir({ sincronizando: true });
  try {
    for (const [doc, dados] of Object.entries(docs)) {
      await F.setDoc(F.doc(db, 'users', uid, 'dados', doc), dados, { merge: true });
      if (lerAcervo().dono !== uid) return;
      if (dados.faixas) await porFaixas(Object.entries(dados.faixas).map(([id, e]) => ({ ...faixa(id), s: e.u })), { daNuvem: true });
      if (dados.listas) await porListas(todasAsListas().filter((l) => dados.listas[l.id]).map((l) => ({ ...l, s: dados.listas[l.id].u })), { daNuvem: true });
    }
    F.updateDoc(F.doc(db, 'users', uid), { faixas: lerAcervo().faixas.length, bytes: lerAcervo().faixas.reduce((s, f) => s + (f.tamanho || 0), 0) }).catch(() => {});
    emitir({ erroSinc: null });
  } catch (e) { emitir({ erroSinc: textoDoErro(e) }); registrarErro('sincronizar', e); } finally {
    enviando = false;
    emitir({ sincronizando: false });
  }
  if (!estado.erroSinc) agendar(); // o que mudou durante o envio
}
const agendar = () => { clearTimeout(relogio); relogio = setTimeout(enviar, 4000); };

/** Liga depois que o acervo da conta estiver aberto. */
export function sincronizar() {
  if (estado.fase !== 'dentro') return;
  const uid = estado.usuario.uid;
  registrarNuvem(agendar);
  let fila = Promise.resolve();
  largar.push(F.onSnapshot(F.collection(db, 'users', uid, 'dados'), (s) => {
    const mudadas = s.docChanges().filter((c) => c.type !== 'removed').map((c) => c.doc.data());
    fila = fila.then(async () => {
      if (lerAcervo().dono !== uid) return;
      for (const d of mudadas) {
        await porFaixas(juntarRecebidas(d.faixas, faixa), { daNuvem: true });
        await consertarRemovidas();
        const listas = new Map(todasAsListas().map((l) => [l.id, l]));
        await porListas(juntarRecebidas(d.listas, (id) => listas.get(id)), { daNuvem: true });
      }
    }).catch((e) => registrarErro('receber', e));
  }, (e) => registrarErro('receber', e)));
  largar.push(ouvirPedidos(uid));
  window.addEventListener('online', agendar);
  largar.push(() => window.removeEventListener('online', agendar));
  agendar();
}

/* ---------- apresentar dois aparelhos da mesma conta (ponte.js) ---------- */
const APARELHO = globalThis.localStorage?.aparelho || crypto.randomUUID();
if (globalThis.localStorage) localStorage.aparelho = APARELHO;
const ponte = (quem = APARELHO) => F.doc(db, 'users', estado.usuario.uid, 'ponte', quem);
export const novoPedido = () => `${APARELHO}-${Date.now()}`; // ordem longa: não pode se misturar com a seguinte
export const publicarPedido = (dados, quem) => F.setDoc(ponte(quem), { ...dados, resposta: null, quando: F.serverTimestamp() });
export const mudarPedido = (quem, dados) => F.updateDoc(ponte(quem), { ...dados, quando: F.serverTimestamp() });
export const seguirPedido = (f, quem) => F.onSnapshot(ponte(quem), (d) => f(d.data()), () => {});
export const apagarPedido = (quem) => F.deleteDoc(ponte(quem));
/** Só o primeiro que responder fica com o pedido. */
export const responderPedido = (quem, oferta, resposta) => F.runTransaction(db, async (t) => {
  const d = (await t.get(ponte(quem))).data();
  if (!d || d.resposta || d.oferta !== oferta) return false;
  t.update(ponte(quem), { resposta });
  return true;
});
/** Um envio ao Drive por vez em toda a conta, seja qual for o aparelho ou a janela. A vez vence sozinha se o app fechar no meio. */
export const VEZ_VENCE = 5 * 6e4;
export const pegarVez = (dono) => F.runTransaction(db, async (t) => {
  const d = (await t.get(ponte('vez'))).data();
  if (d && d.oferta !== dono && Date.now() - d.quando.toMillis() < VEZ_VENCE) return false;
  t.set(ponte('vez'), { ids: [], oferta: dono, resposta: 'vez', quando: F.serverTimestamp() });
  return true;
});
export const soltarVez = () => F.deleteDoc(ponte('vez'));
function ouvirPedidos(uid) {
  const vistos = new Set();
  return F.onSnapshot(F.collection(db, 'users', uid, 'ponte'), (s) => s.docChanges().forEach(({ type, doc }) => {
    const d = doc.data();
    if (type === 'removed' || !d.quando) return;
    // Pedido esquecido por um aparelho que fechou no meio: sai do banco. A folga cobre relógios desacertados.
    if (Math.abs(Date.now() - d.quando.toMillis()) > 10 * 6e4) { F.deleteDoc(doc.ref).catch(() => {}); return; }
    if (doc.id.startsWith(APARELHO) || d.resposta || vistos.has(d.oferta)) return;
    vistos.add(d.oferta);
    import('./ponte').then((p) => p.atender(doc.id, d));
  }), () => {});
}

/* ---------- erros para o suporte: nunca levam nome de música ---------- */
let enviados = 0;
export function registrarErro(onde, e) {
  if (estado.fase !== 'dentro' || !navigator.onLine || enviados++ > 10) return;
  F.addDoc(F.collection(db, 'erros'), {
    uid: estado.usuario.uid, onde: String(onde).slice(0, 60), codigo: String(e?.code || e?.name || 'Erro').slice(0, 80),
    aparelho: navigator.userAgent.slice(0, 200), quando: F.serverTimestamp(),
  }).catch(() => {});
}

/* ---------- a própria conta ---------- */
export async function excluirMinhaConta() {
  const { uid } = estado.usuario;
  await A.reauthenticateWithPopup(auth.currentUser, provedor);
  largar.forEach((f) => f()); largar = [];
  registrarNuvem(() => {});
  const pedidos = await F.getDocs(F.collection(db, 'users', uid, 'ponte')).catch(() => ({ docs: [] })); // conta sem liberação não tem nenhum
  await Promise.all(pedidos.docs.map((d) => F.deleteDoc(d.ref)));
  await apagarDados(uid);
  localStorage.removeItem(`conta:${uid}`);
  await A.deleteUser(auth.currentUser);
}
async function apagarDados(uid) {
  const lote = F.writeBatch(db);
  DOCUMENTOS.forEach((d) => lote.delete(F.doc(db, 'users', uid, 'dados', d)));
  lote.delete(F.doc(db, 'users', uid));
  await lote.commit();
}

/* ---------- painel do admin: cada ação grava junto o seu registro ---------- */
const listar = async (nome, campo, max = 500) => (await F.getDocs(F.query(F.collection(db, nome), F.orderBy(campo, 'desc'), F.limit(max))))
  .docs.map((d) => ({ id: d.id, ...d.data(), [campo]: d.data()[campo]?.toMillis?.() || 0 }));
export const listarContas = async () => (await listar('users', 'criado')).map((c) => ({ ...c, visto: c.visto?.toMillis?.() || c.visto || 0 }));
export const listarConvites = () => listar('convites', 'quando');
export const listarHistorico = () => listar('historico', 'quando', 100);
export const listarErros = () => listar('erros', 'quando', 100);

async function agir(acao, alvo, fazer) {
  const lote = F.writeBatch(db);
  fazer(lote);
  lote.set(F.doc(F.collection(db, 'historico')), { acao, alvo, por: estado.usuario.uid, quem: estado.usuario.nome, quando: F.serverTimestamp() });
  await lote.commit();
}
export const convidar = (email) => { email = email.trim().toLowerCase(); return agir('Convidou', email, (l) => l.set(F.doc(db, 'convites', email), { quando: F.serverTimestamp() })); };
export const retirarConvite = (email) => agir('Retirou o convite de', email, (l) => l.delete(F.doc(db, 'convites', email)));
export const mudarConta = (c, status, motivo = '') => agir({ ativo: c.status === 'pendente' ? 'Aprovou' : 'Reativou', bloqueado: 'Bloqueou' }[status], c.email, (l) => l.update(F.doc(db, 'users', c.id), { status, motivo }));
export const excluirConta = (c) => agir('Excluiu', c.email, (l) => {
  DOCUMENTOS.forEach((d) => l.delete(F.doc(db, 'users', c.id, 'dados', d)));
  l.delete(F.doc(db, 'users', c.id));
  l.delete(F.doc(db, 'convites', c.email));
});
export async function salvarConfig(parte, descricao) {
  const config = { ...estado.config, ...parte };
  await agir('Mudou as configurações:', descricao, (l) => l.set(F.doc(db, 'config', 'app'), config));
  emitir({ config });
}

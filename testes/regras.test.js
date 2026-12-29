// Prova da separação entre usuários, contra o emulador do Firestore: npm run test:regras
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { assertFails as nega, assertSucceeds as deixa, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, deleteDoc, doc, getDoc, getDocs, serverTimestamp, setDoc, updateDoc, writeBatch } from 'firebase/firestore';

let amb;
const como = (uid, extra = {}) => amb.authenticatedContext(uid, { email: `${uid}@x.com`, email_verified: true, ...extra }).firestore();
const semRegras = (f) => amb.withSecurityRulesDisabled((c) => f(c.firestore()));
const perfil = (uid, status) => ({ nome: uid, email: `${uid}@x.com`, status, criado: serverTimestamp(), visto: serverTimestamp() });

beforeAll(async () => {
  amb = await initializeTestEnvironment({ projectId: 'demo-player', firestore: { rules: readFileSync('firestore.rules', 'utf8').replaceAll('EMAIL_DO_ADMIN', 'dono@x.com') } });
});
afterAll(() => amb.cleanup());
beforeEach(async () => {
  await amb.clearFirestore();
  await semRegras(async (db) => {
    await setDoc(doc(db, 'admins/dono'), {});
    for (const [u, s] of [['dono', 'ativo'], ['ana', 'ativo'], ['bia', 'ativo'], ['preso', 'bloqueado'], ['espera', 'pendente']]) {
      await setDoc(doc(db, 'users', u), { nome: u, email: `${u}@x.com`, status: s, visto: new Date(), criado: new Date() });
      await setDoc(doc(db, 'users', u, 'dados', 'f0'), { faixas: { a0: { titulo: 'segredo' } } });
    }
  });
});

it('cada pessoa lê e grava só o próprio acervo', async () => {
  await deixa(getDoc(doc(como('ana'), 'users/ana/dados/f0')));
  await deixa(setDoc(doc(como('ana'), 'users/ana/dados/f1'), { faixas: { b1: { titulo: 'x' } } }, { merge: true }));
  await nega(getDoc(doc(como('bia'), 'users/ana/dados/f0')));
  await nega(getDocs(collection(como('bia'), 'users/ana/dados')));
  await nega(setDoc(doc(como('bia'), 'users/ana/dados/f0'), { faixas: {} }));
  await nega(deleteDoc(doc(como('bia'), 'users/ana/dados/f0')));
  await nega(getDoc(doc(como('bia'), 'users/ana')));
  await nega(getDocs(collection(como('bia'), 'users')));
  await nega(getDoc(doc(amb.unauthenticatedContext().firestore(), 'users/ana/dados/f0')));
});

it('só a própria pessoa liga dois aparelhos dela', async () => {
  const pedido = { ids: ['a0'], oferta: 'x', resposta: null, quando: serverTimestamp() };
  await deixa(setDoc(doc(como('ana'), 'users/ana/ponte/celular'), pedido));
  await deixa(updateDoc(doc(como('ana'), 'users/ana/ponte/celular'), { resposta: 'y' }));
  await nega(getDoc(doc(como('bia'), 'users/ana/ponte/celular')));
  await nega(setDoc(doc(como('bia'), 'users/ana/ponte/pc'), pedido));
  await nega(updateDoc(doc(como('dono'), 'users/ana/ponte/celular'), { resposta: 'z' }));
  await nega(getDocs(collection(como('dono'), 'users/ana/ponte')));
  await nega(setDoc(doc(como('ana'), 'users/ana/ponte/celular'), { ...pedido, outro: 1 }));
});

it('o admin cuida das contas, mas não lê o acervo', async () => {
  await deixa(getDocs(collection(como('dono'), 'users')));
  await nega(getDoc(doc(como('dono'), 'users/ana/dados/f0')));
  await deixa(updateDoc(doc(como('dono'), 'users/ana'), { status: 'bloqueado', motivo: 'teste' }));
  await nega(getDoc(doc(como('ana'), 'users/ana/dados/f0')));
  await nega(updateDoc(doc(como('dono'), 'users/dono'), { status: 'bloqueado', motivo: '' }));
  const db = como('dono'), lote = writeBatch(db);
  lote.delete(doc(db, 'users/bia/dados/f0')); lote.delete(doc(db, 'users/bia'));
  await deixa(lote.commit());
});

it('ninguém se promove nem se desbloqueia', async () => {
  await nega(setDoc(doc(como('ana'), 'admins/ana'), {}));
  await nega(setDoc(doc(como('falso', { email: 'dono@x.com', email_verified: false }), 'admins/falso'), {}));
  await deixa(setDoc(doc(como('novo', { email: 'dono@x.com' }), 'admins/novo'), { desde: serverTimestamp() }));
  await nega(updateDoc(doc(como('preso'), 'users/preso'), { status: 'ativo' }));
  await nega(deleteDoc(doc(como('preso'), 'users/preso')));
  await nega(getDoc(doc(como('preso'), 'users/preso/dados/f0')));
  await nega(updateDoc(doc(como('ana'), 'users/ana'), { status: 'pendente' }));
  await nega(setDoc(doc(como('ana'), 'config/app'), { modo: 'aberto' }));
  await nega(setDoc(doc(como('ana'), 'convites/z@x.com'), {}));
});

it('sem convite a conta espera aprovação; com convite entra', async () => {
  const caio = como('caio');
  await nega(setDoc(doc(caio, 'users/caio'), perfil('caio', 'ativo')));
  await deixa(setDoc(doc(caio, 'users/caio'), perfil('caio', 'pendente')));
  await nega(setDoc(doc(caio, 'users/caio/dados/f0'), { faixas: {} }));
  await nega(updateDoc(doc(caio, 'users/caio'), { status: 'ativo' }));
  await deixa(setDoc(doc(como('dono'), 'convites/caio@x.com'), { quando: serverTimestamp() }));
  await deixa(updateDoc(doc(caio, 'users/caio'), { status: 'ativo' }));
  await deixa(setDoc(doc(caio, 'users/caio/dados/f0'), { faixas: {} }));
});

it('cadastro aberto deixa entrar direto', async () => {
  await deixa(setDoc(doc(como('dono'), 'config/app'), { modo: 'aberto' }));
  await deixa(setDoc(doc(como('caio'), 'users/caio'), perfil('caio', 'ativo')));
  await nega(setDoc(doc(como('eva'), 'users/ze'), perfil('eva', 'ativo')));
});

it('histórico não se apaga e erros só o admin lê', async () => {
  const dono = como('dono');
  await deixa(setDoc(doc(dono, 'historico/1'), { por: 'dono', acao: 'x', quando: serverTimestamp() }));
  await nega(deleteDoc(doc(dono, 'historico/1')));
  await nega(getDoc(doc(como('ana'), 'historico/1')));
  const e = { uid: 'ana', onde: 'x', codigo: 'y', aparelho: 'z', quando: serverTimestamp() };
  await deixa(setDoc(doc(como('ana'), 'erros/1'), e));
  await nega(setDoc(doc(como('ana'), 'erros/2'), { ...e, uid: 'bia' }));
  await nega(getDoc(doc(como('ana'), 'erros/1')));
  expect((await getDoc(doc(dono, 'erros/1'))).exists()).toBe(true);
});

// Prepara a publicação sem escrever o e-mail do admin no repositório, que é público.
// EMAIL_ADMIN=alguem@exemplo.com node ferramentas/preparar.mjs
// Gera firestore.publicar.rules e firebase.publicar.json, os dois fora do git.
import { readFileSync, writeFileSync } from 'node:fs';

const email = (process.env.EMAIL_ADMIN || '').trim().toLowerCase();
if (!/^[^\s@'"\\]+@[^\s@'"\\]+\.[^\s@'"\\]+$/.test(email)) {
  console.error('Defina EMAIL_ADMIN com o e-mail da conta Google que será a administradora.');
  process.exit(1);
}
writeFileSync('firestore.publicar.rules', readFileSync('firestore.rules', 'utf8').replaceAll('EMAIL_DO_ADMIN', email));
const config = JSON.parse(readFileSync('firebase.json', 'utf8'));
config.firestore.rules = 'firestore.publicar.rules';
// Liga o login com Google; o e-mail aparece como contato na tela de permissão.
config.auth = { providers: { googleSignIn: { oAuthBrandDisplayName: 'Meu Player', supportEmail: email } } };
writeFileSync('firebase.publicar.json', JSON.stringify(config, null, 2));
console.log('Pronto: firebase.publicar.json');

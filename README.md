# Meu Player

Aplicativo para organizar e ouvir as músicas e os áudios do seu celular e do seu Google Drive. Abre no navegador, pode ser instalado e toca sem internet.

- Lê uma pasta do aparelho e separa músicas de áudios (gravações, mensagens de voz). O que ficar em dúvida vai para "A classificar", e a sua escolha sempre vale mais.
- Organiza por artista, álbum, gênero e pasta, com busca, filtros, favoritas, playlists e aviso de repetidas.
- Player com linha do tempo, repetição de faixa, de fila ou de trecho, velocidade e timer.
- Guarda faixas dentro do app para ouvir sem internet.
- Passa músicas direto de um aparelho para outro da mesma conta, com o app aberto nos dois.
- Do celular, manda o computador aberto enviar as músicas dele ao Drive.
- Analisa o som no próprio aparelho (modelo YAMNet) para separar voz de música, sugerir estilos e achar músicas parecidas. Nenhum som sai do aparelho.
- Toca rádios do mundo todo pela internet, na aba Descobrir, com o catálogo público do [Radio Browser](https://www.radio-browser.info).
- Traz e organiza músicas no Google Drive da pessoa, com prévia antes e opção de desfazer depois.
- Contas com login do Google. O acervo de cada pessoa é separado do das outras. O administrador aprova, convida e bloqueia contas, mas não vê o acervo de ninguém.

## Como funciona

React, Vite e Tailwind, com Firebase (login, Firestore e Hosting) no plano gratuito. Não há servidor próprio: quem decide o que cada conta pode fazer é o [`firestore.rules`](firestore.rules).

| Pasta | O que tem |
| --- | --- |
| `src/lib` | Regras de organização, banco do aparelho, player, importação, nuvem, Drive e análise do som |
| `src/telas` | As telas |
| `testes` | Regras de segurança, telas e contas |
| `ferramentas` | Ícones e preparação da publicação |

Os arquivos de áudio ficam no aparelho ou no Drive da pessoa e nunca passam pelo Firebase. Entre dois aparelhos da mesma conta, eles vão direto por WebRTC, e o banco guarda por instantes só o pedido e a resposta da ligação. Sem servidor de repasse (TURN), a ligação pode falhar entre redes diferentes. O banco guarda só nomes, playlists e favoritas, para o acervo aparecer em outro aparelho.

## Rodar

```bash
npm ci
npm run dev      # sem Firebase por perto, o app funciona no modo "só neste aparelho"
npm test         # regras de organização
npx firebase-tools@14 --version   # os dois testes abaixo usam o Firebase CLI e Java
npm run test:regras   # separação entre usuários
npm run test:conta    # login, dois aparelhos, admin e Drive simulado
bash testes/sons.sh && npm run build && npm run test:tela   # o app inteiro em um celular simulado
npm run test:radios   # a aba Descobrir, com rádios simuladas
```

`test:tela`, `test:radios` e `test:conta` precisam do Playwright instalado e dos áudios criados por `testes/sons.sh` (que usa o ffmpeg).

## Publicar

O repositório é público, então o e-mail do administrador entra só na hora de publicar, em arquivos que o git ignora:

```bash
npm ci && npm run build
EMAIL_ADMIN=voce@exemplo.com node ferramentas/preparar.mjs
firebase deploy --config firebase.publicar.json --project SEU_PROJETO --only auth,firestore,hosting
```

Esse comando também liga o login com Google. Para o Google Drive, ative também as APIs "Google Drive API" e "Google Picker API". A primeira pessoa que entrar com o e-mail do administrador vira administradora.

A configuração do Firebase é lida do próprio Hosting (`/__/firebase/init.json`), por isso não há chaves no código.

## Limites conhecidos

- O navegador do Android pode fechar o acesso à pasta quando o app é fechado. O app avisa e reabre com um toque. Faixas guardadas no app não dependem disso.
- No iPhone o navegador não lê pastas: é preciso escolher os arquivos.
- O acesso ao Google Drive dura uma hora e se renova com um toque.
- O app só enxerga no Drive o que ele criou ou o que a pessoa marcou.

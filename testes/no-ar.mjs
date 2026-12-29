// Confere o app publicado no Chrome instalado, com perfil vazio: node testes/no-ar.mjs https://SEU_PROJETO.web.app CAMINHO_DO_CHROME
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [url, chrome] = process.argv.slice(2);
const nav = spawn(chrome, ['--headless=new', '--remote-debugging-port=9377', `--user-data-dir=${mkdtempSync(join(tmpdir(), 'meu-player-'))}`, '--window-size=1024,768', 'about:blank'], { stdio: 'ignore' });
const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms));
try {
  let aba;
  for (let i = 0; i < 40 && !aba; i++) { await dormir(250); aba = (await fetch('http://127.0.0.1:9377/json').then((r) => r.json()).catch(() => [])).find((a) => a.type === 'page'); }
  const ws = new WebSocket(aba.webSocketDebuggerUrl), espera = new Map();
  await new Promise((ok) => { ws.onopen = ok; });
  let n = 0;
  ws.onmessage = (m) => { const d = JSON.parse(m.data); espera.get(d.id)?.(d.result); };
  const cdp = (method, params = {}) => new Promise((ok) => { espera.set(++n, ok); ws.send(JSON.stringify({ id: n, method, params })); });
  const js = async (expression) => (await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result.value;
  await cdp('Network.enable');
  await cdp('Page.navigate', { url });
  await dormir(4000);
  console.log('com internet:', await js("document.querySelector('h1')?.textContent"));
  console.log('modo sem internet instalado:', await js("Promise.race([navigator.serviceWorker.ready.then(() => true), new Promise((ok) => setTimeout(() => ok(false), 15000))])"));
  await dormir(1500);
  await cdp('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
  await cdp('Page.reload');
  await dormir(9000);
  console.log('sem internet:', await js("document.querySelector('h1')?.textContent"));
} finally { nav.kill(); }

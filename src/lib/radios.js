/** Rádios da internet, pelo catálogo público Radio Browser: sem chave e sem cadastro. */

export const POR_VEZ = 40;
const RESERVA = ['de1.api.radio-browser.info', 'fi1.api.radio-browser.info'];
let servidores = null;

const pegar = async (url, ms = 8000) => {
  const r = await fetch(url, { signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(`catálogo ${r.status}`);
  return r.json();
};
/** O catálogo é mantido por voluntários: pede a lista do dia e sorteia, para dividir o peso. */
async function listarServidores() {
  const nomes = await pegar('https://all.api.radio-browser.info/json/servers', 5000).then((l) => l.map((s) => s.name), () => []);
  return [...new Set([...nomes.sort(() => Math.random() - 0.5), ...RESERVA])];
}
async function consultar(caminho) {
  servidores ??= await listarServidores();
  let erro;
  for (const s of servidores.slice(0, 4)) {
    try {
      const r = await pegar(`https://${s}${caminho}`);
      servidores = [s, ...servidores.filter((x) => x !== s)]; // fica com o que respondeu
      return r;
    } catch (e) { erro = e; }
  }
  servidores = null;
  throw erro;
}

const https = (u) => (/^https:\/\//i.test(u || '') ? u : null);
/** Do catálogo para o formato que o player entende. Devolve null para o que o navegador não toca. */
export function lerRadio(r, tocaHls = false) {
  const radio = https(r.url_resolved);
  if (!radio || !r.stationuuid || !r.name?.trim() || (r.hls && !tocaHls)) return null;
  const estilos = (r.tags || '').split(',').map((t) => t.trim()).filter(Boolean).slice(0, 2).join(', ');
  return {
    id: `radio:${r.stationuuid}`, radio, tipo: 'musica', duracao: 0, album: '',
    titulo: r.name.trim().slice(0, 120), artista: [r.state?.trim() || r.country, estilos].filter(Boolean).join(' · ') || 'Rádio', imagem: https(r.favicon),
  };
}

/** `estilo` pode ter várias grafias separadas por vírgula: para o catálogo, forro e forró são estilos diferentes. */
export async function buscarRadios({ nome = '', estilo = '', pais = '', pular = 0 }) {
  const paginas = await Promise.all(estilo.split(',').map((tag) => buscarPagina({ nome, tag, pais, pular })));
  const tocaHls = !!new Audio().canPlayType('application/vnd.apple.mpegurl');
  return {
    radios: paginas.flat().sort((a, b) => b.clickcount - a.clickcount).map((x) => lerRadio(x, tocaHls)).filter(Boolean),
    tem: paginas.some((p) => p.length === POR_VEZ),
  };
}
function buscarPagina({ nome, tag, pais, pular }) {
  const q = new URLSearchParams({ hidebroken: 'true', is_https: 'true', order: 'clickcount', reverse: 'true', limit: POR_VEZ, offset: pular });
  if (nome) q.set('name', nome);
  if (tag) q.set('tag', tag);
  if (pais) q.set('countrycode', pais);
  return consultar(`/json/stations/search?${q}`);
}

/** O catálogo pede este aviso a cada rádio ligada; é o que ordena as mais ouvidas. */
export const contarOuvinte = (f) => { consultar(`/json/url/${f.id.slice(6)}`).catch(() => {}); };

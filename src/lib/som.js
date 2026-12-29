/** Análise do som no próprio aparelho: a onda da faixa e o reconhecimento de música, voz e estilo. */
import { useEffect, useState } from 'react';
import { faixa, lerAcervo, mudarFaixas } from './acervo';
import { ler, por } from './db';
import { arquivoDaPasta } from './importar';
import { classificar } from './organizar';

const LIMITE = 30e6; // acima disso, decodificar ocuparia memória demais no celular
const decodificar = async (blob, taxa) => (await new OfflineAudioContext(1, 1, taxa).decodeAudioData(await blob.arrayBuffer()));

/* ---------- onda ---------- */
const BARRAS = 72;
export function calcularOnda(som, barras = BARRAS) {
  const passo = Math.max(1, Math.floor(som.length / barras)), r = new Float32Array(barras);
  let maior = 0;
  for (let b = 0; b < barras; b++) {
    let soma = 0, n = 0;
    for (let i = b * passo; i < Math.min(som.length, (b + 1) * passo); i += 4) { soma += som[i] * som[i]; n++; }
    r[b] = Math.sqrt(soma / (n || 1));
    maior = Math.max(maior, r[b]);
  }
  return Uint8Array.from(r, (x) => Math.round((maior ? x / maior : 0) * 100));
}
/** O desenho real da faixa que está tocando. Calculado uma vez e guardado. */
export function useOnda(id) {
  const [onda, setOnda] = useState(null);
  useEffect(() => {
    let vivo = true;
    setOnda(null);
    if (!id) return;
    (async () => {
      const pronta = await ler('ondas', id);
      if (pronta) return vivo && setOnda(pronta);
      const f = faixa(id);
      const blob = await ler('audios', id) || await arquivoDaPasta(f);
      if (!vivo || !blob || blob.size > LIMITE) return;
      const nova = calcularOnda((await decodificar(blob, 8000)).getChannelData(0));
      await por('ondas', id, nova);
      if (vivo) setOnda(nova);
    })().catch(() => {});
    return () => { vivo = false; };
  }, [id]);
  return onda;
}

/* ---------- IA (YAMNet, 4 MB, roda no aparelho; nenhum som sai dele) ---------- */
const ESTILOS = {
  'Rock music': 'Rock', 'Heavy metal': 'Metal', 'Punk rock': 'Punk', 'Progressive rock': 'Rock', 'Rock and roll': 'Rock', 'Psychedelic rock': 'Rock',
  'Pop music': 'Pop', 'Hip hop music': 'Hip hop', Rapping: 'Hip hop', Beatboxing: 'Hip hop', Reggae: 'Reggae', Country: 'Country', Bluegrass: 'Country',
  Funk: 'Funk', Jazz: 'Jazz', 'Swing music': 'Jazz', Disco: 'Disco', 'Classical music': 'Clássica', Opera: 'Clássica', Orchestra: 'Clássica',
  'Electronic music': 'Eletrônica', 'House music': 'Eletrônica', Techno: 'Eletrônica', Dubstep: 'Eletrônica', 'Drum and bass': 'Eletrônica', Electronica: 'Eletrônica', 'Electronic dance music': 'Eletrônica', 'Trance music': 'Eletrônica',
  'Ambient music': 'Ambiente', 'New-age music': 'Ambiente', 'Music of Latin America': 'Latina', 'Salsa music': 'Latina', Flamenco: 'Latina',
  Blues: 'Blues', 'Soul music': 'Soul', 'Rhythm and blues': 'Soul', 'Gospel music': 'Gospel', 'Christian music': 'Gospel', 'Folk music': 'Folk', Ska: 'Ska', Lullaby: 'Ninar',
  'Happy music': 'Alegre', 'Sad music': 'Triste', 'Tender music': 'Suave', 'Exciting music': 'Animada', 'Angry music': 'Intensa', 'Scary music': 'Tensa',
};

/** Junta as notas de vários trechos em: quanto é música, quanto é voz, estilos prováveis e o "retrato" do som. */
export function resumir(trechos) {
  const media = {};
  for (const t of trechos) for (const { nome, nota } of t) media[nome] = (media[nome] || 0) + nota / trechos.length;
  const max = (...n) => Math.max(0, ...n.map((x) => media[x] || 0));
  const estilos = {};
  for (const [nome, rotulo] of Object.entries(ESTILOS)) if (media[nome] >= 0.12) estilos[rotulo] = Math.max(estilos[rotulo] || 0, media[nome]);
  const sons = Object.entries(media).filter(([n, v]) => v >= 0.03 && n !== 'Music').sort((a, b) => b[1] - a[1]).slice(0, 16);
  return {
    musica: +max('Music', 'Musical instrument', 'Singing').toFixed(2),
    voz: +max('Speech', 'Narration, monologue', 'Conversation').toFixed(2),
    estilos: Object.entries(estilos).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([e]) => e),
    sons: Object.fromEntries(sons.map(([n, v]) => [n, +v.toFixed(2)])),
  };
}

let modelo = null;
export function carregarIa() {
  modelo ??= (async () => {
    const { AudioClassifier } = await import('@mediapipe/tasks-audio');
    const base = new URL('ia/', document.baseURI).href;
    return AudioClassifier.createFromOptions(
      { wasmLoaderPath: `${base}audio_wasm_internal.js`, wasmBinaryPath: `${base}audio_wasm_internal.wasm` },
      { baseOptions: { modelAssetPath: `${base}yamnet.tflite` }, scoreThreshold: 0.02 },
    );
  })().catch((e) => { modelo = null; throw e; });
  return modelo;
}

export async function analisar(blob, nome) {
  const ia = await carregarIa();
  // Um pedaço do meio basta no MP3; os outros formatos só abrem inteiros.
  const meio = /\.mp3$/i.test(nome) && blob.size > 2e6 ? blob.slice(Math.floor(blob.size / 2) - 5e5, Math.floor(blob.size / 2) + 5e5) : blob;
  if (meio.size > LIMITE) return null;
  const som = (await decodificar(meio, 16000)).getChannelData(0), trecho = 16000 * 4;
  const trechos = [];
  for (const p of som.length > trecho * 3 ? [0.2, 0.5, 0.8] : [0]) {
    const i = Math.floor(som.length * p);
    for (const r of ia.classify(som.slice(i, i + trecho), 16000)) {
      const cs = r.classifications[0]?.categories || [];
      if (cs.length) trechos.push(cs.map((c) => ({ nome: c.categoryName, nota: c.score })));
    }
  }
  return trechos.length ? resumir(trechos) : null;
}

export const faltaAnalisar = () => lerAcervo().faixas.filter((f) => !f.ia && (f.offline || f.locais?.length));
let analisando = false;
/** Analisa aos poucos, só com o app na tela, começando pelas dúvidas. */
export async function analisarAcervo(aoAndar = () => {}) {
  if (analisando) return;
  analisando = true;
  try {
    await carregarIa();
    const fila = faltaAnalisar().sort((a, b) => (b.tipo === 'duvida') - (a.tipo === 'duvida')).map((f) => f.id);
    for (const [i, id] of fila.entries()) {
      while (document.hidden) await new Promise((ok) => document.addEventListener('visibilitychange', ok, { once: true }));
      const f = faixa(id);
      if (!f || !lerAcervo().ajustes.ia) break;
      aoAndar({ feito: i, total: fila.length });
      let ia = null;
      try {
        const blob = await ler('audios', id) || await arquivoDaPasta(f);
        ia = blob && await analisar(blob, f.nome);
      } catch (e) { if (e.name === 'PastaFechada') continue; }
      await aplicarIa(id, ia || { musica: 0, voz: 0, estilos: [], sons: {}, falhou: true });
      await new Promise((ok) => setTimeout(ok, 60)); // deixa a tela respirar
    }
  } finally { analisando = false; aoAndar(null); }
}

function aplicarIa(id, ia) {
  const f = faixa(id);
  if (f.tipoFixo || ia.falhou) return mudarFaixas(id, { ia }, { local: true });
  const { tipo, motivo } = classificar({ ...f, caminho: f.locais?.[0]?.caminho, ia });
  // Só vai para a nuvem se a análise mudou a separação.
  return mudarFaixas(id, { ia, tipo, motivo }, { local: tipo === f.tipo });
}

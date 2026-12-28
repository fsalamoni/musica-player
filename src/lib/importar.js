/** Encontra as músicas e áudios do aparelho e lê o que está gravado em cada arquivo. */
import { faixa, lerAcervo, mostrarImportacao, mudarFaixas, porFaixas, porPasta, todasAsFaixas } from './acervo';
import { gravar, ler, por } from './db';
import { EXTENSOES, classificar, dadosDoNome } from './organizar';

export const podeLerPastas = () => 'showDirectoryPicker' in window;

/** Identidade pelo conteúdo: o mesmo arquivo em outra pasta, no Drive ou em outro aparelho é a mesma faixa. */
export async function identidade(blob) {
  const meio = Math.floor(blob.size / 2);
  const resumo = await crypto.subtle.digest('SHA-256', await blob.slice(meio, meio + 65536).arrayBuffer());
  return `${blob.size.toString(36)}-${[...new Uint8Array(resumo, 0, 8)].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
}

async function reduzirCapa(blob) {
  try {
    const img = await createImageBitmap(blob);
    const lado = Math.min(img.width, img.height), t = Math.min(400, lado);
    const tela = new OffscreenCanvas(t, t);
    tela.getContext('2d').drawImage(img, (img.width - lado) / 2, (img.height - lado) / 2, lado, lado, 0, 0, t, t);
    img.close();
    return await tela.convertToBlob({ type: 'image/jpeg', quality: 0.82 });
  } catch { return null; }
}
/** Guarda a capa reduzida uma vez só, mesmo que o álbum inteiro a repita. */
export async function guardarCapa(blob) {
  const chave = await identidade(blob);
  if (await ler('capas', chave)) return chave;
  const pequena = await reduzirCapa(blob);
  if (!pequena) return null;
  await por('capas', chave, pequena);
  return chave;
}

/** Duração pelo próprio navegador, para arquivos que não a informam. */
const medir = (blob) => new Promise((ok) => {
  const a = new Audio(), url = URL.createObjectURL(blob);
  const fim = (d) => { clearTimeout(t); URL.revokeObjectURL(url); ok(isFinite(d) ? d : 0); };
  const t = setTimeout(fim, 5000, 0);
  a.preload = 'metadata';
  a.onloadedmetadata = () => fim(a.duration);
  a.onerror = () => fim(0);
  a.src = url;
});

const linha = (s, max = 200) => String(s || '').replace(/\u0000/g, '').trim().slice(0, max);

/** Lê os dados do arquivo e devolve a faixa pronta, sem gravar. `caminho` inclui o nome. */
export async function lerFaixa(blob, nome, caminho = nome) {
  const { parseBlob } = await import('music-metadata');
  let tags = {}, formato = {};
  try { ({ common: tags, format: formato } = await parseBlob(blob, { duration: false })); } catch { /* arquivo sem dados: vale o nome */ }
  const doNome = dadosDoNome(nome);
  const duracao = formato.duration || await medir(blob);
  const dados = {
    titulo: linha(tags.title) || doNome.titulo,
    artista: linha(tags.artist || tags.albumartist),
    album: linha(tags.album),
    genero: linha(tags.genre?.[0], 60),
    numero: tags.track?.no || 0,
    ano: tags.year || 0,
    duracao: Math.round(duracao),
  };
  const { tipo, motivo } = classificar({ nome, caminho, ...dados });
  // Só depois de classificar: artista deduzido do nome não prova que é música.
  if (!dados.artista && !tags.title && tipo !== 'audio') dados.artista = doNome.artista;
  const figura = tags.picture?.[0];
  const capa = figura ? await guardarCapa(new Blob([figura.data], { type: figura.format })) : null;
  return { ...dados, tipo, motivo, capa, nome, tamanho: blob.size, adicionada: Date.now(), tocadas: 0, locais: [], u: Date.now() };
}

async function listar(dir) {
  const achados = [], pilha = [[dir, dir.name]];
  let puladas = 0;
  while (pilha.length) {
    const [d, onde] = pilha.pop();
    try {
      for await (const h of d.values()) {
        const caminho = `${onde}/${h.name}`;
        if (h.kind === 'directory') { if (!h.name.startsWith('.')) pilha.push([h, caminho]); } else if (EXTENSOES.test(h.name)) achados.push({ caminho, handle: h });
      }
    } catch (e) { if (d === dir) throw e; puladas++; } // subpasta protegida pelo sistema
  }
  return { achados, puladas };
}

/** Junta um lugar novo a uma faixa conhecida, ou cria a faixa. Devolve a faixa nova ou null. */
async function juntar(blob, nome, local) {
  const id = await identidade(blob);
  const existente = faixa(id);
  if (!existente) {
    const nova = { ...await lerFaixa(blob, nome, local?.caminho), id, locais: local ? [local] : [] };
    return nova;
  }
  if (local && !existente.locais?.some((l) => l.pasta === local.pasta && l.caminho === local.caminho)) {
    await mudarFaixas(id, (f) => ({ locais: [...(f.locais || []), local] }), { local: true });
  }
  // Faixa que veio da nuvem não traz a capa: aproveita a do arquivo.
  if (!existente.capa) { const { capa } = await lerFaixa(blob, nome); if (capa) await mudarFaixas(id, { capa }, { local: true }); }
  return { ...faixa(id), repetida: true };
}

let varrendo = false;
/**
 * Lê uma pasta já liberada. Só abre os arquivos novos ou alterados; grava em
 * grupos, para o que já foi lido não se perder se o app for fechado no meio.
 */
export async function varrerPasta(pasta) {
  if (varrendo) return null;
  varrendo = true;
  const r = { novas: 0, falhas: 0, total: 0, sumiram: 0, ids: [] };
  try {
    mostrarImportacao({ nome: pasta.nome, feito: 0, total: 0 });
    const { achados, puladas } = await listar(pasta.handle);
    r.total = achados.length; r.puladas = puladas;
    let lote = [], registros = [];
    const despejar = async () => {
      await porFaixas(lote); await gravar('arquivos', registros);
      r.novas += lote.length; r.ids.push(...lote.map((f) => f.id)); lote = []; registros = [];
    };
    for (const [i, { caminho, handle }] of achados.entries()) {
      try {
        const chave = `${pasta.id}|${caminho}`, antes = await ler('arquivos', chave);
        const arq = await handle.getFile();
        if (antes?.tamanho !== arq.size || antes?.modificado !== arq.lastModified) {
          if (arq.size > 0) {
            const f = await juntar(arq, arq.name, { pasta: pasta.id, caminho });
            const gemea = lote.find((x) => x.id === f.id);
            if (gemea) gemea.locais.push({ pasta: pasta.id, caminho });
            else if (!f.repetida) lote.push(f);
            registros.push([chave, { id: f.id, tamanho: arq.size, modificado: arq.lastModified }]);
          }
        }
      } catch { r.falhas++; }
      if (lote.length >= 25) await despejar();
      if (i % 5 === 0 || i === achados.length - 1) mostrarImportacao({ nome: pasta.nome, feito: i + 1, total: achados.length });
    }
    await despejar();
    // Arquivo que saiu da pasta deixa de apontar para lá; a faixa fica, com aviso, para não perder playlists.
    if (!puladas) {
      const vistos = new Set(achados.map((a) => a.caminho));
      const fora = (l) => l.pasta === pasta.id && !vistos.has(l.caminho);
      const sumidas = todasAsFaixas().filter((f) => f.locais?.some(fora));
      r.sumiram = sumidas.length;
      await mudarFaixas(sumidas.map((f) => f.id), (f) => ({ locais: f.locais.filter((l) => !fora(l)) }), { local: true });
    }
    await porPasta({ ...pasta, liberada: true, lida: Date.now(), total: achados.length });
    if (lerAcervo().ajustes.manterOffline) await guardarOffline(r.ids);
    return r;
  } finally { varrendo = false; mostrarImportacao(null); }
}

/** Abre a escolha de pasta do sistema. Devolve null se a pessoa desistir. */
export async function escolherPasta() {
  let handle;
  try { handle = await window.showDirectoryPicker({ id: 'musicas', startIn: 'music', mode: 'read' }); } catch (e) {
    if (e.name === 'AbortError') return null;
    throw e;
  }
  for (const p of lerAcervo().pastas) if (await p.handle.isSameEntry(handle)) return varrerPasta({ ...p, handle, liberada: true });
  const pasta = { id: crypto.randomUUID().slice(0, 8), nome: handle.name, handle, liberada: true };
  await porPasta(pasta);
  return varrerPasta(pasta);
}

/** Arquivos avulsos: o navegador não deixa reabri-los depois, por isso são copiados para dentro do app. */
export async function importarArquivos(arquivos) {
  const r = { novas: 0, falhas: 0, total: arquivos.length, ids: [] };
  try {
    for (const [i, arq] of arquivos.entries()) {
      mostrarImportacao({ nome: 'arquivos escolhidos', feito: i, total: arquivos.length });
      try {
        if (!EXTENSOES.test(arq.name) && !arq.type.startsWith('audio/')) throw new Error('não é áudio');
        const f = await juntar(arq, arq.name, null);
        await por('audios', f.id, new Blob([await arq.arrayBuffer()], { type: arq.type }));
        if (f.repetida) await mudarFaixas(f.id, { offline: true, removida: false });
        else { await porFaixas([{ ...f, offline: true }]); r.novas++; r.ids.push(f.id); }
      } catch (e) { if (e.name === 'QuotaExceededError') throw e; r.falhas++; }
    }
    return r;
  } finally { mostrarImportacao(null); }
}

export async function arquivoDaPasta(f) {
  let ultimo = null;
  for (const l of f.locais || []) {
    const pasta = lerAcervo().pastas.find((p) => p.id === l.pasta);
    if (!pasta) continue;
    if (!pasta.liberada) { ultimo = Object.assign(new Error('a pasta precisa ser liberada'), { name: 'PastaFechada', pasta: pasta.id }); continue; }
    try {
      const partes = l.caminho.split('/').slice(1);
      let d = pasta.handle;
      for (const p of partes.slice(0, -1)) d = await d.getDirectoryHandle(p);
      return await (await d.getFileHandle(partes.at(-1))).getFile();
    } catch (e) { ultimo = e; }
  }
  if (ultimo) throw ultimo;
  return null;
}

/** Copia para dentro do app o que estiver na pasta ou no Drive. */
export async function guardarOffline(ids) {
  const alvo = ids.map(faixa).filter((f) => f && !f.offline && !f.removida);
  let feitas = 0, falhas = 0;
  await navigator.storage?.persist?.();
  try {
    for (const [i, f] of alvo.entries()) {
      mostrarImportacao({ nome: 'para ouvir sem internet', guardando: true, feito: i, total: alvo.length });
      try {
        const { baixarDoDrive } = await import('./drive');
        const arq = await arquivoDaPasta(f).catch((e) => { if (!f.driveId) throw e; }) || (f.driveId && await baixarDoDrive(f.driveId));
        if (!arq) throw new Error('sem arquivo');
        await por('audios', f.id, new Blob([await arq.arrayBuffer()], { type: arq.type }));
        await mudarFaixas(f.id, { offline: true }, { local: true });
        feitas++;
      } catch (e) { if (e.name === 'QuotaExceededError') throw Object.assign(new Error('Acabou o espaço do aparelho para o app.'), { name: e.name }); falhas++; }
    }
  } finally { mostrarImportacao(null); }
  return { feitas, falhas };
}

export async function tirarOffline(ids) {
  // Sem pasta e sem Drive, a cópia do app é a única: não apaga.
  const pode = ids.map(faixa).filter((f) => f?.offline && (f.locais?.length || f.driveId));
  await gravar('audios', pode.map((f) => [f.id, undefined]));
  await mudarFaixas(pode.map((f) => f.id), { offline: false }, { local: true });
  return pode.length;
}

/** Encontra as músicas e áudios do aparelho e lê o que está gravado em cada arquivo. */
import { emOutroAparelho, faixa, lerAcervo, mostrarImportacao, mudarFaixas, perdidaAoTirar, porFaixas, porPasta, todasAsFaixas } from './acervo';
import { gravar, ler, lerPrefixo, por } from './db';
import { EXTENSOES, classificar, dadosDoNome, plural } from './organizar';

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

/** Junta um lugar novo a uma faixa conhecida, ou cria a faixa. `lendo` guarda as que outra leitura paralela já começou. */
export async function juntar(blob, nome, local, lendo = new Map()) {
  const id = await identidade(blob);
  if (!faixa(id)) {
    const gemea = lendo.get(id);
    if (!gemea) {
      const leitura = lerFaixa(blob, nome, local?.caminho).then((f) => ({ ...f, id, locais: local ? [local] : [] }));
      lendo.set(id, leitura);
      return leitura;
    }
    const f = await gemea;
    if (!faixa(id)) { if (local) f.locais.push(local); return { ...f, repetida: true }; }
  }
  const antes = faixa(id), voltou = antes.semPasta || perdidaAoTirar(antes);
  if (local) {
    if (perdidaAoTirar(antes)) await mudarFaixas(id, { removida: false });
    await mudarFaixas(id, (f) => ({ semPasta: false, locais: [...(f.locais || []).filter((l) => l.pasta !== local.pasta || l.caminho !== local.caminho), local] }), { local: true });
  }
  // Faixa que veio da nuvem não traz a capa: aproveita a do arquivo. null quer dizer "já olhei e não tem".
  if (antes.capa === undefined) { const { capa } = await lerFaixa(blob, nome); await mudarFaixas(id, { capa }, { local: true }); }
  return { ...faixa(id), repetida: true, voltou };
}

async function emParalelo(itens, quantos, fazer) {
  let i = 0;
  await Promise.all(Array.from({ length: quantos }, async () => { while (i < itens.length) await fazer(itens[i++]); }));
}

let vez = Promise.resolve();
/** Uma leitura por vez: quem pede no meio de outra espera, em vez de ser recusado. */
export const varrerPasta = (pasta, opcoes) => (vez = vez.catch(() => {}).then(() => varrer(pasta, opcoes)));

/**
 * Lê uma pasta já liberada. Só abre os arquivos novos ou alterados; grava em
 * grupos, para o que já foi lido aparecer logo e não se perder se o app fechar.
 * `quieta`: leitura automática, que só se mostra quando há novidade.
 */
async function varrer(pasta, { quieta = false } = {}) {
  if (!lerAcervo().pastas.some((p) => p.id === pasta.id)) return null; // tirada enquanto esperava
  const r = { novas: 0, voltaram: 0, falhas: 0, total: 0, sumiram: 0, ids: [] };
  const mostrar = (feito, total) => mostrarImportacao({ nome: pasta.nome, pasta: pasta.id, feito, total });
  try {
    if (!quieta) mostrar(0, 0);
    const { achados, puladas } = await listar(pasta.handle);
    r.total = achados.length; r.puladas = puladas;
    const conhecidos = await lerPrefixo('arquivos', `${pasta.id}|`), mudados = [];
    await emParalelo(achados, 16, async ({ caminho, handle }) => {
      try {
        const arq = await handle.getFile(), chave = `${pasta.id}|${caminho}`, antes = conhecidos.get(chave);
        if (arq.size > 0 && (antes?.tamanho !== arq.size || antes?.modificado !== arq.lastModified)) mudados.push({ arq, caminho, chave });
      } catch { r.falhas++; }
    });
    let lote = [], registros = [], feito = 0, gravado = Date.now();
    const lendo = new Map();
    const despejar = async () => {
      const faixas = lote, arquivos = registros;
      lote = []; registros = []; gravado = Date.now();
      r.novas += faixas.length; r.ids.push(...faixas.map((f) => f.id));
      await porFaixas(faixas); await gravar('arquivos', arquivos);
    };
    if (mudados.length) mostrar(0, mudados.length);
    // Quatro por vez: mais que isso disputa disco e memória sem ganhar tempo.
    await emParalelo(mudados, 4, async ({ arq, caminho, chave }) => {
      try {
        const f = await juntar(arq, arq.name, { pasta: pasta.id, caminho }, lendo);
        if (!f.repetida) lote.push(f);
        if (f.voltou) r.voltaram++;
        registros.push([chave, { id: f.id, tamanho: arq.size, modificado: arq.lastModified }]);
      } catch { r.falhas++; }
      mostrar(++feito, mudados.length);
      if (lote.length >= 25 || (lote.length && Date.now() - gravado > 1500)) await despejar();
    });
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
  } finally { mostrarImportacao(null); }
}

/** O resultado em uma frase, dizendo também onde as faixas foram parar. */
export function resumo(r) {
  if (!r) return 'A pasta não pôde ser lida.';
  const novas = r.ids.map(faixa).filter(Boolean), em = (t) => novas.filter((f) => f.tipo === t).length;
  const onde = [em('audio') && `${em('audio')} em Áudios`, em('duvida') && `${em('duvida')} em A classificar`].filter(Boolean).join(' e ');
  const partes = [r.novas && `${plural(r.novas, 'faixa nova', 'faixas novas')}${onde ? ` (${onde})` : ''}`, r.voltaram && `${plural(r.voltaram, 'faixa voltou', 'faixas voltaram')}`].filter(Boolean);
  return `${partes.length ? partes.join(' e ') : `Nada de novo nos ${plural(r.total, 'arquivo', 'arquivos')} da pasta`}.${r.falhas ? ` ${plural(r.falhas, 'não pôde ser lido', 'não puderam ser lidos')}.` : ''}`;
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
        if (f.repetida) await mudarFaixas(f.id, { offline: true, removida: false, semPasta: false });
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

/** Copia para dentro do app o que estiver na pasta, no Drive ou em outro aparelho aberto da pessoa. */
export async function guardarOffline(ids) {
  const faltam = ids.map(faixa).filter((f) => f && !f.offline && !f.removida);
  const alvo = faltam.filter((f) => !emOutroAparelho(f)), longe = faltam.filter(emOutroAparelho);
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
  if (!longe.length) return { feitas, falhas };
  try {
    const r = await (await import('./ponte')).buscar(longe.map((f) => f.id));
    return { ...r, feitas: feitas + r.feitas, falhas: falhas + r.falhas };
  } catch (e) { return { feitas, falhas: falhas + longe.length, aviso: e.message }; }
}

export async function tirarOffline(ids) {
  // Sem pasta e sem Drive, a cópia do app é a única: não apaga.
  const pode = ids.map(faixa).filter((f) => f?.offline && (f.locais?.length || f.driveId));
  await gravar('audios', pode.map((f) => [f.id, undefined]));
  await mudarFaixas(pode.map((f) => f.id), { offline: false }, { local: true });
  return pode.length;
}

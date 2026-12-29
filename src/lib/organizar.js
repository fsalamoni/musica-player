/** Regras puras do acervo: separar, ordenar, agrupar, achar repetidas e montar pastas. Sem tela e sem banco. */

export const EXTENSOES = /\.(mp3|m4a|m4b|aac|flac|ogg|oga|opus|wav|wma|amr|3gp|webm)$/i;

export const normalizar = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** "03 - Artista - Nome (Official Video).mp3" → { titulo, artista } quando o arquivo não traz os dados gravados. */
export function dadosDoNome(nome) {
  const limpo = nome.replace(EXTENSOES, '').replace(/_/g, ' ')
    .replace(/[([](official|oficial|clipe|lyrics?|letra|audio|áudio|video|vídeo|hd|4k|remaster)[^)\]]*[)\]]/gi, '')
    .replace(/^\d{1,3}\s*[-.)]\s+/, '').replace(/\s+/g, ' ').trim();
  const partes = limpo.split(/\s+[-–]\s+/);
  if (partes.length >= 2 && partes[0].length > 1) return { artista: partes[0], titulo: partes.slice(1).join(' - ') };
  return { artista: '', titulo: limpo || nome };
}

/**
 * Música, áudio ou dúvida. Soma pistas: positivo puxa para música, negativo para áudio.
 * A escolha da pessoa (tipoFixo) nunca passa por aqui.
 */
export function classificar({ nome = '', caminho = '', duracao = 0, artista, album, genero, ia }) {
  const onde = normalizar(`${caminho}/${nome}`);
  const arquivo = normalizar(nome);
  let pontos = 0;
  const motivos = [];
  const pista = (n, texto) => { pontos += n; motivos.push([Math.abs(n), Math.sign(n), texto]); };

  if (/voice notes?|ptt-\d|mensagens? de voz|gravador|gravac|recorder|recordings|call ?rec|ligac(ao|oes)/.test(onde)) pista(-5, 'veio de gravações ou mensagens de voz');
  else if (/whatsapp|telegram/.test(onde) || /^aud-\d{8}/.test(arquivo)) pista(-1, 'veio de um app de mensagens');
  if (/podcast|audiobook|audiolivro/.test(onde)) pista(-5, 'veio de uma pasta de podcast ou audiolivro');
  if (/\.(amr|3gp)$/.test(arquivo)) pista(-4, 'usa formato de gravação de voz');
  else if (/\.opus$/.test(arquivo)) pista(-2, 'usa formato comum em mensagens de voz');
  if (/podcast|speech|audiobook|fala|spoken/.test(normalizar(genero))) pista(-6, 'o arquivo diz que é fala');
  else if (genero) pista(1, 'tem gênero musical gravado');
  if (artista) pista(2, 'tem artista gravado');
  if (album) pista(2, 'tem álbum gravado');
  if (/(^|\/)(music|musicas?)\//.test(onde)) pista(1, 'está em uma pasta de música');
  if (/\S\s+[-–]\s+\S/.test(nome.replace(EXTENSOES, '').replace(/^\d{1,3}\s*[-.)]\s+/, ''))) pista(1, 'o nome tem artista e título');
  if (duracao >= 90 && duracao <= 600) pista(1, 'tem duração de música');
  else if (duracao > 0 && duracao < 30) pista(-2, 'é muito curto');
  else if (duracao > 1800) pista(-2, 'é muito longo');
  if (ia) {
    if (ia.musica >= 0.5 && ia.musica >= ia.voz) pista(4, 'o som parece música');
    else if (ia.voz >= 0.5 && ia.musica < 0.25) pista(-4, 'o som parece voz');
  }
  const tipo = pontos >= 2 ? 'musica' : pontos <= -2 ? 'audio' : 'duvida';
  const lado = tipo === 'musica' ? 1 : -1;
  const forte = motivos.filter((m) => m[1] === lado).sort((a, b) => b[0] - a[0])[0];
  return { tipo, motivo: tipo === 'duvida' ? 'as pistas não bastaram para decidir' : forte?.[2] || '' };
}

export const ORDENS = {
  titulo: 'Nome', artista: 'Artista', adicionada: 'Adicionadas há pouco', tocadas: 'Mais tocadas', ultima: 'Ouvidas há pouco', duracao: 'Duração',
};
const comparar = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true }).compare;
const porTexto = (campo) => (a, b) => !a[campo] - !b[campo] || comparar(a[campo] || '', b[campo] || '') || comparar(a.titulo, b.titulo);
const porNumero = (campo) => (a, b) => (b[campo] || 0) - (a[campo] || 0) || comparar(a.titulo, b.titulo);
const COMPARADORES = {
  titulo: porTexto('titulo'), artista: porTexto('artista'), adicionada: porNumero('adicionada'),
  tocadas: porNumero('tocadas'), ultima: porNumero('ultima'), duracao: porNumero('duracao'),
};

export function buscar(faixas, texto) {
  const termos = normalizar(texto).split(' ').filter(Boolean);
  if (!termos.length) return faixas;
  return faixas.filter((f) => {
    const alvo = normalizar([f.titulo, f.artista, f.album, f.genero, f.nome, ...(f.ia?.estilos || [])].join(' '));
    return termos.every((t) => alvo.includes(t));
  });
}

export function filtrarOrdenar(faixas, { tipo, ordem = 'titulo', inverter = false, favoritas, offline, drive } = {}) {
  const r = faixas.filter((f) => (!tipo || f.tipo === tipo) && (!favoritas || f.favorita) && (!offline || f.offline) && (!drive || f.driveId));
  r.sort(COMPARADORES[ordem] || COMPARADORES.titulo);
  return inverter ? r.reverse() : r;
}

const SEM = { artista: 'Artista desconhecido', album: 'Sem álbum', genero: 'Sem gênero', pasta: 'Sem pasta' };
export const pastaDaFaixa = (f) => f.locais?.[0]?.caminho.split('/').slice(0, -1).join('/') || '';

/** Agrupa por artista, álbum, gênero ou pasta. Quem não tem o dado fica junto, no fim. */
export function agrupar(faixas, campo) {
  const grupos = new Map();
  for (const f of faixas) {
    const valor = campo === 'pasta' ? pastaDaFaixa(f) : campo === 'genero' ? f.genero || f.ia?.estilos?.[0] : f[campo];
    const chave = normalizar(valor);
    if (!grupos.has(chave)) grupos.set(chave, { chave, nome: valor || SEM[campo], sub: campo === 'album' ? f.artista : '', faixas: [] });
    grupos.get(chave).faixas.push(f);
  }
  const lista = [...grupos.values()].sort((a, b) => !a.chave - !b.chave || comparar(a.nome, b.nome));
  if (campo === 'album') for (const g of lista) g.faixas.sort((a, b) => (a.numero || 999) - (b.numero || 999) || comparar(a.titulo, b.titulo));
  return lista;
}

/** Só sugere. "Iguais" têm o mesmo conteúdo em dois lugares; "parecidas" têm mesmo nome, artista e duração. */
export function repetidas(faixas) {
  const iguais = faixas.filter((f) => (f.locais?.length || 0) > 1);
  const mapa = new Map();
  for (const f of faixas) {
    if (!f.artista || !f.duracao || f.tipo !== 'musica') continue;
    const chave = `${normalizar(f.artista)}|${normalizar(f.titulo)}`;
    mapa.set(chave, [...(mapa.get(chave) || []), f]);
  }
  const parecidas = [];
  for (const g of mapa.values()) {
    g.sort((a, b) => a.duracao - b.duracao);
    let atual = [g[0]];
    for (const f of g.slice(1)) {
      if (f.duracao - atual.at(-1).duracao <= 3) atual.push(f);
      else { if (atual.length > 1) parecidas.push(atual); atual = [f]; }
    }
    if (atual.length > 1) parecidas.push(atual);
  }
  // A maior costuma ter melhor qualidade: vem primeiro, como sugestão para manter.
  for (const g of parecidas) g.sort((a, b) => (b.tamanho || 0) - (a.tamanho || 0));
  return { iguais, parecidas };
}

export function automaticas(faixas, agora = Date.now()) {
  const m = faixas.filter((f) => f.tipo === 'musica');
  const dias = (n) => agora - n * 864e5;
  const ordenar = (l, c) => [...l].sort(COMPARADORES[c]).slice(0, 100);
  return [
    { id: 'favoritas', nome: 'Favoritas', faixas: faixas.filter((f) => f.favorita).sort(COMPARADORES.titulo) },
    { id: 'mais-ouvidas', nome: 'Mais ouvidas', faixas: ordenar(m.filter((f) => f.tocadas > 1), 'tocadas') },
    { id: 'novidades', nome: 'Novidades do mês', faixas: ordenar(m.filter((f) => f.adicionada > dias(30)), 'adicionada') },
    { id: 'esquecidas', nome: 'Faz tempo que não toca', faixas: ordenar(m.filter((f) => f.tocadas && f.ultima < dias(60)), 'tocadas') },
    { id: 'nunca', nome: 'Nunca tocadas', faixas: ordenar(m.filter((f) => !f.tocadas), 'adicionada') },
  ].filter((l) => l.faixas.length);
}

const cosseno = (a, b) => {
  let p = 0, na = 0, nb = 0;
  for (const k in a) { na += a[k] ** 2; if (b[k]) p += a[k] * b[k]; }
  for (const k in b) nb += b[k] ** 2;
  return na && nb ? p / Math.sqrt(na * nb) : 0;
};
/** Músicas com som parecido, pela análise da IA; artista e gênero iguais ajudam. */
export function parecidas(faixa, faixas, max = 30) {
  return faixas
    .filter((f) => f.id !== faixa.id && f.tipo === 'musica')
    .map((f) => [f, (faixa.ia?.sons && f.ia?.sons ? cosseno(faixa.ia.sons, f.ia.sons) : 0)
      + (faixa.artista && normalizar(f.artista) === normalizar(faixa.artista) ? 0.3 : 0)
      + (faixa.genero && normalizar(f.genero) === normalizar(faixa.genero) ? 0.3 : 0)])
    .filter(([, n]) => n >= 0.3).sort((a, b) => b[1] - a[1]).slice(0, max).map(([f]) => f);
}

const seguro = (s) => String(s || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '').slice(0, 120);

/** Onde a faixa fica no Drive: { pastas: ['Músicas', 'Artista', 'Álbum'], nome: '01 - Nome.mp3' } */
export function destinoNoDrive(f) {
  const ext = (f.nome?.match(EXTENSOES)?.[0] || '.mp3').toLowerCase();
  if (f.tipo === 'musica') {
    const n = f.numero ? `${String(f.numero).padStart(2, '0')} - ` : '';
    return { pastas: ['Músicas', seguro(f.artista) || 'Artista desconhecido', seguro(f.album) || 'Sem álbum'], nome: n + (seguro(f.titulo) || 'Sem nome') + ext };
  }
  if (f.tipo === 'audio') {
    const onde = normalizar(`${f.locais?.[0]?.caminho || ''} ${f.nome} ${f.genero}`);
    const sub = /podcast|audiobook|audiolivro/.test(onde) ? 'Podcasts' : /whatsapp|telegram|voice|ptt-/.test(onde) ? 'Mensagens de voz' : 'Gravações';
    return { pastas: ['Áudios', sub], nome: (seguro(f.titulo) || 'Sem nome') + ext };
  }
  return { pastas: ['A classificar'], nome: seguro(f.nome) || 'Sem nome' };
}

export const tempo = (s) => {
  if (!isFinite(s) || s < 0) return '0:00';
  s = Math.floor(s);
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`;
};
export const espaco = (b) => (b >= 1e9 ? `${(b / 1e9).toFixed(1).replace('.', ',')} GB` : b >= 1e6 ? `${Math.round(b / 1e6)} MB` : `${Math.ceil((b || 0) / 1e3)} KB`);
export const plural = (n, um, varios) => `${n.toLocaleString('pt-BR')} ${n === 1 ? um : varios}`;

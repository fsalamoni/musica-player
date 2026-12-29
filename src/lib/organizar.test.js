import { describe, expect, it } from 'vitest';
import { agrupar, buscar, classificar, dadosDoNome, destinoNoDrive, filtrarOrdenar, parecidas, repetidas, tempo } from './organizar';

const f = (x) => ({ id: x.titulo, tipo: 'musica', duracao: 200, ...x });

describe('separar música de áudio', () => {
  const casos = [
    ['musica', { nome: '01 - Evidências.mp3', caminho: 'Music/Chitão', artista: 'Chitãozinho', album: 'Cowboy', duracao: 280 }],
    ['musica', { nome: 'Djavan - Oceano.mp3', caminho: 'Baixadas', duracao: 240 }],
    ['audio', { nome: 'PTT-20250102-WA0003.opus', caminho: 'WhatsApp/Media/WhatsApp Voice Notes/202501', duracao: 12 }],
    ['audio', { nome: 'reuniao.m4a', caminho: 'Recordings', duracao: 3000 }],
    ['audio', { nome: 'ep 12.mp3', caminho: 'Podcasts/Historia', artista: 'Rede', album: 'Historia', duracao: 3600 }],
    ['duvida', { nome: 'faixa.mp3', caminho: 'Coisas', duracao: 200 }],
    ['musica', { nome: 'faixa.mp3', caminho: 'Coisas', duracao: 200, ia: { musica: 0.9, voz: 0.1 } }],
    ['audio', { nome: 'faixa.mp3', caminho: 'Coisas', duracao: 200, ia: { musica: 0.05, voz: 0.9 } }],
  ];
  it.each(casos)('%s: %o', (tipo, dados) => expect(classificar(dados).tipo).toBe(tipo));
});

describe('nome do arquivo', () => {
  it('tira número, rótulos e separa artista', () => {
    expect(dadosDoNome('03 - Tim Maia - Azul da Cor do Mar (Official Video).mp3')).toEqual({ artista: 'Tim Maia', titulo: 'Azul da Cor do Mar' });
    expect(dadosDoNome('gravacao_01.m4a')).toEqual({ artista: '', titulo: 'gravacao 01' });
    expect(dadosDoNome('1979.mp3').titulo).toBe('1979');
  });
});

describe('acervo', () => {
  const lista = [f({ titulo: 'Água', artista: 'B', tocadas: 1 }), f({ titulo: 'Zebra', artista: '', tocadas: 9 }), f({ titulo: 'abelha', artista: 'A', favorita: true })];
  it('ordena sem ligar para acento e deixa quem não tem o dado no fim', () => {
    expect(filtrarOrdenar(lista, {}).map((x) => x.titulo)).toEqual(['abelha', 'Água', 'Zebra']);
    expect(filtrarOrdenar(lista, { ordem: 'artista' }).map((x) => x.artista)).toEqual(['A', 'B', '']);
    expect(filtrarOrdenar(lista, { favoritas: true })).toHaveLength(1);
  });
  it('busca sem acento e em qualquer ordem', () => {
    expect(buscar(lista, 'agua').map((x) => x.titulo)).toEqual(['Água']);
    expect(buscar(lista, 'b agua')).toHaveLength(1);
  });
  it('agrupa o mesmo artista escrito de formas diferentes', () => {
    expect(agrupar([f({ titulo: '1', artista: 'Elis Regina' }), f({ titulo: '2', artista: 'elis  regina' })], 'artista')).toHaveLength(1);
  });
  it('aponta repetidas pela duração e sugere manter a maior', () => {
    const r = repetidas([f({ titulo: 'X', artista: 'A', id: 1, tamanho: 3 }), f({ titulo: 'x', artista: 'a', id: 2, duracao: 201, tamanho: 9 }), f({ titulo: 'X', artista: 'A', id: 3, duracao: 400 })]);
    expect(r.parecidas).toHaveLength(1);
    expect(r.parecidas[0].map((x) => x.id)).toEqual([2, 1]);
  });
  it('acha som parecido', () => {
    const a = f({ titulo: 'a', ia: { sons: { rock: 1 } } });
    const r = parecidas(a, [a, f({ titulo: 'b', ia: { sons: { rock: 0.9 } } }), f({ titulo: 'c', ia: { sons: { piano: 1 } } })]);
    expect(r.map((x) => x.titulo)).toEqual(['b']);
  });
});

describe('pastas do Drive', () => {
  it('monta Músicas/Artista/Álbum e não deixa barra virar pasta', () => {
    expect(destinoNoDrive(f({ titulo: 'Sim/Não?', artista: 'AC/DC', album: '', numero: 3, nome: 'x.FLAC' })))
      .toEqual({ pastas: ['Músicas', 'AC DC', 'Sem álbum'], nome: '03 - Sim Não.flac' });
    expect(destinoNoDrive({ tipo: 'audio', titulo: 'Oi', nome: 'PTT-1.opus' }).pastas).toEqual(['Áudios', 'Mensagens de voz']);
    expect(destinoNoDrive({ tipo: 'duvida', nome: 'x.mp3' }).pastas).toEqual(['A classificar']);
  });
});

it('mostra o tempo', () => { expect([tempo(5), tempo(65), tempo(3671), tempo(NaN)]).toEqual(['0:05', '1:05', '1:01:11', '0:00']); });

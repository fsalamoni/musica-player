import { expect, it } from 'vitest';
import { lerRadio } from './radios';

const r = { stationuuid: 'u1', name: ' Rádio Um ', url_resolved: 'https://a.com/som', favicon: 'http://a.com/i.png', tags: 'mpb, samba,jazz', country: 'Brazil', state: 'Bahia', hls: 0 };
it('converte a rádio e descarta o que o navegador não toca', () => {
  expect(lerRadio(r)).toMatchObject({ id: 'radio:u1', radio: 'https://a.com/som', titulo: 'Rádio Um', artista: 'Bahia · mpb, samba', imagem: null });
  expect(lerRadio({ ...r, url_resolved: 'http://a.com/som' })).toBeNull();
  expect(lerRadio({ ...r, url_resolved: 'javascript:alert(1)' })).toBeNull();
  expect(lerRadio({ ...r, name: ' ' })).toBeNull();
  expect(lerRadio({ ...r, hls: 1 })).toBeNull();
  expect(lerRadio({ ...r, hls: 1 }, true)).not.toBeNull();
});

import 'server-only';
import { open, type FileHandle } from 'node:fs/promises';

/** Etiquetas, duração e capa de MP3 (ID3v2.3/2.4) e M4A. Lê só os trechos necessários do arquivo. */
export interface AudioInfo { titulo?: string; artista?: string; dur?: number; capa?: boolean }

async function ler(f: FileHandle, pos: number, n: number): Promise<Buffer> {
  const b = Buffer.alloc(Math.max(0, n));
  const { bytesRead } = await f.read(b, 0, b.length, pos);
  return b.subarray(0, bytesRead);
}
const synch = (b: Buffer, i: number) => ((b[i] & 127) << 21) | ((b[i + 1] & 127) << 14) | ((b[i + 2] & 127) << 7) | (b[i + 3] & 127);
const limpa = (s: string) => s.split('\0')[0].replace(/[\uFEFF\u0000-\u001f]/g, '').trim();

function texto(b: Buffer): string {
  const enc = b[0], x = b.subarray(1);
  if (enc === 3) return limpa(x.toString('utf8'));
  if (enc === 1 || enc === 2) {
    const be = enc === 2 || (x[0] === 0xfe && x[1] === 0xff);
    const par = Buffer.from(x.subarray(0, x.length & ~1));
    return limpa((be ? par.swap16() : par).toString('utf16le'));
  }
  return limpa(x.toString('latin1'));
}

const BITRATES1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const BITRATES2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];

/** Duração pelo cabeçalho do primeiro quadro: contagem do Xing/Info quando existe, senão pela taxa de bits. */
function duracaoMp3(b: Buffer, bytes: number): number | undefined {
  for (let i = 0; i + 4 < b.length; i++) {
    if (b[i] !== 0xff || (b[i + 1] & 0xe0) !== 0xe0) continue;
    const ver = (b[i + 1] >> 3) & 3, layer = (b[i + 1] >> 1) & 3, br = b[i + 2] >> 4, sr = (b[i + 2] >> 2) & 3;
    if (ver === 1 || layer !== 1 || br === 0 || br === 15 || sr === 3) continue;
    const v1 = ver === 3, hz = [44100, 48000, 32000][sr] / (v1 ? 1 : ver === 2 ? 2 : 4), mono = b[i + 3] >> 6 === 3;
    const x = i + 4 + (v1 ? (mono ? 17 : 32) : mono ? 9 : 17), marca = b.toString('latin1', x, x + 4);
    if ((marca === 'Xing' || marca === 'Info') && x + 12 <= b.length && b[x + 7] & 1) {
      const quadros = b.readUInt32BE(x + 8);
      if (quadros) return (quadros * (v1 ? 1152 : 576)) / hz;
    }
    return ((bytes - i) * 8) / ((v1 ? BITRATES1 : BITRATES2)[br] * 1000);
  }
}

async function mp3(f: FileHandle, tam: number, querCapa: boolean): Promise<[AudioInfo, Buffer?]> {
  const info: AudioInfo = {};
  const cab = await ler(f, 0, 10);
  let fim = 0, capa: Buffer | undefined;
  if (cab.toString('latin1', 0, 3) === 'ID3' && (cab[3] === 3 || cab[3] === 4)) {
    fim = Math.min(tam, 10 + synch(cab, 6));
    let p = 10;
    while (p + 10 < fim) {
      const h = await ler(f, p, 10), id = h.toString('latin1', 0, 4);
      if (h.length < 10 || !/^[A-Z0-9]{4}$/.test(id)) break;
      let n = cab[3] === 4 ? synch(h, 4) : h.readUInt32BE(4);
      // Alguns programas gravam 2.4 com o tamanho no formato do 2.3: vale o que levar a um quadro válido
      if (cab[3] === 4 && n > 127 && h.readUInt32BE(4) !== n) {
        const prox = (await ler(f, p + 10 + n, 4)).toString('latin1');
        if (p + 10 + n < fim && !/^([A-Z0-9]{4}|\0+)$/.test(prox)) n = h.readUInt32BE(4);
      }
      if (n <= 0 || p + 10 + n > fim) break;
      if (id === 'TIT2') info.titulo = texto(await ler(f, p + 10, Math.min(n, 2000)));
      if (id === 'TPE1') info.artista = texto(await ler(f, p + 10, Math.min(n, 2000)));
      if (id === 'APIC') {
        info.capa = true;
        if (querCapa && n < 20e6) {
          const d = await ler(f, p + 10, n);
          let q = d.indexOf(0, 1) + 2; // tipo MIME, depois 1 byte com o papel da imagem
          if (d[0] === 1 || d[0] === 2) { while (q + 1 < d.length && (d[q] || d[q + 1])) q += 2; q += 2; } else q = d.indexOf(0, q) + 1;
          capa = d.subarray(q);
        }
      }
      p += 10 + n;
    }
  }
  if (!querCapa) info.dur = duracaoMp3(await ler(f, fim, 8192), tam - fim);
  return [info, capa];
}

async function m4a(f: FileHandle, tam: number, querCapa: boolean): Promise<[AudioInfo, Buffer?]> {
  const info: AudioInfo = {};
  let capa: Buffer | undefined, moov: Buffer | undefined;
  for (let p = 0, k = 0; p + 8 <= tam && k < 200; k++) {
    const h = await ler(f, p, 16);
    if (h.length < 8) break;
    let n = h.readUInt32BE(0);
    if (n === 1 && h.length === 16) n = Number(h.readBigUInt64BE(8));
    if (n === 0) n = tam - p;
    if (n < 8) break;
    if (h.toString('latin1', 4, 8) === 'moov' && n < 40e6) { moov = await ler(f, p + 8, n - 8); break; }
    p += n;
  }
  const anda = (b: Buffer) => {
    for (let p = 0; p + 8 <= b.length;) {
      const n = b.readUInt32BE(p), id = b.toString('latin1', p + 4, p + 8);
      if (n < 8 || p + n > b.length) break;
      const c = b.subarray(p + 8, p + n);
      if (id === 'mvhd' && c.length >= 32) {
        const esc = c.readUInt32BE(c[0] ? 20 : 12), d = c[0] ? Number(c.readBigUInt64BE(24)) : c.readUInt32BE(16);
        if (esc) info.dur = d / esc;
      } else if (id === 'udta' || id === 'ilst') anda(c);
      else if (id === 'meta') anda(c.subarray(4));
      else if (['\u00a9nam', '\u00a9ART', 'covr'].includes(id) && c.length > 16) {
        const d = c.subarray(16, c.readUInt32BE(0));
        if (id === 'covr') { info.capa = true; if (querCapa) capa = d; } else info[id === '\u00a9nam' ? 'titulo' : 'artista'] = limpa(d.toString('utf8'));
      }
      p += n;
    }
  };
  if (moov) anda(moov);
  return [info, capa];
}

async function abrir(arq: string, tam: number, querCapa: boolean): Promise<[AudioInfo, Buffer?]> {
  const f = await open(arq, 'r');
  try {
    if (/\.mp3$/i.test(arq)) return await mp3(f, tam, querCapa);
    if (/\.(m4a|mp4|aac)$/i.test(arq)) return await m4a(f, tam, querCapa);
    return [{}];
  } finally { await f.close(); }
}
export const lerAudio = async (arq: string, tam: number) => (await abrir(arq, tam, false))[0];
export const capaDoAudio = async (arq: string, tam: number) => (await abrir(arq, tam, true))[1];

// ---------- nomes ----------
const RUIDO = /official|oficial|v[ií]deo|audio|áudio|lyric|letra|legendad|tradu[cç]|remaster|visuali[sz]er|vinyl|clipe|\b(hd|hq|4k|mv|m\/v|1080p|720p)\b|^(mp3|m4a|opus)?_?\d+k$/i;
const base = (s: string) => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/** Título e artista legíveis, a partir das etiquetas e do nome do arquivo ("Artista - Música (Official Video)(MP3_160K).mp3"). */
export function nomeia(arquivo: string, tag: AudioInfo): { t: string; a: string } {
  let s = (tag.titulo || arquivo.replace(/\.[^.]+$/, '')).normalize('NFC');
  s = s.replace(/[([][^()[\]]*[)\]]/g, (m) => (RUIDO.test(m.slice(1, -1).trim()) ? ' ' : m));
  s = s.replace(/[\s|-]+official\s+(?:music\s+|lyrics?\s+|hd\s+)*(?:video|audio|mv|visuali[sz]er)\s*$/i, '').replace(/^\s*["'“](.+)["'”]\s*$/, '$1');
  s = s.replace(/^\s*\d{1,3}\.\s+/, '').replace(/[_\s]+/g, ' ').trim() || arquivo;
  const canal = (tag.artista ?? '').replace(/\s*-\s*topic$/i, '').replace(/\s*(vevo|official|oficial)$/i, '').trim();
  const [e, ...r] = s.split(/\s+(?:-{1,2}|–|—)\s+/).map((x) => x.trim()).filter(Boolean), d = r.join(' - ');
  if (!d) return { t: e || s, a: canal && base(canal) !== base(e ?? '') ? canal : '' };
  const c = base(canal), bate = (x: string) => c.length > 2 && base(x).length > 2 && (base(x).includes(c) || c.includes(base(x)));
  // "Música - Ao Vivo" com o artista só na etiqueta e no nome do arquivo
  if (c.length > 2 && !bate(d) && !bate(e) && base(arquivo).includes(c)) return { t: s, a: canal };
  return bate(d) && !bate(e) ? { t: e, a: d } : { t: d, a: e };
}

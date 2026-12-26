/** Contas do editor de foto. Posições de 0 a 1 sobre a foto já girada, para valer igual na prévia e no tamanho real. */
export interface Rect { x: number; y: number; w: number; h: number }
export interface Traco { cor: string; g: number; p: [number, number][] } // g: grossura, em parte do maior lado
export interface Edicao { giro: number; espelho: boolean; corte: Rect; luz: number; contraste: number; cor: number; tracos: Traco[] }
export const TUDO: Rect = { x: 0, y: 0, w: 1, h: 1 };
export const NADA: Edicao = { giro: 0, espelho: false, corte: TUDO, luz: 100, contraste: 100, cor: 100, tracos: [] };
type Img = HTMLImageElement | HTMLCanvasElement;

const mapa = (e: Edicao, ponto: (x: number, y: number) => [number, number]) => {
  const [a, b] = ponto(e.corte.x, e.corte.y), [c, d] = ponto(e.corte.x + e.corte.w, e.corte.y + e.corte.h);
  return { corte: { x: Math.min(a, c), y: Math.min(b, d), w: Math.abs(c - a), h: Math.abs(d - b) }, tracos: e.tracos.map((t) => ({ ...t, p: t.p.map(([x, y]) => ponto(x, y)) })) };
};
/** Um quarto de volta para a direita. */
export const gira = (e: Edicao): Edicao => ({ ...e, giro: (e.giro + (e.espelho ? 3 : 1)) % 4, ...mapa(e, (x, y) => [1 - y, x]) });
export const espelha = (e: Edicao): Edicao => ({ ...e, espelho: !e.espelho, ...mapa(e, (x, y) => [1 - x, y]) });
export const tamanho = (w: number, h: number, giro: number): [number, number] => (giro % 2 ? [h, w] : [w, h]);

/** Puxa uma borda ou canto (hx, hy = -1, 0, 1), ou move tudo (0, 0). W e H em pontos da foto; prop = largura ÷ altura, ou null se livre. */
export function puxa(r: Rect, hx: number, hy: number, dx: number, dy: number, W: number, H: number, prop: number | null): Rect {
  const cl = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
  if (!hx && !hy) return { ...r, x: cl(r.x + dx, 0, 1 - r.w), y: cl(r.y + dy, 0, 1 - r.h) };
  const mw = Math.min(1, Math.max(0.05, 16 / W)), mh = Math.min(1, Math.max(0.05, 16 / H));
  let l = r.x, t = r.y, d = r.x + r.w, b = r.y + r.h;
  if (hx < 0) l = cl(l + dx, 0, d - mw); if (hx > 0) d = cl(d + dx, l + mw, 1);
  if (hy < 0) t = cl(t + dy, 0, b - mh); if (hy > 0) b = cl(b + dy, t + mh, 1);
  if (prop) {
    let w = (d - l) * W, h = (b - t) * H; const cx = (l + d) / 2, cy = (t + b) / 2;
    if (hx) h = w / prop; else w = h * prop;
    const cabeW = (hx < 0 ? d : hx > 0 ? 1 - l : 2 * Math.min(cx, 1 - cx)) * W, cabeH = (hy < 0 ? b : hy > 0 ? 1 - t : 2 * Math.min(cy, 1 - cy)) * H, k = Math.min(1, cabeW / w, cabeH / h);
    w = (w * k) / W; h = (h * k) / H;
    if (hx < 0) l = d - w; else if (!hx) l = cx - w / 2;
    if (hy < 0) t = b - h; else if (!hy) t = cy - h / 2;
    d = l + w; b = t + h;
  }
  return { x: l, y: t, w: d - l, h: b - t };
}
/** O maior recorte com a proporção pedida, no meio da foto. */
export function centrado(prop: number, W: number, H: number): Rect {
  const w = Math.min(1, (H * prop) / W), h = Math.min(1, W / prop / H);
  return { x: (1 - w) / 2, y: (1 - h) / 2, w, h };
}

/** Desenha a parte "ver" da foto editada, ocupando o canvas inteiro. */
export function desenha(c: HTMLCanvasElement, img: Img, iw: number, ih: number, e: Edicao, ver: Rect) {
  const x = c.getContext('2d')!, [W, H] = tamanho(iw, ih, e.giro), kx = c.width / (ver.w * W), ky = c.height / (ver.h * H);
  x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, c.width, c.height);
  x.setTransform(kx, 0, 0, ky, -ver.x * W * kx, -ver.y * H * ky);
  x.save(); x.imageSmoothingQuality = 'high';
  if (e.luz !== 100 || e.contraste !== 100 || e.cor !== 100) x.filter = `brightness(${e.luz}%) contrast(${e.contraste}%) saturate(${e.cor}%)`;
  x.translate(W / 2, H / 2); if (e.espelho) x.scale(-1, 1); x.rotate((e.giro * Math.PI) / 2);
  x.drawImage(img, -iw / 2, -ih / 2, iw, ih); x.restore();
  x.lineCap = x.lineJoin = 'round';
  for (const t of e.tracos) {
    x.strokeStyle = x.fillStyle = t.cor; x.lineWidth = t.g * Math.max(W, H); x.beginPath();
    if (t.p.length === 1) { x.arc(t.p[0][0] * W, t.p[0][1] * H, x.lineWidth / 2, 0, 7); x.fill(); continue; }
    t.p.forEach(([a, b], i) => (i ? x.lineTo(a * W, b * H) : x.moveTo(a * W, b * H))); x.stroke();
  }
}

/** Formato em que a foto editada é gravada. */
export const saida = (ext: string) => (ext === 'png' ? { ext, tipo: 'image/png' } : ext === 'webp' ? { ext, tipo: 'image/webp' } : { ext: ext === 'jpeg' ? ext : 'jpg', tipo: 'image/jpeg' });

/** Foto pronta para gravar, no tamanho real. A data, o lugar e a câmera anotados no original continuam nela. */
export async function exporta(img: HTMLImageElement, e: Edicao, ext: string, original: ArrayBuffer): Promise<Blob> {
  const iw = img.naturalWidth, ih = img.naturalHeight, [W, H] = tamanho(iw, ih, e.giro), c = document.createElement('canvas'), { tipo } = saida(ext);
  c.width = Math.max(1, Math.round(e.corte.w * W)); c.height = Math.max(1, Math.round(e.corte.h * H));
  desenha(c, img, iw, ih, e, e.corte);
  const b = await new Promise<Blob | null>((r) => c.toBlob(r, tipo, 0.93)); c.width = c.height = 0;
  if (!b || b.type !== tipo) throw new Error('Esta foto é grande demais para editar neste aparelho.');
  if (tipo !== 'image/jpeg') return b;
  const x = exifDe(original);
  return x ? new Blob([(await b.slice(0, 2).arrayBuffer()), x as BlobPart, b.slice(2)], { type: tipo }) : b;
}
/** O trecho EXIF de um JPEG, já dizendo "em pé" (o giro foi aplicado) e sem a miniatura antiga. */
export function exifDe(a: ArrayBuffer): Uint8Array | null {
  try {
    const v = new DataView(a); if (v.getUint16(0) !== 0xffd8) return null;
    for (let p = 2; p + 4 < v.byteLength && v.getUint8(p) === 0xff; ) {
      const m = v.getUint8(p + 1), n = v.getUint16(p + 2); if (m === 0xda) return null;
      if (m === 0xe1 && v.getUint32(p + 4) === 0x45786966) {
        const s = new Uint8Array(a.slice(p, p + 2 + n)), d = new DataView(s.buffer), t = 10, le = d.getUint16(t) === 0x4949, i = t + d.getUint32(t + 4, le), q = d.getUint16(i, le);
        for (let k = 0; k < q; k++) if (d.getUint16(i + 2 + k * 12, le) === 0x0112) d.setUint16(i + 10 + k * 12, 1, le);
        d.setUint32(i + 2 + q * 12, 0, le);
        return s;
      }
      p += 2 + n;
    }
  } catch { /* EXIF estragado: fica sem */ }
  return null;
}
/** Figurinha animada: editar deixaria só um quadro. */
export const animada = (a: ArrayBuffer) => { const b = new Uint8Array(a, 0, Math.min(40, a.byteLength)), s = String.fromCharCode(...b); return s.startsWith('GIF8') || (s.slice(8, 16) === 'WEBPVP8X' && (b[20] & 2) !== 0); };

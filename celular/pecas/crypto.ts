// sha256, o único resumo que as rotas usam, sem depender de https nem do Node
const K = new Uint32Array(64), H0 = new Uint32Array(8);
{ let n = 0; for (let p = 2; n < 64; p++) { let primo = true; for (let i = 2; i * i <= p; i++) if (p % i === 0) { primo = false; break; } if (!primo) continue; const f = (x: number) => ((x - Math.floor(x)) * 2 ** 32) >>> 0; if (n < 8) H0[n] = f(Math.sqrt(p)); K[n++] = f(Math.cbrt(p)); } }
const r = (x: number, n: number) => (x >>> n) | (x << (32 - n));
function sha256(m: Uint8Array): Uint8Array {
  const n = m.length, b = new Uint8Array((((n + 8) >> 6) + 1) << 6), v = new DataView(b.buffer), h = H0.slice(), w = new Uint32Array(64);
  b.set(m); b[n] = 128; v.setUint32(b.length - 8, Math.floor(n / 2 ** 29)); v.setUint32(b.length - 4, (n << 3) >>> 0);
  for (let o = 0; o < b.length; o += 64) {
    for (let i = 0; i < 16; i++) w[i] = v.getUint32(o + i * 4);
    for (let i = 16; i < 64; i++) { const x = w[i - 15], y = w[i - 2]; w[i] = w[i - 16] + (r(x, 7) ^ r(x, 18) ^ (x >>> 3)) + w[i - 7] + (r(y, 17) ^ r(y, 19) ^ (y >>> 10)); }
    let [a, c, d, e, f, g, j, k] = h;
    for (let i = 0; i < 64; i++) {
      const t = (k + (r(f, 6) ^ r(f, 11) ^ r(f, 25)) + ((f & g) ^ (~f & j)) + K[i] + w[i]) | 0, u = ((r(a, 2) ^ r(a, 13) ^ r(a, 22)) + ((a & c) ^ (a & d) ^ (c & d))) | 0;
      k = j; j = g; g = f; f = (e + t) >>> 0; e = d; d = c; c = a; a = (t + u) >>> 0;
    }
    [a, c, d, e, f, g, j, k].forEach((x, i) => { h[i] += x; });
  }
  const s = new Uint8Array(32), sv = new DataView(s.buffer); h.forEach((x, i) => sv.setUint32(i * 4, x)); return s;
}
export function createHash(alg: string) {
  if (alg !== 'sha256') throw new Error('Resumo não disponível: ' + alg);
  const partes: Uint8Array[] = [];
  const o = {
    update(d: string | Uint8Array) { partes.push(typeof d === 'string' ? new TextEncoder().encode(d) : d); return o; },
    digest(_: 'hex') { const t = new Uint8Array(partes.reduce((a, p) => a + p.length, 0)); let i = 0; for (const p of partes) { t.set(p, i); i += p.length; } return [...sha256(t)].map((x) => x.toString(16).padStart(2, '0')).join(''); },
  };
  return o;
}
export const randomUUID = () => crypto.randomUUID();
export function randomBytes(n: number) {
  const b = crypto.getRandomValues(new Uint8Array(n));
  return { toString: (e: string) => (e === 'hex' ? [...b].map((x) => x.toString(16).padStart(2, '0')).join('') : btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')) };
}

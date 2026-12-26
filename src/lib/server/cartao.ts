import 'server-only';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { ApiError } from './api';
import { capaDoAudio, lerAudio, nomeia } from './audioInfo';
import { SANDBOX_CSP } from './files';
import type { ItemCartao, TipoCartao } from '../cartao';
import { ErroPasta, mexe } from '../../../sincronia/pasta.mjs';
import { discoPasta } from '../../../sincronia/disco.mjs';

/**
 * A pasta "backup-pessoal": fotos, vídeos, músicas e documentos que ficam no disco, fora do banco.
 * O ORBE só muda essa pasta quando a pessoa manda, pelo Gerenciador (mexerCartao). Miniaturas e etiquetas já lidas ficam em orbe-data/cache.
 * Um arquivo só é entregue pelo id que saiu da leitura da pasta: nenhum caminho vem do navegador.
 */
const naVercel = !!process.env.VERCEL;
const RAIZ = path.resolve(/*turbopackIgnore: true*/ process.env.ORBE_CARTAO?.trim() || path.join(/*turbopackIgnore: true*/ process.cwd(), 'backup-pessoal'));
const CACHE = process.env.ORBE_MINIATURAS?.trim() || path.join(/*turbopackIgnore: true*/ process.cwd(), process.env.ORBE_LOCAL_DIR || 'orbe-data', 'cache', 'cartao');
const MINI = 360;

const TIPOS: Record<string, [TipoCartao, string]> = {
  jpg: ['foto', 'image/jpeg'], jpeg: ['foto', 'image/jpeg'], png: ['foto', 'image/png'], webp: ['foto', 'image/webp'], gif: ['foto', 'image/gif'],
  avif: ['foto', 'image/avif'], heic: ['foto', 'image/heic'], heif: ['foto', 'image/heif'], bmp: ['foto', 'image/bmp'],
  mp4: ['video', 'video/mp4'], mov: ['video', 'video/quicktime'], webm: ['video', 'video/webm'], mkv: ['video', 'video/x-matroska'], '3gp': ['video', 'video/3gpp'], avi: ['video', 'video/x-msvideo'],
  mp3: ['audio', 'audio/mpeg'], m4a: ['audio', 'audio/mp4'], aac: ['audio', 'audio/aac'], opus: ['audio', 'audio/ogg'], ogg: ['audio', 'audio/ogg'], wav: ['audio', 'audio/wav'], flac: ['audio', 'audio/flac'],
  pdf: ['doc', 'application/pdf'], txt: ['doc', 'text/plain; charset=utf-8'], md: ['doc', 'text/plain; charset=utf-8'], csv: ['doc', 'text/plain; charset=utf-8'], json: ['doc', 'text/plain; charset=utf-8'],
  apk: ['doc', 'application/vnd.android.package-archive'],
};
const IGNORA = new Set(['$recycle.bin', 'system volume information', 'lost.dir', 'thumbs.db', 'desktop.ini']);
const ext = (n: string) => n.slice(n.lastIndexOf('.') + 1).toLowerCase();

interface Interno extends ItemCartao { abs: string; mt: number }
type Lido = Pick<ItemCartao, 'd' | 'q' | 'ti' | 'a' | 'dur' | 'capa'>;
interface Estado { pastas?: string[]; itens: Map<string, Interno>; lidos: Map<string, Lido> | null; lendo: Promise<void> | null; quando: number }
const g = globalThis as unknown as { __orbeCartao?: Estado };
const E: Estado = (g.__orbeCartao ??= { itens: new Map(), lidos: null, lendo: null, quando: 0 });

/** Data escrita no nome: IMG_20230814_153000, VID-20240328-WA0011, 1681617112598... */
function dataDoNome(n: string): number | null {
  const m = /(?<!\d)(20[0-4]\d)[-_. ]?(0[1-9]|1[0-2])[-_. ]?(0[1-9]|[12]\d|3[01])(?:[-_. ]?([01]\d|2[0-3])[-_.h ]?([0-5]\d)[-_.m ]?([0-5]\d))?(?!\d{5})/.exec(n);
  if (m) {
    const d = new Date(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 12), +(m[5] ?? 0), +(m[6] ?? 0)).getTime();
    if (d < Date.now() + 2 * 864e5) return d;
  }
  const e = /(?<!\d)(1[2-9]\d{11})(?!\d)/.exec(n);
  return e && +e[1] < Date.now() + 2 * 864e5 ? +e[1] : null;
}
/** O leitor de imagens não abre caminhos longos do Windows (260 letras): nesses casos recebe o conteúdo. */
const paraSharp = async (abs: string) => (abs.length < 240 ? abs : fs.readFile(abs));
async function dataExif(abs: string): Promise<number | null> {
  try {
    const { default: sharp } = await import('sharp');
    const x = (await sharp(await paraSharp(abs), { failOn: 'none' }).metadata()).exif?.toString('latin1');
    const m = x && /((?:19|20)\d\d):([01]\d):([0-3]\d) ([0-2]\d):([0-5]\d):([0-5]\d)/.exec(x);
    return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime() : null;
  } catch { return null; }
}

async function emLotes<T>(l: T[], n: number, f: (x: T) => Promise<void>) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, l.length) }, async () => { while (i < l.length) await f(l[i++]); }));
}

async function varrer() {
  const arqCache = path.join(CACHE, 'lidos-3.json');
  E.lidos ??= new Map(Object.entries(await fs.readFile(arqCache, 'utf8').then((t) => JSON.parse(t) as Record<string, Lido>, () => ({}))));
  const achados: { rel: string; abs: string }[] = [], pastas: string[] = [];
  const anda = async (rel: string) => {
    let l;
    try { l = await fs.readdir(path.join(RAIZ, rel), { withFileTypes: true }); } catch (e) { if (!rel) throw e; return; }
    for (const d of l) {
      if (d.name.startsWith('.') || IGNORA.has(d.name.toLowerCase())) continue;
      const r = rel ? `${rel}/${d.name}` : d.name;
      if (d.isDirectory()) { pastas.push(r); await anda(r); }
      else if (d.isFile()) achados.push({ rel: r, abs: path.join(RAIZ, r) });
    }
  };
  await anda('');
  const itens = new Map<string, Interno>(), usados = new Map<string, Lido>();
  await emLotes(achados, 24, async ({ rel, abs }) => {
    const st = await fs.stat(abs).catch(() => null);
    if (!st) return;
    const n = rel.slice(rel.lastIndexOf('/') + 1), tipo = TIPOS[ext(n)]?.[0] ?? 'doc';
    const id = createHash('sha1').update(rel.normalize('NFC').toLowerCase()).digest('hex').slice(0, 16);
    const k = `${id}-${st.size}-${Math.round(st.mtimeMs)}`;
    let lido = E.lidos!.get(k);
    if (!lido) {
      const noNome = dataDoNome(n), exif = noNome === null && tipo === 'foto' ? await dataExif(abs) : null;
      lido = { d: Math.round(noNome ?? exif ?? st.mtimeMs) };
      if (noNome === null && exif === null) lido.q = 1;
      if (tipo === 'audio') {
        const info = await lerAudio(abs, st.size).catch(() => ({}) as Awaited<ReturnType<typeof lerAudio>>);
        const nome = nomeia(n, info);
        lido = { ...lido, ti: nome.t, a: nome.a, dur: Math.round(info.dur ?? 0), capa: info.capa ? 1 : 0 };
      }
    }
    usados.set(k, lido);
    itens.set(id, { id, n, p: rel.slice(0, Math.max(0, rel.length - n.length - 1)), tp: tipo, t: st.size, ...lido, abs, mt: Math.round(st.mtimeMs) });
  });
  const mudou = usados.size !== E.lidos.size || [...usados.keys()].some((k) => !E.lidos!.has(k));
  E.itens = itens; E.pastas = pastas; E.lidos = usados; E.quando = Date.now();
  if (mudou) {
    await fs.mkdir(CACHE, { recursive: true });
    const tmp = `${arqCache}.${randomUUID()}`;
    await fs.writeFile(tmp, JSON.stringify(Object.fromEntries(usados)));
    await fs.rename(tmp, arqCache);
  }
}
const atualizar = () => (E.lendo ??= varrer().finally(() => { E.lendo = null; }));

export async function listaCartao(): Promise<{ configurado: boolean; itens: ItemCartao[]; pastas?: string[]; windows?: boolean }> {
  if (naVercel) return { configurado: false, itens: [] };
  // Pasta padrão: nasce vazia. Uma pasta escolhida que sumiu (cartão desconectado) não é recriada.
  if (!process.env.ORBE_CARTAO?.trim()) await fs.mkdir(RAIZ, { recursive: true });
  try { await atualizar(); } catch { return { configurado: false, itens: [] }; }
  const prontas = new Set((await fs.readdir(path.join(CACHE, 'mini'), { recursive: true }).catch(() => [] as string[])).map((x) => path.basename(x)));
  return { configurado: true, windows: process.platform === 'win32', pastas: E.pastas ?? [], itens: [...E.itens.values()].map((i) => {
    const { abs: _a, mt: _m, ...x } = i;
    return (i.tp === 'foto' || i.tp === 'video') && !prontas.has(path.basename(arqMini(i))) ? { ...x, sm: 1 as const } : x;
  }) };
}

async function item(id: string): Promise<Interno> {
  if (naVercel || !/^[0-9a-f]{16}$/.test(id)) throw new ApiError(404, 'Arquivo não encontrado.');
  if (!E.itens.has(id) && Date.now() - E.quando > 5000) await atualizar().catch(() => {});
  const i = E.itens.get(id);
  if (!i) throw new ApiError(404, 'Arquivo não encontrado.');
  return i;
}
export const itemCartao = item;

/** Entrega o arquivo, inteiro ou em partes (vídeo e música avançam sem baixar tudo). */
export async function entregar(id: string, range: string | null, baixar: boolean): Promise<Response> {
  const i = await item(id), e = ext(i.n);
  const st = await fs.stat(i.abs).catch(() => { throw new ApiError(404, 'O arquivo não está mais na pasta.'); });
  const tipo = TIPOS[e]?.[1], h: Record<string, string> = {
    'Content-Type': tipo ?? 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, no-cache',
    ETag: `"${st.size.toString(36)}-${Math.round(st.mtimeMs).toString(36)}"`, 'X-Content-Type-Options': 'nosniff',
  };
  if (e !== 'pdf') h['Content-Security-Policy'] = SANDBOX_CSP;
  if (baixar || !tipo) h['Content-Disposition'] = `attachment; filename*=UTF-8''${encodeURIComponent(i.n).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16))}`;
  let ini = 0, fim = st.size - 1, status = 200;
  const m = range && /^bytes=(\d*)-(\d*)$/.exec(range);
  if (m && (m[1] || m[2])) {
    if (m[1]) { ini = +m[1]; if (m[2]) fim = Math.min(fim, +m[2]); } else ini = Math.max(0, st.size - +m[2]);
    if (ini > fim) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${st.size}` } });
    status = 206; h['Content-Range'] = `bytes ${ini}-${fim}/${st.size}`;
  }
  h['Content-Length'] = String(Math.max(0, fim - ini + 1));
  if (!st.size) return new Response(null, { headers: h });
  return new Response(Readable.toWeb(createReadStream(i.abs, { start: ini, end: fim, highWaterMark: 256 * 1024 })) as ReadableStream, { status, headers: h });
}

// ---------- miniaturas ----------
const arqMini = (i: Interno) => path.join(CACHE, 'mini', i.id.slice(0, 2), `${i.id}-${i.t.toString(36)}-${i.mt.toString(36)}.webp`);
const fazendo = new Map<string, Promise<Buffer | null>>();
let vagas = 6; const espera: (() => void)[] = [];
async function comVaga<T>(f: () => Promise<T>): Promise<T> {
  if (vagas > 0) vagas--; else await new Promise<void>((r) => espera.push(r));
  try { return await f(); } finally { const p = espera.shift(); if (p) p(); else vagas++; }
}
async function reduz(origem: string | Buffer): Promise<Buffer> {
  const { default: sharp } = await import('sharp');
  return sharp(origem, { failOn: 'none' }).rotate().resize(MINI, MINI, { fit: 'cover' }).webp({ quality: 74 }).toBuffer();
}
async function guardaMini(i: Interno, b: Buffer) {
  const arq = arqMini(i), tmp = `${arq}.${randomUUID()}`;
  await fs.mkdir(path.dirname(arq), { recursive: true });
  await fs.writeFile(tmp, b); await fs.rename(tmp, arq);
}
export async function mini(id: string): Promise<Buffer | null> {
  const i = await item(id);
  const pronta = await fs.readFile(arqMini(i)).catch(() => null);
  if (pronta) return pronta;
  if (i.tp === 'video' || i.tp === 'doc') return null;
  if (!fazendo.has(id)) fazendo.set(id, comVaga(async () => {
    try {
      const origem = i.tp === 'audio' ? await capaDoAudio(i.abs, i.t) : await paraSharp(i.abs);
      if (!origem) return null;
      const b = await reduz(origem);
      await guardaMini(i, b);
      return b;
    } catch { return null; }
  }).finally(() => fazendo.delete(id)));
  return fazendo.get(id)!;
}
/** Quadro de um vídeo, capturado pelo navegador (o servidor não abre vídeos). */
export async function receberMini(id: string, dado: Buffer) {
  const i = await item(id);
  if (i.tp !== 'video') throw new ApiError(400, 'Só vídeos recebem miniatura.');
  const b = await comVaga(() => reduz(dado)).catch(() => { throw new ApiError(400, 'Imagem inválida.'); });
  await guardaMini(i, b);
}

// ---------- mudanças (sincronia/pasta.mjs) ----------
let vez: Promise<unknown> = Promise.resolve();
export function mexerCartao(pedido: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (naVercel) throw new ApiError(404, 'A pasta não está neste endereço.');
  const r = vez.then(async () => {
    // Pasta fora do lugar (cartão desconectado): não cria outra no lugar dela
    if (!(await fs.stat(RAIZ).catch(() => null))?.isDirectory()) throw new ApiError(404, 'A pasta não está no lugar.');
    await E.lendo?.catch(() => {});
    const s = await mexe(discoPasta(RAIZ), pedido);
    // Quem só mudou de pasta não precisa ser lido de novo
    if (pedido.acao === 'move') for (const [a, b] of Object.entries((s.ids ?? {}) as Record<string, string>)) {
      const i = E.itens.get(a), l = i && E.lidos?.get(`${a}-${i.t}-${i.mt}`);
      if (i && l) E.lidos!.set(`${b}-${i.t}-${i.mt}`, l);
    }
    E.quando = 0;
    return s;
  }).catch((e) => { throw e instanceof ErroPasta ? new ApiError(400, e.message) : e; });
  vez = r.catch(() => {});
  return r;
}

/** Guarda um arquivo editado até "salva" pôr no lugar. O que ficou para trás sai depois de um dia. */
export async function receberEntrada(id: string, b: Buffer) {
  if (naVercel || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) throw new ApiError(404, 'Pedido inválido.');
  if (!(await fs.stat(RAIZ).catch(() => null))?.isDirectory()) throw new ApiError(404, 'A pasta não está no lugar.');
  const d = path.join(RAIZ, '.orbe', 'entrada');
  await fs.mkdir(d, { recursive: true });
  for (const n of await fs.readdir(d)) { const st = await fs.stat(path.join(d, n)).catch(() => null); if (st?.isFile() && Date.now() - st.mtimeMs > 864e5) await fs.rm(path.join(d, n), { force: true }); }
  const h = await fs.open(path.join(d, id), 'wx');
  try { await h.writeFile(b); await h.sync(); } finally { await h.close(); }
}

// ---------- o Windows deste computador ----------
// Abrir é só para documentos e mídia: nada que o Windows executaria
const ABRE = new Set([...Object.keys(TIPOS).filter((e) => e !== 'apk'), 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'ods', 'odp', 'rtf', 'epub', 'zip', 'rar', '7z', 'psd', 'svg', 'tif', 'tiff', 'wma', 'm4v']);
export async function noWindows(acao: string, ids: unknown) {
  if (naVercel || process.platform !== 'win32') throw new ApiError(404, 'Só no ORBE instalado no computador.');
  if (!Array.isArray(ids) || !ids.length || ids.length > 500) throw new ApiError(400, 'Escolha até 500 arquivos.');
  const abs: string[] = [];
  for (const id of ids) abs.push((await item(String(id))).abs);
  for (const a of abs) if (!(await fs.stat(a).catch(() => null))) throw new ApiError(404, 'O arquivo não está mais na pasta.');
  if (acao === 'copiar') {
    // Fica na área de transferência como arquivo: Ctrl+V cola em uma conversa, em um e-mail ou em outra pasta
    const script = "$ErrorActionPreference='Stop';$l=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd()))|ConvertFrom-Json;Add-Type -AssemblyName System.Windows.Forms;$c=New-Object Collections.Specialized.StringCollection;foreach($x in $l){[void]$c.Add($x)};[Windows.Forms.Clipboard]::SetFileDropList($c)";
    const ok = await new Promise<boolean>((r) => {
      const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { windowsHide: true, stdio: ['pipe', 'ignore', 'ignore'], timeout: 20e3 });
      p.once('error', () => r(false)); p.once('exit', (n) => r(n === 0)); p.stdin.on('error', () => {}); p.stdin.end(Buffer.from(JSON.stringify(abs)).toString('base64'));
    });
    if (!ok) throw new ApiError(500, 'O Windows não deixou copiar. Tente de novo.');
  } else if (acao === 'mostrar' || acao === 'abrir') {
    if (acao === 'abrir' && !ABRE.has(ext(abs[0]))) throw new ApiError(400, 'Este tipo de arquivo o ORBE não abre sozinho. Use “Mostrar na pasta”.');
    // Um nome de arquivo do Windows nunca tem aspas
    spawn('explorer.exe', [acao === 'mostrar' ? `/select,"${abs[0]}"` : `"${abs[0]}"`], { windowsVerbatimArguments: true, detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
  } else throw new ApiError(400, 'Pedido desconhecido.');
}

export { canaisDoCartao, canaisQueMexem, permitirCanal } from './cartaoCanais';

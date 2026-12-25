/**
 * Arquivos gerados na hora (exportar conversas, "exportar" das páginas) são endereços blob:, que o WebView do Android não baixa.
 * Aqui o conteúdo vai em partes para o aplicativo, que pergunta onde salvar. Vale para a tela e para as páginas, que rodam isoladas.
 */
const PARTE = 8 << 20;
async function entrega(b: Blob, nome: string) {
  const id = crypto.randomUUID();
  for (let de = 0; de === 0 || de < b.size; de += PARTE) {
    const q = new URLSearchParams({ id, de: String(de), nome: nome || 'arquivo', tipo: b.type.split(';')[0] || 'application/octet-stream', fim: de + PARTE >= b.size ? '1' : '' });
    const r = await fetch(`/api/celular/baixa?${q}`, { method: 'POST', body: await b.slice(de, de + PARTE).arrayBuffer() });
    if (!r.ok) throw new Error('O aplicativo não recebeu o arquivo.');
  }
}
/** Roda também dentro das páginas: por isso não usa nada de fora. */
function vigia(manda: (b: Blob, nome: string) => void) {
  const pega = (a: HTMLAnchorElement | null) => {
    if (!a || !a.hasAttribute('download') || !a.href.startsWith('blob:')) return false;
    const nome = a.download;
    fetch(a.href).then((r) => r.blob()).then((b) => manda(b, nome)).catch((e) => console.error(e));
    return true;
  };
  const antes = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () { if (!pega(this)) antes.call(this); };
  addEventListener('click', (e) => { const t = e.target as Element | null; if (pega(t?.closest?.('a') ?? null)) e.preventDefault(); }, true);
}
const DENTRO = `<script>(${vigia.toString()})(function(b,n){parent.postMessage({orbe:"baixar-gerado",blob:b,nome:n},"*")})</script>`;

export function ligaDownloads() {
  const falha = (e: unknown) => console.error('[baixar]', e);
  vigia((b, n) => { entrega(b, n).catch(falha); });
  addEventListener('message', (e) => {
    const d = e.data as { orbe?: string; blob?: Blob; nome?: string } | null;
    if (d?.orbe === 'baixar-gerado' && d.blob instanceof Blob && [...document.querySelectorAll('iframe')].some((f) => f.contentWindow === e.source)) entrega(d.blob, String(d.nome ?? '').slice(0, 200)).catch(falha);
  });
  const poe = Element.prototype.setAttribute;
  Element.prototype.setAttribute = function (n: string, v: string) {
    if (this instanceof HTMLIFrameElement && n.toLowerCase() === 'srcdoc') { const s = String(v), m = /<head[^>]*>/i.exec(s) ?? /<html[^>]*>/i.exec(s) ?? /^\s*<!doctype[^>]*>/i.exec(s), i = m ? m.index + m[0].length : 0; return poe.call(this, n, s.slice(0, i) + DENTRO + s.slice(i)); }
    return poe.call(this, n, v);
  };
}

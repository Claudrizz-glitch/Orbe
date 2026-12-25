/*
 * ORBE offline.
 * - Guarda no aparelho o que já foi aberto online: a interface, o espaço de trabalho,
 *   mensagens, páginas e arquivos vistos. Sem internet, mostra essa última cópia.
 * - Rede primeiro para os dados; a cópia só é usada quando a rede falha.
 * - O app faz uma cópia completa (todos os canais, páginas e arquivos) passando por aqui.
 * - Envios (POST/PUT/PATCH/DELETE) não passam pelo service worker: o que é feito offline
 *   fica numa fila do próprio app (IndexedDB) e é enviado quando a conexão volta.
 * - Sair do ORBE apaga toda a cópia do aparelho.
 * - Login vencido (401) apaga mensagens e páginas; os arquivos ficam trancados (não são entregues)
 *   até entrar de novo, para não baixar centenas de MB outra vez.
 */
const VERSAO = 'v1';
const INTERFACE = `orbe-interface-${VERSAO}`; // código do app (_next/static, ícones)
const DADOS = 'orbe-dados';                    // respostas da API e a página inicial
const ARQUIVOS = 'orbe-arquivos';              // anexos e imagens já vistos
const LIMITE_ARQUIVOS = 600 * 1024 * 1024;     // 600 MB
const MAIOR_ARQUIVO = 100 * 1024 * 1024;       // igual ao de copiaCompleta.ts
const MARCA = 'x-orbe-copia';                  // data em que a resposta foi guardada
const TAMANHO = 'x-orbe-tamanho';              // o servidor envia em partes, sem content-length
// Igual a SANDBOX_CSP (src/lib/server/files.ts): HTML aberto da cópia continua isolado do ORBE
const SANDBOX_CSP = "sandbox allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads; frame-ancestors 'self'";

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) {
      if (k.startsWith('orbe-interface-') && k !== INTERFACE) await caches.delete(k);
    }
    await self.clients.claim();
  })());
});

async function apagarCopia() {
  await Promise.all([caches.delete(DADOS), caches.delete(ARQUIVOS)]);
}

/** Login vencido: sem a tela inicial guardada, arquivo() deixa de entregar os arquivos da cópia. */
const trancarCopia = () => caches.delete(DADOS);
const trancada = async () => !(await caches.match('/', { cacheName: DADOS }));

self.addEventListener('message', (e) => {
  if (e.data && e.data.orbe === 'apagar-copia') e.waitUntil(apagarCopia());
});

/** Resposta guardada com a data da cópia num cabeçalho, para o app avisar "offline desde…". */
async function guardar(cacheName, key, res) {
  const headers = new Headers(res.headers);
  headers.set(MARCA, new Date().toISOString());
  const body = await res.blob();
  headers.set(TAMANHO, String(body.size));
  try {
    const cache = await caches.open(cacheName);
    await cache.put(key, new Response(body, { status: res.status, statusText: res.statusText, headers }));
    return body.size;
  } catch { return 0; } // sem espaço no aparelho: segue online, só não fica na cópia
}

async function aparar() {
  const cache = await caches.open(ARQUIVOS);
  const keys = await cache.keys();
  let total = 0;
  const tamanhos = [];
  for (const k of keys) {
    const r = await cache.match(k);
    const n = Number(r && r.headers.get(TAMANHO)) || 0;
    tamanhos.push([k, n]);
    total += n;
  }
  // As mais antigas saem primeiro (a ordem das chaves é a de inserção)
  for (const [k, n] of tamanhos) {
    if (total <= LIMITE_ARQUIVOS) break;
    await cache.delete(k);
    total -= n;
  }
}

/** Servidor ou banco fora do ar, ou hospedagem pausada por limite de uso (402): vale a cópia do aparelho. */
const foraDoAr = (res) => res.status >= 500 || res.status === 402;

async function semConexao(req) {
  return new Response(JSON.stringify({ error: 'Sem conexão e sem cópia salva deste conteúdo no aparelho.' }), {
    status: 503, headers: { 'Content-Type': 'application/json; charset=utf-8', [MARCA]: 'nenhuma' },
  });
}

const PAGINA_OFFLINE = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>ORBE · sem conexão</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#07080c;color:#e7e6ef;font:16px/1.6 system-ui,sans-serif;text-align:center;padding:24px}
main{max-width:420px}h1{font-weight:600;font-size:1.3rem}p{color:#9a9cab}button{margin-top:12px;background:#8b7cf6;border:0;color:#0c0e16;font:inherit;font-weight:600;padding:9px 18px;border-radius:9px;cursor:pointer}</style></head>
<body><main><h1>Sem conexão</h1><p>Este aparelho ainda não tem uma cópia do ORBE. Abra o ORBE uma vez com internet para poder ver tudo offline depois.</p><button onclick="location.reload()">Tentar de novo</button></main></body></html>`;

/** Página inicial (o app inteiro): rede primeiro; sem rede, a última versão guardada. */
async function navegacao(req) {
  const url = new URL(req.url);
  try {
    const res = await fetch(req);
    if (foraDoAr(res)) { // melhor a cópia do que uma tela de erro
      const copia = await caches.match('/', { cacheName: DADOS });
      if (copia) return copia;
    }
    if (url.pathname === '/') {
      if (res.ok && !res.redirected && res.type === 'basic') await guardar(DADOS, '/', res.clone());
      // Sessão encerrada: a tela inicial só redireciona para o login (numa navegação, o destino vem oculto)
      else if (res.type === 'opaqueredirect' || (res.redirected && new URL(res.url).pathname === '/login')) await trancarCopia();
    }
    return res;
  } catch {
    const copia = await caches.match('/', { cacheName: DADOS });
    if (copia && (url.pathname === '/' || url.pathname === '/login')) return copia;
    return new Response(PAGINA_OFFLINE, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  }
}

/** Dados da API: rede primeiro; sem rede, a cópia (marcada com a data). */
async function dados(req) {
  try {
    // Página já guardada: pergunta só se mudou. Se não mudou (304), usa a cópia e nada é baixado.
    const guardada = new URL(req.url).pathname.endsWith('/page/view') ? await caches.match(req.url, { cacheName: DADOS }) : null;
    const tag = guardada && guardada.headers.get('etag');
    const res = await fetch(tag ? new Request(req.url, { headers: { 'If-None-Match': tag }, credentials: 'same-origin', cache: 'no-store' }) : req);
    if (res.status === 304 && guardada) {
      const headers = new Headers(guardada.headers);
      headers.delete(MARCA); headers.delete(TAMANHO); // é a versão atual, não uma cópia de emergência
      return new Response(guardada.body, { headers });
    }
    if (res.status === 401) { await trancarCopia(); return res; }
    if (res.ok) await guardar(DADOS, req.url, res.clone());
    if (foraDoAr(res)) return (await copiaDosDados(req.url)) || res;
    return res;
  } catch {
    return (await copiaDosDados(req.url)) || semConexao(req);
  }
}

/** Cópia de uma resposta da API. Saltos para uma mensagem são montados com as páginas guardadas. */
async function copiaDosDados(href) {
  const copia = await caches.match(href, { cacheName: DADOS });
  if (copia) return copia;
  const url = new URL(href);
  const local = url.pathname.match(/^\/api\/messages\/([^/]+)\/locate$/);
  const canal = url.pathname.match(/^\/api\/channels\/([^/]+)\/messages$/);
  const alvo = local ? local[1] : canal && url.searchParams.get('around');
  if (!alvo) return null;

  const cache = await caches.open(DADOS);
  const paginas = [];
  for (const k of await cache.keys()) {
    const u = new URL(k.url);
    const m = u.pathname.match(/^\/api\/channels\/([^/]+)\/messages$/);
    if (!m || !u.searchParams.has('offset') || (canal && m[1] !== canal[1])) continue;
    const r = await cache.match(k);
    paginas.push({ offset: Number(u.searchParams.get('offset')), data: r.headers.get(MARCA), p: await r.json() });
  }
  const dona = paginas.flatMap((x) => x.p.messages).find((m) => m.id === alvo);
  if (!dona) return null;
  let corpo = [{ id: dona.id, channel_id: dona.channel_id }];
  if (canal) {
    paginas.sort((a, b) => b.offset - a.offset); // da mais antiga para a mais recente
    corpo = { messages: paginas.flatMap((x) => x.p.messages), attachments: paginas.flatMap((x) => x.p.attachments), replies: paginas.flatMap((x) => x.p.replies), has_more: false };
  }
  return new Response(JSON.stringify(corpo), { headers: { 'Content-Type': 'application/json; charset=utf-8', [MARCA]: paginas[0].data } });
}

/** Arquivos: o caminho de cada arquivo nunca muda de conteúdo, então a cópia vale sempre. */
let desdeApara = 0;
async function arquivo(e) {
  const req = e.request;
  const url = new URL(req.url);
  const chave = url.origin + url.pathname; // ?view e ?download usam a mesma cópia
  const copia = await caches.match(chave, { cacheName: ARQUIVOS });
  if (copia && !(await trancada())) return entregar(copia, req, url);
  try {
    if (copia) { // trancada: só entrega se o servidor confirmar a sessão (sem baixar o arquivo de novo)
      const vale = await fetch(chave, { credentials: 'same-origin', cache: 'no-store' });
      if (vale.status !== 200) return vale;
      vale.body?.cancel().catch(() => {});
      return entregar(copia, req, url);
    }
    // Aberto em nova aba ou baixado: pede o arquivo inteiro, entrega já e guarda a cópia em segundo plano
    if (url.search && !req.headers.has('range')) {
      const inteiro = await fetch(chave, { credentials: 'same-origin' });
      if (inteiro.status === 200) {
        if ((Number(inteiro.headers.get('content-length')) || 0) <= MAIOR_ARQUIVO) e.waitUntil(guardar(ARQUIVOS, chave, inteiro.clone()));
        return entregar(inteiro, req, url);
      }
      if (inteiro.status === 401) await trancarCopia();
      return inteiro;
    }
    const res = await fetch(req);
    if (res.status === 401) { await trancarCopia(); return res; }
    const n = Number(res.headers.get('content-length')) || 0; // 0 = desconhecido
    if (res.status === 200 && !url.search && !req.headers.has('range') && n <= MAIOR_ARQUIVO) {
      desdeApara += await guardar(ARQUIVOS, chave, res.clone());
      if (desdeApara > 20 * 1024 * 1024) { desdeApara = 0; aparar().catch(() => {}); }
    }
    return res;
  } catch {
    return semConexao(req);
  }
}

/** Entrega a cópia como o servidor faria: inteira, um trecho (áudio e vídeo), exibição isolada ou download. */
async function entregar(copia, req, url) {
  const headers = new Headers(copia.headers);
  const baixar = url.searchParams.get('download');
  const ext = url.pathname.split('.').pop().toLowerCase();
  if (baixar !== null) {
    headers.set('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(baixar || 'arquivo')}`);
    return new Response(copia.body, { headers });
  }
  if (url.searchParams.get('view') === '1' && /^(html?|xhtml|svg|xml)$/.test(ext)) {
    headers.set('Content-Type', ext === 'svg' ? 'image/svg+xml' : ext === 'xml' ? 'application/xml' : 'text/html; charset=utf-8');
    headers.set('Content-Security-Policy', SANDBOX_CSP);
    headers.delete('Content-Disposition');
    return new Response(copia.body, { headers });
  }
  const trecho = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') || '');
  if (!trecho || (!trecho[1] && !trecho[2])) return copia;
  const blob = await copia.blob();
  const ini = trecho[1] ? Number(trecho[1]) : Math.max(0, blob.size - Number(trecho[2]));
  const fim = trecho[1] && trecho[2] ? Math.min(Number(trecho[2]), blob.size - 1) : blob.size - 1;
  if (ini > fim) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${blob.size}` } });
  headers.set('Content-Range', `bytes ${ini}-${fim}/${blob.size}`);
  headers.set('Content-Length', String(fim - ini + 1));
  headers.set('Accept-Ranges', 'bytes');
  return new Response(blob.slice(ini, fim + 1), { status: 206, headers });
}

/** Código do app: o nome dos arquivos muda a cada versão, então a cópia vale sempre. */
async function interfaceDoApp(req) {
  const cache = await caches.open(INTERFACE);
  const copia = await cache.match(req);
  if (copia) return copia;
  const res = await fetch(req);
  if (res.ok) await cache.put(req, res.clone());
  return res;
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.method !== 'GET') {
    // Ao sair, apaga a cópia do aparelho (mesmo que o servidor não responda)
    if (url.pathname === '/api/auth/logout') e.waitUntil(apagarCopia());
    return;
  }
  // Arquivos do cartão: já estão no aparelho, e vídeo e música vêm em partes
  if (url.pathname.startsWith('/api/cartao')) return;
  if (url.pathname.startsWith('/api/auth/') || url.pathname === '/sw.js') return;

  // A cópia completa também pede "/" (sem ser navegação), para guardar a tela inicial
  if (url.pathname === '/' || url.pathname === '/login') {
    if (req.mode === 'navigate' || (url.pathname === '/' && !url.search)) e.respondWith(navegacao(req));
    return;
  }
  // Arquivos e páginas abertos em quadro ou em nova aba são navegações: passam pela cópia também
  if (url.pathname.startsWith('/api/files/')) { e.respondWith(arquivo(e)); return; }
  if (url.pathname.startsWith('/api/')) { e.respondWith(dados(req)); return; }
  if (url.pathname.startsWith('/_next/static/') || url.pathname.startsWith('/icons/') ||
      url.pathname === '/icon.svg' || url.pathname === '/manifest.webmanifest') {
    e.respondWith(interfaceDoApp(req));
  }
});

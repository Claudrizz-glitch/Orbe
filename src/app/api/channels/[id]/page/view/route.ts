import { ApiError, protectedRoute } from '@/lib/server/api';
import { store } from '@/lib/server/store';
import * as v from '@/lib/server/validate';
import { SANDBOX_CSP } from '@/lib/server/files';
import { canaisLidos, currentItems, etiqueta, etiquetaVale, injectShim, outrasPaginas, storageShim, ultimaVersao } from '@/lib/server/pageState';

type Ctx = { params: Promise<{ id: string }> };

// HTML das páginas na memória do servidor (o conteúdo de um caminho nunca muda)
const htmls = new Map<string, string>();
const LIMITE = 12;
function lembrar(path: string, html: string) {
  htmls.set(path, html);
  if (htmls.size > LIMITE) htmls.delete(htmls.keys().next().value!);
}

/**
 * Exibe a página do canal, isolada (CSP sandbox), com o localStorage do ORBE
 * injetado — assim o que a página salva fica guardado no ORBE, com histórico.
 */
export const GET = protectedRoute<Ctx>(async (req, { params }) => {
  const id = v.uuid((await params).id);
  const s = store();
  const [ch] = await s.select<{ page_path: string | null; space_id: string }>('channels', { cols: 'page_path, space_id', eq: { id } });
  if (!ch) throw new ApiError(404, 'Canal não encontrado.');
  if (!ch.page_path) throw new ApiError(404, 'Este canal ainda não tem página.');
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host') ?? req.nextUrl.host;
  const proto = req.headers.get('x-forwarded-proto') ?? req.nextUrl.protocol.replace(':', '');
  const origem = `${proto}://${host}`;

  const tem = req.headers.get('if-none-match');
  if (await etiquetaVale(tem, ch.page_path, origem, id)) {
    return new Response(null, { status: 304, headers: { ETag: tem!, 'Cache-Control': 'no-store' } });
  }

  let html = htmls.get(ch.page_path);
  if (html === undefined) {
    const file = await s.fileResponse(ch.page_path, { view: true });
    if (!file.ok) throw new ApiError(404, 'Arquivo da página não encontrado.');
    html = await file.text();
    lembrar(ch.page_path, html);
  }
  // As versões são lidas antes dos dados: se algo for salvo no meio, a etiqueta fica velha e a próxima abertura relê
  const dados = await ultimaVersao(id);
  const canais = await canaisLidos(html, id, ch.space_id);
  const versoes = await Promise.all(canais.map(async (c) => [c, await ultimaVersao(c)] as [string, string]));
  const body = injectShim(html, storageShim(await currentItems(id), origem, await outrasPaginas(html, id, ch.space_id)));

  return new Response(body, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': SANDBOX_CSP,
      'Cache-Control': 'no-store',
      ETag: etiqueta(ch.page_path, origem, dados, versoes),
      'X-Content-Type-Options': 'nosniff',
    },
  });
});

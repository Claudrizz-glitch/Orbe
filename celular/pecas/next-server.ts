export type NextRequest = Pedido;
/** O pedaço de NextRequest que as rotas usam. */
export class Pedido {
  nextUrl: URL;
  constructor(public method: string, public url: string, public headers: Headers, private corpo: Uint8Array) { this.nextUrl = new URL(url); }
  private resposta() { return new Response(this.corpo.slice() as BodyInit, { headers: { 'content-type': this.headers.get('content-type') ?? 'application/octet-stream' } }); }
  arrayBuffer() { return this.resposta().arrayBuffer(); }
  json() { return this.resposta().json(); }
  text() { return this.resposta().text(); }
  formData() { return this.resposta().formData(); }
}
export const NextResponse = { json: (d: unknown, o?: ResponseInit) => Response.json(d, o) };

/** A pasta "backup-pessoal" é lida pelo aplicativo (Cartao.java). Mudanças seguem as mesmas regras do computador; o aplicativo só toca nos arquivos. */
import { ErroPasta, mexe, type Disco } from '../../sincronia/pasta.mjs';
import { ApiError } from '../../src/lib/server/api';
import { ponte } from '../ponte';
export { canaisDoCartao, canaisQueMexem, permitirCanal } from '../../src/lib/server/cartaoCanais';

const pede = <T>(f: string, a: Record<string, unknown>) => ponte().disco({ f, ...a }) as Promise<T>;
const disco: Disco = {
  info: (ps) => pede('info', { ps }), lista: (p) => pede('lista', { p }), lote: (ops) => pede('lote', { ops }),
  data: (p, mt) => pede('data', { p, mt }), le: (p) => pede('le', { p }), acrescenta: (p, s) => pede('acrescenta', { p, s }), escreve: (p, s) => pede('escreve', { p, s }),
};
let vez: Promise<unknown> = Promise.resolve();
export function mexerCartao(pedido: Record<string, unknown>) {
  const r = vez.then(() => mexe(disco, pedido)).catch((e) => { throw e instanceof ErroPasta ? new ApiError(400, e.message) : e; });
  vez = r.catch(() => {});
  return r;
}

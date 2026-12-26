import 'server-only';
import type { Ficha } from '../cartao';
import { store } from './store';

/**
 * Nome, artista e gênero corrigidos de cada música, pelo id do arquivo. Ficam em settings ("cartao.fichas"): valem em todos os
 * aparelhos e a sincronização junta música por música. O arquivo de áudio nunca muda.
 */
const CHAVE = 'cartao.fichas';
export async function fichas(): Promise<Record<string, Ficha>> {
  const [r] = await store().select<{ value: Record<string, Ficha> }>('settings', { cols: 'value', eq: { key: CHAVE } });
  return r?.value ?? {};
}
let vez: Promise<unknown> = Promise.resolve();
export function mudarFichas(f: (atual: Record<string, Ficha>) => Record<string, Ficha>): Promise<void> {
  const r = vez.then(async () => {
    const s = store(), value = f(await fichas());
    await s.insert('settings', [{ key: CHAVE, value }], { ignoreDuplicatesOn: 'key', cols: 'key' });
    await s.update('settings', { eq: { key: CHAVE } }, { value }, 'key');
  });
  vez = r.catch(() => {});
  return r;
}

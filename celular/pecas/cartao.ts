import { store } from './store';
/** A pasta "cartão sd" é lida pelo aplicativo (Cartao.java); aqui ficam só as permissões das páginas. */
const CHAVE = 'cartao.canais';
export async function canaisDoCartao(): Promise<string[]> {
  const [r] = await store().select<{ value: { ids?: string[] } }>('settings', { cols: 'value', eq: { key: CHAVE } });
  return r?.value?.ids ?? [];
}
export async function permitirCanal(id: string) {
  const ids = [...new Set([...(await canaisDoCartao()), id])];
  await store().insert('settings', [{ key: CHAVE, value: { ids } }], { ignoreDuplicatesOn: 'key', cols: 'key' });
  await store().update('settings', { eq: { key: CHAVE } }, { value: { ids } }, 'key');
}

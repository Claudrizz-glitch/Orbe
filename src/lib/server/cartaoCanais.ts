import { store } from './store';
/** Quais páginas a pessoa autorizou a ver os arquivos do cartão ("cartao.canais") e a mexer neles ("cartao.mexer"). */
type Chave = 'cartao.canais' | 'cartao.mexer';
async function ids(chave: Chave): Promise<string[]> {
  const [r] = await store().select<{ value: { ids?: string[] } }>('settings', { cols: 'value', eq: { key: chave } });
  return r?.value?.ids ?? [];
}
async function poe(chave: Chave, id: string) {
  const value = { ids: [...new Set([...(await ids(chave)), id])] }, s = store();
  await s.insert('settings', [{ key: chave, value }], { ignoreDuplicatesOn: 'key', cols: 'key' });
  await s.update('settings', { eq: { key: chave } }, { value }, 'key');
}
export const canaisDoCartao = () => ids('cartao.canais');
export const canaisQueMexem = () => ids('cartao.mexer');
export const permitirCanal = (id: string, mexer = false) => poe(mexer ? 'cartao.mexer' : 'cartao.canais', id);

export type TipoCartao = 'foto' | 'video' | 'audio' | 'doc';
/** Um arquivo da pasta "backup-pessoal". Nomes curtos: são milhares por resposta. */
export interface ItemCartao {
  id: string;
  n: string;        // nome do arquivo
  p: string;        // pasta, a partir do cartão
  tp: TipoCartao;
  t: number;        // bytes
  d: number;        // data (ms)
  q?: 1;            // data aproximada: só a do arquivo
  ti?: string;      // música: título
  a?: string;       // música: artista (vários, separados por "; ")
  g?: string;       // música: gênero
  dur?: number;     // música: segundos (0 = desconhecida)
  capa?: 0 | 1;
  sm?: 1;           // foto ou vídeo ainda sem miniatura pronta
}
/** Nome, artista e gênero corrigidos de uma música. */
export interface Ficha { t: string; a: string; g: string }
export const artistasDe = (a: string) => a.split(/\s*;\s*/).filter(Boolean);
/** Uma vez que uma música tocou: [arquivo, início (ms), segundos ouvidos, duração, título, artista] */
export type Escuta = [string, number, number, number, string, string];

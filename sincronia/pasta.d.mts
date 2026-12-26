export interface InfoDisco { pasta: boolean; t: number; mt: number }
export type OpDisco = { o: 'cria' | 'vazia' | 'apaga'; p: string } | { o: 'move'; de: string; para: string };
export interface Disco {
  info(ps: string[]): Promise<(InfoDisco | null)[]>;
  lista(p: string): Promise<(InfoDisco & { p: string })[]>;
  lote(ops: OpDisco[]): Promise<string[]>;
  le(p: string): Promise<string | null>;
  acrescenta(p: string, s: string): Promise<void>;
  escreve(p: string, s: string): Promise<void>;
  data?(p: string, mt: number): Promise<void>;
}
export class ErroPasta extends Error {}
export function mexe(d: Disco, pedido: Record<string, unknown>): Promise<Record<string, unknown>>;
export function idDe(p: string): Promise<string>;

type V = string | number | null;
interface Sql { p(t: string, c: string): string; f(c: string): string; hora(c: string): string; valor(t: string, c: string, v: unknown): V; toca: boolean; maior: string; dados?: string }
export function montaPassos(o: Record<string, unknown>, colunas: Record<string, string[]>, sql: Sql, agora: string, prova: string): { s: string; p: V[] }[];

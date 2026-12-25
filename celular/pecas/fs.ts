import { ponte } from '../ponte';
/** Só o que primeiroUso usa: ler as páginas em branco de modelos/. */
export const readFile = (caminho: string) => ponte().modelo(caminho.split('/').pop()!);

import 'server-only';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { persist, store } from './store';
import { logTarget } from './audit';
import { permitirCanal } from './cartao';

/**
 * ORBE recém-instalado: cria o espaço "Organização pessoal", com páginas vazias
 * prontas para preencher (arquivos em modelos/), e o #log.
 * Acontece uma vez só: quem apagar o espaço depois não o recebe de volta.
 */
const CHAVE = 'inicio.criado';

// O nome do canal importa: o Painel lê os registros da página "Saúde"
const PAGINAS = [
  { nome: 'Painel', arquivo: 'painel.html', topico: 'Rotina, diário, inventário, metas e projetos.' },
  { nome: 'Biblioteca', arquivo: 'biblioteca.html', topico: 'Estantes para guardar textos, links e arquivos.' },
  { nome: 'Saúde', arquivo: 'saude.html', topico: 'Treino, alimentação, sono e anotações de saúde.' },
  { nome: 'Profissional', arquivo: 'profissional.html', topico: 'Currículo editável: preencha as seções e baixe o PDF.' },
  { nome: 'Gerenciador', arquivo: 'gerenciador.html', topico: 'Fotos, vídeos, músicas e documentos da pasta backup-pessoal.', cartao: true },
];

export async function primeiroUso(): Promise<boolean> {
  const s = store();
  if (await s.count('spaces')) return false;
  const [marca] = await s.insert<{ key: string }>('settings', [{ key: CHAVE, value: { at: new Date().toISOString() } }], { ignoreDuplicatesOn: 'key', cols: 'key' });
  if (!marca) return false;

  let espaco: string | null = null;
  const arquivos: string[] = [];
  try {
    const paginas = await Promise.all(PAGINAS.map((p) => readFile(path.join(/*turbopackIgnore: true*/ process.env.ORBE_MODELOS || path.join(process.cwd(), 'modelos'), p.arquivo))));
    const [sp] = await s.insert<{ id: string }>('spaces', [{ name: 'Organização pessoal', position: 0 }], { cols: 'id' });
    espaco = sp.id;
    for (const [i, p] of PAGINAS.entries()) {
      const id = randomUUID();
      const destino = `pages/${id}/${randomUUID()}.html`;
      await s.putFile(destino, new Uint8Array(paginas[i]), 'text/html; charset=utf-8');
      arquivos.push(destino);
      await s.insert('channels', [{ id, space_id: espaco, name: p.nome, topic: p.topico, kind: 'page', page_path: destino, position: i }]);
      if (p.cartao) await permitirCanal(id);
    }
    await logTarget();
    await persist();
    return true;
  } catch (e) {
    // Não deixa o começo pela metade: desfaz o que criou e tenta de novo na próxima abertura
    console.error('[ORBE] não foi possível criar o espaço inicial', e);
    if (espaco) await s.remove('spaces', { eq: { id: espaco } }).catch(() => {});
    for (const a of arquivos) await s.removeFile(a).catch(() => {});
    for (const key of [CHAVE, 'cartao.canais']) await s.remove('settings', { eq: { key } }).catch(() => {});
    return false;
  }
}

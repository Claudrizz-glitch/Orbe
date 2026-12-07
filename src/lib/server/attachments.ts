import 'server-only';
import { store } from './store';
import { ApiError } from './api';
import { COLORS, audit, block, describeChannel, identityName, isLogChannel, when } from './audit';

/**
 * Tira um anexo da mensagem. Fora do LOG, o arquivo não é apagado: vai para um registro
 * em LOG › #log (recuperável). `trocadoPor` registra que ele foi substituído por outro arquivo.
 */
export async function retirarAnexo(id: string, trocadoPor?: string): Promise<{ logged: boolean }> {
  const s = store();
  const [a] = await s.select<{ storage_path: string; file_name: string; size_bytes: number; message_id: string }>('attachments', { cols: 'storage_path, file_name, size_bytes, message_id', eq: { id } });
  if (!a) throw new ApiError(404, 'Anexo não encontrado.');
  const [m] = await s.select<{ channel_id: string; identity_id: string | null; content: string; display_at: string }>('messages', { cols: 'channel_id, identity_id, content, display_at', eq: { id: a.message_id } });
  if (m && !(await isLogChannel(m.channel_id))) {
    const logged = await audit({
      title: trocadoPor ? 'Anexo trocado em uma mensagem' : 'Anexo removido de uma mensagem',
      color: trocadoPor ? COLORS.edit : COLORS.delete,
      author: await identityName(m.identity_id),
      fields: [
        { label: 'Canal de texto', value: await describeChannel(m.channel_id) },
        { label: trocadoPor ? 'Arquivo anterior' : 'Arquivo', value: `${a.file_name} (${Math.max(1, Math.round(a.size_bytes / 1024))} KB) — preservado neste registro` },
        ...(trocadoPor ? [{ label: 'Substituído por', value: trocadoPor }] : []),
        { label: 'Mensagem', value: `\n${block(m.content.slice(0, 1500))}` },
      ],
      footer: `ID da mensagem: ${a.message_id} · Data exibida: ${when(m.display_at)}`,
      attachmentIds: [id],
      ref: { event: trocadoPor ? 'attachment.replace' : 'attachment.remove', attachment_id: id, message_id: a.message_id },
    });
    if (logged) return { logged: true };
  }
  await s.remove('attachments', { eq: { id } });
  await s.removeFile(a.storage_path).catch(() => {});
  return { logged: false };
}

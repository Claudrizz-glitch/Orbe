/** Colunas de cada tabela, na ordem. d data · j json · b sim/não · u id · t texto · n número */
export const COLUNAS = {
  identities: { id: 'u', name: 't', avatar_path: 't', description: 't', color: 't', is_owner: 'b', position: 'n', created_at: 'd', updated_at: 'd' },
  spaces: { id: 'u', name: 't', icon: 't', icon_path: 't', color: 't', appearance: 'j', position: 'n', created_at: 'd', updated_at: 'd' },
  categories: { id: 'u', space_id: 'u', name: 't', icon: 't', color: 't', collapsed: 'b', position: 'n', parent_id: 'u', created_at: 'd', updated_at: 'd' },
  channels: { id: 'u', space_id: 'u', category_id: 'u', name: 't', icon: 't', color: 't', topic: 't', sort_mode: 't', position: 'n', kind: 't', page_path: 't', created_at: 'd', updated_at: 'd' },
  messages: { id: 'u', channel_id: 'u', identity_id: 'u', reply_to_id: 'u', content: 't', content_format: 't', display_at: 'd', position: 'n', pinned_at: 'd', edited_at: 'd', source_ref: 't', extra: 'j', created_at: 'd', updated_at: 'd' },
  attachments: { id: 'u', message_id: 'u', storage_path: 't', file_name: 't', mime_type: 't', size_bytes: 'n', width: 'n', height: 'n', position: 'n', created_at: 'd' },
  settings: { key: 't', value: 'j', updated_at: 'd' },
  page_history: { id: 'u', channel_id: 'u', at: 'd', items: 'j', changes: 'j' },
  access_sessions: { id: 'u', token_hash: 't', user_agent: 't', created_at: 'd', last_seen_at: 'd', expires_at: 'd' },
  login_attempts: { id: 'n', ip_hash: 't', success: 'b', attempted_at: 'd' },
  import_map: { source: 't', kind: 't', external_id: 't', local_id: 'u', created_at: 'd' },
  import_jobs: { id: 'u', source: 't', external_id: 't', name: 't', space_id: 'u', status: 't', options: 'j', state: 'j', stats: 'j', log: 'j', error: 't', created_at: 'd', updated_at: 'd', finished_at: 'd' },
  escutas: { id: 'u', arquivo: 't', titulo: 't', artista: 't', segundos: 'n', duracao: 'n', at: 'd' },
};

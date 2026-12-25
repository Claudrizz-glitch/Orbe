/** Mesmo esquema de db/schema.sql, em SQLite. Datas em texto ISO (UTC, milissegundos); JSON em texto. */
const cor = (c: string) => `check (${c} glob '#[0-9a-fA-F][0-9a-fA-F][0-9a-fA-F][0-9a-fA-F][0-9a-fA-F][0-9a-fA-F]')`;
const nome = "name text not null check (length(name) between 1 and 100)";
const datas = 'created_at text not null, updated_at text not null';

export const ESQUEMA: string[] = [
  `create table if not exists identities (id text primary key, ${nome}, avatar_path text, description text check (length(description) <= 2000), color text ${cor('color')}, is_owner integer not null default 0, position real not null default 0, ${datas})`,
  'create unique index if not exists identities_single_owner on identities (is_owner) where is_owner',
  `create table if not exists spaces (id text primary key, ${nome}, icon text check (length(icon) <= 32), icon_path text, color text ${cor('color')}, appearance text not null default '{}', position real not null default 0, ${datas})`,
  `create table if not exists categories (id text primary key, space_id text not null references spaces (id) on delete cascade, ${nome}, icon text check (length(icon) <= 32), color text ${cor('color')}, collapsed integer not null default 0, position real not null default 0, parent_id text references categories (id) on delete set null, ${datas})`,
  'create index if not exists categories_space on categories (space_id, position)',
  'create index if not exists categories_parent on categories (parent_id)',
  `create table if not exists channels (id text primary key, space_id text not null references spaces (id) on delete cascade, category_id text references categories (id) on delete set null, ${nome}, icon text check (length(icon) <= 32), color text ${cor('color')}, topic text check (length(topic) <= 1000), sort_mode text not null default 'manual' check (sort_mode in ('manual', 'chronological')), position real not null default 0, kind text not null default 'chat' check (kind in ('chat', 'page')), page_path text, ${datas})`,
  'create index if not exists channels_space on channels (space_id, category_id, position)',
  'create index if not exists channels_category on channels (category_id)',
  // A categoria de um canal é sempre do mesmo espaço
  ...['insert', 'update of category_id, space_id'].map((q, i) => `create trigger if not exists channels_mesmo_espaco_${i} before ${q} on channels when new.category_id is not null and not exists (select 1 from categories where id = new.category_id and space_id = new.space_id) begin select raise(abort, 'FOREIGN KEY constraint failed'); end`),
  `create table if not exists messages (id text primary key, channel_id text not null references channels (id) on delete cascade, identity_id text references identities (id) on delete set null, reply_to_id text references messages (id) on delete set null, content text not null default '' check (length(content) <= 200000), content_format text not null default 'markdown', display_at text not null, position real not null default 0, pinned_at text, edited_at text, source_ref text unique, extra text not null default '{}', ${datas})`,
  'create index if not exists messages_channel_position on messages (channel_id, position)',
  'create index if not exists messages_channel_display on messages (channel_id, display_at)',
  'create index if not exists messages_identity on messages (identity_id)',
  'create index if not exists messages_reply on messages (reply_to_id)',
  "create table if not exists attachments (id text primary key, message_id text not null references messages (id) on delete cascade, storage_path text not null unique, file_name text not null check (length(file_name) between 1 and 255), mime_type text not null default 'application/octet-stream', size_bytes integer not null default 0 check (size_bytes >= 0), width integer, height integer, position real not null default 0, created_at text not null)",
  'create index if not exists attachments_message on attachments (message_id, position)',
  "create table if not exists settings (key text primary key check (length(key) between 1 and 100), value text not null default '{}', updated_at text not null)",
  "create table if not exists page_history (id text primary key, channel_id text not null references channels (id) on delete cascade, at text not null, items text not null default '{}', changes text not null default '[]')",
  'create index if not exists page_history_channel_at on page_history (channel_id, at desc)',
  'create table if not exists access_sessions (id text primary key, token_hash text not null unique, user_agent text, created_at text not null, last_seen_at text not null, expires_at text not null)',
  'create table if not exists login_attempts (id integer primary key autoincrement, ip_hash text not null, success integer not null, attempted_at text not null)',
  "create table if not exists import_map (source text not null, kind text not null check (kind in ('space', 'category', 'channel', 'identity')), external_id text not null, local_id text not null, created_at text not null, primary key (source, kind, external_id))",
  "create table if not exists import_jobs (id text primary key, source text not null check (source in ('discord')), external_id text not null, name text not null, space_id text references spaces (id) on delete set null, status text not null default 'running' check (status in ('running', 'done', 'error', 'cancelled')), options text not null default '{}', state text not null default '{}', stats text not null default '{}', log text not null default '[]', error text, created_at text not null, updated_at text not null, finished_at text)",
  "create table if not exists escutas (id text primary key, arquivo text not null, titulo text not null default '', artista text not null default '', segundos integer not null default 0, duracao integer not null default 0, at text not null)",
  'create index if not exists escutas_at on escutas (at)',
  // O conteúdo fica na pasta de arquivos; aqui, só o que descreve
  'create table if not exists files (path text primary key, content_type text not null, size_bytes integer not null, created_at text not null)',
];

/** Colunas de cada tabela, na ordem. d data · j json · b sim/não · u id · t texto · n número */
export const COLUNAS: Record<string, Record<string, 'd' | 'j' | 'b' | 'u' | 't' | 'n'>> = {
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
/** Datas que o banco preenche sozinho quando ninguém informa. */
export const AGORA = new Set(['created_at', 'updated_at', 'display_at', 'at', 'last_seen_at', 'attempted_at']);

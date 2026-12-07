'use client';

import { useCallback, useEffect, useMemo, useState, useRef } from 'react';
import type { Attachment, Category, Channel, ImportJob, Space, Workspace } from '@/lib/types';
import { DiscordImportDialog } from './DiscordImportDialog';
import { IdentitiesDialog } from './IdentitiesDialog';
import { ExportDialog, type ExportRequest } from './ExportDialog';
import { shift, useWorkspace } from '@/lib/client/useWorkspace';
import { api } from '@/lib/client/api';
import { SpaceRail } from './SpaceRail';
import { ChannelSidebar } from './ChannelSidebar';
import { MainPanel } from './MainPanel';
import { EntityDialog, type EntityValues } from './EntityDialog';
import { descendantsOf, pathOf, siblingsOf, treeOrder } from '@/lib/categoryTree';
import { useToast } from './ui/Toasts';
import { useConfirm } from './ui/ConfirmDialog';
import type { MenuEntry } from './ui/ContextMenu';
import { apagarCopiaLocal, useOffline } from '@/lib/client/offline';
import { iniciarCopiaCompleta } from '@/lib/client/copiaCompleta';
import { ouvirFila, sincronizarFila, useFila } from '@/lib/client/fila';
import { IconDown, IconEdit, IconExport, IconFolder, IconHash, IconPage, IconTrash, IconUp, IconCloudOff } from './ui/Icons';

type Dialog =
  | { kind: 'space'; space?: Space }
  | { kind: 'category'; spaceId: string; category?: Category; parentId?: string | null }
  | { kind: 'channel'; spaceId: string; categoryId: string | null; channel?: Channel; newKind?: 'chat' | 'page' }
  | null;

// Preferências de navegação deste dispositivo (conveniência; não são dados do usuário)
const LS_LAST = 'orbe:last-channel-by-space';
const LS_NAV = 'orbe:nav-hidden';
const readLS = <T,>(k: string, fallback: T): T => {
  try { const v = localStorage.getItem(k); return v ? (JSON.parse(v) as T) : fallback; } catch { return fallback; }
};
const writeLS = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } };

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function OrbeApp({ initial }: { initial: Workspace }) {
  const offline = useOffline();
  const w = useWorkspace(initial);
  const toast = useToast();
  const confirm = useConfirm();

  const [spaceId, setSpaceId] = useState<string | null>(null);
  const [channelId, setChannelId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [navHidden, setNavHidden] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const drawerRef = useRef(drawer);
  drawerRef.current = drawer;
  // Celular: deslizar o dedo para a direita abre a lista de canais; para a esquerda, fecha
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 767px)');
    let ini: { x: number; y: number; t: number } | null = null;
    const ignorar = (el: Element | null) => {
      for (let e = el; e && e !== document.body; e = e.parentElement) {
        if (e.matches('input, textarea, select, [contenteditable="true"], [contenteditable="plaintext-only"], .ctx-menu, .modal')) return true;
        const cs = getComputedStyle(e);
        if (/(auto|scroll)/.test(cs.overflowX) && e.scrollWidth > e.clientWidth + 2) return true; // conteúdo que rola de lado
      }
      return false;
    };
    const start = (ev: TouchEvent) => {
      if (!mq.matches || ev.touches.length !== 1 || ignorar(ev.target as Element)) { ini = null; return; }
      ini = { x: ev.touches[0].clientX, y: ev.touches[0].clientY, t: Date.now() };
    };
    const end = (ev: TouchEvent) => {
      const s = ini; ini = null;
      if (!s || document.querySelector('[aria-pressed="true"][aria-roledescription="sortable"]')) return;
      const t = ev.changedTouches[0], dx = t.clientX - s.x, dy = t.clientY - s.y;
      if (Date.now() - s.t > 700 || Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.8) return;
      if (dx > 0 && !drawerRef.current) setDrawer(true);
      else if (dx < 0 && drawerRef.current) setDrawer(false);
    };
    document.addEventListener('touchstart', start, { passive: true });
    document.addEventListener('touchend', end, { passive: true });
    return () => { document.removeEventListener('touchstart', start); document.removeEventListener('touchend', end); };
  }, []);
  // Offline: cópia completa no aparelho + fila de envios feitos sem conexão
  const fila = useFila();
  useEffect(() => iniciarCopiaCompleta(), []);
  useEffect(() => {
    void sincronizarFila();
    return ouvirFila((e) => {
      if (e.tipo === 'descartado') toast.error(`Um envio feito offline foi recusado pelo servidor: ${e.erro}`);
    });
  }, [toast]);
  const filaAnterior = useRef(0);
  useEffect(() => {
    if (filaAnterior.current > 0 && fila.length === 0 && offline === null) toast.success('Tudo o que você fez offline foi enviado.');
    filaAnterior.current = fila.length;
  }, [fila.length, offline, toast]);

  const [ready, setReady] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [job, setJob] = useState<ImportJob | null>(null);
  const [paused, setPaused] = useState(false);

  // ── Importação: chama etapas curtas no servidor até concluir ──
  useEffect(() => {
    if (!job || job.status !== 'running' || paused) return;
    let alive = true;
    (async () => {
      let lastRefresh = Date.now();
      while (alive) {
        try {
          const j = await api<ImportJob>(`/api/discord/import/${job.id}/step`, { method: 'POST' });
          if (!alive) break;
          setJob(j);
          // Mostra canais e identidades novos enquanto importa
          if (Date.now() - lastRefresh > 15000) { lastRefresh = Date.now(); w.refresh().catch(() => {}); }
          if (j.status !== 'running') {
            await w.refresh().catch(() => {});
            if (j.status === 'done') toast.success(`“${j.name}” importado: ${j.stats.messages.toLocaleString('pt-BR')} mensagens.`);
            else if (j.status === 'error') toast.error('A importação foi interrompida. Abra a janela de importação para continuar.');
            break;
          }
        } catch (e) {
          if (!alive) break;
          toast.error(`Importação pausada: ${(e as Error).message}`);
          setPaused(true);
          break;
        }
        await new Promise((r) => setTimeout(r, 400));
      }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job?.id, job?.status, paused]);

  async function jobAction(action: 'resume' | 'cancel') {
    if (!job) return;
    try { setJob(await api<ImportJob>(`/api/discord/import/${job.id}`, { method: 'PATCH', body: { action } })); setPaused(false); }
    catch (e) { toast.error((e as Error).message); }
  }

  const identities = useMemo(() => new Map(w.ws.identities.map((i) => [i.id, i])), [w.ws.identities]);

  // Identidade ativa no campo de escrita (lembrada neste dispositivo)
  const [activeIdentity, setActiveIdentity] = useState<string | null>(null);
  const [jumpTo, setJumpTo] = useState<string | null>(null);
  const [exportReq, setExportReq] = useState<ExportRequest | null>(null);
  const [identitiesOpen, setIdentitiesOpen] = useState(false);
  useEffect(() => { setActiveIdentity(readLS<string | null>('orbe:active-identity', null)); }, []);
  const chooseIdentity = (id: string) => { setActiveIdentity(id); writeLS('orbe:active-identity', id); };
  const activeIdentityId = activeIdentity && identities.has(activeIdentity) ? activeIdentity : w.ws.identities.find((i) => i.is_owner)?.id ?? null;

  // ── Seleção inicial: link de mensagem → canal "painel" → primeiro disponível ──
  // O ORBE sempre abre no painel (online e offline); só um link para uma mensagem leva direto a ela.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const c = params.get('c');
    const m = params.get('m');
    const link = c && m && /^[0-9a-f-]{36}$/i.test(m) ? w.ws.channels.find((x) => x.id === c) : undefined;
    const painel = w.ws.channels.find((x) => x.name.trim().toLowerCase() === 'painel');
    if (link && m) { setJumpTo(m); setSpaceId(link.space_id); setChannelId(link.id); }
    else if (painel) { setSpaceId(painel.space_id); setChannelId(painel.id); }
    else if (w.spaces[0]) selectSpace(w.spaces[0].id);
    setNavHidden(readLS(LS_NAV, false));
    setReady(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Mantém a URL coerente (permite favoritar / recarregar no mesmo canal)
  useEffect(() => {
    if (!ready) return;
    const base = window.location.pathname;
    const url = channelId ? `${base}?c=${channelId}` : spaceId ? `${base}?s=${spaceId}` : base;
    if (window.location.pathname + window.location.search !== url) window.history.replaceState(null, '', url);
  }, [ready, spaceId, channelId]);

  // Se o espaço/canal ativo deixar de existir (excluído aqui ou em outro dispositivo)
  useEffect(() => {
    if (!ready) return;
    if (spaceId && !w.ws.spaces.some((s) => s.id === spaceId)) {
      const first = w.spaces[0];
      if (first) selectSpace(first.id); else { setSpaceId(null); setChannelId(null); }
    } else if (channelId && !w.ws.channels.some((c) => c.id === channelId)) {
      setChannelId(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [w.ws, ready]);

  const toggleNav = useCallback(() => {
    setNavHidden((h) => { writeLS(LS_NAV, !h); return !h; });
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === '\\') { e.preventDefault(); toggleNav(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggleNav]);

  function selectSpace(id: string) {
    setSpaceId(id);
    const last = readLS<Record<string, string>>(LS_LAST, {})[id];
    const chans = w.ws.channels.filter((c) => c.space_id === id);
    const pick = chans.find((c) => c.id === last)
      ?? w.channelsOf(id, null)[0]
      ?? w.categoriesOf(id).map((cat) => w.channelsOf(id, cat.id)[0]).find(Boolean)
      ?? null;
    setChannelId(pick?.id ?? null);
  }

  function selectChannel(id: string) {
    setChannelId(id);
    setDrawer(false);
    if (spaceId) writeLS(LS_LAST, { ...readLS<Record<string, string>>(LS_LAST, {}), [spaceId]: id });
  }

  /** Cria um canal-página a partir de um anexo HTML, no mesmo lugar do canal atual. */
  async function makePageFrom(a: Attachment) {
    const here = channel;
    if (!here) return;
    const name = a.file_name.replace(/.html?$/i, '').replace(/[_]+/g, ' ').trim().slice(0, 100) || 'página';
    try {
      const ch = await w.createChannel(here.space_id, { name, icon: null, color: null, topic: `Página criada de “${a.file_name}”`, category_id: here.category_id, kind: 'page' });
      const updated = await api<Channel>(`/api/channels/${ch.id}/page`, { method: 'POST', body: { from_attachment: a.id } });
      w.upsertChannel(updated);
      selectChannel(updated.id);
      toast.success(`Página #${updated.name} criada.`);
    } catch (e) { toast.error((e as Error).message); }
  }

  /** Abre um canal (de qualquer espaço) e, opcionalmente, vai até uma mensagem. */
  function openChannel(id: string, messageId?: string) {
    const ch = w.ws.channels.find((c) => c.id === id);
    if (!ch) { toast.error('Esse canal não existe mais.'); return; }
    setSpaceId(ch.space_id);
    setChannelId(ch.id);
    setDrawer(false);
    if (messageId) setJumpTo(messageId);
  }

  // Lista de canais para "Mover para outro canal"
  const channelOptions = useMemo(() => {
    const spaceName = new Map(w.ws.spaces.map((s) => [s.id, s.name]));
    const catName = new Map(w.ws.categories.map((c) => [c.id, c.name]));
    const spacePos = new Map(w.spaces.map((s, i) => [s.id, i]));
    return [...w.ws.channels]
      .sort((a, b) => (spacePos.get(a.space_id) ?? 0) - (spacePos.get(b.space_id) ?? 0) || a.position - b.position)
      .map((c) => ({ id: c.id, name: c.name, path: [spaceName.get(c.space_id), c.category_id ? catName.get(c.category_id) : null].filter(Boolean).join(' / ') }));
  }, [w.ws.channels, w.ws.categories, w.ws.spaces, w.spaces]);

  /** Executa uma ação mostrando erro em notificação (nunca falha em silêncio). */
  async function run(fn: () => Promise<unknown>, ok?: string) {
    try { await fn(); if (ok) toast.success(ok); }
    catch (e) { toast.error((e as Error).message); }
  }

  const space = useMemo(() => w.ws.spaces.find((s) => s.id === spaceId) ?? null, [w.ws.spaces, spaceId]);
  const channel = useMemo(() => w.ws.channels.find((c) => c.id === channelId) ?? null, [w.ws.channels, channelId]);
  const category = useMemo(
    () => {
      const c = channel?.category_id ? w.ws.categories.find((x) => x.id === channel.category_id) ?? null : null;
      // no cabeçalho, o caminho completo: "Mãe › Subcategoria"
      return c ? { ...c, name: pathOf(w.ws.categories, c.id) } : null;
    },
    [w.ws.categories, channel],
  );

  // ── Menus ────────────────────────────────────────────────
  const move = (table: 'spaces' | 'categories' | 'channels', ids: string[], id: string, dir: -1 | 1) => {
    const next = shift(ids, id, dir);
    return { disabled: !next, onSelect: () => next && run(() => w.reorder(table, next)) };
  };

  const spaceMenu = (s: Space): MenuEntry[] => {
    const ids = w.spaces.map((x) => x.id);
    return [
      { label: 'Editar espaço', icon: <IconEdit size={16} />, onSelect: () => setDialog({ kind: 'space', space: s }) },
      { label: 'Nova categoria', icon: <IconFolder size={16} />, onSelect: () => setDialog({ kind: 'category', spaceId: s.id }) },
      { label: 'Novo canal de conversa', icon: <IconHash size={16} />, onSelect: () => setDialog({ kind: 'channel', spaceId: s.id, categoryId: null }) },
      { label: 'Nova página HTML', icon: <IconPage size={16} />, onSelect: () => setDialog({ kind: 'channel', spaceId: s.id, categoryId: null, newKind: 'page' }) },
      'separator',
      { label: 'Mover para cima', icon: <IconUp size={16} />, ...move('spaces', ids, s.id, -1) },
      { label: 'Mover para baixo', icon: <IconDown size={16} />, ...move('spaces', ids, s.id, 1) },
      { label: 'Exportar espaço…', icon: <IconExport size={16} />, onSelect: () => setExportReq({ kind: 'channels', channelIds: w.ws.channels.filter((c) => c.space_id === s.id).map((c) => c.id), title: s.name }) },
      'separator',
      { label: 'Excluir espaço', icon: <IconTrash size={16} />, danger: true, onSelect: () => removeSpace(s) },
    ];
  };

  const categoryMenu = (c: Category): MenuEntry[] => {
    const all = w.categoriesOf(c.space_id);
    const ids = siblingsOf(all, c).map((x) => x.id);
    const subtree = new Set([c.id, ...descendantsOf(all, c.id)]);
    return [
      { label: 'Editar categoria', icon: <IconEdit size={16} />, onSelect: () => setDialog({ kind: 'category', spaceId: c.space_id, category: c }) },
      { label: 'Mover para dentro de…', icon: <IconFolder size={16} />, onSelect: () => setDialog({ kind: 'category', spaceId: c.space_id, category: c }) },
      { label: 'Nova subcategoria', icon: <IconFolder size={16} />, onSelect: () => setDialog({ kind: 'category', spaceId: c.space_id, parentId: c.id }) },
      { label: 'Novo canal aqui', icon: <IconHash size={16} />, onSelect: () => setDialog({ kind: 'channel', spaceId: c.space_id, categoryId: c.id }) },
      { label: 'Nova página HTML aqui', icon: <IconPage size={16} />, onSelect: () => setDialog({ kind: 'channel', spaceId: c.space_id, categoryId: c.id, newKind: 'page' }) },
      'separator',
      { label: 'Mover para cima', icon: <IconUp size={16} />, ...move('categories', ids, c.id, -1) },
      { label: 'Mover para baixo', icon: <IconDown size={16} />, ...move('categories', ids, c.id, 1) },
      { label: 'Exportar categoria…', icon: <IconExport size={16} />, onSelect: () => setExportReq({ kind: 'channels', channelIds: w.ws.channels.filter((x) => x.category_id && subtree.has(x.category_id)).map((x) => x.id), title: c.name }) },
      'separator',
      { label: 'Excluir categoria', icon: <IconTrash size={16} />, danger: true, onSelect: () => removeCategory(c) },
    ];
  };

  const channelMenu = (c: Channel): MenuEntry[] => {
    const ids = w.channelsOf(c.space_id, c.category_id).map((x) => x.id);
    return [
      { label: 'Editar canal', icon: <IconEdit size={16} />, onSelect: () => setDialog({ kind: 'channel', spaceId: c.space_id, categoryId: c.category_id, channel: c }) },
      'separator',
      { label: 'Mover para cima', icon: <IconUp size={16} />, ...move('channels', ids, c.id, -1) },
      { label: 'Mover para baixo', icon: <IconDown size={16} />, ...move('channels', ids, c.id, 1) },
      { label: 'Exportar canal…', icon: <IconExport size={16} />, onSelect: () => setExportReq({ kind: 'channels', channelIds: [c.id], title: `#${c.name}` }) },
      'separator',
      { label: 'Excluir canal', icon: <IconTrash size={16} />, danger: true, onSelect: () => removeChannel(c) },
    ];
  };

  // ── Exclusões com confirmação ────────────────────────────
  async function removeSpace(s: Space) {
    const nCat = w.ws.categories.filter((c) => c.space_id === s.id).length;
    const nCh = w.ws.channels.filter((c) => c.space_id === s.id).length;
    const ok = await confirm({
      title: `Excluir “${s.name}”?`,
      danger: true,
      confirmLabel: 'Excluir espaço',
      message: <>
        <p>O espaço, {plural(nCat, 'categoria', 'categorias')} e {plural(nCh, 'canal', 'canais')} serão excluídos.</p>
        <p className="muted">Uma transcrição completa e todos os anexos ficam guardados em <b>LOG › #log</b>, para recuperação.</p>
      </>,
    });
    if (ok) run(() => w.deleteSpace(s.id), 'Espaço excluído.');
  }

  async function removeCategory(c: Category) {
    const nCh = w.ws.channels.filter((x) => x.category_id === c.id).length;
    const nSub = w.ws.categories.filter((x) => x.parent_id === c.id).length;
    const parent = c.parent_id ? w.ws.categories.find((x) => x.id === c.parent_id) : null;
    const choice = await confirm({
      title: `Excluir a categoria “${c.name}”?`,
      danger: true,
      confirmLabel: 'Excluir categoria',
      message: <>
        {nCh === 0 ? <p>A categoria não tem canais diretos.</p> : <p>Ela contém {plural(nCh, 'canal', 'canais')}. O que fazer com eles?</p>}
        {nSub > 0 && <p className="muted">{plural(nSub, 'subcategoria', 'subcategorias')} não {nSub === 1 ? 'será excluída: sobe' : 'serão excluídas: sobem'} um nível{parent ? ` (para “${parent.name}”)` : ''}.</p>}
      </>,
      choices: nCh === 0 ? undefined : [
        { value: 'keep', label: 'Manter os canais', hint: parent ? `Eles vão para “${parent.name}”.` : 'Eles ficam no espaço, sem categoria.' },
        { value: 'delete', label: 'Excluir os canais também', hint: 'Transcrição e anexos ficam guardados no #log.' },
      ],
    });
    if (choice) run(() => w.deleteCategory(c.id, choice === 'delete' ? 'delete' : 'keep'), 'Categoria excluída.');
  }

  async function removeChannel(c: Channel) {
    const ok = await confirm({
      title: `Excluir #${c.name}?`,
      danger: true,
      confirmLabel: 'Excluir canal',
      message: <>
        <p>O canal e suas mensagens serão excluídos.</p>
        <p className="muted">Uma transcrição completa e todos os anexos ficam guardados em <b>LOG › #log</b>, para recuperação.</p>
      </>,
    });
    if (ok) run(() => w.deleteChannel(c.id), 'Canal excluído.');
  }

  // ── Diálogo de criação/edição ────────────────────────────
  async function submitDialog(v: EntityValues) {
    if (!dialog) return;
    const base = { name: v.name, icon: v.icon, color: v.color };
    if (dialog.kind === 'space') {
      if (dialog.space) { await w.updateSpace(dialog.space.id, base); toast.success('Espaço atualizado.'); }
      else { const s = await w.createSpace(base); setSpaceId(s.id); setChannelId(null); toast.success('Espaço criado.'); }
    } else if (dialog.kind === 'category') {
      const withParent = { ...base, parent_id: v.parent_id };
      if (dialog.category) {
        const moved = (dialog.category.parent_id ?? null) !== (v.parent_id ?? null);
        await w.updateCategory(dialog.category.id, moved ? withParent : base);
        toast.success(moved ? 'Categoria movida.' : 'Categoria atualizada.');
      } else { await w.createCategory(dialog.spaceId, withParent); toast.success(v.parent_id ? 'Subcategoria criada.' : 'Categoria criada.'); }
    } else {
      const input = { ...base, topic: v.topic, category_id: v.category_id, kind: v.channel_kind };
      if (dialog.channel) { await w.updateChannel(dialog.channel.id, input); toast.success('Canal atualizado.'); }
      else { const c = await w.createChannel(dialog.spaceId, input); selectChannel(c.id); toast.success('Canal criado.'); }
    }
  }

  async function logout() {
    await apagarCopiaLocal();
    await run(() => api('/api/auth/logout', { method: 'POST' }));
    window.location.href = '/login';
  }

  const spaceStyle = space?.color ? ({ '--space': space.color } as React.CSSProperties) : undefined;

  return (
    <div className={`app ${navHidden ? 'nav-hidden' : ''} ${drawer ? 'drawer-open' : ''}`} style={spaceStyle}>
      <div className="drawer-scrim" onClick={() => setDrawer(false)} />
      {offline !== null && (
        <div className="offline-bar" role="status">
          <IconCloudOff size={14} />
          <span>Offline · {offline ? `cópia de ${new Date(offline).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}` : 'mostrando a última cópia'} · {fila.length ? `${plural(fila.length, 'envio', 'envios')} na fila` : 'envios ficam na fila'}</span>
        </div>
      )}
      {offline === null && fila.length > 0 && (
        <div className="offline-bar offline-bar--sync" role="status">
          <span className="spinner" />
          <span>Enviando o que foi feito offline… {plural(fila.length, 'pendente', 'pendentes')}</span>
        </div>
      )}
      <div className="nav">
        <SpaceRail
          spaces={w.spaces}
          activeId={spaceId}
          importJob={job}
          onSelect={selectSpace}
          onCreate={() => setDialog({ kind: 'space' })}
          onImport={() => setImportOpen(true)}
          onReorder={(ids) => run(() => w.reorder('spaces', ids))}
          menuFor={spaceMenu}
        />
        {space ? (
          <ChannelSidebar
            space={space}
            categories={w.categoriesOf(space.id)}
            channelsOf={(cat) => w.channelsOf(space.id, cat)}
            activeChannelId={channelId}
            sync={w.sync}
            onRetry={() => run(() => w.refresh(), 'Dados recarregados.')}
            onSelectChannel={selectChannel}
            onToggleCategory={(id) => run(() => w.toggleCategory(id))}
            onCreateChannel={(categoryId) => setDialog({ kind: 'channel', spaceId: space.id, categoryId })}
            onCreateCategory={() => setDialog({ kind: 'category', spaceId: space.id })}
            spaceMenu={spaceMenu(space)}
            addMenu={[
              { label: 'Novo canal de conversa', icon: <IconHash size={16} />, onSelect: () => setDialog({ kind: 'channel', spaceId: space.id, categoryId: null }) },
              { label: 'Nova página HTML', icon: <IconPage size={16} />, onSelect: () => setDialog({ kind: 'channel', spaceId: space.id, categoryId: null, newKind: 'page' }) },
              { label: 'Nova categoria', icon: <IconFolder size={16} />, onSelect: () => setDialog({ kind: 'category', spaceId: space.id }) },
            ]}
            categoryMenu={categoryMenu}
            channelMenu={channelMenu}
            onLogout={logout}
            onIdentities={() => setIdentitiesOpen(true)}
            onReorderCategories={(ids) => run(() => w.reorder('categories', ids))}
            onReorderChannels={(ids) => run(() => w.reorder('channels', ids))}
            onMoveChannel={(chId, catId, ids) => run(() => w.moveChannel(chId, catId, ids))}
          />
        ) : (
          <aside className="sidebar sidebar--blank">
            <div className="sidebar__scroll" />
            <footer className="sidebar__foot">
              <span className="sync sync--ok">ORBE</span>
              <button className="btn btn--sm" onClick={logout}>Sair</button>
            </footer>
          </aside>
        )}
      </div>

      <MainPanel
        space={space}
        category={category}
        channel={channel}
        hasSpaces={w.spaces.length > 0}
        identities={identities}
        activeIdentityId={activeIdentityId}
        onIdentityChange={chooseIdentity}
        onManageIdentities={() => setIdentitiesOpen(true)}
        channelOptions={channelOptions}
        jumpTo={jumpTo}
        onJumped={() => setJumpTo(null)}
        onSortModeChange={async (mode) => { if (channel) { await w.updateChannel(channel.id, { sort_mode: mode }); toast.success(mode === 'manual' ? 'Ordem manual: arraste as mensagens para reorganizar.' : 'Mensagens ordenadas pela data exibida.'); } }}
        onOpenChannel={openChannel}
        onExport={setExportReq}
        onMakePage={(a) => void makePageFrom(a)}
        onChannelUpdated={w.upsertChannel}
        onConvertToChat={() => { if (channel) void run(() => w.updateChannel(channel.id, { kind: 'chat' }), 'Canal voltou a ser conversa.'); }}
        onImport={() => setImportOpen(true)}
        onToggleSidebar={toggleNav}
        onOpenDrawer={() => setDrawer(true)}
        onCreateSpace={() => setDialog({ kind: 'space' })}
        onCreateChannel={() => space && setDialog({ kind: 'channel', spaceId: space.id, categoryId: null })}
      />

      {exportReq && (
        <ExportDialog request={exportReq} spaces={w.spaces} categories={w.ws.categories} channels={w.ws.channels}
          onClose={() => setExportReq(null)} onDone={(msg) => toast.success(msg)} />
      )}

      {identitiesOpen && (
        <IdentitiesDialog onClose={() => setIdentitiesOpen(false)} onChanged={() => { void w.refresh().catch(() => {}); }} />
      )}

      {importOpen && (
        <DiscordImportDialog
          job={job}
          paused={paused}
          onStart={(j) => { setPaused(false); setJob(j); }}
          onPause={() => setPaused(true)}
          onResume={(j) => { if (j.status === 'running') { setPaused(false); setJob(j); } else void jobAction('resume'); }}
          onCancel={() => { if (job?.status === 'running') void jobAction('cancel'); else setJob(null); }}
          onOpenSpace={(id) => { void w.refresh().then(() => selectSpace(id)); }}
          onClose={() => setImportOpen(false)}
        />
      )}

      {dialog && (
        <EntityDialog
          key={JSON.stringify(dialog)}
          kind={dialog.kind}
          title={
            dialog.kind === 'space' ? (dialog.space ? 'Editar espaço' : 'Criar espaço')
              : dialog.kind === 'category' ? (dialog.category ? 'Editar categoria' : dialog.parentId ? 'Criar subcategoria' : 'Criar categoria')
                : dialog.channel ? 'Editar canal' : dialog.newKind === 'page' ? 'Criar página HTML' : 'Criar canal'
          }
          submitLabel={(dialog.kind === 'space' && dialog.space) || (dialog.kind === 'category' && dialog.category) || (dialog.kind === 'channel' && dialog.channel) ? 'Salvar' : 'Criar'}
          initial={
            dialog.kind === 'space' ? dialog.space
              : dialog.kind === 'category' ? (dialog.category ?? { parent_id: dialog.parentId ?? null })
                : dialog.channel ? { ...dialog.channel, channel_kind: dialog.channel.kind ?? 'chat' } : { category_id: dialog.categoryId, channel_kind: dialog.newKind ?? 'chat' }
          }
          categories={dialog.kind === 'channel' ? treeOrder(w.categoriesOf(dialog.spaceId)).map(({ cat }) => ({ ...cat, name: pathOf(w.categoriesOf(dialog.spaceId), cat.id) })) : undefined}
          parentOptions={dialog.kind === 'category' ? (() => {
            const all = w.categoriesOf(dialog.spaceId);
            const self = dialog.category?.id;
            const hide = self ? new Set([self, ...descendantsOf(all, self)]) : new Set<string>();
            return treeOrder(all).filter(({ cat }) => !hide.has(cat.id)).map(({ cat, depth }) => ({ id: cat.id, label: `${'   '.repeat(depth)}${depth ? '↳ ' : ''}${cat.name}` }));
          })() : undefined}
          onSubmit={submitDialog}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}

import { ligaDownloads } from './baixa';
import { ligaRede } from './rede';
import { ligaMusica } from './musica';
import { createRoot } from 'react-dom/client';
import { OrbeApp } from '../src/components/OrbeApp';
import { ToastProvider } from '../src/components/ui/Toasts';
import { ConfirmProvider } from '../src/components/ui/ConfirmDialog';
import { ContextMenuProvider } from '../src/components/ui/ContextMenu';

/** A mesma árvore de src/app/page.tsx, montada no aparelho. */
async function abre() {
  const r = await fetch('/api/celular/inicio', { credentials: 'same-origin', cache: 'no-store' });
  if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? 'O ORBE não respondeu.');
  const inicial = await r.json();
  createRoot(document.getElementById('orbe')!).render(
    <ToastProvider><ConfirmProvider><ContextMenuProvider><OrbeApp initial={inicial} /></ContextMenuProvider></ConfirmProvider></ToastProvider>,
  );
}
/** Botão "voltar" do celular: fecha o que estiver por cima da página. Devolve se havia algo para fechar. */
(window as unknown as { __voltar: () => boolean }).__voltar = () => {
  if (document.querySelector('.fv, .lb, .overlay, .ctx-backdrop, .tocg')) { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return true; }
  if (document.querySelector('.app.drawer-open')) { document.querySelector<HTMLElement>('.drawer-scrim')?.click(); return true; }
  return false;
};
ligaRede();
// No computador o navegador já sabe baixar
if ((window as unknown as { __orbe?: string }).__orbe === 'celular') { ligaDownloads(); ligaMusica(); }
abre().catch((e: Error) => { const d = document.getElementById('orbe')!; d.textContent = `Não foi possível abrir o ORBE deste aparelho. ${e.message}`; d.style.padding = '30px'; });

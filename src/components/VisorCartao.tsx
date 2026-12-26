'use client';

import { PdfPaginas, pdfDoAparelho } from './PdfPaginas';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ItemCartao } from '@/lib/cartao';
import { arquivoHref, baixar, type PedidoVisor } from '@/lib/client/cartao';
import { alternar } from '@/lib/client/tocador';
import { humanSize } from '@/lib/client/upload';
import { IconChevronLeft, IconChevronRight, IconClose, IconCoracao, IconMore, IconDownload, IconExternal, IconTrash } from './ui/Icons';

const MAX_TEXTO = 3 * 1024 * 1024;
const extensao = (n: string) => n.split('.').pop()!.toLowerCase();
const quando = (i: ItemCartao) => new Date(i.d).toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' });

function Texto({ i }: { i: ItemCartao }) {
  const [t, setT] = useState<string | null>(null);
  useEffect(() => {
    if (i.t > MAX_TEXTO) { setT('Arquivo grande demais para abrir aqui. Baixe para ver.'); return; }
    fetch(arquivoHref(i.id), { credentials: 'same-origin' }).then((r) => (r.ok ? r.text() : Promise.reject())).then(setT).catch(() => setT('Não foi possível abrir o arquivo.'));
  }, [i]);
  return t === null ? <span className="spinner" /> : <pre className="fv__text vis__texto">{t}</pre>;
}

function Foto({ i }: { i: ItemCartao }) {
  const [ok, setOk] = useState(false);
  const [erro, setErro] = useState(false);
  const [zoom, setZoom] = useState<string | null>(null);
  if (erro) return <SemVisao i={i} />;
  return (
    <>
      <img className={`lb__img vis__foto ${ok ? 'is-loaded' : ''} ${zoom ? 'is-zoom' : ''}`} src={arquivoHref(i.id)} alt={i.n} draggable={false}
        style={zoom ? { transformOrigin: zoom, transform: 'scale(2.5)' } : undefined} onLoad={() => setOk(true)} onError={() => setErro(true)}
        onDoubleClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setZoom(zoom ? null : `${((e.clientX - r.left) / r.width) * 100}% ${((e.clientY - r.top) / r.height) * 100}%`); }}
        onMouseMove={(e) => { if (zoom) setZoom(`${(e.clientX / window.innerWidth) * 100}% ${(e.clientY / window.innerHeight) * 100}%`); }} />
      {!ok && <span className="spinner lb__spin" />}
    </>
  );
}
function SemVisao({ i }: { i: ItemCartao }) {
  return (
    <div className="empty vis__sem">
      <h3>{extensao(i.n) === 'apk' ? 'Aplicativo para Android' : 'Sem pré-visualização'}</h3>
      <p>{extensao(i.n) === 'apk' ? 'Baixe no celular para instalar.' : 'O navegador não abre este tipo de arquivo.'}</p>
      <button className="btn btn--primary" onClick={() => baixar(i.id)}><IconDownload size={15} /> Baixar ({humanSize(i.t)})</button>
    </div>
  );
}
function Conteudo({ i }: { i: ItemCartao }) {
  const e = extensao(i.n);
  if (i.tp === 'foto') return <Foto i={i} />;
  if (i.tp === 'video') return <video className="vis__video" src={arquivoHref(i.id)} controls autoPlay playsInline onPlay={() => alternar(false)} />;
  if (e === 'pdf') {
    if (pdfDoAparelho()) return <PdfPaginas src={arquivoHref(i.id)} nome={i.n} />;
    // O Chrome do celular não mostra PDF dentro de outra página
    if (window.matchMedia('(pointer: coarse)').matches) return (
      <div className="empty vis__sem"><h3>{i.n}</h3><a className="btn btn--primary" href={arquivoHref(i.id)} target="_blank" rel="noreferrer"><IconExternal size={15} /> Abrir o PDF</a></div>
    );
    return <iframe className="vis__pdf" src={arquivoHref(i.id)} title={i.n} />;
  }
  if (['txt', 'md', 'csv', 'json'].includes(e)) return <Texto i={i} />;
  return <SemVisao i={i} />;
}

/** Foto, vídeo ou documento do cartão em tela cheia. */
export function VisorCartao({ pedido, onClose, onFavorito, onMexer }: { pedido: PedidoVisor; onClose: () => void; onFavorito: (id: string, sim: boolean) => void; onMexer: (acao: 'opcoes' | 'exclui', id: string) => void }) {
  const { itens } = pedido;
  const [n, setN] = useState(pedido.inicio);
  const [fav, setFav] = useState(pedido.fav);
  const toque = useRef<{ x: number; y: number } | null>(null);
  const sair = useRef(onClose); sair.current = onClose;
  const i = itens[n], varios = itens.length > 1;
  const ir = (d: number) => setN((x) => Math.max(0, Math.min(itens.length - 1, x + d)));

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') sair.current();
      if ((e.target as HTMLElement)?.tagName === 'VIDEO') return;
      if (e.key === 'ArrowRight') ir(1);
      if (e.key === 'ArrowLeft') ir(-1);
    };
    document.addEventListener('keydown', tecla);
    (document.activeElement as HTMLElement | null)?.blur(); // o foco estava dentro da página: as setas não chegariam aqui
    // O botão "voltar" do celular fecha o visor em vez de sair do ORBE
    let empilhou = false;
    const t = setTimeout(() => { history.pushState({ ...history.state, visor: true }, ''); empilhou = true; }, 0);
    const voltou = () => { empilhou = false; sair.current(); };
    window.addEventListener('popstate', voltou);
    return () => { document.removeEventListener('keydown', tecla); clearTimeout(t); window.removeEventListener('popstate', voltou); if (empilhou) history.back(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    for (const d of [1, -1]) { const v = itens[n + d]; if (v?.tp === 'foto' && v.t < 15e6) new Image().src = arquivoHref(v.id); }
  }, [n, itens]);

  if (!i) return null;
  const f = fav.has(i.id);
  return createPortal(
    <div className="lb vis" role="dialog" aria-modal="true" aria-label={i.n}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
      onTouchStart={(e) => { toque.current = e.touches.length === 1 && (e.target as HTMLElement).tagName !== 'VIDEO' ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null; }}
      onTouchEnd={(e) => {
        const t = toque.current; toque.current = null;
        if (!t || (window.visualViewport?.scale ?? 1) > 1.05) return;
        const dx = e.changedTouches[0].clientX - t.x, dy = e.changedTouches[0].clientY - t.y;
        if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) ir(dx < 0 ? 1 : -1);
        else if (dy > 90 && i.tp === 'foto') onClose();
      }}>
      <header className="lb__bar">
        <span className="lb__title"><b>{i.n}</b><small>{[varios ? `${n + 1} de ${itens.length}` : null, `${i.q ? 'cerca de ' : ''}${quando(i)}`, i.p || null, humanSize(i.t)].filter(Boolean).join(' · ')}</small></span>
        {i.tp !== 'doc' && <button className={`icon-btn ${f ? 'vis__fav' : ''}`} aria-pressed={f} aria-label="Favorito" title={f ? 'Tirar dos favoritos' : 'Favoritar'}
          onClick={() => { const s = new Set(fav); if (f) s.delete(i.id); else s.add(i.id); setFav(s); onFavorito(i.id, !f); }}><IconCoracao size={18} cheio={f} /></button>}
        <button className="icon-btn" onClick={() => baixar(i.id)} aria-label="Baixar" title="Baixar"><IconDownload size={18} /></button>
        {pedido.mexe && <button className="icon-btn" onClick={() => onMexer('exclui', i.id)} aria-label="Excluir" title="Excluir"><IconTrash size={18} /></button>}
        {pedido.mexe && <button className="icon-btn" onClick={() => onMexer('opcoes', i.id)} aria-label="Mais opções" title="Propriedades, renomear, mover"><IconMore size={18} /></button>}
        <button className="icon-btn" onClick={onClose} aria-label="Fechar" title="Fechar (Esc)"><IconClose size={18} /></button>
      </header>
      {n > 0 && <button className="lb__nav lb__nav--prev" onClick={() => ir(-1)} aria-label="Anterior"><IconChevronLeft size={22} /></button>}
      <Conteudo key={i.id} i={i} />
      {n < itens.length - 1 && <button className="lb__nav lb__nav--next" onClick={() => ir(1)} aria-label="Próximo"><IconChevronRight size={22} /></button>}
    </div>, document.body);
}

'use client';

import { PdfPaginas, pdfDoAparelho } from './PdfPaginas';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ItemCartao } from '@/lib/cartao';
import { aparelho, arquivoHref, baixar, compartilhar, COPIADO, medidas, noWindows, propriedades, type PedidoVisor } from '@/lib/client/cartao';
import { EditorCartao, editavel } from './EditorCartao';
import { useToast } from './ui/Toasts';
import { alternar } from '@/lib/client/tocador';
import { humanSize } from '@/lib/client/upload';
import { IconChevronLeft, IconChevronRight, IconClose, IconCompartilhar, IconEdit, IconFolder, IconInfo, IconMore, IconDownload, IconExternal, IconTrash } from './ui/Icons';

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
  const toast = useToast(), onde = aparelho();
  if (onde !== 'web') return (
    <div className="empty vis__sem">
      <h3>{i.n}</h3><p>O ORBE não mostra este tipo de arquivo por dentro.</p>
      <button className="btn btn--primary" onClick={() => (onde === 'celular' ? baixar(i.id) : void noWindows('abrir', [i.id]).catch((e: Error) => toast.error(e.message)))}><IconExternal size={15} /> {onde === 'celular' ? 'Abrir com outro app' : 'Abrir no Windows'}</button>
    </div>
  );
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

const TIPO = { foto: 'Foto', video: 'Vídeo', audio: 'Áudio', doc: 'Documento' };
function Ficha({ i }: { i: ItemCartao }) {
  const [mt, setMt] = useState<number | null>(null), [m, setM] = useState<[number, number] | null>(null);
  useEffect(() => { let vivo = true; propriedades(i).then((r) => { if (vivo) setMt(r.mt); }).catch(() => {}); medidas(i.id).then((r) => { if (vivo) setM(r); }).catch(() => {}); return () => { vivo = false; }; }, [i]);
  const hora = (d: number) => new Date(d).toLocaleString('pt-BR', { dateStyle: 'long', timeStyle: 'short' });
  const l: [string, string][] = [['Tipo', `${TIPO[i.tp]}${i.n.includes('.') ? ` (${extensao(i.n).toUpperCase()})` : ''}`], ['Tamanho', `${humanSize(i.t)} (${i.t.toLocaleString('pt-BR')} bytes)`]];
  if (m) l.push(['Dimensões', `${m[0].toLocaleString('pt-BR')} × ${m[1].toLocaleString('pt-BR')} pixels`]);
  l.push(['Onde está', `backup-pessoal${i.p ? `/${i.p}` : ''}`]);
  if (!i.q) l.push([i.tp === 'video' ? 'Data da gravação' : i.tp === 'foto' ? 'Data da foto' : 'Data', hora(i.d)]);
  if (mt) l.push(['Modificado', hora(mt)]);
  return <aside className="vis__ficha" aria-label="Propriedades"><h3>{i.n}</h3><dl>{l.map(([a, b]) => [<dt key={a}>{a}</dt>, <dd key={a + 'v'}>{b}</dd>])}</dl></aside>;
}

/** Foto, vídeo ou documento do cartão em tela cheia. */
export function VisorCartao({ pedido, onClose, onMexer }: { pedido: PedidoVisor; onClose: () => void; onMexer: (acao: 'opcoes' | 'exclui' | 'mudou', id: string) => void }) {
  const [itens, setItens] = useState(pedido.itens), toast = useToast(), onde = aparelho();
  const [ficha, setFicha] = useState(false), [editando, setEditando] = useState(() => !!pedido.editar && !!pedido.itens[pedido.inicio] && editavel(pedido.itens[pedido.inicio]));
  const sairEdicao = useRef<(() => void) | null>(null), ocupado = useRef(false);
  const [n, setN] = useState(pedido.inicio);
  const toque = useRef<{ x: number; y: number } | null>(null);
  const sair = useRef(onClose); sair.current = onClose;
  const i = itens[n], varios = itens.length > 1;
  const ir = (d: number) => setN((x) => Math.max(0, Math.min(itens.length - 1, x + d)));

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (sairEdicao.current) { if (e.key === 'Escape') sairEdicao.current(); return; }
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
    const voltou = () => { if (sairEdicao.current) { history.pushState({ ...history.state, visor: true }, ''); sairEdicao.current(); return; } empilhou = false; sair.current(); };
    window.addEventListener('popstate', voltou);
    return () => { document.removeEventListener('keydown', tecla); clearTimeout(t); window.removeEventListener('popstate', voltou); if (empilhou) history.back(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    for (const d of [1, -1]) { const v = itens[n + d]; if (v?.tp === 'foto' && v.t < 15e6) new Image().src = arquivoHref(v.id); }
  }, [n, itens]);

  if (!i) return null;
  const envia = async () => {
    if (ocupado.current) return; ocupado.current = true;
    try { if ((await compartilhar([i.id])) === 'copiado') toast.success(COPIADO); } catch (e) { toast.error((e as Error).message); } finally { ocupado.current = false; }
  };
  if (editando) return createPortal(<EditorCartao i={i} pedirSair={sairEdicao} onSair={() => (pedido.editar ? onClose() : setEditando(false))} onSalvo={(novo, modo) => {
    const l = itens.slice(); l.splice(modo === 'copia' ? n + 1 : n, modo === 'copia' ? 0 : 1, novo);
    setItens(l); if (modo === 'copia') setN(n + 1); setEditando(false); onMexer('mudou', novo.id);
    toast.success(modo === 'copia' ? `Cópia salva: ${novo.n}` : 'Salvo. O original está na lixeira do Gerenciador.');
  }} />, document.body);
  return createPortal(
    <div className="lb vis" role="dialog" aria-modal="true" aria-label={i.n}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
      onTouchStart={(e) => { toque.current = e.touches.length === 1 && (e.target as HTMLElement).tagName !== 'VIDEO' ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null; }}
      onTouchEnd={(e) => {
        const t = toque.current; toque.current = null;
        if (!t || (e.target as HTMLElement).closest('.vis__ficha, .vis__acoes') || (window.visualViewport?.scale ?? 1) > 1.05) return;
        const dx = e.changedTouches[0].clientX - t.x, dy = e.changedTouches[0].clientY - t.y;
        if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) ir(dx < 0 ? 1 : -1);
        else if (dy > 90 && i.tp === 'foto') onClose();
      }}>
      <header className="lb__bar">
        <span className="lb__title"><b>{i.n}</b><small>{[varios ? `${n + 1} de ${itens.length}` : null, `${i.q ? 'cerca de ' : ''}${quando(i)}`, i.p || null, humanSize(i.t)].filter(Boolean).join(' · ')}</small></span>
        <nav className="vis__acoes" aria-label="Ações do arquivo">
        <button className="icon-btn" onClick={envia} aria-label="Compartilhar" title="Compartilhar"><IconCompartilhar size={18} /><small>Enviar</small></button>
        {pedido.mexe && editavel(i) && <button className="icon-btn" onClick={() => { setFicha(false); setEditando(true); }} aria-label="Editar" title="Editar"><IconEdit size={18} /><small>Editar</small></button>}
        <button className="icon-btn" onClick={() => setFicha(!ficha)} aria-expanded={ficha} aria-label="Propriedades" title="Propriedades"><IconInfo size={18} /><small>Detalhes</small></button>
        {onde === 'windows' ? <button className="icon-btn" onClick={() => void noWindows('mostrar', [i.id]).catch((e: Error) => toast.error(e.message))} aria-label="Mostrar na pasta" title="Mostrar na pasta do Windows"><IconFolder size={18} /></button>
          : onde === 'web' && <button className="icon-btn" onClick={() => baixar(i.id)} aria-label="Baixar" title="Baixar"><IconDownload size={18} /><small>Baixar</small></button>}
        {pedido.mexe && <button className="icon-btn" onClick={() => onMexer('exclui', i.id)} aria-label="Excluir" title="Excluir"><IconTrash size={18} /><small>Excluir</small></button>}
        {pedido.mexe && <button className="icon-btn" onClick={() => onMexer('opcoes', i.id)} aria-label="Mais opções" title="Renomear, mover e outras opções"><IconMore size={18} /><small>Mais</small></button>}
        </nav>
        <button className="icon-btn" onClick={onClose} aria-label="Fechar" title="Fechar (Esc)"><IconClose size={18} /></button>
      </header>
      {n > 0 && <button className="lb__nav lb__nav--prev" onClick={() => ir(-1)} aria-label="Anterior"><IconChevronLeft size={22} /></button>}
      {ficha && <Ficha key={`f${i.id}${i.t}`} i={i} />}
      <Conteudo key={`${i.id}${i.t}`} i={i} />
      {n < itens.length - 1 && <button className="lb__nav lb__nav--next" onClick={() => ir(1)} aria-label="Próximo"><IconChevronRight size={22} /></button>}
    </div>, document.body);
}

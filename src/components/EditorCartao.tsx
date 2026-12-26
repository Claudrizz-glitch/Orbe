'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MutableRefObject, type ReactNode } from 'react';
import type { ItemCartao } from '@/lib/cartao';
import { arquivoHref, salvarEdicao, type ModoSalvar } from '@/lib/client/cartao';
import { animada, centrado, desenha, espelha, exporta, gira, NADA, puxa, saida, tamanho, TUDO, type Edicao, type Rect } from '@/lib/client/foto';
import { IconClose, IconCortar, IconDesfazer, IconEdit, IconEspelhar, IconGirar, IconLuz } from './ui/Icons';

const extensao = (n: string) => n.split('.').pop()!.toLowerCase();
const FOTOS = new Set(['jpg', 'jpeg', 'png', 'webp', 'bmp', 'avif', 'heic', 'heif']), TEXTOS = new Set(['txt', 'md', 'csv', 'json']);
export const editavel = (i: ItemCartao) => (i.tp === 'foto' && FOTOS.has(extensao(i.n))) || (TEXTOS.has(extensao(i.n)) && i.t <= 3 * 1024 * 1024);

interface Props { i: ItemCartao; onSair: () => void; onSalvo: (novo: ItemCartao, modo: ModoSalvar) => void; pedirSair: MutableRefObject<(() => void) | null> }
export function EditorCartao(p: Props) { return p.i.tp === 'foto' ? <EditorFoto {...p} /> : <EditorTexto {...p} />; }

/** Moldura dos dois editores: sair sem perder sem querer, e escolher entre cópia e original. */
function Moldura({ i, mudou, trocavel, salvar, children, pedirSair, onSair, meio }: Props & { mudou: boolean; trocavel: boolean; salvar: (m: ModoSalvar) => Promise<void>; children: ReactNode; meio?: ReactNode }) {
  const [folha, setFolha] = useState<'salvar' | 'sair' | null>(null), [ocupado, setOcupado] = useState(false), [erro, setErro] = useState('');
  const sair = () => { if (ocupado) return; if (folha) setFolha(null); else if (mudou) setFolha('sair'); else onSair(); };
  pedirSair.current = sair;
  useEffect(() => () => { pedirSair.current = null; }, [pedirSair]);
  const vai = async (m: ModoSalvar) => { setOcupado(true); setErro(''); try { await salvar(m); } catch (e) { setErro((e as Error).message || 'Não consegui salvar.'); setOcupado(false); } };
  return (
    <div className="edt" role="dialog" aria-modal="true" aria-label={`Editar ${i.n}`}>
      <header className="edt__topo">
        <button className="icon-btn" onClick={sair} aria-label="Sair da edição" title="Sair (Esc)"><IconClose size={19} /></button>
        <b>{i.n}</b>{meio}
        <button className="btn btn--primary" disabled={!mudou} onClick={() => { setErro(''); setFolha('salvar'); }}>Salvar</button>
      </header>
      {children}
      {folha && (
        <div className="edt__fundo" onMouseDown={(e) => { if (e.target === e.currentTarget && !ocupado) setFolha(null); }}>
          <div className="edt__folha">
            {folha === 'sair' ? (
              <><h3>Sair sem salvar?</h3><p>O que você mudou neste arquivo se perde. O original continua igual.</p>
                <button className="btn btn--danger btn--lg" onClick={onSair}>Sair sem salvar</button><button className="btn btn--lg" onClick={() => setFolha(null)}>Continuar editando</button></>
            ) : (
              <><h3>Como salvar?</h3>
                <button className="btn btn--primary btn--lg" disabled={ocupado} onClick={() => vai('copia')}>Salvar uma cópia</button><p>O original fica como está, e a cópia aparece ao lado dele.</p>
                {trocavel && <><button className="btn btn--lg" disabled={ocupado} onClick={() => vai('substitui')}>Substituir o original</button><p>O original vai para a lixeira do Gerenciador e pode voltar por 30 dias.</p></>}
                {erro && <p className="edt__erro" role="alert">{erro}</p>}
                {ocupado ? <span className="edt__salva"><span className="spinner" /> Salvando…</span> : <button className="btn btn--ghost" onClick={() => setFolha(null)}>Voltar</button>}</>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ---------- foto ----------
const CORES = ['#ffffff', '#111111', '#ff4d5e', '#ffb02e', '#ffe94a', '#3ddc84', '#4aa8ff', '#a99cff'];
const PROPS: [string, number | null | 'original'][] = [['Livre', null], ['Original', 'original'], ['1:1', 1], ['4:5', 4 / 5], ['3:4', 3 / 4], ['4:3', 4 / 3], ['9:16', 9 / 16], ['16:9', 16 / 9]];
const ALCAS = [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]];
const inteiro = (r: Rect) => r.x < 0.001 && r.y < 0.001 && r.w > 0.998 && r.h > 0.998;

function EditorFoto(p: Props) {
  const { i, onSalvo } = p;
  const [img, setImg] = useState<HTMLImageElement | null>(null), [falhou, setFalhou] = useState('');
  const bytes = useRef<ArrayBuffer | null>(null), previa = useRef<{ c: HTMLCanvasElement; w: number; h: number } | null>(null);
  const [e, setE] = useState<Edicao>(NADA), hist = useRef<Edicao[]>([]), [nHist, setNHist] = useState(0);
  const [aba, setAba] = useState<'corte' | 'luz' | 'traco'>('corte'), [prop, setProp] = useState<string>('Livre');
  const [cor, setCor] = useState(CORES[2]), [grosso, setGrosso] = useState(8);
  const tela = useRef<HTMLCanvasElement>(null), palco = useRef<HTMLDivElement>(null), [cabe, setCabe] = useState({ w: 0, h: 0 });
  const gesto = useRef<{ id: number; x: number; y: number; antes: Edicao; hx: number; hy: number } | null>(null);

  useEffect(() => {
    let vivo = true, url = '';
    (async () => {
      const r = await fetch(arquivoHref(i.id), { credentials: 'same-origin' }); if (!r.ok) throw new Error('Não consegui abrir a foto.');
      const b = await r.blob(), a = await b.arrayBuffer(); if (animada(a)) throw new Error('Esta figurinha é animada. Editar deixaria só um quadro parado, então o ORBE não edita.');
      const m = new Image(); url = URL.createObjectURL(b); m.src = url;
      await m.decode().catch(() => { throw new Error('Este aparelho não consegue ler este formato de foto para editar.'); });
      if (!vivo) return;
      const k = Math.min(1, 1600 / Math.max(m.naturalWidth, m.naturalHeight)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(m.naturalWidth * k)); c.height = Math.max(1, Math.round(m.naturalHeight * k));
      const x = c.getContext('2d')!; x.imageSmoothingQuality = 'high'; x.drawImage(m, 0, 0, c.width, c.height);
      bytes.current = a; previa.current = { c, w: c.width, h: c.height }; setImg(m);
    })().catch((x: Error) => { if (vivo) setFalhou(x.message); });
    return () => { vivo = false; if (url) URL.revokeObjectURL(url); };
  }, [i.id]);

  useLayoutEffect(() => {
    const el = palco.current; if (!el) return;
    const mede = () => { const s = getComputedStyle(el); setCabe({ w: el.clientWidth - parseFloat(s.paddingLeft) * 2, h: el.clientHeight - parseFloat(s.paddingTop) * 2 }); };
    mede(); const o = new ResizeObserver(mede); o.observe(el); return () => o.disconnect();
  }, []);

  const ver = aba === 'corte' ? TUDO : e.corte, [W, H] = img ? tamanho(img.naturalWidth, img.naturalHeight, e.giro) : [1, 1];
  const k = Math.min(cabe.w / (ver.w * W), cabe.h / (ver.h * H)), lw = Math.max(1, ver.w * W * k), lh = Math.max(1, ver.h * H * k);
  useEffect(() => {
    const c = tela.current, q = previa.current; if (!c || !q || !img || !cabe.w) return;
    const d = Math.min(2, window.devicePixelRatio || 1), cw = Math.max(1, Math.round(lw * d)), ch = Math.max(1, Math.round(lh * d));
    if (c.width !== cw) c.width = cw; if (c.height !== ch) c.height = ch;
    desenha(c, q.c, q.w, q.h, e, ver);
  }, [e, ver, img, lw, lh, cabe.w]);

  const guarda = useCallback((antes: Edicao) => { hist.current.push(antes); setNHist(hist.current.length); }, []);
  const faz = (n: Edicao) => { guarda(e); setE(n); };
  const desfaz = useCallback(() => { const a = hist.current.pop(); if (!a) return; setNHist(hist.current.length); setE(a); setProp('Livre'); }, []);
  useEffect(() => { const t = (x: KeyboardEvent) => { if ((x.ctrlKey || x.metaKey) && x.key.toLowerCase() === 'z') { x.preventDefault(); desfaz(); } }; document.addEventListener('keydown', t); return () => document.removeEventListener('keydown', t); }, [desfaz]);

  const valor = (n: string) => { const v = PROPS.find((x) => x[0] === n)![1]; return v === 'original' ? W / H : v; };
  const escolheProp = (n: string) => { setProp(n); const v = valor(n); if (v) faz({ ...e, corte: centrado(v, W, H) }); };

  // Dedo ou mouse: puxar o corte, ou riscar
  const desce = (x: React.PointerEvent, hx = 0, hy = 0) => {
    if (gesto.current || x.button !== 0) return; x.preventDefault(); x.stopPropagation(); (x.currentTarget as HTMLElement).setPointerCapture(x.pointerId);
    gesto.current = { id: x.pointerId, x: x.clientX, y: x.clientY, antes: e, hx, hy };
    if (aba === 'traco') setE({ ...e, tracos: [...e.tracos, { cor, g: grosso / 1000 * Math.max(ver.w * W, ver.h * H) / Math.max(W, H), p: [ponto(x)] }] });
  };
  const ponto = (x: { clientX: number; clientY: number }): [number, number] => { const r = tela.current!.getBoundingClientRect(); return [ver.x + ((x.clientX - r.left) / r.width) * ver.w, ver.y + ((x.clientY - r.top) / r.height) * ver.h]; };
  const move = (x: React.PointerEvent) => {
    const g = gesto.current; if (!g || g.id !== x.pointerId) return;
    if (aba === 'corte') setE({ ...g.antes, corte: puxa(g.antes.corte, g.hx, g.hy, (x.clientX - g.x) / lw, (x.clientY - g.y) / lh, W, H, valor(prop)) });
    else if (aba === 'traco') { const l = (x.nativeEvent.getCoalescedEvents?.() ?? []).map(ponto), mais = l.length ? l : [ponto(x)]; setE((a) => ({ ...a, tracos: a.tracos.map((t, n) => (n === a.tracos.length - 1 ? { ...t, p: [...t.p, ...mais] } : t)) })); }
  };
  const sobe = (x: React.PointerEvent) => { const g = gesto.current; if (!g || g.id !== x.pointerId) return; gesto.current = null; if (g.antes !== e) guarda(g.antes); };

  const mudou = nHist > 0 && (e.giro !== 0 || e.espelho || !inteiro(e.corte) || e.luz !== 100 || e.contraste !== 100 || e.cor !== 100 || e.tracos.length > 0);
  const sai = saida(extensao(i.n)), c = e.corte;
  const nivel = (r: string, n: 'luz' | 'contraste' | 'cor') => (
    <label className="edt__nivel"><span>{r}</span><input type="range" min={n === 'cor' ? 0 : 40} max={n === 'cor' ? 200 : 160} value={e[n]} aria-label={r}
      onPointerDown={() => guarda(e)} onKeyDown={(x) => { if (x.key.startsWith('Arrow') && !x.repeat) guarda(e); }} onChange={(x) => setE({ ...e, [n]: +x.target.value })} /><output>{e[n] - 100 > 0 ? '+' : ''}{e[n] - 100}</output></label>
  );
  return (
    <Moldura {...p} mudou={mudou} trocavel={sai.ext === extensao(i.n)} salvar={async (m) => onSalvo(await salvarEdicao(i, await exporta(img!, e, extensao(i.n), bytes.current!), sai.ext, m), m)}
      meio={<button className="icon-btn" onClick={desfaz} disabled={!nHist} aria-label="Desfazer" title="Desfazer (Ctrl+Z)"><IconDesfazer size={19} /></button>}>
      <div className="edt__palco" ref={palco}>
        {falhou ? <div className="empty"><p>{falhou}</p></div> : !img ? <span className="spinner" /> : (
          <div className="edt__foto" style={{ width: lw, height: lh }}>
            <canvas ref={tela} className={aba === 'traco' ? 'is-traco' : ''} {...(aba === 'traco' ? { onPointerDown: (x: React.PointerEvent) => desce(x), onPointerMove: move, onPointerUp: sobe, onPointerCancel: sobe } : {})} />
            {aba === 'corte' && (
              <div className="edt__corte" style={{ left: `${c.x * 100}%`, top: `${c.y * 100}%`, width: `${c.w * 100}%`, height: `${c.h * 100}%` }} onPointerDown={(x) => desce(x)} onPointerMove={move} onPointerUp={sobe} onPointerCancel={sobe}>
                <i /><i /><i /><i />
                {ALCAS.map(([hx, hy]) => <span key={`${hx}${hy}`} className={`edt__alca ${hx && hy ? 'is-canto' : hx ? 'is-lado' : 'is-topo'}`} style={{ left: `${(hx + 1) * 50}%`, top: `${(hy + 1) * 50}%`, cursor: hx && hy ? (hx === hy ? 'nwse-resize' : 'nesw-resize') : hx ? 'ew-resize' : 'ns-resize' }}
                  onPointerDown={(x) => desce(x, hx, hy)} onPointerMove={move} onPointerUp={sobe} onPointerCancel={sobe} />)}
              </div>
            )}
          </div>
        )}
      </div>
      {img && <footer className="edt__pe">
        <div className="edt__opcoes">
          {aba === 'corte' && <><button className="edt__op" onClick={() => { faz(gira(e)); setProp('Livre'); }}><IconGirar size={17} /> Girar</button><button className="edt__op" onClick={() => faz(espelha(e))}><IconEspelhar size={17} /> Espelhar</button><span className="edt__risco" />
            {PROPS.map(([n]) => <button key={n} className="edt__op" aria-pressed={prop === n} onClick={() => escolheProp(n)}>{n}</button>)}</>}
          {aba === 'luz' && <div className="edt__niveis">{nivel('Brilho', 'luz')}{nivel('Contraste', 'contraste')}{nivel('Cor', 'cor')}</div>}
          {aba === 'traco' && <>{CORES.map((x) => <button key={x} className="edt__cor" style={{ background: x }} aria-pressed={cor === x} aria-label={`Cor ${x}`} onClick={() => setCor(x)} />)}<span className="edt__risco" />
            {([['Fino', 4], ['Médio', 8], ['Grosso', 18]] as const).map(([n, v]) => <button key={n} className="edt__op" aria-pressed={grosso === v} onClick={() => setGrosso(v)}>{n}</button>)}</>}
        </div>
        <nav className="edt__abas">{([['corte', 'Cortar', IconCortar], ['luz', 'Ajustar', IconLuz], ['traco', 'Desenhar', IconEdit]] as const).map(([v, n, I]) => <button key={v} aria-pressed={aba === v} onClick={() => setAba(v)}><I size={19} />{n}</button>)}</nav>
      </footer>}
    </Moldura>
  );
}

// ---------- texto ----------
function EditorTexto(p: Props) {
  const { i, onSalvo } = p, [t, setT] = useState<string | null>(null), [erro, setErro] = useState(''), orig = useRef({ t: '', bom: false, crlf: false });
  useEffect(() => {
    let vivo = true;
    fetch(arquivoHref(i.id), { credentials: 'same-origin' }).then(async (r) => {
      if (!r.ok) throw new Error('Não consegui abrir o arquivo.');
      const b = new Uint8Array(await r.arrayBuffer()), bom = b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf; let s: string;
      if ((b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff)) s = new TextDecoder(b[0] === 0xff ? 'utf-16le' : 'utf-16be').decode(b);
      else try { s = new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { s = new TextDecoder('windows-1252').decode(b); } // texto antigo do Windows
      const crlf = s.includes('\r\n'); s = s.replace(/\r\n?/g, '\n'); if (vivo) { orig.current = { t: s, bom, crlf }; setT(s); }
    }).catch((e: Error) => { if (vivo) setErro(e.message); });
    return () => { vivo = false; };
  }, [i.id]);
  const salvar = async (m: ModoSalvar) => { const o = orig.current, s = (o.bom ? '\ufeff' : '') + (o.crlf ? t!.replace(/\n/g, '\r\n') : t!); onSalvo(await salvarEdicao(i, new Blob([s]), extensao(i.n), m), m); };
  return (
    <Moldura {...p} mudou={t !== null && t !== orig.current.t} trocavel salvar={salvar}>
      {t === null ? <div className="edt__palco">{erro ? <div className="empty"><p>{erro}</p></div> : <span className="spinner" />}</div>
        : <textarea className="edt__texto" value={t} onChange={(e) => setT(e.target.value)} spellCheck={false} autoFocus aria-label={`Texto de ${i.n}`} />}
    </Moldura>
  );
}

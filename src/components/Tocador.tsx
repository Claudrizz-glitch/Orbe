'use client';

import { Fragment, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { artistasDe } from '@/lib/cartao';
import { COPIADO, compartilhar, pedirArtista } from '@/lib/client/cartao';
import { alternar, alternarAleatorio, alternarRepetir, anterior, capaHref, definirVolume, enviarEscutas, fechar, irPara, nomesArtistas, proxima, pularPara, tirarDaFila, useTocador, type EstadoTocador } from '@/lib/client/tocador';
import { useToast } from './ui/Toasts';
import { IconAleatorio, IconAnterior, IconChevron, IconClose, IconCompartilhar, IconLista, IconNota, IconPausa, IconProxima, IconRepetir, IconTocar, IconVolume } from './ui/Icons';

const relogio = (s: number) => { const t = Math.max(0, Math.floor(s || 0)), h = Math.floor(t / 3600); return `${h ? `${h}:${String(Math.floor(t / 60) % 60).padStart(2, '0')}` : Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };

function Capa({ id, className }: { id: string; className: string }) {
  const [falhou, setFalhou] = useState(false);
  return <span className={`toc__capa ${className}`}>{falhou ? <IconNota size={20} /> : <img src={capaHref(id)} alt="" onError={() => setFalhou(true)} />}</span>;
}

function Barra({ e }: { e: EstadoTocador }) {
  const [arr, setArr] = useState<number | null>(null);
  const v = arr ?? e.tempo, max = e.dur || 1;
  const soltar = () => { if (arr !== null) { irPara(arr); setArr(null); } };
  return (
    <div className="toc__barra">
      <span>{relogio(v)}</span>
      <input type="range" min={0} max={max} step="any" value={Math.min(v, max)} aria-label="Posição da música" aria-valuetext={relogio(v)}
        style={{ '--p': `${Math.min(100, (v / max) * 100)}%` } as React.CSSProperties}
        onChange={(x) => setArr(Number(x.target.value))} onPointerUp={soltar} onKeyUp={soltar} onBlur={soltar} />
      <span>{relogio(e.dur)}</span>
    </div>
  );
}

function Controles({ e, grande }: { e: EstadoTocador; grande?: boolean }) {
  const s = grande ? 26 : 19;
  return (
    <div className={`toc__ctl ${grande ? 'toc__ctl--g' : ''}`}>
      <button className={`icon-btn toc__extra ${e.aleatorio ? 'is-on' : ''}`} onClick={alternarAleatorio} aria-pressed={e.aleatorio} aria-label="Ordem aleatória" title="Ordem aleatória"><IconAleatorio size={grande ? 20 : 16} /></button>
      <button className="icon-btn toc__ant" onClick={anterior} aria-label="Anterior" title="Anterior"><IconAnterior size={s} /></button>
      <button className="toc__play" onClick={() => alternar()} aria-label={e.tocando ? 'Pausar' : 'Tocar'} title={e.tocando ? 'Pausar' : 'Tocar'}>{e.tocando ? <IconPausa size={s} /> : <IconTocar size={s} />}</button>
      <button className="icon-btn" onClick={() => proxima()} aria-label="Próxima" title="Próxima"><IconProxima size={s} /></button>
      <button className={`icon-btn toc__extra ${e.repetir !== 'nao' ? 'is-on' : ''}`} onClick={alternarRepetir} aria-label={`Repetir: ${e.repetir === 'nao' ? 'desligado' : e.repetir === 'uma' ? 'esta música' : 'a fila'}`} title={e.repetir === 'nao' ? 'Repetir' : e.repetir === 'uma' ? 'Repetindo esta música' : 'Repetindo a fila'}>
        <IconRepetir size={grande ? 20 : 16} />{e.repetir === 'uma' && <i className="toc__um">1</i>}
      </button>
    </div>
  );
}

function Fila({ e }: { e: EstadoTocador }) {
  // Só um trecho da fila em volta da música atual: ela pode ter centenas
  const ini = Math.max(0, e.pos - 3), l = e.fila.slice(ini, ini + 60);
  return (
    <ol className="toc__fila">
      {l.map((f, i) => (
        <li key={`${f.id}-${ini + i}`} className={f.seg ? 'is-seg' : ''}>
          {f.seg && !l[i - 1]?.seg && <h3>A seguir</h3>}
          {!f.seg && l[i - 1]?.seg && <h3>Depois, da lista</h3>}
          <button className={ini + i === e.pos ? 'is-atual' : ''} onClick={() => pularPara(ini + i)}>
            <Capa id={f.id} className="toc__capa--p" /><span className="toc__nome"><b>{f.ti}</b><small>{nomesArtistas(f.a)}</small></span><small>{f.dur ? relogio(f.dur) : ''}</small>
          </button>
          {ini + i > e.pos && <button className="icon-btn toc__tira" onClick={() => tirarDaFila(ini + i)} aria-label={`Tirar ${f.ti} da fila`} title="Tirar da fila"><IconClose size={15} /></button>}
        </li>
      ))}
      {ini + l.length < e.fila.length && <li className="toc__mais">e mais {e.fila.length - ini - l.length}</li>}
    </ol>
  );
}

/** Barra de música no rodapé e, ao tocar nela, a tela cheia com a capa e a fila. */
export function Tocador({ onAbrirCanal }: { onAbrirCanal: (id: string) => void }) {
  const e = useTocador(), toast = useToast();
  const [aberto, setAberto] = useState(false);
  const botao = useRef<HTMLButtonElement>(null);
  const f = e.fila[e.pos];
  useEffect(() => { void enviarEscutas(); }, []);
  useEffect(() => {
    if (!aberto) return;
    const k = (x: KeyboardEvent) => { if (x.key === 'Escape') setAberto(false); };
    document.addEventListener('keydown', k);
    return () => { document.removeEventListener('keydown', k); botao.current?.focus(); };
  }, [aberto]);
  if (!f) return null;
  return (
    <section className="toc" aria-label="Tocador de música">
      <button ref={botao} className="toc__faixa" onClick={() => setAberto(true)} title="Abrir o tocador">
        <Capa key={f.id} id={f.id} className="" />
        <span className="toc__nome"><b>{f.ti}</b><small>{e.erro ?? (nomesArtistas(f.a) || 'Artista não informado')}</small></span>
      </button>
      <div className="toc__meio"><Controles e={e} /><Barra key={f.id} e={e} /></div>
      <div className="toc__fim">
        <label className="toc__vol" title="Volume"><IconVolume size={16} /><input type="range" min={0} max={1} step={0.02} value={e.volume} aria-label="Volume" style={{ '--p': `${e.volume * 100}%` } as React.CSSProperties} onChange={(x) => definirVolume(Number(x.target.value))} /></label>
        <button className="icon-btn toc__listab" onClick={() => setAberto(true)} aria-label="Ver a fila" title="Ver a fila"><IconLista size={17} /></button>
        <button className="icon-btn" onClick={fechar} aria-label="Parar e fechar o tocador" title="Parar e fechar"><IconClose size={16} /></button>
      </div>
      {aberto && createPortal(
        <div className="tocg" role="dialog" aria-modal="true" aria-label="Tocando agora">
          <div className="tocg__fundo" style={{ backgroundImage: `url(${capaHref(f.id)})` }} />
          <header><button className="icon-btn" autoFocus onClick={() => setAberto(false)} aria-label="Recolher"><IconChevron size={22} /></button><span>Tocando agora</span><small>{e.pos + 1} de {e.fila.length}</small>
            <button className="icon-btn" onClick={() => void compartilhar([f.id]).then((r) => { if (r === 'copiado') toast.success(COPIADO); }).catch((x: Error) => toast.error(x.message))} aria-label="Compartilhar esta música" title="Compartilhar"><IconCompartilhar size={20} /></button></header>
          <div className="tocg__corpo">
            <div className="tocg__agora">
              <Capa key={f.id} id={f.id} className="toc__capa--g" />
              <h2>{f.ti}</h2><p>{e.erro ?? (f.a ? artistasDe(f.a).map((a, i) => <Fragment key={a}>{i > 0 && ', '}{f.canal ? <button className="tocg__art" onClick={() => { setAberto(false); onAbrirCanal(f.canal!); pedirArtista(f.canal!, a); }} title={`Ver tudo de ${a}`}>{a}</button> : a}</Fragment>) : 'Artista não informado')}</p>
              <Barra key={`g${f.id}`} e={e} /><Controles e={e} grande />
            </div>
            <Fila e={e} />
          </div>
        </div>, document.body)}
    </section>
  );
}

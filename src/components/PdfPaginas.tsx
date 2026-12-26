'use client';

import { useEffect, useState } from 'react';

/** No aplicativo do celular a tela não abre PDF: o Android desenha as páginas e elas aparecem aqui, sem internet. */
export const pdfDoAparelho = () => typeof window !== 'undefined' && (window as unknown as { __orbe?: string }).__orbe === 'celular';

export function PdfPaginas({ src, nome }: { src: string; nome: string }) {
  const [paginas, setPaginas] = useState<number[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  useEffect(() => {
    let vivo = true;
    fetch(`/api/celular/pdf?u=${encodeURIComponent(src)}`, { credentials: 'same-origin' })
      .then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error); if (vivo) setPaginas(j.paginas); })
      .catch((e: Error) => { if (vivo) setErro(e.message || 'Não consegui ler este PDF.'); });
    return () => { vivo = false; };
  }, [src]);
  if (erro) return <div className="empty"><p>{erro}</p><a className="btn" href={`${src}?download=${encodeURIComponent(nome)}`}>Abrir em outro aplicativo</a></div>;
  if (!paginas) return <span className="spinner" />;
  const w = Math.min(2000, Math.round(window.innerWidth * Math.min(2, window.devicePixelRatio || 1) * zoom));
  return (
    <div className="pdfp">
      <div className="pdfp__rola">
        {paginas.map((h, i) => (
          <img key={i} loading="lazy" decoding="async" alt={`Página ${i + 1} de ${paginas.length}`} style={{ width: `${zoom * 100}%`, aspectRatio: `1 / ${h}` }}
            src={`/api/celular/pdf?u=${encodeURIComponent(src)}&p=${i}&w=${w}`} />
        ))}
      </div>
      <div className="pdfp__zoom">
        <button className="icon-btn" onClick={() => setZoom((z) => Math.max(1, z - 0.5))} disabled={zoom <= 1} aria-label="Diminuir">−</button>
        <span>{paginas.length} {paginas.length === 1 ? 'página' : 'páginas'}</span>
        <button className="icon-btn" onClick={() => setZoom((z) => Math.min(3, z + 0.5))} disabled={zoom >= 3} aria-label="Aumentar">+</button>
      </div>
    </div>
  );
}

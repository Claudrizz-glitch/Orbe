import { alternar, alternarAleatorio, alternarRepetir, anterior, estadoTocador, fechar, irPara, nomesArtistas, ouvirTocador, proxima } from '../src/lib/client/tocador';

/**
 * O WebView do Android não mostra a música na notificação nem na tela bloqueada. Aqui o tocador conta ao aplicativo o que está tocando
 * (Musica.java) e obedece aos botões de lá, inclusive os do fone de ouvido.
 */
export function ligaMusica() {
  let ultimo = '', tempo = 0, em = 0, mandando = false, pendente = false;
  const manda = async () => {
    if (mandando) { pendente = true; return; }
    mandando = true;
    do {
      pendente = false;
      const e = estadoTocador(), f = e.fila[e.pos];
      const corpo = f ? { id: f.id, ti: f.ti, a: nomesArtistas(f.a), dur: e.dur || f.dur, tempo: e.tempo, tocando: e.tocando, aleatorio: e.aleatorio, repetir: e.repetir } : {};
      await fetch('/api/celular/tocador', { method: 'POST', body: JSON.stringify(corpo) }).catch(() => {});
    } while (pendente);
    mandando = false;
  };
  ouvirTocador(() => {
    const e = estadoTocador(), f = e.fila[e.pos], agora = Date.now();
    const k = f ? [f.id, f.ti, f.a, e.tocando, Math.round(e.dur), e.aleatorio, e.repetir].join('|') : '';
    const esperado = tempo + (e.tocando ? (agora - em) / 1000 : 0), pulou = Math.abs(e.tempo - esperado) > 2;
    tempo = e.tempo; em = agora;
    if (k === ultimo && !pulou) return;
    ultimo = k; void manda();
  });
  (window as unknown as { __toca: (o: string) => void }).__toca = (o) => {
    if (o === 'toca') alternar(true); else if (o === 'pausa') alternar(false); else if (o === 'alterna') alternar();
    else if (o === 'proxima') proxima(); else if (o === 'anterior') anterior(); else if (o === 'fecha') fechar();
    else if (o === 'aleatorio') alternarAleatorio(); else if (o === 'repetir') alternarRepetir(); else if (o.startsWith('ir:')) irPara(Number(o.slice(3)));
  };
}

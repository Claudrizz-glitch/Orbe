/**
 * A tela fala só com o próprio aparelho, então uma leitura que falhou é passageira (rede mudando, motor reabrindo):
 * tenta de novo por uns 20 segundos em vez de mostrar "sem conexão". O que falhar fica anotado em ORBE/registro.txt.
 */
export function ligaRede() {
  const vai = window.fetch.bind(window);
  const rede = () => ((window as unknown as { __rede?: () => boolean }).__rede?.() ? 'com rede' : 'sem rede');
  const anota = (t: string) => { vai('/api/celular/registro', { method: 'POST', body: t.slice(0, 600) }).catch(() => {}); };
  window.fetch = async (alvo, o) => {
    const u = new URL(alvo instanceof Request ? alvo.url : String(alvo), location.href), m = (o?.method ?? (alvo instanceof Request ? alvo.method : 'GET')).toUpperCase();
    if (u.origin !== location.origin) return vai(alvo, o);
    const t0 = Date.now();
    for (let i = 0; ; i++) {
      let r: Response | undefined, e: unknown;
      try { r = await vai(alvo, o); } catch (x) { e = x; }
      if (r && r.status < 500) { if (i) anota(`${m} ${u.pathname}: abriu na tentativa ${i + 1}, ${rede()}`); return r; }
      const parou = o?.signal?.aborted;
      if (!parou) anota(`${m} ${u.pathname}: ${r ? r.status : String(e)}, ${rede()}, ${Date.now() - t0} ms`);
      if (parou || m !== 'GET' || i >= 6 || Date.now() - t0 > 20000 || (r && r.status !== 503 && r.status !== 504)) { if (r) return r; throw e; }
      await new Promise((k) => setTimeout(k, Math.min(4000, 250 * 2 ** i)));
    }
  };
  window.addEventListener('error', (e) => anota(`erro na tela: ${e.message}`));
  window.addEventListener('unhandledrejection', (e) => anota(`erro na tela: ${String((e.reason as Error)?.message ?? e.reason)}`));
}

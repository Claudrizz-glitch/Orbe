package orbe.local;

import android.content.Context;
import android.util.Log;
import android.webkit.*;

/** O código do ORBE rodando num WebView escondido. Vive enquanto a tela ou a sincronização precisar dele. Só na linha principal. */
final class Motor {
  private static WebView w; private static int usos;

  static void usa(Context c, Servidor s) { usos++; if (w == null) abre(c.getApplicationContext(), s); }
  static void solta() { if (--usos <= 0) { usos = 0; fecha(); } }
  /** O motor não responde: troca por outro. */
  static void religa(Context c, Servidor s) { if (usos > 0) { fecha(); abre(c.getApplicationContext(), s); } }
  private static void fecha() { if (w != null) { w.destroy(); w = null; } }

  private static void abre(Context c, Servidor s) {
    WebView v = new WebView(c); WebSettings a = v.getSettings(); a.setJavaScriptEnabled(true); a.setAllowFileAccess(false); a.setAllowContentAccess(false); w = v;
    v.setWebChromeClient(new WebChromeClient() { @Override public boolean onConsoleMessage(ConsoleMessage m) { Log.i("orbe", "motor: " + m.message() + " (" + m.lineNumber() + ")"); return true; } });
    v.setWebViewClient(new WebViewClient() {
      @Override public boolean shouldOverrideUrlLoading(WebView x, WebResourceRequest r) { return !r.getUrl().toString().startsWith(Servidor.ENDERECO_MOTOR + "/"); }
      /** Pouca memória: o Android fechou o motor. Abre outro se alguém ainda precisa. */
      @Override public boolean onRenderProcessGone(WebView x, RenderProcessGoneDetail d) { if (x == w) { s.anota("o Android fechou o motor"); fecha(); if (usos > 0) abre(c, s); } return true; }
    });
    v.loadUrl(Servidor.ENDERECO_MOTOR + "/motor.html#" + s.novoMotor());
  }
}

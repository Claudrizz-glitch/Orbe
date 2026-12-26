package orbe.local;

import android.app.*;
import android.content.*;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.provider.Settings;
import android.webkit.*;
import android.widget.*;
import java.io.*;
import java.net.HttpURLConnection;
import java.net.URL;

/** ORBE deste celular: banco, arquivos e programa ficam aqui. Não precisa de notebook, Wi-Fi nem internet. */
public class Principal extends Activity {
  static final int ESCOLHER = 1, SALVAR = 2;
  WebView orbe; boolean motorLigado; Servidor servidor; ValueCallback<Uri[]> escolha; String baixar; File gerado;

  @Override protected void onCreate(Bundle b) {
    super.onCreate(b);
    FrameLayout tela = new FrameLayout(this); tela.setBackgroundColor(Color.rgb(16, 15, 24)); tela.setFitsSystemWindows(true); setContentView(tela);
    try { servidor = Servidor.liga(this); } catch (Exception e) {
      android.util.Log.e("orbe", "servidor", e); TextView t = new TextView(this); t.setTextColor(Color.LTGRAY); t.setTextSize(17); t.setPadding(60, 120, 60, 60); t.setText("O ORBE deste celular não abriu.\n\n" + e.getMessage()); tela.addView(t);
      if (e instanceof Pasta.SemPermissao) { espera = true; pedePermissao(); } return;
    }
    Motor.usa(this, servidor); motorLigado = true; servidor.tela = this;
    orbe = web(); tela.addView(orbe); orbe.setWebViewClient(new Cliente());
    orbe.setWebChromeClient(new WebChromeClient() {
      @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> r, FileChooserParams p) {
        if (escolha != null) escolha.onReceiveValue(null); escolha = r;
        Intent i = p.createIntent().putExtra(Intent.EXTRA_ALLOW_MULTIPLE, p.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
        try { startActivityForResult(i, ESCOLHER); return true; } catch (Exception e) { escolha = null; return false; }
      }
    });
    orbe.setDownloadListener((u, a, d, m, n) -> baixa(u, d, m));
    CookieManager.getInstance().setCookie(Servidor.ENDERECO, "orbe_session=" + servidor.chave + "; Path=/; HttpOnly; SameSite=Lax", ok -> orbe.loadUrl(Servidor.ENDERECO + "/"));
  }

  final class Cliente extends WebViewClient {
    @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
      if (r.getUrl().toString().startsWith(Servidor.ENDERECO + "/")) return false;
      String s = String.valueOf(r.getUrl().getScheme());
      if (r.isForMainFrame() && r.hasGesture() && (s.equals("https") || s.equals("http"))) try { startActivity(new Intent(Intent.ACTION_VIEW, r.getUrl())); } catch (Exception e) { /* sem navegador */ }
      return r.isForMainFrame();
    }
    /** Pouca memória: o Android fechou a tela. Abre de novo. */
    @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) { if (!isDestroyed()) recreate(); return true; }
  }

  void pedePermissao() {
    new AlertDialog.Builder(this).setTitle("Usar o cartão deste celular").setMessage("O ORBE guarda tudo na pasta \"ORBE\" do cartão SD. Autorize o acesso na próxima tela. A pasta \"backup-pessoal\", com fotos e músicas, só muda quando você mandar, pelo Gerenciador.")
      .setPositiveButton("Autorizar", (d, w) -> startActivity(new Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, Uri.parse("package:" + getPackageName())))).setNegativeButton("Agora não", null).show();
  }

  /** Arquivo da pasta "backup-pessoal" já está no celular: abre. Os outros: a pessoa escolhe onde salvar. */
  void baixa(String u, String disposicao, String tipo) {
    if (!u.startsWith(Servidor.ENDERECO + "/")) { Toast.makeText(this, "Este tipo de download ainda não funciona no aplicativo.", Toast.LENGTH_LONG).show(); return; }
    String c = String.valueOf(Uri.parse(u).getPath());
    if (c.startsWith("/api/cartao/arquivo/")) {
      Cartao.Item i = servidor.cartao.itens.get(c.substring(c.lastIndexOf('/') + 1)); if (i == null) return;
      try { startActivity(new Intent(Intent.ACTION_VIEW).setDataAndType(Abrir.de(i.id), Cartao.mime(i.nome)).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)); }
      catch (Exception e) { Toast.makeText(this, "Este arquivo já está no celular: backup-pessoal/" + (i.pasta.isEmpty() ? "" : i.pasta + "/") + i.nome, Toast.LENGTH_LONG).show(); }
      return;
    }
    String nome = Uri.parse(u).getQueryParameter("download"); if (nome == null || nome.length() < 3) nome = URLUtil.guessFileName(u, disposicao, tipo); baixar = u; gerado = null;
    startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(tipo == null || tipo.isEmpty() ? "application/octet-stream" : tipo).putExtra(Intent.EXTRA_TITLE, nome), SALVAR);
  }

  /** A lista de apps do Android para enviar. Cada arquivo é emprestado só para leitura ao app escolhido (Abrir). */
  void compartilha(java.util.List<Cartao.Item> l) {
    java.util.ArrayList<Uri> u = new java.util.ArrayList<>(); String tipo = null;
    for (Cartao.Item i : l) { u.add(Abrir.de(i.id)); String m = Cartao.mime(i.nome); tipo = tipo == null || tipo.equals(m) ? m : tipo.split("/")[0].equals(m.split("/")[0]) ? m.split("/")[0] + "/*" : "*/*"; }
    Intent i = new Intent(u.size() == 1 ? Intent.ACTION_SEND : Intent.ACTION_SEND_MULTIPLE).setType(tipo).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
    if (u.size() == 1) i.putExtra(Intent.EXTRA_STREAM, u.get(0)); else i.putParcelableArrayListExtra(Intent.EXTRA_STREAM, u);
    ClipData c = ClipData.newRawUri("", u.get(0)); for (int k = 1; k < u.size(); k++) c.addItem(new ClipData.Item(u.get(k))); i.setClipData(c);
    runOnUiThread(() -> { if (isDestroyed()) return; try { startActivity(Intent.createChooser(i, null)); } catch (Exception e) { Toast.makeText(this, "Nenhum aplicativo deste celular recebe este arquivo.", Toast.LENGTH_LONG).show(); } });
  }

  void salvaGerado(File f, String nome, String tipo) {
    runOnUiThread(() -> { if (isDestroyed()) return; gerado = f; baixar = null;
      startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(tipo == null || tipo.isEmpty() ? "application/octet-stream" : tipo).putExtra(Intent.EXTRA_TITLE, nome), SALVAR); });
  }

  @Override protected void onActivityResult(int q, int r, Intent d) {
    if (q == ESCOLHER && escolha != null) {
      Uri[] l = null;
      if (r == RESULT_OK && d != null) { ClipData c = d.getClipData(); if (c != null) { l = new Uri[c.getItemCount()]; for (int i = 0; i < l.length; i++) l[i] = c.getItemAt(i).getUri(); } else if (d.getData() != null) l = new Uri[]{d.getData()}; }
      escolha.onReceiveValue(l); escolha = null;
    }
    if (q == SALVAR && r == RESULT_OK && d != null && d.getData() != null && (baixar != null || gerado != null)) {
      String u = baixar; File g = gerado; Uri para = d.getData(); baixar = null; gerado = null;
      new Thread(() -> {
        String fim = "Arquivo salvo.";
        if (g != null) try (InputStream i = new FileInputStream(g); OutputStream o = getContentResolver().openOutputStream(para)) { byte[] b = new byte[65536]; for (int k; (k = i.read(b)) > 0; ) o.write(b, 0, k); }
        catch (Exception e) { android.util.Log.w("orbe", "salvar", e); fim = "Não consegui salvar o arquivo."; } finally { g.delete(); }
        else try {
          HttpURLConnection h = (HttpURLConnection) new URL(u).openConnection(); h.setRequestProperty("Cookie", "orbe_session=" + servidor.chave);
          if (h.getResponseCode() != 200) throw new IOException("resposta " + h.getResponseCode());
          try (InputStream i = h.getInputStream(); OutputStream o = getContentResolver().openOutputStream(para)) { byte[] b = new byte[65536]; for (int k; (k = i.read(b)) > 0; ) o.write(b, 0, k); }
        } catch (Exception e) { android.util.Log.w("orbe", "salvar", e); fim = "Não consegui salvar o arquivo."; }
        String t = fim; runOnUiThread(() -> Toast.makeText(this, t, Toast.LENGTH_LONG).show());
      }).start();
    }
  }

  /** Voltou da tela de autorização: abre de verdade. */
  private boolean espera;
  @Override protected void onResume() { super.onResume(); if (espera && Cartao.permitido()) recreate(); }
  @Override protected void onPause() { super.onPause(); CookieManager.getInstance().flush(); }
  /** Chegou algo de outro aparelho: a tela relê, como faz ao voltar para ela. */
  void sincronizou(String aviso) { runOnUiThread(() -> { if (orbe == null || isDestroyed()) return; orbe.evaluateJavascript("document.dispatchEvent(new Event('visibilitychange'))", null); if (!aviso.isEmpty()) Toast.makeText(this, aviso, Toast.LENGTH_LONG).show(); }); }
  /** Botões da notificação, da tela bloqueada e do fone (celular/musica.ts). */
  void toca(String o) { runOnUiThread(() -> { if (orbe != null && !isDestroyed()) orbe.evaluateJavascript("window.__toca && window.__toca(" + org.json.JSONObject.quote(o) + ")", null); }); }
  @Override protected void onDestroy() { if (servidor != null && (servidor.tela == null || servidor.tela == this)) Musica.fecha(this); if (servidor != null && servidor.tela == this) servidor.tela = null; if (orbe != null) orbe.destroy(); if (motorLigado) Motor.solta(); super.onDestroy(); }

  WebView web() {
    WebView w = new WebView(this); WebSettings s = w.getSettings();
    s.setJavaScriptEnabled(true); s.setDomStorageEnabled(true); s.setAllowFileAccess(false); s.setAllowContentAccess(false); s.setMediaPlaybackRequiresUserGesture(true);
    s.setTextZoom(100); // o tamanho da letra do sistema encolhia só o texto e desmontava a página; no navegador isso não acontece
    w.setBackgroundColor(Color.rgb(16, 15, 24)); return w;
  }

  @Override public void onBackPressed() { if (orbe == null) { super.onBackPressed(); return; }
    if (orbe.canGoBack()) { orbe.goBack(); return; }
    orbe.evaluateJavascript("!!(window.__voltar && window.__voltar())", v -> { if (!"true".equals(v)) moveTaskToBack(true); });
  }
}

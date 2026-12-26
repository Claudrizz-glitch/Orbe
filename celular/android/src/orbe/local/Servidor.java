package orbe.local;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.util.*;
import java.util.concurrent.*;
import org.json.*;

/**
 * O ORBE deste celular. Atende só em 127.0.0.1 (nada de fora do aparelho alcança) e só a quem traz a chave do app.
 * Uma porta é da tela; a outra é do motor: o código do ORBE, rodando num WebView escondido (celular/trabalhador.ts).
 */
final class Servidor {
  static final boolean DIAG = false;
  static final int TELA = 47811, MOTOR = 47812;
  static final String ENDERECO = "http://127.0.0.1:" + TELA, ENDERECO_MOTOR = "http://127.0.0.1:" + MOTOR, SINCRONIA = "/api/celular/sincronia/";
 
  private static Servidor eu;
  static synchronized Servidor liga(Context c) throws Exception { if (eu == null) eu = new Servidor(c.getApplicationContext()); return eu; }
  static Principal tela() { Servidor s = eu; return s == null ? null : s.tela; }
  static byte[] capa(String id) throws Exception { Servidor s = eu; if (s == null || !id.matches("[0-9a-f]{16}")) return null; Resp r = s.cartao.responde("GET", "/api/cartao/mini/" + id, new HashMap<>(), new byte[0]); try (InputStream i = r.corpo) { return r.s == 200 ? Cartao.tudo(i) : null; } }

  static final class Pedido { int n, vez; boolean aceito; String m, u; Map<String, String> h; byte[] corpo; final CompletableFuture<Resp> r = new CompletableFuture<>(); }

  final Context ctx; final Banco banco; final Cartao cartao; final String chave; private final Pdf pdf = new Pdf(); private final File registro; private final String chaveSincronia; volatile Principal tela; volatile long ultimaSincronia;
  private volatile String chaveMotor = ""; private volatile String falha; private volatile boolean pronto; private volatile long religado;
  private final ScheduledExecutorService relogio = Executors.newSingleThreadScheduledExecutor();
  private final LinkedBlockingDeque<Pedido> fila = new LinkedBlockingDeque<>(); private final Map<Integer, Pedido> abertos = new ConcurrentHashMap<>();
  private final ExecutorService gente = Executors.newCachedThreadPool(); private int conta;

  private Servidor(Context c) throws Exception {
    ctx = c; Pasta pasta = Pasta.acha(c);
    if (pasta == null) throw new IOException("O cartão SD não está no celular. O ORBE fica todo nele: coloque o cartão e abra de novo.");
    pasta.prepara(); registro = pasta.orbe;
    SharedPreferences p = c.getSharedPreferences("orbe", Context.MODE_PRIVATE);
    if (p.getString("chave", null) == null) p.edit().putString("chave", sorteia(32)).commit();
    chave = p.getString("chave", null);
    // Quem sincroniza prova que alcança a pasta do app (cabo com depuração); a chave vale só para sincronizar e muda a cada abertura
    chaveSincronia = sorteia(32); File k = new File(pasta.app, "sincronia.txt"); try (FileOutputStream o = new FileOutputStream(k)) { o.write(chaveSincronia.getBytes(StandardCharsets.UTF_8)); }
    ServerSocket a = abre(TELA), b;
    try { b = abre(MOTOR); } catch (IOException e) { a.close(); throw e; }
    try { banco = new Banco(pasta.dados); banco.identidade(pasta.casa()); } catch (Exception e) { a.close(); b.close(); throw e; }
    cartao = Abrir.cartao = new Cartao(c, this);
    escuta(a, false); escuta(b, true);
    gente.execute(() -> pasta.completa(c));
  }
  static String sorteia(int n) { byte[] b = new byte[n]; new SecureRandom().nextBytes(b); StringBuilder s = new StringBuilder(); for (byte x : b) s.append(String.format("%02x", x)); return s.toString(); }
  private static ServerSocket abre(int porta) throws IOException { ServerSocket s = new ServerSocket(); s.setReuseAddress(true); s.bind(new InetSocketAddress(InetAddress.getByAddress(new byte[]{127, 0, 0, 1}), porta), 64); return s; }
  private void escuta(ServerSocket s, boolean motor) {
    Thread t = new Thread(() -> { for (;;) try { Socket k = s.accept(); gente.execute(() -> conversa(k, motor)); } catch (IOException e) { if (s.isClosed()) return; } }, "orbe-" + s.getLocalPort());
    t.setDaemon(true); t.start();
  }

  /** Um motor novo (app reaberto) assume: o anterior perde a chave e o que ele devia responder falha na hora. */
  synchronized String novoMotor() { chaveMotor = sorteia(24); falha = null; pronto = false; for (Pedido p : abertos.values()) p.r.complete(Resp.erro(503, "O ORBE reiniciou. Tente de novo.")); abertos.clear(); return chaveMotor; }

  private void conversa(Socket k, boolean motor) {
    try (Socket s = k) {
      s.setTcpNoDelay(true); s.setSoTimeout(60000); InputStream i = new BufferedInputStream(s.getInputStream(), 65536); OutputStream o = new BufferedOutputStream(s.getOutputStream(), 65536);
      for (;;) {
        String l = linha(i); if (l == null) return; String[] q = l.split(" "); if (q.length != 3) return;
        Map<String, String> h = new HashMap<>(); for (String x; !(x = String.valueOf(linha(i))).isEmpty(); ) { int d = x.indexOf(':'); if (d < 1 || h.size() > 100) return; h.put(x.substring(0, d).trim().toLowerCase(Locale.ROOT), x.substring(d + 1).trim()); }
        if (h.containsKey("transfer-encoding")) return;
        String t = h.get("content-length"); long n = t == null ? 0 : Long.parseLong(t); if (n < 0 || n > 48L << 20) return;
        Resp r;
        // A chave é conferida antes de ler o corpo
        if (!("127.0.0.1:" + (motor ? MOTOR : TELA)).equals(h.get("host")) || !q[1].startsWith("/")) r = Resp.erro(403, "Recusado.");
        else if (!motor && q[1].startsWith(SINCRONIA) ? !igual(h.get("x-sincronia"), chaveSincronia) : !motor && !igual(cookie(h.get("cookie")), chave)) r = Resp.erro(401, "Abra pelo aplicativo do ORBE.");
        else if (motor && q[1].startsWith("/__motor/") && !igual(h.get("x-motor"), chaveMotor)) r = Resp.erro(403, "Recusado.");
        else {
          byte[] b = new byte[(int) n]; new DataInputStream(i).readFully(b); n = 0;
          try { r = motor ? doMotor(q[0], q[1], h, b) : daTela(q[0], q[1], h, b); }
          catch (Exception e) { Log.w("orbe", q[0] + " " + q[1].split("\\?")[0], e); r = motor ? new Resp(500, "text/plain", String.valueOf(e.getMessage()).getBytes(StandardCharsets.UTF_8)) : Resp.erro(500, "Erro interno no ORBE."); }
        }
        boolean fecha = n > 0; StringBuilder c = new StringBuilder("HTTP/1.1 ").append(r.s).append(r.s < 400 ? " OK" : " Erro").append("\r\n");
        for (Map.Entry<String, String> e : r.h.entrySet()) if (!e.getKey().equalsIgnoreCase("content-length")) c.append(e.getKey()).append(": ").append(e.getValue().replaceAll("[\\r\\n]", " ")).append("\r\n");
        if (r.s != 204 && r.s != 304) c.append("Content-Length: ").append(r.tam).append("\r\n"); if (fecha) c.append("Connection: close\r\n");
        o.write(c.append("\r\n").toString().getBytes(StandardCharsets.ISO_8859_1));
        try (InputStream e = r.corpo) { if (!q[0].equals("HEAD") && r.s != 204 && r.s != 304) { byte[] b = new byte[65536]; for (long f = r.tam; f > 0; ) { int x = e.read(b, 0, (int) Math.min(b.length, f)); if (x < 0) return; o.write(b, 0, x); f -= x; } } }
        o.flush(); if (fecha) return;
      }
    } catch (IOException | NumberFormatException e) { /* a tela desistiu do pedido */ }
  }
  private static String linha(InputStream i) throws IOException { ByteArrayOutputStream o = new ByteArrayOutputStream(); for (int c; (c = i.read()) != '\n'; ) { if (c < 0) return null; if (c != '\r') o.write(c); if (o.size() > 65536) return null; } return o.toString("ISO-8859-1"); }
  private static boolean igual(String a, String b) { return a != null && !b.isEmpty() && MessageDigest.isEqual(a.getBytes(StandardCharsets.UTF_8), b.getBytes(StandardCharsets.UTF_8)); }
  private static String cookie(String c) { if (c != null) for (String x : c.split(";")) if (x.trim().startsWith("orbe_session=")) return x.trim().substring(13); return null; }

  /** O que falhou e quando, em ORBE/registro.txt: sem isso, uma falha longe do cabo não deixa rastro. Só caminhos, nunca conteúdo. */
  synchronized void anota(String t) {
    Log.w("orbe", t);
    try { File f = new File(registro, "registro.txt"); if (f.length() > 200000) f.renameTo(new File(registro, "registro-antigo.txt"));
      try (FileOutputStream o = new FileOutputStream(f, true)) { o.write((new java.text.SimpleDateFormat("dd/MM HH:mm:ss", Locale.ROOT).format(new Date()) + " " + t.replaceAll("[\\r\\n]+", " ") + "\r\n").getBytes(StandardCharsets.UTF_8)); }
    } catch (IOException e) { /* cartão fora */ }
  }

  // ---------- tela ----------
  private Resp daTela(String m, String u, Map<String, String> h, byte[] b) throws Exception {
    if (DIAG) Log.i("orbe", "tela pede " + m + " " + u);
    String c = u.split("\\?")[0];
    if (c.equals("/") || c.equals("/login")) return doApp("index.html");
    if (c.matches("/(orbe\\.js|orbe\\.css|icon\\.svg|fontes/[\\w.\\-]+)")) return doApp(c.substring(1));
    if (!c.startsWith("/api/")) return Resp.erro(404, "Não encontrado.");
    if (c.equals("/api/cartao") || c.startsWith("/api/cartao/mini/") || c.startsWith("/api/cartao/arquivo/") || c.startsWith("/api/cartao/entrada/")) {
      String o = h.get("origin"); if (!m.equals("GET") && !ENDERECO.equals(o)) return Resp.erro(403, "Recusado.");
      return cartao.responde(m, c, h, b);
    }
    if (c.equals("/api/celular/pdf") && m.equals("GET")) {
      Uri x = Uri.parse(u); String de = String.valueOf(x.getQueryParameter("u")); File f = null;
      if (de.startsWith("/api/cartao/arquivo/")) { Cartao.Item i = cartao.itens.get(de.substring(20)); if (i != null) f = i.f; }
      else if (de.startsWith("/api/files/")) f = banco.arquivo(Uri.decode(de.substring(11)));
      if (f == null || !f.isFile()) return Resp.erro(404, "Arquivo não encontrado.");
      String p = x.getQueryParameter("p"); return p == null ? pdf.info(f) : pdf.pagina(f, Integer.parseInt(p), Integer.parseInt(String.valueOf(x.getQueryParameter("w"))));
    }
    if (c.startsWith(SINCRONIA)) return sincronia(m, u, c.substring(SINCRONIA.length()), h, b);
    if (c.equals("/api/celular/registro")) { if (!m.equals("POST") || !ENDERECO.equals(h.get("origin")) || b.length > 2000) return Resp.erro(403, "Recusado."); anota("tela: " + new String(b, StandardCharsets.UTF_8)); return Resp.json("{}"); }
    if (c.equals("/api/celular/tocador")) { if (!m.equals("POST") || !ENDERECO.equals(h.get("origin")) || b.length > 20000) return Resp.erro(403, "Recusado."); Musica.mostra(ctx, new JSONObject(new String(b, StandardCharsets.UTF_8))); return Resp.json("{}"); }
    if (c.equals("/api/celular/compartilha")) {
      if (!m.equals("POST") || !ENDERECO.equals(h.get("origin")) || b.length > 20000) return Resp.erro(403, "Recusado.");
      JSONArray l = new JSONArray(new String(b, StandardCharsets.UTF_8)); List<Cartao.Item> v = new ArrayList<>(); for (int k = 0; k < l.length() && k < 100; k++) { Cartao.Item i = cartao.item(l.getString(k)); if (i != null && i.f.isFile()) v.add(i); }
      Principal t = tela; if (v.isEmpty() || t == null) return Resp.erro(404, "O arquivo não está mais na pasta."); t.compartilha(v); return Resp.json("{}");
    }
    if (c.equals("/api/celular/baixa")) return m.equals("POST") && ENDERECO.equals(h.get("origin")) ? recebeBaixa(Uri.parse(u), b) : Resp.erro(403, "Recusado.");
    return motor(m, u, h, b);
  }
  /** Um arquivo gerado na tela chega em partes; no fim, a pessoa escolhe onde salvar. */
  private Resp recebeBaixa(Uri x, byte[] b) throws IOException {
    String id = String.valueOf(x.getQueryParameter("id")); if (!id.matches("[0-9a-f-]{36}")) return Resp.erro(400, "Recusado.");
    File d = new File(ctx.getCacheDir(), "baixa"), f = new File(d, id); d.mkdirs(); long de = Long.parseLong(String.valueOf(x.getQueryParameter("de")));
    if (de == 0) for (File v : d.listFiles()) if (System.currentTimeMillis() - v.lastModified() > 3600000) v.delete();
    if (f.length() != de) return Resp.erro(400, "Parte fora de ordem.");
    try (FileOutputStream o = new FileOutputStream(f, true)) { o.write(b); }
    Principal t = tela; if ("1".equals(x.getQueryParameter("fim")) && t != null) t.salvaGerado(f, x.getQueryParameter("nome"), x.getQueryParameter("tipo"));
    return Resp.json("{}");
  }
  /** Arquivos vão direto do cartão para a rede e de volta; o resto é com o motor (celular/sincronia.ts). */
  private Resp sincronia(String m, String u, String acao, Map<String, String> h, byte[] b) throws Exception {
    ultimaSincronia = SystemClock.elapsedRealtime();
    try {
      if (acao.equals("arquivo")) {
        Uri x = Uri.parse(u); String c = x.getQueryParameter("c"); File f = banco.arquivo(c);
        if (m.equals("GET")) return f.isFile() ? new Resp(200, "application/octet-stream", new byte[0]).arquivo(f, null) : Resp.erro(404, "O arquivo não está na pasta do ORBE.");
        long de = Long.parseLong(String.valueOf(x.getQueryParameter("de"))); if (de > 0 && f.length() != de) return Resp.erro(400, "Parte fora de ordem.");
        banco.grava(c, b, de > 0); return Resp.json("{}");
      }
      if (acao.equals("fim")) { Principal t = tela; if (t != null) t.sincronizou(new String(b, StandardCharsets.UTF_8)); return Resp.json("{}"); }
      return motor(m, u, h, b);
    } finally { ultimaSincronia = SystemClock.elapsedRealtime(); }
  }
  private Resp doApp(String n) throws IOException {
    String t = n.endsWith(".js") ? "text/javascript" : n.endsWith(".css") ? "text/css" : n.endsWith(".html") ? "text/html" : n.endsWith(".svg") ? "image/svg+xml" : "font/woff2";
    try (InputStream i = ctx.getAssets().open("web/" + n)) { return new Resp(200, t, Cartao.tudo(i)); } catch (FileNotFoundException e) { return Resp.erro(404, "Não encontrado."); }
  }

  /** Entrega o pedido ao código do ORBE e espera a resposta. */
  Resp motor(String m, String u, Map<String, String> h, byte[] b) throws Exception {
    if (falha != null) return Resp.erro(500, falha);
    Pedido p = new Pedido(); p.m = m; p.u = ENDERECO + u; p.h = new HashMap<>(h); p.h.remove("cookie"); p.corpo = b; synchronized (this) { p.n = ++conta; }
    fila.add(p);
    try {
      // Ninguém pegou o pedido: o motor travou ou o Android o suspendeu. Abre outro e tenta de novo, sem depender de a pessoa fechar o app
      try { return p.r.get(6, TimeUnit.SECONDS); } catch (TimeoutException e) {
        boolean parado; synchronized (p) { parado = !p.aceito; }
        if (parado && pronto && SystemClock.elapsedRealtime() - religado > 60000) { religado = SystemClock.elapsedRealtime(); anota("motor parado em " + m + " " + u.split("\\?")[0] + ": religando"); new Handler(Looper.getMainLooper()).post(() -> Motor.religa(ctx, this)); }
      }
      return p.r.get(114, TimeUnit.SECONDS);
    } catch (TimeoutException e) { anota("demorou demais: " + m + " " + u.split("\\?")[0]); return Resp.erro(504, "O ORBE demorou demais. Tente de novo."); } finally { synchronized (p) { p.r.cancel(false); } fila.remove(p); abertos.remove(p.n); }
  }
  String motorTexto(String u) throws Exception { Resp r = motor("GET", u, new HashMap<>(), new byte[0]); if (r.s != 200) throw new IOException("motor " + r.s); return new String(Cartao.tudo(r.corpo), StandardCharsets.UTF_8); }

  // ---------- motor ----------
  private Resp doMotor(String m, String u, Map<String, String> h, byte[] b) throws Exception {
    Uri x = Uri.parse(u); String c = x.getPath(), a = x.getQueryParameter("c"), texto = "text/plain";
    if (c.equals("/motor.html") || c.equals("/motor.js")) return doApp(c.substring(1));
    if (!c.startsWith("/__motor/")) return Resp.erro(404, "Não encontrado.");
    if (DIAG) Log.i("orbe", "motor pede " + c + " " + b.length);
    c = c.substring(9); Resp vazio = new Resp(204, null, new byte[0]);
    if (c.equals("proximo")) {
      Pedido p = fila.poll(25, TimeUnit.SECONDS); if (p == null) return vazio;
      if (!igual(h.get("x-motor"), chaveMotor)) { fila.addFirst(p); return Resp.erro(403, "Recusado."); }
      final int vez; synchronized (p) { vez = ++p.vez; } abertos.put(p.n, p); Resp r = new Resp(200, "application/octet-stream", p.corpo);
      // A conexão pode ter caído no caminho (rede mudou, tela apagou): sem o "peguei" do motor, o pedido volta para a fila
      relogio.schedule(() -> { synchronized (p) { if (p.aceito || p.vez != vez || p.r.isDone()) return; p.vez++; } anota("pedido repetido: " + p.m + " " + Uri.parse(p.u).getPath()); fila.addFirst(p); }, 3, TimeUnit.SECONDS);
      r.h.put("X-Pedido", Uri.encode(new JSONObject().put("n", p.n).put("vez", vez).put("m", p.m).put("u", p.u).put("h", new JSONObject(p.h)).toString())); return r;
    }
    if (c.startsWith("peguei/")) {
      Pedido p = abertos.get(Integer.parseInt(c.substring(7))); boolean ok = false;
      if (p != null) synchronized (p) { if (!p.r.isDone() && p.vez == Integer.parseInt(String.valueOf(x.getQueryParameter("vez")))) ok = p.aceito = true; }
      return Resp.json(ok ? "true" : "false");
    }
    if (c.startsWith("resposta/")) {
      Pedido p = abertos.remove(Integer.parseInt(c.substring(9))); if (p == null) return vazio;
      try {
        JSONObject j = new JSONObject(Uri.decode(h.get("x-resposta"))), k = j.getJSONObject("h"); Resp r = new Resp(j.getInt("s"), null, b); r.h.clear(); String arq = null;
        for (Iterator<String> i = k.keys(); i.hasNext(); ) { String n = i.next(); if (n.equalsIgnoreCase("x-orbe-arquivo")) arq = Uri.decode(k.getString(n)); else r.h.put(n, k.getString(n)); }
        if (arq != null) { File f = banco.arquivo(arq); r = f.isFile() ? r.arquivo(f, p.h.get("range")) : Resp.erro(404, "O arquivo não está na pasta do ORBE."); }
        p.r.complete(r);
      } catch (Exception e) { p.r.complete(Resp.erro(500, "Erro interno no ORBE.")); throw e; }
      return vazio;
    }
    switch (c) {
      case "pronto": pronto = true; Log.i("orbe", "motor pronto"); return vazio;
      case "falhou": falha = "O banco do ORBE no cartão não abriu: " + new String(b, StandardCharsets.UTF_8); Log.e("orbe", falha); for (Pedido p; (p = fila.poll()) != null; ) p.r.complete(Resp.erro(500, falha)); return vazio;
      case "sql": return Resp.json(banco.sql(new JSONArray(new String(b, StandardCharsets.UTF_8))));
      case "arquivo/le": { File f = banco.arquivo(a); if (f.isFile()) return new Resp(200, "application/octet-stream", new byte[0]).arquivo(f, null); vazio.h.put("X-Ausente", "1"); return vazio; }
      case "arquivo/grava": banco.grava(a, b, false); return vazio;
      case "arquivo/acrescenta": banco.grava(a, b, true); return vazio;
      case "arquivo/copia": banco.copia(a, x.getQueryParameter("para")); return vazio;
      case "arquivo/apaga": banco.apaga(a); return vazio;
      case "disco": return Resp.json(new JSONObject().put("r", cartao.disco(new JSONObject(new String(b, StandardCharsets.UTF_8)))).toString());
      case "modelo": if (a == null || !a.matches("[a-z]+\\.html")) throw new IOException("modelo"); return doApp("modelos/" + a);
      default: return new Resp(404, texto, new byte[0]);
    }
  }
}

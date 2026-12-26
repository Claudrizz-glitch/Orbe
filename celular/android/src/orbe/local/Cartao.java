package orbe.local;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.ExifInterface;
import android.media.MediaMetadataRetriever;
import android.media.ThumbnailUtils;
import android.net.Uri;
import android.os.Environment;
import android.util.Size;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.MessageDigest;
import java.text.Normalizer;
import java.util.*;
import java.util.concurrent.*;
import java.util.regex.*;
import org.json.*;

/**
 * A pasta "backup-pessoal" deste celular, para o Gerenciador. Só muda essa pasta quando a pessoa manda, pelo Gerenciador.
 * Mesmos ids e formato de src/lib/server/cartao.ts, então favoritos e músicas ouvidas valem em todas as cópias.
 * Miniaturas e etiquetas já lidas ficam em ORBE/miniaturas, no próprio cartão.
 */
final class Cartao {
  static final class Item { File f; String id, nome, pasta, tipo; long tam, mt; JSONObject lido; }
  static final Set<String> IGNORA = new HashSet<>(Arrays.asList("$recycle.bin", "system volume information", "lost.dir", "thumbs.db", "desktop.ini"));
  static final Map<String, String> TIPOS = new HashMap<>();
  static {
    for (String s : ("jpg foto image/jpeg,jpeg foto image/jpeg,png foto image/png,webp foto image/webp,gif foto image/gif,avif foto image/avif,heic foto image/heic,heif foto image/heif,bmp foto image/bmp,"
      + "mp4 video video/mp4,mov video video/quicktime,webm video video/webm,mkv video video/x-matroska,3gp video video/3gpp,avi video video/x-msvideo,"
      + "mp3 audio audio/mpeg,m4a audio audio/mp4,aac audio audio/aac,opus audio audio/ogg,ogg audio audio/ogg,wav audio audio/wav,flac audio audio/flac,"
      + "pdf doc application/pdf,txt doc text/plain,md doc text/plain,csv doc text/plain,json doc text/plain,apk doc application/vnd.android.package-archive").split(",")) {
      int i = s.indexOf(' '); TIPOS.put(s.substring(0, i), s.substring(i + 1));
    }
  }

  final Context ctx; final Servidor servidor;
  volatile Map<String, Item> itens = new HashMap<>();
  private final Object trava = new Object();
  private final Semaphore vagas = new Semaphore(3);
  private JSONObject lidos; private JSONArray canais;
  private File raiz, guarda;

  Cartao(Context c, Servidor s) { ctx = c; servidor = s; }

  static boolean permitido() { return Environment.isExternalStorageManager(); }

  /** Acha o cartão a cada leitura: ele pode ter saído ou voltado. */
  private boolean acha() {
    raiz = null;
    if (!permitido()) return false;
    Pasta p = Pasta.acha(ctx); if (p == null || !p.pessoal().isDirectory()) return false;
    raiz = p.pessoal(); guarda = p.miniaturas; return true;
  }

  /** Um arquivo editado na tela espera aqui até "salva" (sincronia/pasta.mjs) pôr no lugar. O que ficou para trás sai depois de um dia. */
  private Resp entrada(String id, byte[] b) throws Exception {
    if (!id.matches("[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}")) return Resp.erro(400, "Pedido inválido.");
    synchronized (trava) {
      if (!acha()) return Resp.erro(404, "A pasta não está no cartão.");
      File d = new File(raiz, ".orbe/entrada"), f = new File(d, id); d.mkdirs(); File[] fs = d.listFiles(); if (fs != null) for (File x : fs) if (x.isFile() && System.currentTimeMillis() - x.lastModified() > 86400000L) x.delete();
      if (f.exists()) return Resp.erro(400, "Pedido inválido.");
      try (FileOutputStream o = new FileOutputStream(f)) { o.write(b); o.getFD().sync(); }
      return Resp.json("{\"ok\":true}");
    }
  }
  /** Um arquivo pelo id; se acabou de nascer, lê a pasta de novo. */
  Item item(String id) throws Exception { Item i = itens.get(id); if ((i == null || !i.f.exists()) && id.matches("[0-9a-f]{16}")) { lista(); i = itens.get(id); if (i == null) { varre(); i = itens.get(id); } } return i; }

  Resp responde(String metodo, String c, Map<String, String> cab, byte[] corpo) throws Exception {
    if (c.equals("/api/cartao")) return lista();
    if (c.startsWith("/api/cartao/entrada/")) return metodo.equals("PUT") ? entrada(c.substring(20), corpo) : Resp.erro(405, "Recusado.");
    Matcher m = Pattern.compile("/api/cartao/(mini|arquivo)/([0-9a-f]{16})").matcher(c);
    if (!m.matches()) return Resp.erro(404, "Arquivo não encontrado.");
    if (metodo.equals("PUT")) return Resp.json("{\"ok\":true}");
    Item i = item(m.group(2));
    if (i == null) return Resp.erro(404, "Arquivo não encontrado.");
    return m.group(1).equals("mini") ? mini(i) : arquivo(i, cab);
  }

  // ---------- mudanças: só toca nos arquivos; as regras ficam em sincronia/pasta.mjs ----------
  private File em(String p) throws IOException {
    for (String s : p.split("/", -1)) if (!p.isEmpty() && (s.isEmpty() || s.equals(".") || s.equals(".."))) throw new IOException("caminho");
    return p.isEmpty() ? raiz : new File(raiz, p);
  }
  private static JSONObject ficha(File f) throws JSONException { return f.exists() ? new JSONObject().put("pasta", f.isDirectory()).put("t", f.isDirectory() ? 0 : f.length()).put("mt", f.lastModified()) : null; }
  private void desce(File d, String rel, JSONArray l) throws JSONException { File[] fs = d.listFiles(); if (fs != null) for (File f : fs) { String r = rel.isEmpty() ? f.getName() : rel + "/" + f.getName(); l.put(ficha(f).put("p", r)); if (f.isDirectory()) desce(f, r, l); } }
  private static boolean some(File f) { File[] fs = f.listFiles(); if (fs != null) for (File x : fs) some(x); return f.delete(); }
  private String faz(JSONObject x) throws Exception {
    switch (x.getString("o")) {
      case "cria": { File f = em(x.getString("p")); return f.isDirectory() || f.mkdirs() ? "" : "não consegui criar a pasta."; }
      case "vazia": return em(x.getString("p")).delete() ? "" : "a pasta não está vazia.";
      case "apaga": { String p = x.getString("p"); if (!p.matches("\\.lixeira/[0-9a-z]+-[0-9a-f]+")) throw new IOException("só a lixeira"); return some(em(p)) ? "" : "não consegui apagar."; }
      case "move": {
        String a = x.getString("de"), b = x.getString("para"); File de = em(a), para = em(b); boolean mesma = a.equalsIgnoreCase(b);
        if (!de.exists()) return "não está mais na pasta."; if (!mesma && para.exists()) return "já existe algo com esse nome no destino.";
        para.getParentFile().mkdirs();
        if (mesma) { File m = new File(para.getPath() + ".orbe-parcial"); return de.renameTo(m) && m.renameTo(para) ? "" : "não consegui mudar o nome."; }
        return de.renameTo(para) ? "" : "não consegui mover.";
      }
      default: throw new IOException("pedido");
    }
  }
  Object disco(JSONObject x) throws Exception {
    synchronized (trava) {
      if (!acha()) throw new IOException("A pasta não está no cartão.");
      String p = x.optString("p");
      switch (x.getString("f")) {
        case "info": { JSONArray l = x.getJSONArray("ps"), r = new JSONArray(); for (int i = 0; i < l.length(); i++) { JSONObject o = ficha(em(l.getString(i))); r.put(o == null ? JSONObject.NULL : o); } return r; }
        case "lista": { JSONArray r = new JSONArray(); desce(em(p), p, r); return r; }
        case "lote": { JSONArray l = x.getJSONArray("ops"), r = new JSONArray(); for (int i = 0; i < l.length(); i++) r.put(faz(l.getJSONObject(i))); return r; }
        case "data": return em(p).setLastModified(x.getLong("mt"));
        case "le": { File f = em(p); return f.isFile() ? le(f) : JSONObject.NULL; }
        case "acrescenta": case "escreve": {
          File f = em(p); f.getParentFile().mkdirs(); try (FileOutputStream o = new FileOutputStream(f, x.getString("f").equals("acrescenta"))) { o.write(x.getString("s").getBytes(StandardCharsets.UTF_8)); o.getFD().sync(); } return true;
        }
        default: throw new IOException("pedido");
      }
    }
  }

  // ---------- lista ----------
  private boolean abriu;
  /** Ao abrir o app, mostra a última lista na hora e confere a pasta por trás; as próximas leituras já vêm conferidas. */
  private Resp lista() throws Exception {
    synchronized (trava) {
      if (!abriu && acha()) {
        abriu = true;
        try {
          String s = le(new File(guarda, "lista.json")); JSONArray l = new JSONObject(s).getJSONArray("itens"); Map<String, Item> m = new HashMap<>();
          for (int k = 0; k < l.length(); k++) {
            JSONObject o = l.getJSONObject(k); Item i = new Item(); i.id = o.getString("id"); i.nome = o.getString("n"); i.pasta = o.getString("p"); i.tipo = o.getString("tp"); i.tam = o.getLong("t"); i.mt = o.getLong("mt");
            i.f = new File(raiz, i.pasta.isEmpty() ? i.nome : i.pasta + "/" + i.nome); i.lido = o; m.put(i.id, i);
          }
          itens = m;
          new Thread(() -> { try { varre(); } catch (Exception e) { android.util.Log.w("orbe", "cartao", e); } }).start();
          return Resp.json(s);
        } catch (Exception e) { /* primeira vez: lê agora */ }
      }
    }
    return varre();
  }
  private Resp varre() throws Exception {
    synchronized (trava) {
      if (!acha()) { itens = new HashMap<>(); return Resp.json("{\"configurado\":false,\"itens\":[],\"canais\":[]}"); }
      File arqLidos = new File(guarda, "lidos-1.json"), arqCanais = new File(guarda, "canais.json");
      if (lidos == null) try { lidos = new JSONObject(le(arqLidos)); } catch (Exception e) { lidos = new JSONObject(); }
      try { canais = new JSONArray(servidor.motorTexto("/api/celular/canais")); escreve(arqCanais, canais.toString()); }
      catch (Exception e) { if (canais == null) try { canais = new JSONArray(le(arqCanais)); } catch (Exception x) { canais = new JSONArray(); } }

      List<Item> l = new ArrayList<>(); JSONArray pastas = new JSONArray(); anda(raiz, "", l, pastas);
      Map<String, Item> novo = new HashMap<>(); JSONObject usados = new JSONObject(); boolean mudou = false;
      File minis = new File(guarda, "mini"); Set<String> prontas = new HashSet<>();
      File[] ds = minis.listFiles(); if (ds != null) for (File d : ds) { String[] n = d.list(); if (n != null) prontas.addAll(Arrays.asList(n)); }
      JSONArray saida = new JSONArray();
      for (Item i : l) {
        String k = i.id + "-" + i.tam + "-" + i.mt; JSONObject x = lidos.optJSONObject(k);
        if (x == null) { x = leitura(i); mudou = true; }
        usados.put(k, x); i.lido = x; novo.put(i.id, i);
        JSONObject o = new JSONObject(x.toString()).put("id", i.id).put("n", i.nome).put("p", i.pasta).put("tp", i.tipo).put("t", i.tam).put("mt", i.mt);
        if ((i.tipo.equals("foto") || i.tipo.equals("video")) && !prontas.contains(arqMini(i).getName())) o.put("sm", 1);
        saida.put(o);
      }
      if (mudou || usados.length() != lidos.length()) escreve(arqLidos, usados.toString());
      lidos = usados; itens = novo;
      String s = new JSONObject().put("configurado", true).put("pastas", pastas).put("itens", saida).put("canais", canais).toString();
      escreve(new File(guarda, "lista.json"), s);
      return Resp.json(s);
    }
  }

  private void anda(File d, String rel, List<Item> l, JSONArray pastas) throws Exception {
    File[] fs = d.listFiles();
    if (fs == null) { if (rel.isEmpty()) throw new IOException("pasta"); return; }
    for (File f : fs) {
      String n = f.getName(), r = rel.isEmpty() ? n : rel + "/" + n;
      if (n.startsWith(".") || IGNORA.contains(n.toLowerCase(Locale.ROOT))) continue;
      if (f.isDirectory()) { pastas.put(r); anda(f, r, l, pastas); continue; }
      if (!f.isFile()) continue;
      Item i = new Item(); i.f = f; i.nome = n; i.pasta = rel; i.tam = f.length(); i.mt = f.lastModified();
      byte[] h = MessageDigest.getInstance("SHA-1").digest(Normalizer.normalize(r, Normalizer.Form.NFC).toLowerCase(Locale.ROOT).getBytes(StandardCharsets.UTF_8));
      StringBuilder s = new StringBuilder(); for (int j = 0; j < 8; j++) s.append(String.format("%02x", h[j]));
      i.id = s.toString(); String t = TIPOS.get(ext(n)); i.tipo = t == null ? "doc" : t.substring(0, t.indexOf(' '));
      l.add(i);
    }
  }

  /** Datas, títulos e duração. */
  private JSONObject leitura(Item i) throws JSONException {
    JSONObject x = new JSONObject();
    Long d = dataDoNome(i.nome);
    if (d == null && i.tipo.equals("foto")) d = dataExif(i.f);
    x.put("d", d == null ? i.mt : d); if (d == null) x.put("q", 1);
    if (i.tipo.equals("audio")) {
      String t = null, a = null; long dur = 0; boolean capa = false; MediaMetadataRetriever m = new MediaMetadataRetriever();
      try {
        m.setDataSource(i.f.getPath()); t = m.extractMetadata(MediaMetadataRetriever.METADATA_KEY_TITLE); a = m.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ARTIST);
        String s = m.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION); if (s != null) dur = Math.round(Long.parseLong(s) / 1000.0);
        capa = m.getEmbeddedPicture() != null;
      } catch (Exception e) { /* sem etiquetas */ } finally { try { m.release(); } catch (Exception e) { /* já solto */ } }
      String[] n = nomeia(i.nome, t, a); x.put("ti", n[0]).put("a", n[1]).put("dur", dur).put("capa", capa ? 1 : 0);
    }
    return x;
  }

  static final Pattern DATA = Pattern.compile("(?<!\\d)(20[0-4]\\d)[-_. ]?(0[1-9]|1[0-2])[-_. ]?(0[1-9]|[12]\\d|3[01])(?:[-_. ]?([01]\\d|2[0-3])[-_.h ]?([0-5]\\d)[-_.m ]?([0-5]\\d))?(?!\\d{5})"), EPOCA = Pattern.compile("(?<!\\d)(1[2-9]\\d{11})(?!\\d)");
  static Long dataDoNome(String n) {
    long lim = System.currentTimeMillis() + 2 * 86400000L; Matcher m = DATA.matcher(n);
    if (m.find()) {
      int[] v = new int[6]; for (int i = 0; i < 6; i++) v[i] = m.group(i + 1) == null ? (i == 3 ? 12 : 0) : Integer.parseInt(m.group(i + 1));
      long d = new GregorianCalendar(v[0], v[1] - 1, v[2], v[3], v[4], v[5]).getTimeInMillis(); if (d < lim) return d;
    }
    m = EPOCA.matcher(n); if (m.find() && Long.parseLong(m.group(1)) < lim) return Long.parseLong(m.group(1));
    return null;
  }
  static Long dataExif(File f) {
    try {
      ExifInterface e = new ExifInterface(f.getPath()); String s = e.getAttribute(ExifInterface.TAG_DATETIME_ORIGINAL); if (s == null) s = e.getAttribute(ExifInterface.TAG_DATETIME);
      Matcher m = Pattern.compile("((?:19|20)\\d\\d):([01]\\d):([0-3]\\d) ([0-2]\\d):([0-5]\\d):([0-5]\\d)").matcher(s == null ? "" : s); if (!m.find()) return null;
      int[] v = new int[6]; for (int i = 0; i < 6; i++) v[i] = Integer.parseInt(m.group(i + 1));
      return new GregorianCalendar(v[0], v[1] - 1, v[2], v[3], v[4], v[5]).getTimeInMillis();
    } catch (Exception e) { return null; }
  }

  // Igual a nomeia() de src/lib/server/audioInfo.ts
  static final Pattern RUIDO = Pattern.compile("official|oficial|v[ií]deo|audio|áudio|lyric|letra|legendad|tradu[cç]|remaster|visuali[sz]er|vinyl|clipe|\\b(hd|hq|4k|mv|m/v|1080p|720p)\\b|^(mp3|m4a|opus)?_?\\d+k$", Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);
  static String base(String s) { return Normalizer.normalize(s, Normalizer.Form.NFKD).replaceAll("[\\u0300-\\u036f]", "").toLowerCase(Locale.ROOT).replaceAll("[^\\p{L}\\p{N}]+", ""); }
  static boolean bate(String x, String c) { String b = base(x); return c.length() > 2 && b.length() > 2 && (b.contains(c) || c.contains(b)); }
  static String[] nomeia(String arq, String titulo, String artista) {
    String s = Normalizer.normalize(titulo == null || titulo.trim().isEmpty() ? arq.replaceAll("\\.[^.]+$", "") : titulo, Normalizer.Form.NFC);
    Matcher m = Pattern.compile("[(\\[][^()\\[\\]]*[)\\]]").matcher(s); StringBuffer b = new StringBuffer();
    while (m.find()) { String g = m.group(); m.appendReplacement(b, Matcher.quoteReplacement(RUIDO.matcher(g.substring(1, g.length() - 1).trim()).find() ? " " : g)); }
    s = m.appendTail(b).toString().replaceAll("(?i)[\\s|-]+official\\s+(?:music\\s+|lyrics?\\s+|hd\\s+)*(?:video|audio|mv|visuali[sz]er)\\s*$", "").replaceAll("^\\s*[\"'“](.+)[\"'”]\\s*$", "$1");
    s = s.replaceAll("^\\s*\\d{1,3}\\.\\s+", "").replaceAll("[_\\s]+", " ").trim(); if (s.isEmpty()) s = arq;
    String canal = (artista == null ? "" : artista).replaceAll("(?i)\\s*-\\s*topic$", "").replaceAll("(?i)\\s*(vevo|official|oficial)$", "").trim(), c = base(canal);
    List<String> p = new ArrayList<>(); for (String x : s.split("\\s+(?:-{1,2}|–|—)\\s+")) if (!x.trim().isEmpty()) p.add(x.trim());
    String e = p.isEmpty() ? s : p.get(0), d = p.size() < 2 ? "" : String.join(" - ", p.subList(1, p.size()));
    if (d.isEmpty()) return new String[]{e, !canal.isEmpty() && !c.equals(base(e)) ? canal : ""};
    if (c.length() > 2 && !bate(d, c) && !bate(e, c) && base(arq).contains(c)) return new String[]{s, canal};
    return bate(d, c) && !bate(e, c) ? new String[]{e, d} : new String[]{d, e};
  }

  // ---------- miniaturas ----------
  private File arqMini(Item i) { return new File(guarda, "mini/" + i.id.substring(0, 2) + "/" + i.id + "-" + Long.toString(i.tam, 36) + "-" + Long.toString(i.mt, 36) + ".webp"); }
  private Resp mini(Item i) throws Exception {
    File a = arqMini(i); byte[] b = null;
    if (a.isFile()) b = Files.readAllBytes(a.toPath());
    else if (!i.tipo.equals("doc")) {
      vagas.acquire();
      try {
        Size s = new Size(480, 480); Bitmap m = null;
        if (i.tipo.equals("foto")) m = ThumbnailUtils.createImageThumbnail(i.f, s, null);
        else if (i.tipo.equals("video")) m = ThumbnailUtils.createVideoThumbnail(i.f, s, null);
        else { MediaMetadataRetriever r = new MediaMetadataRetriever(); try { r.setDataSource(i.f.getPath()); byte[] c = r.getEmbeddedPicture(); if (c != null) m = capa(c); } finally { r.release(); } }
        if (m != null) {
          Bitmap q = ThumbnailUtils.extractThumbnail(m, 360, 360); ByteArrayOutputStream o = new ByteArrayOutputStream();
          q.compress(Bitmap.CompressFormat.WEBP_LOSSY, 74, o); b = o.toByteArray(); if (q != m) q.recycle(); m.recycle();
          a.getParentFile().mkdirs(); escreve(a, b);
        }
      } catch (Exception | OutOfMemoryError e) { b = null; } finally { vagas.release(); }
    }
    if (b == null) return new Resp(204, "text/plain", new byte[0]);
    Resp r = new Resp(200, "image/webp", b); r.h.put("Cache-Control", "private, max-age=86400"); return r;
  }
  static Bitmap capa(byte[] c) {
    BitmapFactory.Options o = new BitmapFactory.Options(); o.inJustDecodeBounds = true; BitmapFactory.decodeByteArray(c, 0, c.length, o);
    o.inSampleSize = 1; while (Math.min(o.outWidth, o.outHeight) / (o.inSampleSize * 2) >= 360) o.inSampleSize *= 2;
    o.inJustDecodeBounds = false; return BitmapFactory.decodeByteArray(c, 0, c.length, o);
  }

  // ---------- arquivo ----------
  private Resp arquivo(Item i, Map<String, String> cab) throws IOException {
    if (!i.f.isFile()) return Resp.erro(404, "Arquivo não encontrado.");
    Resp r = new Resp(200, mime(i.nome), new byte[0]);
    r.h.put("Cache-Control", "private, no-cache"); r.h.put("X-Content-Type-Options", "nosniff");
    if (!ext(i.nome).equals("pdf")) r.h.put("Content-Security-Policy", "sandbox allow-scripts allow-forms allow-popups allow-modals allow-downloads; frame-ancestors 'self'");
    return r.arquivo(i.f, cab.get("range"));
  }

  // ---------- apoio ----------
  static String ext(String n) { return n.substring(n.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT); }
  static String mime(String n) { String t = TIPOS.get(ext(n)); return t == null ? "application/octet-stream" : t.substring(t.indexOf(' ') + 1); }
  static byte[] tudo(InputStream i) throws IOException { ByteArrayOutputStream o = new ByteArrayOutputStream(); byte[] b = new byte[65536]; for (int k; (k = i.read(b)) > 0; ) o.write(b, 0, k); i.close(); return o.toByteArray(); }
  static String le(File f) throws IOException { return new String(Files.readAllBytes(f.toPath()), StandardCharsets.UTF_8); }
  static void escreve(File f, String s) throws IOException { escreve(f, s.getBytes(StandardCharsets.UTF_8)); }
  static void escreve(File f, byte[] b) throws IOException {
    File t = new File(f.getPath() + "." + Thread.currentThread().getId() + ".tmp"); Files.write(t.toPath(), b); Files.move(t.toPath(), f.toPath(), StandardCopyOption.REPLACE_EXISTING);
  }
}

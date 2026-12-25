package orbe.local;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.regex.*;
import org.json.JSONObject;

/** Uma resposta do servidor do app. */
final class Resp {
  int s; final Map<String, String> h = new LinkedHashMap<>(); InputStream corpo; long tam;
  Resp(int s, String tipo, byte[] b) { this.s = s; if (tipo != null) h.put("Content-Type", tipo.startsWith("text/") && !tipo.contains("charset") ? tipo + "; charset=utf-8" : tipo); h.put("Cache-Control", "no-store"); corpo = new ByteArrayInputStream(b); tam = b.length; }
  static Resp json(String j) { return new Resp(200, "application/json", j.getBytes(StandardCharsets.UTF_8)); }
  static Resp erro(int s, String m) { Resp r = json("{\"error\":" + JSONObject.quote(m) + "}"); r.s = s; return r; }

  /** Usa um arquivo do cartão como corpo, inteiro ou só o trecho pedido. */
  Resp arquivo(File f, String faixa) throws IOException {
    long n = f.length(), ini = 0, fim = n - 1; Matcher m = Pattern.compile("bytes=(\\d*)-(\\d*)").matcher(faixa == null ? "" : faixa);
    boolean parte = m.matches() && !(m.group(1).isEmpty() && m.group(2).isEmpty());
    if (parte) {
      if (m.group(1).isEmpty()) ini = Math.max(0, n - Long.parseLong(m.group(2)));
      else { ini = Long.parseLong(m.group(1)); if (!m.group(2).isEmpty()) fim = Math.min(fim, Long.parseLong(m.group(2))); }
      if (ini > fim) { s = 416; h.put("Content-Range", "bytes */" + n); corpo = new ByteArrayInputStream(new byte[0]); tam = 0; return this; }
      s = 206; h.put("Content-Range", "bytes " + ini + "-" + fim + "/" + n);
    }
    h.put("Accept-Ranges", "bytes"); FileInputStream i = new FileInputStream(f); i.getChannel().position(ini); corpo = i; tam = fim - ini + 1; return this;
  }
}

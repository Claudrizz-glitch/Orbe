package orbe.local;

import android.graphics.*;
import android.graphics.pdf.PdfRenderer;
import android.os.ParcelFileDescriptor;
import java.io.*;
import org.json.*;

/** Desenha PDFs com o próprio Android: a tela do ORBE não sabe abrir PDF, e assim não precisa de internet nem de outro aplicativo. Uma página por vez. */
final class Pdf {
  private File atual; private long visto; private PdfRenderer r; private ParcelFileDescriptor d;

  private void abre(File f) throws IOException {
    if (r != null && f.equals(atual) && f.lastModified() == visto) return;
    fecha(); d = ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY);
    try { r = new PdfRenderer(d); } catch (IOException | RuntimeException e) { d.close(); d = null; throw e; }
    atual = f; visto = f.lastModified();
  }
  private void fecha() throws IOException { if (r != null) r.close(); r = null; atual = null; if (d != null) try { d.close(); } catch (IOException e) { /* o leitor já fechou */ } d = null; }

  /** Quantas páginas e a proporção de cada uma. */
  synchronized Resp info(File f) throws IOException, JSONException {
    try { abre(f); } catch (SecurityException e) { return Resp.erro(422, "Este PDF tem senha."); } catch (IOException e) { return Resp.erro(422, "Não consegui ler este PDF."); }
    JSONArray l = new JSONArray();
    for (int i = 0; i < r.getPageCount(); i++) try (PdfRenderer.Page p = r.openPage(i)) { l.put(Math.round(1000.0 * p.getHeight() / Math.max(1, p.getWidth())) / 1000.0); }
    return Resp.json(new JSONObject().put("paginas", l).toString());
  }
  synchronized Resp pagina(File f, int n, int largura) throws IOException {
    abre(f); if (n < 0 || n >= r.getPageCount()) return Resp.erro(404, "Página não encontrada.");
    try (PdfRenderer.Page p = r.openPage(n)) {
      int w = Math.max(200, Math.min(2000, largura)), h = Math.max(1, Math.min(6000, Math.round((float) w * p.getHeight() / Math.max(1, p.getWidth()))));
      Bitmap b = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
      try { b.eraseColor(Color.WHITE); p.render(b, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY); ByteArrayOutputStream o = new ByteArrayOutputStream(); b.compress(Bitmap.CompressFormat.JPEG, 88, o); return new Resp(200, "image/jpeg", o.toByteArray()); }
      finally { b.recycle(); }
    }
  }
}

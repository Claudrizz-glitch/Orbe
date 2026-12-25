package orbe.local;

import android.content.*;
import android.database.*;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.FileNotFoundException;

/** Empresta UM arquivo do cartão, só para leitura, ao app que o usuário escolher para abri-lo (PDF, ZIP…). */
public class Abrir extends ContentProvider {
  static Cartao cartao;
  static Uri de(String id) { return Uri.parse("content://orbe.app.local.abrir/" + id); }
  private Cartao.Item item(Uri u) { return cartao == null ? null : cartao.itens.get(String.valueOf(u.getLastPathSegment())); }
  @Override public boolean onCreate() { return true; }
  @Override public String getType(Uri u) { Cartao.Item i = item(u); return i == null ? null : Cartao.mime(i.nome); }
  @Override public ParcelFileDescriptor openFile(Uri u, String m) throws FileNotFoundException {
    Cartao.Item i = item(u); if (i == null || !"r".equals(m)) throw new FileNotFoundException();
    return ParcelFileDescriptor.open(i.f, ParcelFileDescriptor.MODE_READ_ONLY);
  }
  @Override public Cursor query(Uri u, String[] p, String s, String[] a, String o) {
    MatrixCursor c = new MatrixCursor(new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE}); Cartao.Item i = item(u); if (i != null) c.addRow(new Object[]{i.nome, i.tam}); return c;
  }
  @Override public Uri insert(Uri u, ContentValues v) { return null; }
  @Override public int delete(Uri u, String s, String[] a) { return 0; }
  @Override public int update(Uri u, ContentValues v, String s, String[] a) { return 0; }
}

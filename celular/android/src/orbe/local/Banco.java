package orbe.local;

import android.database.*;
import android.database.sqlite.*;
import java.io.*;
import java.nio.file.*;
import org.json.*;

/** O banco e os arquivos do ORBE, numa pasta do cartão SD. */
final class Banco {
  final File pasta, arquivos; private final SQLiteDatabase db;

  Banco(File pasta) throws IOException {
    this.pasta = pasta; arquivos = new File(pasta, "arquivos"); arquivos.mkdirs();
    if (!arquivos.isDirectory()) throw new IOException("Não consegui criar a pasta do ORBE no cartão.");
    // O cartão pode sair a qualquer momento: cada gravação só termina quando está mesmo no cartão. Banco com defeito nunca é apagado.
    db = SQLiteDatabase.openDatabase(new File(pasta, "orbe.db"), new SQLiteDatabase.OpenParams.Builder().addOpenFlags(SQLiteDatabase.CREATE_IF_NECESSARY)
      .setJournalMode("TRUNCATE").setSynchronousMode("FULL").setErrorHandler(d -> { throw new SQLiteDatabaseCorruptException("O banco do ORBE no cartão está com defeito."); }).build());
    db.setForeignKeyConstraintsEnabled(true);
  }

  /** Pasta copiada de outro aparelho: ganha identidade própria na sincronização. Quem ainda não tinha "casa" anotada só passa a ter. */
  synchronized void identidade(String casa) {
    String quer = "{\"v\":\"" + casa + "\"}", tem = null;
    try (Cursor c = db.rawQuery("select 1 from sqlite_master where name = 'settings'", null)) { if (!c.moveToFirst()) return; }
    try (Cursor c = db.rawQuery("select value from settings where key = 'sincronia.casa'", null)) { if (c.moveToFirst()) tem = c.getString(0); }
    if (quer.equals(tem)) return;
    String ja = java.time.Instant.now().truncatedTo(java.time.temporal.ChronoUnit.MILLIS).toString(), poe = "insert or replace into settings (key, value, updated_at) values (?, ?, ?)"; db.beginTransaction();
    try {
      if (tem != null) { db.execSQL("delete from settings where key like 'sincronia.com.%'"); db.execSQL(poe, new Object[]{"sincronia.id", "{\"id\":\"" + java.util.UUID.randomUUID() + "\"}", ja}); }
      db.execSQL(poe, new Object[]{"sincronia.casa", quer, ja}); db.setTransactionSuccessful();
    } finally { db.endTransaction(); }
  }

  /** Mesmo contrato de Ponte.sql: tudo ou nada. */
  synchronized String sql(JSONArray passos) throws JSONException {
    StringBuilder o = new StringBuilder("["); db.beginTransaction();
    try {
      for (int i = 0; i < passos.length(); i++) {
        JSONObject x = passos.getJSONObject(i); String s = x.getString("s"); JSONArray p = x.optJSONArray("p"); int n = p == null ? 0 : p.length();
        if (i > 0) o.append(',');
        if (s.regionMatches(true, 0, "select", 0, 6)) {
          String[] a = new String[n]; for (int k = 0; k < n; k++) { if (p.isNull(k)) throw new JSONException("parâmetro vazio"); a[k] = p.getString(k); }
          le(s, a, o);
        } else {
          Object[] a = new Object[n]; for (int k = 0; k < n; k++) a[k] = p.isNull(k) ? null : p.get(k);
          db.execSQL(s, a); o.append("[]");
        }
      }
      db.setTransactionSuccessful();
    } finally { db.endTransaction(); }
    return o.append(']').toString();
  }
  private void le(String s, String[] a, StringBuilder o) {
    try (Cursor c = db.rawQuery(s, a)) {
      ((AbstractWindowedCursor) c).setWindow(new CursorWindow("orbe", 64L << 20)); // há páginas com dados grandes
      o.append('['); boolean pri = true;
      while (c.moveToNext()) {
        o.append(pri ? "[" : ",["); pri = false;
        for (int k = 0; k < c.getColumnCount(); k++) {
          if (k > 0) o.append(',');
          switch (c.getType(k)) {
            case Cursor.FIELD_TYPE_NULL: o.append("null"); break;
            case Cursor.FIELD_TYPE_INTEGER: o.append(c.getLong(k)); break;
            case Cursor.FIELD_TYPE_FLOAT: o.append(c.getDouble(k)); break;
            default: o.append(JSONObject.quote(c.getString(k)));
          }
        }
        o.append(']');
      }
      o.append(']');
    }
  }

  File arquivo(String c) throws IOException {
    if (c == null || !c.matches("[A-Za-z0-9._\\-/ ]+") || c.contains("..") || c.startsWith("/")) throw new IOException("Caminho inválido.");
    return new File(arquivos, c);
  }
  void grava(String c, byte[] b, boolean mais) throws IOException {
    File f = arquivo(c); f.getParentFile().mkdirs(); File t = mais ? f : new File(f.getPath() + ".parcial");
    try (FileOutputStream o = new FileOutputStream(t, mais)) { o.write(b); o.getFD().sync(); }
    if (!mais) Files.move(t.toPath(), f.toPath(), StandardCopyOption.REPLACE_EXISTING);
  }
  void copia(String a, String b) throws IOException { grava(b, Files.readAllBytes(arquivo(a).toPath()), false); }
  void apaga(String c) throws IOException { Files.deleteIfExists(arquivo(c).toPath()); }
}

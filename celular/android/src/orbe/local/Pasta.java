package orbe.local;

import android.content.Context;
import android.os.Environment;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;

/**
 * Onde o ORBE mora: a pasta "ORBE" na raiz do cartão SD. Tudo o que é da pessoa fica nela; desinstalar o aplicativo não apaga nada.
 *   ORBE.apk     instalador, para abrir esta pasta em outro celular
 *   dados/       orbe.db e arquivos/ (anexos, páginas)
 *   miniaturas/  prévias da pasta "backup-pessoal"; o ORBE refaz se faltar
 *   backup-pessoal/   fotos, músicas e documentos (só muda quando a pessoa manda)
 */
final class Pasta {
  final File app, orbe, dados, miniaturas;

  private Pasta(File app) {
    this.app = app; orbe = new File(raiz(app), "ORBE"); dados = new File(orbe, "dados"); miniaturas = new File(orbe, "miniaturas");
  }
  private static File raiz(File app) { return new File(app.getPath().split("/Android/")[0]); }

  /** O cartão pode sair e voltar: procura a cada vez. Nulo quando ele não está no aparelho. */
  static Pasta acha(Context c) {
    for (File f : c.getExternalFilesDirs(null)) if (f != null && Environment.isExternalStorageRemovable(f) && Environment.MEDIA_MOUNTED.equals(Environment.getExternalStorageState(f))) return new Pasta(f);
    return null;
  }

  /** Número de série do cartão + caminho nele, como em computador/abre.mjs: uma cópia desta pasta em outro cartão é outro aparelho. */
  String casa() { String n = raiz(app).getName().replace("-", "").toLowerCase(java.util.Locale.ROOT).replaceFirst("^0+(?=.)", ""); return n + ":orbe"; }

  /** Prepara para uso. Na dúvida, para: nunca começa um ORBE vazio ao lado de dados que já existem. */
  void prepara() throws IOException {
    if (!Environment.isExternalStorageManager()) throw new SemPermissao();
    if (!new File(dados, "orbe.db").exists()) {
      if (new File(app, "orbe/orbe.db").exists()) throw new IOException("Os seus dados ainda estão na pasta antiga do aplicativo. Nada foi apagado: falta copiar para a pasta ORBE do cartão.");
      String[] a = new File(dados, "arquivos").list(); if (a != null && a.length > 0) throw new IOException("A pasta ORBE do cartão tem arquivos, mas falta o banco (dados/orbe.db). Nada foi alterado.");
    }
    dados.mkdirs(); miniaturas.mkdirs();
    if (!dados.isDirectory()) throw new IOException("Não consegui criar a pasta ORBE no cartão.");
    // Anexos e prévias não aparecem na galeria do celular
    for (File d : new File[]{dados, miniaturas}) new File(d, ".nomedia").createNewFile();
  }

  /** A pasta se chamava "cartão sd" e ficava na raiz do cartão: vale enquanto a nova não existir. */
  File pessoal() { File f = new File(orbe, "backup-pessoal"), a = new File(raiz(app), "cartão sd"); return f.isDirectory() || !a.isDirectory() ? f : a; }

  /** Deixa na pasta o instalador desta versão e a explicação de como levar o ORBE para outro aparelho. */
  void completa(Context c) {
    try {
      File meu = new File(c.getApplicationInfo().sourceDir), la = new File(orbe, "ORBE.apk");
      if (la.length() != meu.length() || la.lastModified() < meu.lastModified()) {
        File t = new File(orbe, "ORBE.apk.parcial"); Files.copy(meu.toPath(), t.toPath(), StandardCopyOption.REPLACE_EXISTING); Files.move(t.toPath(), la.toPath(), StandardCopyOption.REPLACE_EXISTING);
      }
      byte[] txt = ("Esta pasta é o ORBE inteiro: programa, mensagens, páginas e arquivos.\r\n\r\nPara usar em outro celular Android: com o ORBE fechado, copie a pasta ORBE para a raiz do cartão SD dele, abra ORBE.apk para instalar e autorize o acesso aos arquivos.\r\n\r\nNão apague nem mude nada em \"dados\" pelo gerenciador de arquivos: use o ORBE.\r\n").getBytes(StandardCharsets.UTF_8);
      File l = new File(orbe, "LEIA-ME.txt"); if (l.length() != txt.length) try (FileOutputStream o = new FileOutputStream(l)) { o.write(txt); }
    } catch (Exception e) { android.util.Log.w("orbe", "instalador", e); }
  }

  static final class SemPermissao extends IOException { SemPermissao() { super("O ORBE guarda tudo na pasta ORBE do cartão SD. Falta autorizar o acesso aos arquivos."); } }
}

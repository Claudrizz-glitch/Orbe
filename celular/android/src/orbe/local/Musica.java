package orbe.local;

import android.app.*;
import android.content.*;
import android.content.pm.ServiceInfo;
import android.graphics.*;
import android.graphics.drawable.Icon;
import android.media.*;
import android.media.session.*;
import android.os.*;
import orbe.app.local.R;
import org.json.JSONObject;

/** A música do ORBE na notificação, na tela bloqueada e nos botões do fone. Quem toca é a tela (src/lib/client/tocador.ts); aqui só se mostra e se repassa o botão. */
public class Musica extends Service {
  private static JSONObject estado = new JSONObject(); private static Musica viva;
  private MediaSession sessao; private String capaDe = ""; private Bitmap capa; private boolean ouvindo;
  private final Handler h = new Handler(Looper.getMainLooper());
  /** Fone tirado: pausa, como qualquer tocador. */
  private final BroadcastReceiver fone = new BroadcastReceiver() { @Override public void onReceive(Context c, Intent i) { manda("pausa"); } };

  /** Vem do tocador a cada mudança. Vazio: a pessoa fechou. */
  static void mostra(Context c, JSONObject e) {
    new Handler(Looper.getMainLooper()).post(() -> {
      estado = e; Context a = c.getApplicationContext();
      if (!e.has("id")) { fecha(a); return; }
      if (viva != null) viva.atualiza();
      else if (e.optBoolean("tocando") && (Build.VERSION.SDK_INT < 34 || a.checkSelfPermission("android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK") == android.content.pm.PackageManager.PERMISSION_GRANTED)) try { a.startForegroundService(new Intent(a, Musica.class)); } catch (Exception x) { android.util.Log.w("orbe", "música", x); }
    });
  }
  static void fecha(Context c) { c.getApplicationContext().stopService(new Intent(c, Musica.class)); }
  private static void manda(String o) { Principal t = Servidor.tela(); if (t != null) t.toca(o); }

  @Override public IBinder onBind(Intent i) { return null; }
  @Override public void onCreate() {
    super.onCreate(); viva = this;
    NotificationChannel n = new NotificationChannel("musica", "Música", NotificationManager.IMPORTANCE_LOW); n.setShowBadge(false); getSystemService(NotificationManager.class).createNotificationChannel(n);
    sessao = new MediaSession(this, "ORBE");
    sessao.setCallback(new MediaSession.Callback() {
      @Override public void onPlay() { manda("toca"); } @Override public void onPause() { manda("pausa"); } @Override public void onStop() { manda("fecha"); }
      @Override public void onSkipToNext() { manda("proxima"); } @Override public void onSkipToPrevious() { manda("anterior"); }
      @Override public void onSeekTo(long ms) { manda("ir:" + ms / 1000.0); } @Override public void onCustomAction(String a, Bundle b) { manda(a); }
    });
    sessao.setSessionActivity(PendingIntent.getActivity(this, 0, new Intent(this, Principal.class), PendingIntent.FLAG_IMMUTABLE)); sessao.setActive(true);
    registerReceiver(fone, new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY)); ouvindo = true;
    startForeground(2, aviso(), ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
  }
  @Override public int onStartCommand(Intent i, int f, int id) {
    if (i != null && i.getAction() != null) { manda(i.getAction()); return START_NOT_STICKY; }
    atualiza(); return START_NOT_STICKY;
  }
  @Override public void onDestroy() { viva = null; h.removeCallbacksAndMessages(null); if (ouvindo) unregisterReceiver(fone); sessao.setActive(false); sessao.release(); super.onDestroy(); }

  private void atualiza() {
    String id = estado.optString("id"), rep = estado.optString("repetir"); boolean toca = estado.optBoolean("tocando"), alea = estado.optBoolean("aleatorio");
    if (!id.equals(capaDe)) {
      capaDe = id; capa = null;
      new Thread(() -> { Bitmap b = null; try { byte[] x = Servidor.capa(id); if (x != null) b = BitmapFactory.decodeByteArray(x, 0, x.length); } catch (Exception e) { /* sem capa */ } Bitmap p = b; h.post(() -> { if (viva == this && id.equals(capaDe) && p != null) { capa = p; atualiza(); } }); }).start();
    }
    MediaMetadata.Builder m = new MediaMetadata.Builder().putString(MediaMetadata.METADATA_KEY_TITLE, estado.optString("ti")).putString(MediaMetadata.METADATA_KEY_ARTIST, estado.optString("a")).putLong(MediaMetadata.METADATA_KEY_DURATION, (long) (estado.optDouble("dur", 0) * 1000));
    if (capa != null) m.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, capa); sessao.setMetadata(m.build());
    sessao.setPlaybackState(new PlaybackState.Builder()
      .setActions(PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE | PlaybackState.ACTION_SKIP_TO_NEXT | PlaybackState.ACTION_SKIP_TO_PREVIOUS | PlaybackState.ACTION_SEEK_TO | PlaybackState.ACTION_STOP)
      .addCustomAction("aleatorio", alea ? "Ordem aleatória ligada" : "Ordem aleatória", alea ? R.drawable.aleatorio_on : R.drawable.aleatorio)
      .addCustomAction("repetir", rep.equals("uma") ? "Repetindo esta música" : rep.equals("todas") ? "Repetindo a fila" : "Repetir", rep.equals("uma") ? R.drawable.repetir_um : rep.equals("todas") ? R.drawable.repetir_on : R.drawable.repetir)
      .setState(toca ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED, (long) (estado.optDouble("tempo", 0) * 1000), toca ? 1 : 0).build());
    getSystemService(NotificationManager.class).notify(2, aviso());
    // Pausada por meia hora: sai da notificação; no ORBE a fila continua
    h.removeCallbacksAndMessages("pausa"); if (!toca) h.postDelayed(this::stopSelf, "pausa", 1800000);
  }
  private Notification.Action acao(int icone, String nome, String o) { return new Notification.Action.Builder(Icon.createWithResource(this, icone), nome, PendingIntent.getService(this, 0, new Intent(this, Musica.class).setAction(o), PendingIntent.FLAG_IMMUTABLE)).build(); }
  private Notification aviso() {
    boolean toca = estado.optBoolean("tocando");
    return new Notification.Builder(this, "musica").setSmallIcon(R.drawable.nota).setContentTitle(estado.optString("ti")).setContentText(estado.optString("a")).setLargeIcon(capa).setOngoing(toca).setVisibility(Notification.VISIBILITY_PUBLIC)
      .setContentIntent(PendingIntent.getActivity(this, 0, new Intent(this, Principal.class), PendingIntent.FLAG_IMMUTABLE))
      .addAction(acao(android.R.drawable.ic_media_previous, "Anterior", "anterior")).addAction(acao(toca ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play, toca ? "Pausar" : "Tocar", "alterna")).addAction(acao(android.R.drawable.ic_media_next, "Próxima", "proxima")).addAction(acao(android.R.drawable.ic_menu_close_clear_cancel, "Fechar", "fecha"))
      .setStyle(new Notification.MediaStyle().setMediaSession(sessao.getSessionToken()).setShowActionsInCompactView(0, 1, 2)).build();
  }
}

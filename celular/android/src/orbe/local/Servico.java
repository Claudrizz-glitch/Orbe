package orbe.local;

import android.app.*;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.*;

/** Liga o ORBE sem abrir a tela, só enquanto outro aparelho sincroniza com este. Só o cabo com depuração consegue iniciar. */
public class Servico extends Service {
  private final Handler h = new Handler(Looper.getMainLooper()); private boolean usando; private Servidor s;

  @Override public IBinder onBind(Intent i) { return null; }
  @Override public int onStartCommand(Intent i, int f, int id) {
    NotificationManager n = getSystemService(NotificationManager.class); n.createNotificationChannel(new NotificationChannel("sincronia", "Sincronização", NotificationManager.IMPORTANCE_LOW));
    startForeground(1, new Notification.Builder(this, "sincronia").setSmallIcon(android.R.drawable.stat_notify_sync).setContentTitle("ORBE").setContentText("Sincronizando com outro aparelho").build(), ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
    if (!usando) try { s = Servidor.liga(this); s.ultimaSincronia = SystemClock.elapsedRealtime(); Motor.usa(this, s); usando = true; h.postDelayed(this::confere, 15000); }
      catch (Exception e) { android.util.Log.e("orbe", "sincronia", e); stopSelf(); }
    return START_NOT_STICKY;
  }
  private void confere() { if (!usando) return; if (SystemClock.elapsedRealtime() - s.ultimaSincronia > 45000) stopSelf(); else h.postDelayed(this::confere, 15000); }
  @Override public void onDestroy() { h.removeCallbacksAndMessages(null); if (usando) { usando = false; Motor.solta(); } super.onDestroy(); }
}

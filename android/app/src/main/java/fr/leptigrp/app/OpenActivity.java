package fr.leptigrp.app;

import android.app.ActivityManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;

import com.google.androidbrowserhelper.trusted.LauncherActivity;

import java.util.ArrayList;
import java.util.List;

/** Ouvre LePtiGrp en plein écran (Trusted Web Activity : la même appli web, avec la session de Chrome).
 *  ⚠ Ne pas la renommer MainActivity : ce nom a été désactivé sur les téléphones passés par l'APK 1.2 ou 1.3, l'icône y serait invisible. */
public class OpenActivity extends LauncherActivity {
    private static final String NOTIFS = "android.permission.POST_NOTIFICATIONS", CLEARED = "cleared";

    static Intent open(Context c, String path) {
        return new Intent(c, OpenActivity.class).setAction(Intent.ACTION_VIEW).setData(Uri.parse(c.getString(R.string.site) + path))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);  // la page demandée remplace celle qui était ouverte
    }

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        // un événement est peut-être ajouté pendant cette visite : on rafraîchit les widgets peu après
        if (BaseWidget.any(this)) { Sync.askIfOlder(this, 60_000); Sync.ask(this, 3 * 60_000); }
    }

    /** Android 13+ : demander le droit d'afficher les notifs AVANT d'ouvrir le site. Chrome reprend l'autorisation de l'appli
     *  pour le site : ouvert sans elle, les notifs déjà activées dans Chrome s'arrêteraient. Demandé une seule fois. */
    @Override protected boolean shouldLaunchImmediately() {
        if (!onlyOne()) return false;
        SharedPreferences p = getSharedPreferences("open", MODE_PRIVATE);
        if (Build.VERSION.SDK_INT < 33 || p.getBoolean("notifs_asked", false) || checkSelfPermission(NOTIFS) == PackageManager.PERMISSION_GRANTED) return true;
        p.edit().putBoolean("notifs_asked", true).apply();
        requestPermissions(new String[]{NOTIFS}, 1);
        return false;
    }
    /** Une seule fenêtre LePtiGrp à la fois. La bibliothèque lance une nouvelle page à chaque ouverture (widget, notif, lien) sans fermer
     *  l'ancienne : elles s'empilaient dans les applis récentes. Icône = on reprend la page déjà ouverte ; adresse précise = elle la remplace.
     *  false = rien à lancer ici, cet écran se ferme. */
    private boolean onlyOne() {
        List<ActivityManager.AppTask> open = new ArrayList<>();
        int here = 1;
        for (ActivityManager.AppTask t : getSystemService(ActivityManager.class).getAppTasks()) {
            try {
                ActivityManager.RecentTaskInfo i = t.getTaskInfo();
                if (i.persistentId == getTaskId()) here = i.numActivities;
                else if (i.id != -1 && i.numActivities > 0) open.add(t);
                else t.finishAndRemoveTask();  // simple trace dans les applis récentes
            } catch (IllegalArgumentException e) { /* fermée entre-temps */ }
        }
        boolean page = getIntent().getData() != null;
        if (!page && here > 1) { finish(); closeAll(open); return false; }  // la page est juste en dessous
        if (!page && !open.isEmpty()) {
            try {
                open.get(0).moveToFront();
                closeAll(open.subList(1, open.size()));
                finishAndRemoveTask();
                return false;
            } catch (IllegalArgumentException e) { /* fermée entre-temps : on ouvre normalement */ }
        }
        closeAll(open);
        if (page && here > 1 && !getIntent().getBooleanExtra(CLEARED, false)) {  // notif ou lien : posé par-dessus l'ancienne page
            startActivity(new Intent(getIntent()).setClass(this, OpenActivity.class).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK).putExtra(CLEARED, true));
            finish();
            return false;
        }
        return true;
    }
    private static void closeAll(List<ActivityManager.AppTask> tasks) {
        for (ActivityManager.AppTask t : tasks) try { t.finishAndRemoveTask(); } catch (IllegalArgumentException e) { /* déjà fermée */ }
    }

    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        launchTwa();  // quelle que soit la réponse
    }

    /** Seulement des pages de notre site, quelle que soit l'appli qui nous lance */
    @Override protected Uri getLaunchingUrl() {
        Uri site = Uri.parse(getString(R.string.site)), u = getIntent().getData();
        return u != null && "https".equals(u.getScheme()) && site.getAuthority().equals(u.getAuthority()) ? u : site;
    }
}

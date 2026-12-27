package fr.leptigrp.app;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;

import com.google.androidbrowserhelper.trusted.LauncherActivity;

/** Ouvre LePtiGrp en plein écran (Trusted Web Activity : la même appli web, avec la session de Chrome).
 *  ⚠ Ne pas la renommer MainActivity : ce nom a été désactivé sur les téléphones passés par l'APK 1.2 ou 1.3, l'icône y serait invisible. */
public class OpenActivity extends LauncherActivity {
    private static final String NOTIFS = "android.permission.POST_NOTIFICATIONS";

    static Intent open(Context c, String path) {
        return new Intent(c, OpenActivity.class).setAction(Intent.ACTION_VIEW).setData(Uri.parse(c.getString(R.string.site) + path))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    }

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        // un événement est peut-être ajouté pendant cette visite : on rafraîchit les widgets peu après
        if (BaseWidget.any(this)) { Sync.askIfOlder(this, 60_000); Sync.ask(this, 3 * 60_000); }
    }

    /** Android 13+ : demander le droit d'afficher les notifs AVANT d'ouvrir le site. Chrome reprend l'autorisation de l'appli
     *  pour le site : ouvert sans elle, les notifs déjà activées dans Chrome s'arrêteraient. Demandé une seule fois. */
    @Override protected boolean shouldLaunchImmediately() {
        SharedPreferences p = getSharedPreferences("open", MODE_PRIVATE);
        if (Build.VERSION.SDK_INT < 33 || p.getBoolean("notifs_asked", false) || checkSelfPermission(NOTIFS) == PackageManager.PERMISSION_GRANTED) return true;
        p.edit().putBoolean("notifs_asked", true).apply();
        requestPermissions(new String[]{NOTIFS}, 1);
        return false;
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

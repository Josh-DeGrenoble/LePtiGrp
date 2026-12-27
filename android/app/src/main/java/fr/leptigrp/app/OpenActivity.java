package fr.leptigrp.app;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;

import com.google.androidbrowserhelper.trusted.LauncherActivity;

/** Ouvre LePtiGrp en plein écran (Trusted Web Activity : la même appli web, avec la session de Chrome) */
public class OpenActivity extends LauncherActivity {
    static Intent open(Context c, String path) {
        return new Intent(c, OpenActivity.class).setAction(Intent.ACTION_VIEW).setData(Uri.parse(c.getString(R.string.site) + path))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    }

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        // un événement est peut-être ajouté pendant cette visite : on rafraîchit les widgets peu après
        if (BaseWidget.any(this)) { Sync.askIfOlder(this, 60_000); Sync.ask(this, 3 * 60_000); }
        else if (!Season.upToDate(this)) Sync.ask(this, 30_000);  // logo de saison, sans gêner l'ouverture
        BaseWidget.nextMidnight(this);
    }

    /** Seulement des pages de notre site, quelle que soit l'appli qui nous lance */
    @Override protected Uri getLaunchingUrl() {
        Uri site = Uri.parse(getString(R.string.site)), u = getIntent().getData();
        return u != null && "https".equals(u.getScheme()) && site.getAuthority().equals(u.getAuthority()) ? u : site;
    }
}

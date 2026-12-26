package fr.leptigrp.app;

import android.app.Activity;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Bundle;
import android.widget.Toast;

/** Lien leptigrp://link?token=…&lat=… envoyé par la page /widget : enregistre les réglages, sans rien afficher */
public class LinkActivity extends Activity {
    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        Uri u = getIntent().getData();
        if (u != null && "leptigrp".equals(u.getScheme()) && "link".equals(u.getHost())) save(u);
        finish();
    }

    private void save(Uri u) {
        Store s = new Store(this);
        SharedPreferences.Editor e = s.p.edit();
        String token = u.getQueryParameter("token");
        boolean linked = token != null && token.matches("[0-9a-f]{64}");
        if (linked) e.putString("token", token).remove("events").remove("synced");
        for (String k : new String[]{"c1", "c2", "c3", "on1"}) {
            String v = u.getQueryParameter(k);
            if (v != null && v.matches("#[0-9a-fA-F]{6}")) e.putString(k, v);
        }
        String theme = u.getQueryParameter("theme");
        if (theme != null && theme.matches("auto|light|dark")) e.putString("theme", theme);
        String lat = u.getQueryParameter("lat"), lon = u.getQueryParameter("lon");
        String num = "-?\\d{1,3}(\\.\\d{1,6})?";
        if (lat != null && lon != null && lat.matches(num) && lon.matches(num)) {
            if (!lat.equals(s.p.getString("lat", null)) || !lon.equals(s.p.getString("lon", null))) e.remove("weather").remove("weather_at");
            e.putString("lat", lat).putString("lon", lon);
        } else e.remove("lat").remove("lon").remove("weather").remove("weather_at");
        e.apply();
        boolean ok = linked || s.token() != null;
        Toast.makeText(this, !ok ? "Liaison incomplète : ouvre Paramètres > Widgets et réessaie"
            : BaseWidget.any(this) ? "Widgets à jour" : "C'est relié : ajoute maintenant un widget LePtiGrp sur ton écran d'accueil", Toast.LENGTH_LONG).show();
        BaseWidget.redrawAll(this);
        Sync.ask(this, 0);
    }
}

package fr.leptigrp.app;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Bundle;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONException;

import java.util.Collections;

/** Lien leptigrp://link?token=…&lat=… envoyé par LePtiGrp : enregistre les réglages. Avec add=day|week|big|list|meteo, Android propose aussitôt de poser le widget,
 *  sans passer par la liste des widgets. Activité transparente : l'appli doit être au premier plan pour cette demande. */
public class LinkActivity extends Activity {
    private Class<?> add;
    private boolean asked;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        Uri u = getIntent().getData();
        if (u != null && "leptigrp".equals(u.getScheme()) && "link".equals(u.getHost())) {
            String k = u.getQueryParameter("add");
            add = "day".equals(k) ? DayWidget.class : "week".equals(k) ? WeekWidget.class : "big".equals(k) ? BigWidget.class : "list".equals(k) ? ListWidget.class : "meteo".equals(k) ? MeteoWidget.class : null;
            save(u);
        }
        if (add == null) finish();
        else asked = state != null;  // recréée (rotation…) : ne pas demander deux fois
    }

    @Override protected void onResume() {
        super.onResume();
        if (add == null) return;
        if (asked) { finish(); return; }  // retour de la fenêtre d'ajout
        asked = true;
        AppWidgetManager m = getSystemService(AppWidgetManager.class);
        boolean ok = false;
        try { ok = m.isRequestPinAppWidgetSupported() && m.requestPinAppWidget(new ComponentName(this, add), null, null); } catch (IllegalStateException e) { /* plus au premier plan */ }
        if (!ok) {
            Toast.makeText(this, "Ton écran d'accueil ne permet pas l'ajout direct : appui long dessus > Widgets > LePtiGrp (déjà relié)", Toast.LENGTH_LONG).show();
            finish();
        } else getWindow().getDecorView().postDelayed(this::finish, 4000);  // la fenêtre d'ajout est affichée par le lanceur : la nôtre ne doit pas rester dessous
    }

    /** Villes favorites [[nom, latitude, longitude], …] : seulement celles qui sont bien écrites */
    private static String cities(String raw, String num) {
        JSONArray out = new JSONArray();
        try {
            JSONArray a = new JSONArray(raw == null ? "[]" : raw);
            for (int i = 0; i < a.length() && out.length() < MeteoWidget.MAX_CITIES; i++) {
                JSONArray x = a.getJSONArray(i);
                String name = x.getString(0).trim(), lat = x.getString(1), lon = x.getString(2);
                if (!name.isEmpty() && lat.matches(num) && lon.matches(num)) out.put(new JSONArray().put(name.substring(0, Math.min(60, name.length()))).put(lat).put(lon));
            }
        } catch (JSONException e) { /* on garde ce qui a été lu */ }
        return out.toString();
    }

    private void save(Uri u) {
        Store s = new Store(this);
        SharedPreferences.Editor e = s.p.edit();
        String token = u.getQueryParameter("token");
        s.keepWeeks(Collections.emptySet());
        boolean linked = token != null && token.matches("[0-9a-f]{64}");
        if (linked) e.putString("token", token).remove("events").remove("synced");
        if (linked && !token.equals(s.token())) e.remove("lists").remove("checks");
        for (String k : new String[]{"c1", "c2", "c3", "c4", "c5", "on1"}) {
            String v = u.getQueryParameter(k);
            if (v != null && v.matches("#[0-9a-fA-F]{6}")) e.putString(k, v);
        }
        String theme = u.getQueryParameter("theme");
        if (theme != null && theme.matches("auto|light|dark")) e.putString("theme", theme);
        String glass = u.getQueryParameter("glass");
        if (glass != null && glass.matches("theme|black|white")) e.putString("glass", glass);
        String lat = u.getQueryParameter("lat"), lon = u.getQueryParameter("lon");
        String num = "-?\\d{1,3}(\\.\\d{1,6})?";
        if (lat != null && lon != null && lat.matches(num) && lon.matches(num)) {
            if (!lat.equals(s.p.getString("lat", null)) || !lon.equals(s.p.getString("lon", null))) e.remove("weather").remove("weather_at");
            e.putString("lat", lat).putString("lon", lon);
            String name = u.getQueryParameter("city");
            if (name != null && !name.trim().isEmpty()) e.putString("city", name.trim().substring(0, Math.min(60, name.trim().length()))); else e.remove("city");
            e.putString("cities", cities(u.getQueryParameter("cities"), num));
        } else e.remove("lat").remove("lon").remove("city").remove("cities").remove("weather").remove("weather_at");
        e.apply();
        // pense-bête choisi : pour le widget qui va être posé, ou pour un widget déjà là (widget=son numéro)
        String list = u.getQueryParameter("list"), to = u.getQueryParameter("widget");
        if (list != null && list.matches("[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}")) {
            if (add == ListWidget.class) s.nextList(list);
            else for (int id : BaseWidget.ids(this, ListWidget.class)) if (String.valueOf(id).equals(to)) s.setList(id, list);
        }
        boolean ok = linked || s.token() != null;
        if (add == null || !ok) Toast.makeText(this, !ok ? "Liaison incomplète : ouvre Paramètres > Widgets et réessaie"
            : BaseWidget.any(this) ? "Widgets à jour" : "C'est relié : ajoute maintenant un widget LePtiGrp sur ton écran d'accueil", Toast.LENGTH_LONG).show();
        BaseWidget.redrawAll(this);
        Sync.ask(this, 0);
    }
}

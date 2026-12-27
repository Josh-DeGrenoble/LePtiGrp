package fr.leptigrp.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Color;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/** Réglages reçus de LePtiGrp et dernières données (pour s'afficher sans réseau) */
final class Store {
    private static final long BACK_TO_TODAY = 20 * 60_000L;
    final SharedPreferences p;

    Store(Context c) { p = c.getSharedPreferences("widget", Context.MODE_PRIVATE); }

    String token() { return p.getString("token", null); }
    boolean hasCity() { return p.contains("lat"); }
    /** Fond des widgets : theme (plein, clair ou sombre), ou black / white (à moitié transparent) */
    String glass() { return p.getString("glass", "theme"); }
    String theme() { return p.getString("theme", "auto"); }

    int color(String key, String def) {
        try { return Color.parseColor(p.getString(key, def)); } catch (IllegalArgumentException e) { return Color.parseColor(def); }
    }

    /** Jour choisi dans un widget (0 = aujourd'hui) ; revient tout seul à aujourd'hui */
    int selected(int widget) {
        LocalDate today = LocalDate.now();
        if (System.currentTimeMillis() - p.getLong("sel_at_" + widget, 0) > BACK_TO_TODAY) return 0;
        long i = LocalDate.parse(p.getString("sel_" + widget, today.toString())).toEpochDay() - today.toEpochDay();
        return i < 0 || i >= Days.COUNT ? 0 : (int) i;
    }
    void select(int widget, int day) {
        p.edit().putString("sel_" + widget, LocalDate.now().plusDays(day).toString()).putLong("sel_at_" + widget, System.currentTimeMillis()).apply();
    }
    void forget(int widget) { p.edit().remove("sel_" + widget).remove("sel_at_" + widget).apply(); }

    private static String str(JSONObject o, String k) { return o.isNull(k) ? null : o.optString(k, null); }
    private static LocalDate date(JSONObject o, String k) { String s = str(o, k); return s == null ? null : LocalDate.parse(s); }

    List<Days.Event> events() {
        List<Days.Event> out = new ArrayList<>();
        try {
            JSONArray a = new JSONArray(p.getString("events", "[]"));
            for (int i = 0; i < a.length(); i++) {
                JSONObject o = a.getJSONObject(i);
                Days.Event e = new Days.Event();
                e.id = o.getString("id"); e.title = o.getString("title"); e.day = date(o, "day"); e.end = date(o, "end_day");
                e.time = str(o, "at_time"); e.repeat = str(o, "repeat"); e.until = date(o, "repeat_until");
                e.scope = o.optString("scope", "solo"); e.refused = o.optBoolean("refused");
                out.add(e);
            }
        } catch (JSONException | RuntimeException e) { return new ArrayList<>(); }
        return out;
    }

    static final class Weather {
        final Map<LocalDate, Wx> days = new HashMap<>();
        final Map<LocalDate, Wx[]> hours = new HashMap<>();
    }

    /** Réponse brute d'Open-Meteo → météo par jour et par heure */
    Weather weather() {
        Weather out = new Weather();
        String raw = p.getString("weather", null);
        if (raw == null || !hasCity()) return out;
        try {
            JSONObject j = new JSONObject(raw), d = j.getJSONObject("daily"), h = j.getJSONObject("hourly");
            JSONArray t = d.getJSONArray("time");
            for (int i = 0; i < t.length(); i++) {
                if (d.getJSONArray("weather_code").isNull(i)) continue;
                Wx w = Wx.of(d.getJSONArray("weather_code").getInt(i), num(d, "precipitation_sum", i), num(d, "snowfall_sum", i));
                w.max = (int) Math.round(num(d, "temperature_2m_max", i));
                w.min = (int) Math.round(num(d, "temperature_2m_min", i));
                out.days.put(LocalDate.parse(t.getString(i)), w);
            }
            t = h.getJSONArray("time");
            for (int i = 0; i < t.length(); i++) {
                if (h.getJSONArray("weather_code").isNull(i)) continue;
                String at = t.getString(i);
                LocalDate day = LocalDate.parse(at.substring(0, 10));
                Wx[] hs = out.hours.get(day);
                if (hs == null) out.hours.put(day, hs = new Wx[24]);
                // comme dans l'appli : une heure compte comme 1/6 de journée pour l'intensité
                hs[Integer.parseInt(at.substring(11, 13))] = Wx.of(h.getJSONArray("weather_code").getInt(i), num(h, "precipitation", i) * 6, num(h, "snowfall", i) * 6);
            }
        } catch (JSONException | RuntimeException e) { return new Weather(); }
        return out;
    }
    private static double num(JSONObject o, String k, int i) {
        JSONArray a = o.optJSONArray(k);
        return a == null || a.isNull(i) ? 0 : a.optDouble(i, 0);
    }
}

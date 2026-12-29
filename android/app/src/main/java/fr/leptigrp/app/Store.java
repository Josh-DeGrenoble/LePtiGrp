package fr.leptigrp.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Color;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.Iterator;
import java.util.LinkedHashMap;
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
    /** auto | light | dark, selon le thème ou le fond choisi */
    String look() { return glass().equals("theme") ? theme() : glass().equals("black") ? "dark" : "light"; }

    int color(String key, String def) {
        try { return Color.parseColor(p.getString(key, def)); } catch (IllegalArgumentException e) { return Color.parseColor(def); }
    }

    /** Jour choisi dans un widget (0 = aujourd'hui) ; revient tout seul à aujourd'hui */
    int selected(int widget) { int i = offset(widget); return i < 0 || i >= Forecast.DAYS ? 0 : i; }
    /** Pareil sur le 4 × 3, qui va aussi dans le passé et plus loin */
    int offset(int widget) {
        LocalDate today = LocalDate.now();
        if (System.currentTimeMillis() - p.getLong("sel_at_" + widget, 0) > BACK_TO_TODAY) return 0;
        return (int) (LocalDate.parse(p.getString("sel_" + widget, today.toString())).toEpochDay() - today.toEpochDay());
    }
    void select(int widget, int day) {
        p.edit().putString("sel_" + widget, LocalDate.now().plusDays(day).toString()).putLong("sel_at_" + widget, System.currentTimeMillis()).apply();
    }
    void forget(int widget) { p.edit().remove("sel_" + widget).remove("sel_at_" + widget).remove("list_" + widget).remove("list_at_" + widget)
        .remove("tab_" + widget).remove("screen_" + widget).remove("screen_at_" + widget).remove("city_" + widget).apply(); }

    // ---------- Météo détaillée ----------
    /** key = « latitude,longitude » */
    static final class City { final String key, name; City(String key, String name) { this.key = key; this.name = name; } }

    /** Villes proposées par le widget : celles envoyées par LePtiGrp, au moins la ville affichée dans l'appli */
    List<City> cities() {
        List<City> out = new ArrayList<>();
        if (!hasCity()) return out;
        try {
            JSONArray a = new JSONArray(p.getString("cities", "[]"));
            for (int i = 0; i < a.length(); i++) { JSONArray x = a.getJSONArray(i); out.add(new City(x.getString(1) + "," + x.getString(2), x.getString(0))); }
        } catch (JSONException e) { out.clear(); }
        if (out.isEmpty()) out.add(new City(p.getString("lat", "") + "," + p.getString("lon", ""), p.getString("city", "Ma ville")));
        return out;
    }
    /** Ville choisie dans ce widget, sinon celle de l'appli ; null sans ville */
    City cityOf(int widget) {
        List<City> all = cities();
        for (String k : new String[]{p.getString("city_" + widget, null), p.getString("lat", "") + "," + p.getString("lon", "")})
            for (City x : all) if (x.key.equals(k)) return x;
        return all.isEmpty() ? null : all.get(0);
    }
    int tab(int widget) { return Math.max(0, Math.min(MeteoWidget.TABS.length - 1, p.getInt("tab_" + widget, 0))); }
    /** Choix de la ville ou du jour ; laissé ouvert, il se referme à la mise à jour suivante */
    int screen(int widget) { return System.currentTimeMillis() - p.getLong("screen_at_" + widget, 0) > BACK_TO_TODAY ? MeteoWidget.MAIN : p.getInt("screen_" + widget, MeteoWidget.MAIN); }
    /** Bouton du widget touché : tab, screen, day ou city. Un jour ou une ville choisis ramènent au graphique. */
    void meteo(int widget, String what, String value) {
        SharedPreferences.Editor e = p.edit();
        if (what.equals("city")) e.putString("city_" + widget, value);
        else if (what.equals("day")) select(widget, Integer.parseInt(value));
        else if (what.equals("tab")) e.putInt("tab_" + widget, Integer.parseInt(value));
        e.putInt("screen_" + widget, what.equals("screen") ? Integer.parseInt(value) : MeteoWidget.MAIN).putLong("screen_at_" + widget, System.currentTimeMillis()).apply();
    }
    String forecast(String city) { return p.getString("fc_" + city, null); }
    long forecastAt(String city) { return p.getLong("fcat_" + city, 0); }
    void saveForecast(String city, String raw) { p.edit().putString("fc_" + city, raw).putLong("fcat_" + city, System.currentTimeMillis()).apply(); }
    /** Oublie les prévisions des villes qui ne sont plus proposées */
    void cleanForecasts() {
        List<String> keep = new ArrayList<>();
        for (City x : cities()) keep.add(x.key);
        SharedPreferences.Editor e = p.edit();
        for (String k : p.getAll().keySet()) if (k.startsWith("fc_") && !keep.contains(k.substring(3))) e.remove(k).remove("fcat_" + k.substring(3));
        e.apply();
    }

    // ---------- Pense-bêtes ----------
    static final class Item { long id; String text, qty, cat; boolean mine, done; }
    static final class Todo { String id, name; final List<Item> items = new ArrayList<>(); int done; }
    private static final long PENDING = 10 * 60_000L;

    /** Pense-bête choisi dans LePtiGrp pour le widget qui va être posé */
    void nextList(String list) { p.edit().putString("next_list", list).putLong("next_list_at", System.currentTimeMillis()).apply(); }
    /** Widget tout juste posé : prend le pense-bête choisi juste avant */
    void takeNextList(int widget) {
        String l = p.getString("next_list", null);
        if (l == null || listId(widget) != null) return;
        if (System.currentTimeMillis() - p.getLong("next_list_at", 0) < PENDING) setList(widget, l);
        p.edit().remove("next_list").remove("next_list_at").apply();
    }
    String listId(int widget) { return p.getString("list_" + widget, null); }
    void setList(int widget, String list) { p.edit().putString("list_" + widget, list).putLong("list_at_" + widget, System.currentTimeMillis()).apply(); }
    /** Les pense-bêtes ont été reçus depuis ce choix : s'il n'y est pas, c'est qu'il n'existe plus */
    boolean listGone(int widget) { return p.getLong("lists_at", 0) > p.getLong("list_at_" + widget, 0); }

    /** Pense-bête du widget, coches en attente d'envoi comprises ; null si pas (encore) reçu */
    Todo list(int widget) {
        String id = listId(widget);
        if (id == null) return null;
        try {
            JSONArray a = new JSONArray(p.getString("lists", "[]"));
            JSONObject checks = checks();
            for (int i = 0; i < a.length(); i++) {
                JSONObject o = a.getJSONObject(i);
                if (!id.equals(o.getString("id"))) continue;
                Todo t = new Todo();
                t.id = id; t.name = o.getString("name");
                JSONArray its = o.getJSONArray("items");
                for (int k = 0; k < its.length(); k++) {
                    JSONObject x = its.getJSONObject(k);
                    Item e = new Item();
                    e.id = x.getLong("id"); e.text = x.getString("text"); e.qty = str(x, "qty"); e.cat = str(x, "cat");
                    e.mine = x.optBoolean("mine"); e.done = x.optBoolean("done");
                    String key = String.valueOf(e.id);
                    if (checks.has(key) && checks.optBoolean(key) != e.mine) e.mine = e.done = checks.optBoolean(key);
                    if (e.done) t.done++;
                    t.items.add(e);
                }
                return t;
            }
        } catch (JSONException e) { /* comme si rien n'était reçu */ }
        return null;
    }
    /** Coches faites sur le widget, pas encore confirmées par le serveur : { élément: cochée } */
    JSONObject checks() { try { return new JSONObject(p.getString("checks", "{}")); } catch (JSONException e) { return new JSONObject(); } }
    void check(long item, boolean on) {
        synchronized (Store.class) {
            try { p.edit().putString("checks", checks().put(String.valueOf(item), on).toString()).apply(); } catch (JSONException e) { /* impossible : clé jamais nulle */ }
        }
    }
    /** Listes reçues après l'envoi de `sent` : ces coches sont confirmées, sauf si on a retouché la case entre-temps */
    void saveLists(JSONArray lists, JSONObject sent) {
        synchronized (Store.class) {
            JSONObject left = checks();
            for (Iterator<String> i = sent.keys(); i.hasNext(); ) { String k = i.next(); if (left.has(k) && left.optBoolean(k) == sent.optBoolean(k)) left.remove(k); }
            p.edit().putString("lists", lists.toString()).putString("checks", left.toString()).putLong("lists_at", System.currentTimeMillis()).apply();
        }
    }

    private static String str(JSONObject o, String k) { return o.isNull(k) ? null : o.optString(k, null); }
    private static LocalDate date(JSONObject o, String k) { String s = str(o, k); return s == null ? null : LocalDate.parse(s); }

    // Autres semaines du 4 × 3 : une réponse par semaine, rangée à son premier jour
    private static final String WEEK = "ev@", WEEK_AT = "evat@";
    boolean hasWeek(LocalDate from) { return p.contains(WEEK + from); }
    long weekAt(LocalDate from) { return p.getLong(WEEK_AT + from, 0); }
    void saveWeek(LocalDate from, String events) { p.edit().putString(WEEK + from, events).putLong(WEEK_AT + from, System.currentTimeMillis()).apply(); }
    /** Événements de la semaine ; pas encore reçue : ceux qu'on connaît déjà (les récurrents, par exemple) */
    List<Days.Event> week(LocalDate from) {
        if (hasWeek(from)) return events(WEEK + from);
        Map<String, Days.Event> known = new LinkedHashMap<>();
        for (Days.Event e : events()) known.put(e.id + e.title, e);
        for (String k : p.getAll().keySet()) if (k.startsWith(WEEK)) for (Days.Event e : events(k)) known.putIfAbsent(e.id + e.title, e);
        return new ArrayList<>(known.values());
    }
    /** Oublie toutes les semaines sauf celles-ci */
    void keepWeeks(Collection<LocalDate> keep) {
        SharedPreferences.Editor e = p.edit();
        for (String k : p.getAll().keySet()) if (k.startsWith(WEEK) && !keep.contains(LocalDate.parse(k.substring(WEEK.length())))) e.remove(k).remove(WEEK_AT + k.substring(WEEK.length()));
        e.apply();
    }

    List<Days.Event> events() { return events("events"); }
    private List<Days.Event> events(String key) {
        List<Days.Event> out = new ArrayList<>();
        try {
            JSONArray a = new JSONArray(p.getString(key, "[]"));
            for (int i = 0; i < a.length(); i++) {
                JSONObject o = a.getJSONObject(i);
                Days.Event e = new Days.Event();
                e.id = o.getString("id"); e.title = o.getString("title"); e.day = date(o, "day"); e.end = date(o, "end_day");
                e.time = str(o, "at_time"); e.repeat = str(o, "repeat"); e.until = date(o, "repeat_until");
                e.scope = o.optString("scope", "solo"); e.refused = o.optBoolean("refused"); e.born = o.optInt("born");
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

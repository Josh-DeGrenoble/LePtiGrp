package fr.leptigrp.app;

import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.Collections;
import java.util.HashSet;
import java.util.Iterator;
import java.util.Set;

/** Télécharge les événements et les pense-bêtes choisis (Supabase, avec le jeton du widget) et la météo (Open-Meteo, directement) */
final class Sync {
    private static final long WEATHER_TTL = 3600_000L;
    private static final int JOB = 1;

    /** Demande une mise à jour dès qu'il y a du réseau ; une demande plus récente remplace la précédente */
    static void ask(Context c, long delayMs) {
        c.getSystemService(JobScheduler.class).schedule(new JobInfo.Builder(JOB + (delayMs > 0 ? 1 : 0), new ComponentName(c, SyncJob.class))
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setMinimumLatency(delayMs).build());
    }
    /** Seulement si les données ont plus de `age` ms */
    static void askIfOlder(Context c, long age) {
        if (Math.abs(System.currentTimeMillis() - new Store(c).p.getLong("synced", 0)) > age) ask(c, 0);
    }

    /** false = à retenter plus tard */
    static boolean run(Context c) {
        Store s = new Store(c);
        boolean ok = true;
        String token = s.token();
        if (token != null) {
            try {
                JSONObject body = new JSONObject().put("p_token", token).put("p_from", LocalDate.now().toString());
                JSONObject r = new JSONObject(rpc("widget_events", body));
                // un nouveau jeton a pu arriver pendant la requête : ne pas l'effacer avec la réponse de l'ancien
                if (token.equals(s.token())) {
                    SharedPreferences.Editor e = s.p.edit();
                    if (r.optBoolean("linked")) e.putString("events", events(r)).putLong("synced", System.currentTimeMillis());
                    else { e.remove("token").remove("events").remove("lists").remove("checks"); s.keepWeeks(Collections.emptySet()); }
                    e.apply();
                }
            } catch (IOException | JSONException | java.time.DateTimeException e) { ok = false; }
        }
        // 4 × 3 : la semaine d'avant et celle d'après sont prêtes pour les flèches, avec celle affichée
        Set<LocalDate> weeks = new HashSet<>();
        for (int id : BaseWidget.ids(c, BigWidget.class)) for (int k : new int[]{-1, 1, Math.floorDiv(s.offset(id), 7)}) if (k != 0) weeks.add(LocalDate.now().plusDays(k * 7L));
        s.keepWeeks(weeks);
        for (LocalDate from : weeks) if (!week(s, from, 20 * 60_000)) ok = false;
        if (BaseWidget.ids(c, ListWidget.class).length > 0 && !lists(c)) ok = false;
        if (s.hasCity() && Math.abs(System.currentTimeMillis() - s.p.getLong("weather_at", 0)) > WEATHER_TTL) {
            String lat = s.p.getString("lat", ""), lon = s.p.getString("lon", "");
            try {
                String w = http("https://api.open-meteo.com/v1/forecast?latitude=" + lat + "&longitude=" + lon + "&timezone=auto&forecast_days=16"
                    + "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,snowfall_sum&hourly=weather_code,precipitation,snowfall", null);
                new JSONObject(w).getJSONObject("hourly");
                if (lat.equals(s.p.getString("lat", "")) && lon.equals(s.p.getString("lon", "")))
                    s.p.edit().putString("weather", w).putLong("weather_at", System.currentTimeMillis()).apply();
            } catch (IOException | JSONException e) { ok = false; }
        }
        // widget « Météo détaillée » : une demande par ville affichée
        Set<String> cities = new HashSet<>();
        for (int id : BaseWidget.ids(c, MeteoWidget.class)) if (s.cityOf(id) != null) cities.add(s.cityOf(id).key);
        for (String k : cities) {
            if (Math.abs(System.currentTimeMillis() - s.forecastAt(k)) <= WEATHER_TTL) continue;
            String[] at = k.split(",");
            try {
                String w = http("https://api.open-meteo.com/v1/forecast?latitude=" + at[0] + "&longitude=" + at[1] + Forecast.QUERY, null);
                if (Forecast.of(w) == null) ok = false; else s.saveForecast(k, w);
            } catch (IOException e) { ok = false; }
        }
        s.cleanForecasts();
        return ok;
    }

    /** Événements reçus, anniversaires ajoutés comme des événements annuels */
    static String events(JSONObject r) throws JSONException {
        JSONArray out = r.getJSONArray("events"), b = r.optJSONArray("birthdays");
        for (int i = 0; b != null && i < b.length(); i++) {
            JSONObject x = b.getJSONObject(i);
            int year = x.optInt("year");  // sans année : 2000 (bissextile, le 29 février existe)
            out.put(new JSONObject().put("id", "birthday").put("title", x.getString("title")).put("scope", "birthday").put("repeat", "year").put("born", year)
                .put("day", LocalDate.of(year > 0 ? year : 2000, x.getInt("month"), x.getInt("day")).toString()));
        }
        return out.toString();
    }

    /** Événements d'une autre semaine, si ceux qu'on a datent de plus de `age` ms ; false = pas de réseau */
    static boolean week(Store s, LocalDate from, long age) {
        String token = s.token();
        if (token == null || Math.abs(System.currentTimeMillis() - s.weekAt(from)) <= age) return true;
        try {
            JSONObject r = new JSONObject(rpc("widget_events", new JSONObject().put("p_token", token).put("p_from", from.toString())));
            if (token.equals(s.token()) && r.optBoolean("linked")) s.saveWeek(from, events(r));
            return true;
        } catch (IOException | JSONException | java.time.DateTimeException e) { return false; }
    }

    /** Envoie les coches faites sur le widget, puis relit les pense-bêtes. Un seul envoi à la fois : l'ordre des coches est gardé. */
    static synchronized boolean lists(Context c) {
        Store s = new Store(c);
        String token = s.token();
        if (token == null) return true;
        try {
            JSONObject sent = s.checks();
            for (Iterator<String> i = sent.keys(); i.hasNext(); ) {
                String item = i.next();
                rpc("widget_check", new JSONObject().put("p_token", token).put("p_item", Long.parseLong(item)).put("p_on", sent.getBoolean(item)));
            }
            JSONObject r = new JSONObject(rpc("widget_lists", new JSONObject().put("p_token", token)));
            if (token.equals(s.token()) && r.optBoolean("linked")) s.saveLists(r.getJSONArray("lists"), sent);
            return true;
        } catch (IOException | JSONException | NumberFormatException e) { return false; }
    }
    private static String rpc(String fn, JSONObject body) throws IOException { return http(BuildConfig.SUPABASE_URL + "/rest/v1/rpc/" + fn, body.toString()); }

    private static String http(String url, String post) throws IOException {
        HttpURLConnection h = (HttpURLConnection) new URL(url).openConnection();
        try {
            h.setConnectTimeout(15_000); h.setReadTimeout(20_000);
            if (post != null) {
                h.setRequestProperty("apikey", BuildConfig.SUPABASE_KEY);
                h.setRequestProperty("Content-Type", "application/json");
                h.setDoOutput(true);
                try (OutputStream o = h.getOutputStream()) { o.write(post.getBytes(StandardCharsets.UTF_8)); }
            }
            if (h.getResponseCode() != 200) throw new IOException("HTTP " + h.getResponseCode());
            try (InputStream in = h.getInputStream()) {
                ByteArrayOutputStream b = new ByteArrayOutputStream();
                byte[] buf = new byte[8192];
                for (int n; (n = in.read(buf)) > 0; ) b.write(buf, 0, n);
                return b.toString("UTF-8");
            }
        } finally { h.disconnect(); }
    }

    private Sync() {}
}

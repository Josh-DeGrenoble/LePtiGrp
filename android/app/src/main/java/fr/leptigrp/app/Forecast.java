package fr.leptigrp.app;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.time.LocalDate;
import java.util.Arrays;
import java.util.HashMap;
import java.util.Map;

/** Prévisions détaillées d'une ville pour le widget « Météo détaillée » : mêmes données que la page météo de l'appli (src/lib/weather.ts) */
final class Forecast {
    /** Aujourd'hui compris */
    static final int DAYS = 14;
    static final String QUERY = "&timezone=auto&forecast_days=" + (DAYS + 1)
        + "&hourly=temperature_2m,apparent_temperature,precipitation_probability,precipitation,weather_code,wind_speed_10m,snowfall"
        + "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,snowfall_sum,sunrise,sunset,uv_index_max,wind_speed_10m_max,wind_gusts_10m_max,sunshine_duration";

    static final class Day {
        Wx w;
        final Wx[] sky = new Wx[24];
        /** Heure par heure ; NaN = inconnu */
        final double[] temp = nan(), feels = nan(), rain = nan(), wind = nan();
        double mm, snow, uv, windMax, gust, sunshine;
        /** Minutes depuis minuit ; -1 = inconnu */
        int sunrise, sunset;

        /** Heure de la valeur la plus haute, -1 si rien n'est connu */
        static int peak(double[] v) {
            int best = -1;
            for (int h = 0; h < 24; h++) if (!Double.isNaN(v[h]) && (best < 0 || v[h] > v[best])) best = h;
            return best;
        }
        /** Comme precipOf() : 0 pluie, 1 neige, 2 les deux */
        int falls(int h) {
            Wx x = sky[h];
            if (x != null && x.drops > 0) return x.snow ? 1 : x.mix ? 2 : 0;
            return temp[h] <= 0 ? 1 : 0;
        }
    }
    private static double[] nan() { double[] v = new double[24]; Arrays.fill(v, Double.NaN); return v; }

    final Map<LocalDate, Day> days = new HashMap<>();
    /** Décalage horaire de la ville, en secondes */
    int offset;

    /** Réponse d'Open-Meteo → prévisions ; null si absente ou illisible */
    static Forecast of(String raw) {
        if (raw == null) return null;
        Forecast f = new Forecast();
        try {
            JSONObject j = new JSONObject(raw), d = j.getJSONObject("daily"), h = j.getJSONObject("hourly");
            f.offset = j.optInt("utc_offset_seconds");
            JSONArray t = d.getJSONArray("time");
            for (int i = 0; i < t.length(); i++) {
                if (d.getJSONArray("weather_code").isNull(i)) continue;
                Day x = new Day();
                x.mm = or0(d, "precipitation_sum", i); x.snow = or0(d, "snowfall_sum", i);
                x.w = Wx.of(d.getJSONArray("weather_code").getInt(i), x.mm, x.snow);
                x.w.max = (int) Math.round(or0(d, "temperature_2m_max", i)); x.w.min = (int) Math.round(or0(d, "temperature_2m_min", i));
                x.uv = num(d, "uv_index_max", i); x.windMax = num(d, "wind_speed_10m_max", i); x.gust = num(d, "wind_gusts_10m_max", i); x.sunshine = num(d, "sunshine_duration", i);
                x.sunrise = minutes(d, "sunrise", i); x.sunset = minutes(d, "sunset", i);
                f.days.put(LocalDate.parse(t.getString(i)), x);
            }
            t = h.getJSONArray("time");
            for (int i = 0; i < t.length(); i++) {
                String at = t.getString(i);
                Day x = f.days.get(LocalDate.parse(at.substring(0, 10)));
                if (x == null) continue;
                int k = Integer.parseInt(at.substring(11, 13));
                x.temp[k] = num(h, "temperature_2m", i); x.feels[k] = num(h, "apparent_temperature", i);
                x.rain[k] = num(h, "precipitation_probability", i); x.wind[k] = num(h, "wind_speed_10m", i);
                if (!h.getJSONArray("weather_code").isNull(i)) x.sky[k] = Wx.of(h.getJSONArray("weather_code").getInt(i), or0(h, "precipitation", i) * 6, or0(h, "snowfall", i) * 6);
            }
        } catch (JSONException | RuntimeException e) { return null; }
        return f;
    }
    private static double num(JSONObject o, String k, int i) {
        JSONArray a = o.optJSONArray(k);
        return a == null || a.isNull(i) ? Double.NaN : a.optDouble(i, Double.NaN);
    }
    private static double or0(JSONObject o, String k, int i) { double v = num(o, k, i); return Double.isNaN(v) ? 0 : v; }
    private static int minutes(JSONObject o, String k, int i) {
        JSONArray a = o.optJSONArray(k);
        String s = a == null || a.isNull(i) ? "" : a.optString(i);
        return s.length() < 16 ? -1 : Integer.parseInt(s.substring(11, 13)) * 60 + Integer.parseInt(s.substring(14, 16));
    }
}

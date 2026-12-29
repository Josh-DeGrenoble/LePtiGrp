package fr.leptigrp.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.view.View;
import android.widget.RemoteViews;

import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Locale;

/** Widget 4 × 2 « Météo détaillée » : pluie, soleil, température ou vent, heure par heure, pour un des 14 prochains jours et une ville favorite */
public class MeteoWidget extends BaseWidget {
    static final String SET = "fr.leptigrp.app.SET";
    static final String[] TABS = {"Pluie", "Soleil", "Température", "Vent"};
    static final int RAIN = 0, SUN = 1, TEMP = 2, WIND = 3;
    static final int MAIN = 0, CITIES = 1, DAYS = 2;
    static final int MAX_CITIES = 6;
    private static final int[] TAB_ZONES = {R.id.t0, R.id.t1, R.id.t2, R.id.t3};
    private static final int[] CITY_ZONES = {R.id.c0, R.id.c1, R.id.c2, R.id.c3, R.id.c4, R.id.c5};
    private static final int[] PICK_ZONES = {R.id.p0, R.id.p1, R.id.p2, R.id.p3, R.id.p4, R.id.p5, R.id.p6, R.id.p7, R.id.p8, R.id.p9, R.id.p10, R.id.p11, R.id.p12, R.id.p13};

    /** Ce que ce widget affiche */
    static final class State {
        final int tab, screen;
        final List<Store.City> cities;
        final Store.City city;
        final Forecast forecast;

        State(Store s, int widget) {
            tab = s.tab(widget); screen = s.screen(widget); cities = s.cities(); city = s.cityOf(widget);
            forecast = city == null ? null : Forecast.of(s.forecast(city.key));
        }
        Forecast.Day day(Model m) { return forecast == null ? null : forecast.days.get(m.day(m.sel)); }
        /** Heure qu'il est dans la ville si le jour choisi y est en cours, sinon -1 */
        double now(Model m) {
            if (forecast == null) return -1;
            LocalDateTime t = LocalDateTime.ofInstant(Instant.now(), ZoneOffset.ofTotalSeconds(forecast.offset));
            return t.toLocalDate().equals(m.day(m.sel)) ? t.getHour() + t.getMinute() / 60.0 : -1;
        }
    }

    @Override int layout() { return R.layout.widget_meteo; }
    @Override int defaultHeight() { return 166; }
    @Override void draw(Draw d, Model m) { d.meteo(m, new State(m.store, m.widget)); }

    @Override public void onReceive(Context c, Intent i) {
        if (!SET.equals(i.getAction())) { super.onReceive(c, i); return; }
        int id = i.getIntExtra("widget", 0);
        String what = i.getStringExtra("what"), value = i.getStringExtra("value");
        if (what == null || value == null) return;
        new Store(c).meteo(id, what, value);
        redraw(c, AppWidgetManager.getInstance(c), id);
        if (what.equals("city")) Sync.ask(c, 0); else Sync.askIfOlder(c, 20 * 60_000);
    }

    private static void sets(Context c, RemoteViews v, int zone, int id, String what, Object value, String label) {
        // l'adresse rend chaque intention unique (sinon Android les confond)
        Intent i = new Intent(c, MeteoWidget.class).setAction(SET).setData(Uri.parse("widget://" + id + "/" + what + "/" + value))
            .putExtra("widget", id).putExtra("what", what).putExtra("value", String.valueOf(value));
        v.setOnClickPendingIntent(zone, PendingIntent.getBroadcast(c, 0, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        v.setContentDescription(zone, label);
        v.setViewVisibility(zone, View.VISIBLE);
    }

    @Override void zones(Context c, RemoteViews v, Model m, int id) {
        State s = new State(m.store, id);
        v.setViewVisibility(R.id.top, s.city == null ? View.VISIBLE : View.GONE);
        v.setViewVisibility(R.id.g_main, s.city != null && s.screen == MAIN ? View.VISIBLE : View.GONE);
        v.setViewVisibility(R.id.g_cities, s.city != null && s.screen == CITIES ? View.VISIBLE : View.GONE);
        v.setViewVisibility(R.id.g_days, s.city != null && s.screen == DAYS ? View.VISIBLE : View.GONE);
        if (s.city == null) { opens(c, v, R.id.top, "widget", "Choisir la ville de la météo"); return; }
        if (s.screen == CITIES) {
            sets(c, v, R.id.close_cities, id, "screen", MAIN, "Fermer");
            for (int i = 0; i < MAX_CITIES; i++) {
                if (i < s.cities.size()) { Store.City x = s.cities.get(i); sets(c, v, CITY_ZONES[i], id, "city", x.key, x.name + (x.key.equals(s.city.key) ? ", ville affichée" : "")); }
                else if (i == s.cities.size()) opens(c, v, CITY_ZONES[i], "widget", "Ajouter une ville");
                else v.setViewVisibility(CITY_ZONES[i], View.INVISIBLE);
            }
        } else if (s.screen == DAYS) {
            sets(c, v, R.id.close_days, id, "screen", MAIN, "Fermer");
            for (int i = 0; i < Forecast.DAYS; i++) sets(c, v, PICK_ZONES[i], id, "day", i, m.date(i));
        } else {
            sets(c, v, R.id.city, id, "screen", CITIES, s.city.name + ", changer de ville");
            sets(c, v, R.id.day, id, "screen", DAYS, m.date(m.sel) + ", changer de jour");
            opens(c, v, R.id.read, "meteo/" + m.day(m.sel), "Ouvrir la météo");
            opens(c, v, R.id.chart, "meteo/" + m.day(m.sel), describe(s, m));
            for (int k = -1; k <= 1; k += 2) {  // jour d'avant, jour d'après
                int zone = k < 0 ? R.id.prev : R.id.next, to = m.sel + k;
                if (to < 0 || to >= Forecast.DAYS) v.setViewVisibility(zone, View.INVISIBLE); else sets(c, v, zone, id, "day", to, m.date(to));
            }
            for (int i = 0; i < TABS.length; i++) sets(c, v, TAB_ZONES[i], id, "tab", i, TABS[i] + (i == s.tab ? ", affiché" : ""));
        }
    }
    private static String describe(State s, Model m) {
        String[] r = read(s, m);
        return TABS[s.tab] + (r == null ? "" : " : " + r[0] + ", " + r[1]);
    }

    /** Grand chiffre et précision : maintenant pour aujourd'hui, sinon la journée ; null sans prévisions */
    static String[] read(State s, Model m) {
        Forecast.Day d = s.day(m);
        if (d == null) return null;
        double at = s.now(m);
        int h = (int) Math.floor(at);
        switch (s.tab) {
            case RAIN: {
                int p = Forecast.Day.peak(d.rain);
                if (p < 0) return null;
                String max = Math.round(d.rain[p]) + " %", when = "à " + p + " h";
                if (h >= 0 && !Double.isNaN(d.rain[h])) return new String[]{Math.round(d.rain[h]) + " %", d.rain[p] < 1 ? "pas de pluie" : "max " + max + " " + when};
                // neige comptée en cm, le reste en mm d'eau
                double rain = Math.max(0, d.mm - d.snow * 10 / 7);
                String sum = d.snow >= .1 && d.snow >= rain / 10 ? number(d.snow) + " cm" : rain >= .1 ? number(rain) + " mm" : "";
                return new String[]{max, d.rain[p] < 1 ? "pas de pluie" : when + (sum.isEmpty() ? "" : " · " + sum)};
            }
            case SUN: {
                if (Double.isNaN(d.sunshine)) return null;
                long min = Math.round(d.sunshine / 60);
                return new String[]{min / 60 + " h " + String.format(Locale.ROOT, "%02d", min % 60), "de soleil" + (Double.isNaN(d.uv) ? "" : " · UV " + Math.round(d.uv))};
            }
            case TEMP:
                if (h >= 0 && !Double.isNaN(d.temp[h])) return new String[]{Math.round(d.temp[h]) + "°", Double.isNaN(d.feels[h]) ? "" : "ressenti " + Math.round(d.feels[h]) + "°"};
                return new String[]{d.w.max + "°", "min " + d.w.min + "°"};
            default: {
                String gust = Double.isNaN(d.gust) ? "" : "rafales " + Math.round(d.gust);
                if (h >= 0 && !Double.isNaN(d.wind[h])) return new String[]{Math.round(d.wind[h]) + " km/h", gust};
                return Double.isNaN(d.windMax) ? null : new String[]{Math.round(d.windMax) + " km/h", "max" + (gust.isEmpty() ? "" : " · " + gust)};
            }
        }
    }
    private static String number(double n) { return n < 10 ? String.format(Locale.FRANCE, "%.1f", n) : String.valueOf(Math.round(n)); }
}

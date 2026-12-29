package fr.leptigrp.app;

import static org.junit.Assert.*;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.net.Uri;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.RemoteViews;

import androidx.test.core.app.ApplicationProvider;

import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.Shadows;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.GraphicsMode;

import java.io.File;
import java.io.FileOutputStream;
import java.time.LocalDate;

/** Pose les vrais widgets dans une vue, les touche, et enregistre des images dans build/widgets/ */
@RunWith(RobolectricTestRunner.class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = 35, qualifiers = "fr-w411dp-h891dp-xxhdpi")
public class WidgetTest {
    private Context c;
    private Store s;
    private static final String TOKEN = "ab".repeat(32);

    @Before public void setup() { c = ApplicationProvider.getApplicationContext(); s = new Store(c); s.p.edit().clear().commit(); Holidays.on = false; }

    private static String day(int i) { return LocalDate.now().plusDays(i).toString(); }
    private static String ev(String id, String title, int day, Integer end, String time, String scope, boolean refused) {
        return "{\"id\":\"" + id + "\",\"title\":\"" + title + "\",\"day\":\"" + day(day) + "\",\"end_day\":" + (end == null ? "null" : "\"" + day(end) + "\"")
            + ",\"at_time\":" + (time == null ? "null" : "\"" + time + "\"") + ",\"repeat\":null,\"repeat_until\":null,\"scope\":\"" + scope + "\",\"refused\":" + refused + "}";
    }
    private void link(String extra) {
        Robolectric.buildActivity(LinkActivity.class, new Intent(Intent.ACTION_VIEW, Uri.parse("leptigrp://link?token=" + TOKEN + "&lat=45.19&lon=5.72&city=Grenoble&c1=%231a8cc2&c2=%232f7d5b&c3=%23d4901a&on1=%23ffffff" + extra))).create();
    }
    private void data() {
        StringBuilder t = new StringBuilder(), code = new StringBuilder(), mm = new StringBuilder(), snow = new StringBuilder();
        String[] days = {"sssssssssssssssrrrrrrrro", "ssssssssssssssssssssssss", "nnnnnnnnnnnnnnnnnnnnnnnn", "nnnnnnnnnnffffffffffffff", "ffffffffffffffnnnnnnnnnn", "nnnnnnnnnnnrrrrrrsssssss", "ssssssssssssssrrssssssss"};
        for (int d = 0; d < 7; d++) for (int h = 0; h < 24; h++) {
            char k = days[d].charAt(h);
            t.append(",\"").append(day(d)).append(String.format("T%02d:00\"", h));
            code.append(',').append(k == 's' ? 0 : k == 'n' ? 3 : k == 'r' ? 61 : k == 'f' ? 73 : 95);
            mm.append(',').append(k == 's' || k == 'n' ? 0 : 1); snow.append(',').append(k == 'f' ? .7 : 0);
        }
        StringBuilder dd = new StringBuilder();
        for (int d = 0; d < 7; d++) dd.append(",\"").append(day(d)).append('"');
        String w = "{\"daily\":{\"time\":[" + dd.substring(1) + "],\"weather_code\":[2,0,3,73,73,61,80],\"temperature_2m_max\":[9,8,6,2,1,5,7],\"temperature_2m_min\":[2,0,1,-2,-3,1,2],\"precipitation_sum\":[0,0,0,8,8,8,2],\"snowfall_sum\":[0,0,0,5.6,5.6,0,0]},"
            + "\"hourly\":{\"time\":[" + t.substring(1) + "],\"weather_code\":[" + code.substring(1) + "],\"precipitation\":[" + mm.substring(1) + "],\"snowfall\":[" + snow.substring(1) + "]}}";
        s.p.edit().putString("weather", w).putLong("weather_at", System.currentTimeMillis()).putString("events", "[" + String.join(",",
            ev("e1", "Raclette", 0, null, "19:30", "conv", false), ev("e2", "Cinéma", 1, null, "16:00", "solo", false),
            ev("e3", "Week-end ski", 2, 4, null, "friends", false), ev("e4", "Dentiste", 3, null, "09:15", "solo", false),
            ev("e5", "Courses du réveillon avec toute la bande", 5, null, "10:00", "solo", false), ev("e6", "Réveillon", 5, null, "20:00", "conv", false), ev("e7", "Feu d'artifice", 5, null, "23:45", "friends", true)) + "]").commit();
    }

    private View show(BaseWidget w, int id, int wd, int hd, String name) throws Exception {
        RemoteViews v = w.views(c, id, wd, hd);
        float dp = c.getResources().getDisplayMetrics().density;
        FrameLayout host = new FrameLayout(c);
        View x = v.apply(c, host);
        plug(x);
        host.addView(x);
        Robolectric.setupActivity(Activity.class).setContentView(host);  // l'horloge ne s'écrit qu'une fois affichée
        host.measure(View.MeasureSpec.makeMeasureSpec(Math.round(wd * dp), View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(Math.round(hd * dp), View.MeasureSpec.EXACTLY));
        host.layout(0, 0, host.getMeasuredWidth(), host.getMeasuredHeight());
        Bitmap b = Bitmap.createBitmap(host.getWidth(), host.getHeight(), Bitmap.Config.ARGB_8888);
        host.draw(new Canvas(b));
        File out = new File("build/widgets/" + name + ".png");
        out.getParentFile().mkdirs();
        try (FileOutputStream f = new FileOutputStream(out)) { b.compress(Bitmap.CompressFormat.PNG, 100, f); }
        return x;
    }
    private Intent clicked(View root, int zone) {
        Shadows.shadowOf((android.app.Application) c).clearNextStartedActivities();
        root.findViewById(zone).performClick();
        return Shadows.shadowOf((android.app.Application) c).getNextStartedActivity();
    }

    @Test public void journee() throws Exception {
        link(""); data();
        View v = show(new DayWidget(), 1, 380, 166, "jour-clair");
        assertEquals("https://le-pti-grp.vercel.app/calendar/e1", clicked(v, R.id.e0).getDataString());
        assertEquals("https://le-pti-grp.vercel.app/meteo/" + day(0), clicked(v, R.id.top).getDataString());
        assertEquals(View.GONE, v.findViewById(R.id.e1).getVisibility());
        // toucher le 6e jour : le widget change de jour, rien ne s'ouvre
        assertNull(clicked(v, R.id.d5));
        s.select(1, 5);
        assertEquals(5, s.selected(1)); assertEquals(0, s.selected(2));
        v = show(new DayWidget(), 1, 380, 166, "jour-choisi");
        assertEquals("https://le-pti-grp.vercel.app/calendar/e5", clicked(v, R.id.e0).getDataString());
        assertEquals("https://le-pti-grp.vercel.app/calendar?day=" + day(5), clicked(v, R.id.e1).getDataString());
        s.select(1, 3); show(new DayWidget(), 1, 380, 166, "jour-neige");
        s.select(1, 6); show(new DayWidget(), 1, 300, 130, "jour-petit");
        show(new DayWidget(), 1, 390, 230, "jour-haut");
    }
    private String url(View v, int zone) { return clicked(v, zone).getDataString().replace("https://le-pti-grp.vercel.app/", ""); }
    private int count(View v) { return ((android.widget.ListView) v.findViewById(R.id.events)).getAdapter().getCount(); }
    @Test public void grand() throws Exception {
        link("&glass=black"); data();
        // seulement les événements du jour choisi, jamais ceux des jours suivants
        View v = show(new BigWidget(), 3, 380, 252, "grand-noir");
        assertEquals("calendar/e1", url(v, R.id.e0)); assertEquals("calendar/e1", url(v, R.id.e2));
        assertEquals(View.GONE, v.findViewById(R.id.e1).getVisibility()); assertEquals(View.GONE, v.findViewById(R.id.e3).getVisibility());
        assertEquals(View.GONE, v.findViewById(R.id.back).getVisibility()); assertEquals(View.GONE, v.findViewById(R.id.events).getVisibility());
        assertEquals("meteo/" + day(0), url(v, R.id.top));
        // les trois boutons sont là même avec un événement
        assertEquals("calendar/new?day=" + day(0), url(v, R.id.n0)); assertEquals("?rappel=" + day(0), url(v, R.id.n1)); assertEquals("?photo=1", url(v, R.id.n2));
        s.select(3, 3);  // 2 événements : l'un au-dessus de l'autre
        v = show(new BigWidget(), 3, 380, 252, "grand-2");
        assertEquals("calendar/e3", url(v, R.id.e0)); assertEquals("calendar/e4", url(v, R.id.e2));
        s.select(3, 6);
        v = show(new BigWidget(), 3, 380, 252, "grand-vide");
        assertEquals("calendar/new?day=" + day(6), url(v, R.id.n0)); assertEquals("calendar?day=" + day(6), url(v, R.id.e0));
        assertEquals("Rien de prévu ce jour", v.findViewById(R.id.e0).getContentDescription());
        s.select(3, 5);  // 3 événements : 2 colonnes
        v = show(new BigWidget(), 3, 380, 252, "grand-choisi");
        assertEquals("calendar/e7", url(v, R.id.e2)); assertEquals("calendar?day=" + day(5), url(v, R.id.e3));
        s.select(3, 6); show(new BigWidget(), 3, 300, 190, "grand-petit");
        s.select(3, 0);
        link("&glass=white"); busy(4);
        v = show(new BigWidget(), 3, 380, 252, "grand-4-blanc");
        assertEquals("calendar/e4", url(v, R.id.e3)); assertEquals(View.GONE, v.findViewById(R.id.events).getVisibility());
    }
    @Test public void grandDefile() throws Exception {
        link("&glass=black"); busy(6);
        android.os.Bundle o = new android.os.Bundle();
        int id = pose(BigWidget.class, R.layout.widget_big);
        o.putInt(android.appwidget.AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 380); o.putInt(android.appwidget.AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 252);
        android.appwidget.AppWidgetManager.getInstance(c).updateAppWidgetOptions(id, o);
        EventRows rows = new EventRows(c, id, LocalDate.now());
        rows.onDataSetChanged();
        assertEquals(3, rows.getCount()); assertArrayEquals(new int[]{380, 252}, rows.size);
        fill = rows;
        View v = show(new BigWidget(), id, 380, 252, "grand-6-noir");
        android.widget.ListView l = v.findViewById(R.id.events);
        assertEquals(View.VISIBLE, l.getVisibility()); assertEquals(3, count(v)); assertEquals(View.GONE, v.findViewById(R.id.e0).getVisibility());
        View first = l.getChildAt(0);
        float dp = c.getResources().getDisplayMetrics().density;
        assertEquals(23, first.getHeight() / dp, 1); assertEquals(first.getHeight(), first.findViewById(R.id.e0).getHeight());
        // toucher un événement complète l'intention du modèle avec son adresse
        Intent i = OpenActivity.open(c, "").setData(null);
        i.fillIn(new Intent().setData(Uri.parse("https://le-pti-grp.vercel.app/calendar/e1")), 0);
        assertEquals("https://le-pti-grp.vercel.app/calendar/e1", i.getDataString());
        assertTrue(l.canScrollList(1)); l.scrollListBy(first.getHeight()); assertFalse(l.canScrollList(1));
        fill = null;
        assertNull(rows.getViewAt(3));
    }
    @Test public void anniversairesEtFetes() throws Exception {
        link("&theme=light&c5=%23112233"); data();
        assertEquals(0xff112233, s.color("c5", "#8b94a3"));
        LocalDate d = LocalDate.now();
        org.json.JSONObject r = new org.json.JSONObject("{\"linked\":true,\"events\":[" + ev("e1", "Raclette", 0, null, "19:30", "conv", false) + "],\"birthdays\":[{\"day\":" + d.getDayOfMonth() + ",\"month\":" + d.getMonthValue() + ",\"year\":1990,\"title\":\"Mon anniversaire\"},"
            + "{\"day\":" + d.getDayOfMonth() + ",\"month\":" + d.getMonthValue() + ",\"year\":null,\"title\":\"Anniv de Léa\"}]}");
        s.p.edit().putString("events", Sync.events(r)).commit();
        java.util.List<Days.Event> evs = Days.on(new Model(s, 3).events, d);
        assertEquals(3, evs.size()); assertEquals("Mon anniversaire", evs.get(0).title); assertEquals((d.getYear() - 1990) + " ans", Days.when(evs.get(0), d)); assertEquals("", Days.when(evs.get(1), d));
        View v = show(new BigWidget(), 3, 380, 252, "grand-anniversaire");
        assertEquals("calendar?day=" + d, url(v, R.id.e0)); assertEquals("calendar/e1", url(v, R.id.e2));
        // serveur pas encore à jour (widget.sql) : les événements seuls
        r.remove("birthdays"); assertEquals(r.getJSONArray("events").toString(), Sync.events(r));
        // prochaine fête, après les événements du jour
        Holidays.on = true;
        Days.Event h = Holidays.between(d.plusDays(1), d.plusDays(120)).get(0);
        int at = (int) (h.day.toEpochDay() - d.toEpochDay());
        s.p.edit().putString("events", "[" + ev("e1", "Courses", at, null, "10:00", "solo", false) + "]").commit();
        s.saveWeek(d.plusDays(Math.floorDiv(at, 7) * 7L), "[" + ev("e1", "Courses", at, null, "10:00", "solo", false) + "]");
        s.select(3, at);
        v = show(new BigWidget(), 3, 380, 252, "grand-fete");
        assertEquals("calendar/e1", url(v, R.id.e0)); assertEquals("calendar?day=" + h.day, url(v, R.id.e2)); assertEquals(h.title, v.findViewById(R.id.e2).getContentDescription());
    }
    @Test public void semaines() throws Exception {
        link("&theme=light"); data();
        s.select(3, 7);  // pas encore reçue : on le dit, sans écrire que rien n'est prévu
        View v = show(new BigWidget(), 3, 380, 252, "grand-attente");
        assertTrue(new Model(s, 3, true).loading); assertEquals("Chargement", v.findViewById(R.id.e0).getContentDescription());
        s.saveWeek(LocalDate.now().plusDays(7), "[" + ev("n1", "Dentiste", 7, null, "09:15", "solo", false) + "," + ev("n2", "Week-end à Lyon", 11, 14, null, "friends", false) + "]");
        v = show(new BigWidget(), 3, 380, 252, "grand-suivante");
        assertEquals("calendar/n1", url(v, R.id.e0)); assertEquals(View.VISIBLE, v.findViewById(R.id.back).getVisibility());
        assertEquals("calendar?day=" + day(7), url(v, R.id.top));  // au-delà des prévisions
        s.saveWeek(LocalDate.now().minusDays(7), "[" + ev("p1", "Réveillon", -4, null, "20:00", "conv", false) + "]");
        s.select(3, -4);
        Model m = new Model(s, 3, true);
        assertEquals(-1, m.week); assertEquals(LocalDate.now().minusDays(7), m.col(0));
        v = show(new BigWidget(), 3, 380, 252, "grand-passee");
        assertEquals("calendar/p1", url(v, R.id.e0));
        // les autres widgets restent sur les prochains jours
        assertEquals(0, new Model(s, 3).sel); assertEquals(0, new Model(s, 3).week);
        // délié ou changé de compte : ces semaines sont oubliées
        link(""); assertFalse(s.hasWeek(LocalDate.now().plusDays(7)));
        int id = pose(BigWidget.class, R.layout.widget_big);
        new BigWidget().onReceive(c, new Intent(BaseWidget.SELECT).putExtra("widget", id).putExtra("day", 9));
        assertEquals(9, s.offset(id));
    }
    private void busy(int n) {
        data();
        String[] all = {ev("e1", "Marché de Noël", 0, null, "10:30", "friends", false), ev("e2", "Resto", 0, null, "12:30", "solo", false),
            ev("e3", "Courses", 0, null, "17:00", "solo", false), ev("e4", "Raclette", 0, null, "20:30", "conv", false), ev("e5", "Film", 0, null, "20:30", "solo", false), ev("e6", "Vaisselle", 0, null, "23:00", "conv", true)};
        s.p.edit().putString("events", "[" + String.join(",", java.util.Arrays.copyOf(all, n)) + "," + ev("e9", "Week-end ski", 2, 4, null, "friends", false) + "]").commit();
    }
    @Test public void grandPasRelie() throws Exception {
        View v = show(new BigWidget(), 3, 380, 252, "grand-pas-relie");
        assertEquals("widget?new=1", url(v, R.id.e0)); assertEquals("widget?new=1", url(v, R.id.e2)); assertEquals("widget", url(v, R.id.top));
    }
    @Test public void fonds() throws Exception {
        for (String g : new String[]{"theme", "black", "white"}) {
            link("&theme=light&glass=" + g); data();
            show(new BigWidget(), 3, 380, 252, "fond-4x3-" + g); show(new DayWidget(), 1, 380, 166, "fond-4x2-" + g); show(new WeekWidget(), 2, 380, 92, "fond-4x1-" + g);
        }
    }
    @Test public void semaine() throws Exception {
        link(""); data();
        View v = show(new WeekWidget(), 2, 380, 92, "semaine-clair");
        assertEquals("https://le-pti-grp.vercel.app/calendar?day=" + day(3), clicked(v, R.id.d3).getDataString());
        show(new WeekWidget(), 2, 300, 62, "semaine-petit");
    }
    @Test public void sombre() throws Exception {
        link("&theme=dark"); data();
        show(new DayWidget(), 1, 380, 166, "jour-sombre"); show(new WeekWidget(), 2, 380, 92, "semaine-sombre");
    }
    @Test @Config(qualifiers = "+night") public void autoSuitLeTelephone() throws Exception {
        link("&theme=auto"); data();
        View v = show(new DayWidget(), 1, 380, 166, "jour-auto-nuit");
        assertEquals(View.GONE, v.findViewById(R.id.img_light).getVisibility());
        assertEquals(View.VISIBLE, v.findViewById(R.id.img_dark).getVisibility());
    }
    @Test public void pasRelie() throws Exception {
        View v = show(new DayWidget(), 1, 380, 166, "jour-pas-relie");
        assertEquals("https://le-pti-grp.vercel.app/widget?new=1", clicked(v, R.id.e0).getDataString());
        show(new WeekWidget(), 2, 380, 92, "semaine-pas-relie");
    }
    @Test public void lienVerifie() {
        link("&theme=dark");
        assertEquals(TOKEN, s.token()); assertTrue(s.hasCity()); assertEquals("dark", s.theme());
        // mise à jour sans jeton ni ville : le jeton reste, la météo s'arrête
        Robolectric.buildActivity(LinkActivity.class, new Intent(Intent.ACTION_VIEW, Uri.parse("leptigrp://link?theme=light"))).create();
        assertEquals(TOKEN, s.token()); assertFalse(s.hasCity()); assertEquals("light", s.theme());
        Robolectric.buildActivity(LinkActivity.class, new Intent(Intent.ACTION_VIEW, Uri.parse("leptigrp://link?token=x%22&c1=rouge&lat=a&lon=b&theme=zz"))).create();
        assertEquals(TOKEN, s.token()); assertFalse(s.hasCity()); assertEquals("light", s.theme());
    }

    @Test public void ajoutDirect() {
        org.robolectric.shadows.ShadowAppWidgetManager m = Shadows.shadowOf(android.appwidget.AppWidgetManager.getInstance(c));
        m.setRequestPinAppWidgetSupported(true);
        Activity a = Robolectric.buildActivity(LinkActivity.class, new Intent(Intent.ACTION_VIEW, Uri.parse("leptigrp://link?token=" + TOKEN + "&add=week"))).setup().get();
        assertEquals(TOKEN, s.token());
        assertFalse(a.isFinishing());  // reste au premier plan pendant la demande
        assertEquals(1, android.appwidget.AppWidgetManager.getInstance(c).getAppWidgetIds(new android.content.ComponentName(c, WeekWidget.class)).length);
        m.setRequestPinAppWidgetSupported(false);
        a = Robolectric.buildActivity(LinkActivity.class, new Intent(Intent.ACTION_VIEW, Uri.parse("leptigrp://link?token=" + TOKEN + "&add=day"))).setup().get();
        assertTrue(a.isFinishing());
        assertTrue(org.robolectric.shadows.ShadowToast.getTextOfLatestToast().contains("Widgets > LePtiGrp"));
    }

    // ---------- Pense-bête ----------
    private static final String L1 = "11111111-1111-1111-1111-111111111111", L2 = "22222222-2222-2222-2222-222222222222";
    private static String item(int id, String text, String qty, String cat, boolean mine, boolean done) {
        return "{\"id\":" + id + ",\"text\":\"" + text + "\",\"qty\":" + (qty == null ? "null" : "\"" + qty + "\"") + ",\"cat\":" + (cat == null ? "null" : "\"" + cat + "\"") + ",\"mine\":" + mine + ",\"done\":" + done + "}";
    }
    private static org.json.JSONArray lists() throws Exception {
        return new org.json.JSONArray("[{\"id\":\"" + L1 + "\",\"name\":\"Courses du réveillon\",\"items\":[" + String.join(",",
            item(1, "🥖 Baguettes", "3", null, false, false), item(2, "🥂 Crémant", "4 bouteilles", null, true, true), item(3, "🧀 Fromage à raclette", "1,5 kg", null, false, false),
            item(4, "🦪 Huîtres", null, null, false, true), item(5, "🥔 Pommes de terre", "2 kg", null, false, false), item(6, "🍫 Chocolats", null, null, false, false)) + "]},"
            + "{\"id\":\"" + L2 + "\",\"name\":\"Week-end ski\",\"items\":[" + String.join(",", item(7, "Forfaits", null, "À réserver", false, false), item(8, "Crème solaire", null, "Valise", false, false)) + "]}]");
    }
    /** Le lanceur remplit la liste avec ListService : ici on branche ses lignes directement */
    private View showList(int id, int wd, int hd, String name) throws Exception {
        ListService.Rows rows = new ListService.Rows(c, id);
        rows.onDataSetChanged();
        fill = rows;
        try { return show(new ListWidget(), id, wd, hd, name); } finally { fill = null; }
    }
    private android.widget.RemoteViewsService.RemoteViewsFactory fill;
    private void plug(View x) {
        android.widget.ListView l = x.findViewById(R.id.items);
        if (l == null) l = x.findViewById(R.id.events);
        if (l == null || fill == null) return;
        android.widget.RemoteViewsService.RemoteViewsFactory rows = fill;
        l.setAdapter(new android.widget.BaseAdapter() {
            @Override public int getCount() { return rows.getCount(); }
            @Override public Object getItem(int i) { return i; }
            @Override public long getItemId(int i) { return rows.getItemId(i); }
            @Override public View getView(int i, View old, android.view.ViewGroup p) { return rows.getViewAt(i).apply(c, p); }
        });
    }
    private ListService.Rows rows(int id) { ListService.Rows r = new ListService.Rows(c, id); r.onDataSetChanged(); return r; }

    @Test public void penseBete() throws Exception {
        assertEquals("widget?new=1", url(showList(5, 380, 252, "liste-pas-reliee"), R.id.top));
        link("&theme=light");
        assertEquals("widget?pick=5", url(showList(5, 380, 252, "liste-a-choisir"), R.id.body));
        s.setList(5, L1);
        showList(5, 380, 252, "liste-chargement");
        Thread.sleep(5);
        s.saveLists(lists(), new org.json.JSONObject());
        View v = showList(5, 380, 252, "liste-clair");
        assertEquals("notes/" + L1, url(v, R.id.top)); assertEquals("notes/" + L1 + "?edit=1", url(v, R.id.add));
        assertEquals(6, rows(5).getCount());  // pas de catégorie : aucun titre
        s.setList(6, L2);
        assertEquals(4, rows(6).getCount());
        showList(6, 380, 252, "liste-categories"); showList(5, 180, 200, "liste-petite");
        // liste supprimée, ou plus accessible : on propose d'en choisir une autre
        Thread.sleep(5);
        s.saveLists(new org.json.JSONArray(), new org.json.JSONObject());
        assertEquals("widget?pick=5", url(showList(5, 380, 252, "liste-disparue"), R.id.top));
        s.forget(5); assertNull(s.listId(5));
    }
    @Test public void cocher() throws Exception {
        link(""); s.setList(5, L1); s.saveLists(lists(), new org.json.JSONObject());
        assertEquals(2, s.list(5).done);
        // cochée tout de suite, avant toute réponse du serveur ; elle descend sous ce qui reste à prendre
        s.check(1, true);
        assertTrue(s.list(5).items.get(0).mine); assertEquals(3, s.list(5).done);
        assertEquals(3, rows(5).getItemId(0));
        // retouchée pendant l'envoi : la réponse à l'ancien état ne l'efface pas
        org.json.JSONObject sent = s.checks();
        s.check(1, false);
        s.saveLists(new org.json.JSONArray(lists().toString().replace("\"id\":1,", "\"id\":1,\"x\":0,")), sent);
        assertFalse(s.list(5).items.get(0).mine); assertEquals(1, s.checks().length());
        s.saveLists(lists(), s.checks());
        assertEquals(0, s.checks().length());
        // pris par quelqu'un d'autre : barré, mais ma case reste vide
        assertTrue(s.list(5).items.get(3).done); assertFalse(s.list(5).items.get(3).mine);
        // toucher une ligne = intention du modèle + son élément
        new ListWidget().onReceive(c, new Intent(ListWidget.CHECK).putExtra("item", 5L).putExtra("on", true));
        assertTrue(s.checks().getBoolean("5"));
    }
    @Test public void choisirLaListe() {
        org.robolectric.shadows.ShadowAppWidgetManager m = Shadows.shadowOf(android.appwidget.AppWidgetManager.getInstance(c));
        m.setRequestPinAppWidgetSupported(true);
        Robolectric.buildActivity(LinkActivity.class, new Intent(Intent.ACTION_VIEW, Uri.parse("leptigrp://link?token=" + TOKEN + "&add=list&list=" + L1))).setup();
        int id = BaseWidget.ids(c, ListWidget.class)[0];
        new ListWidget().onUpdate(c, android.appwidget.AppWidgetManager.getInstance(c), new int[]{id});
        assertEquals(L1, s.listId(id));
        s.takeNextList(99);
        assertNull(s.listId(99));  // le choix ne sert qu'une fois
        link("&list=" + L2 + "&widget=" + id); assertEquals(L2, s.listId(id));
        link("&list=pas-un-id&widget=" + id); assertEquals(L2, s.listId(id));
        link("&list=" + L1 + "&widget=99"); assertNull(s.listId(99));
    }

    // ---------- Météo détaillée ----------
    /** 15 jours de prévisions ; le 2e jour il neige, les 3 derniers n'ont pas de risque de pluie heure par heure */
    private static String forecast() throws Exception {
        org.json.JSONObject h = new org.json.JSONObject(), d = new org.json.JSONObject();
        String[] hk = {"time", "temperature_2m", "apparent_temperature", "precipitation_probability", "precipitation", "weather_code", "wind_speed_10m", "snowfall"};
        String[] dk = {"time", "weather_code", "temperature_2m_max", "temperature_2m_min", "precipitation_sum", "snowfall_sum", "sunrise", "sunset", "uv_index_max", "wind_speed_10m_max", "wind_gusts_10m_max", "sunshine_duration"};
        for (String k : hk) h.put(k, new org.json.JSONArray());
        for (String k : dk) d.put(k, new org.json.JSONArray());
        int[] rain = {0, 0, 0, 0, 0, 0, 0, 0, 5, 5, 5, 10, 20, 45, 60, 75, 85, 80, 65, 40, 25, 10, 5, 5}, codes = {61, 73, 0, 2, 3, 0, 80, 3, 2, 0, 61, 95, 3, 2, 0};
        for (int i = 0; i < 15; i++) {
            boolean snow = i == 1, wet = codes[i] >= 61;
            Object[] dv = {day(i), codes[i], 9 - i % 4 * 2, 2 - i % 3 * 2, snow ? 8 : wet ? 6.4 : 0, snow ? 5.6 : 0, day(i) + "T08:16", day(i) + "T16:58", 1.2, 32, 41, 11400};
            for (int k = 0; k < dk.length; k++) d.getJSONArray(dk[k]).put(dv[k]);
            for (int x = 0; x < 24; x++) {
                int p = wet ? rain[x] : 0;
                Object[] hv = {day(i) + String.format("T%02d:00", x), (snow ? -5 : 0) + 5.5 - 3.5 * Math.cos((x - 2) * Math.PI / 12), (snow ? -8 : -3) + 5.5 - 3.5 * Math.cos((x - 2) * Math.PI / 12), i > 11 ? org.json.JSONObject.NULL : p,
                    p > 40 ? .9 : 0, p > 40 ? codes[i] : x < 8 ? 3 : x < 11 ? 2 : x < 14 ? 0 : 3, 8 + 24 * Math.exp(-Math.pow((x - 16) / 5.0, 2)), snow && p > 40 ? .63 : 0};
                for (int k = 0; k < hk.length; k++) h.getJSONArray(hk[k]).put(hv[k]);
            }
        }
        return new org.json.JSONObject().put("utc_offset_seconds", java.util.TimeZone.getDefault().getOffset(System.currentTimeMillis()) / 1000).put("daily", d).put("hourly", h).toString();
    }
    private int pose(Class<? extends BaseWidget> k, int layout) { return Shadows.shadowOf(android.appwidget.AppWidgetManager.getInstance(c)).createWidget(k, layout); }
    private static final String CITIES = "&cities=" + Uri.encode("[[\"Grenoble\",\"45.19\",\"5.72\"],[\"Lyon\",\"45.75\",\"4.85\"],[\"Annecy\",\"45.9\",\"6.13\"],[\"Marseille\",\"43.3\",\"5.38\"]]");
    private void touch(int id, String what, Object value) { new MeteoWidget().onReceive(c, new Intent(MeteoWidget.SET).putExtra("widget", id).putExtra("what", what).putExtra("value", String.valueOf(value))); }

    @Test public void meteo() throws Exception {
        int id = pose(MeteoWidget.class, R.layout.widget_meteo);
        assertEquals("widget", url(show(new MeteoWidget(), id, 380, 166, "meteo-sans-ville"), R.id.top));
        link(CITIES);
        show(new MeteoWidget(), id, 380, 166, "meteo-attente");
        s.saveForecast("45.19,5.72", forecast());
        View v = show(new MeteoWidget(), id, 380, 166, "meteo-pluie");
        assertEquals("meteo/" + day(0), url(v, R.id.chart));
        assertTrue(String.valueOf(v.findViewById(R.id.chart).getContentDescription()).startsWith("Pluie : "));
        // flèches : pas de jour avant aujourd'hui, ni après le 14e
        assertEquals(View.INVISIBLE, v.findViewById(R.id.prev).getVisibility());
        assertEquals(new Model(s, id).date(1), v.findViewById(R.id.next).getContentDescription());
        String[] order = {"Pluie", "Soleil", "Température", "Vent"};
        for (int i = 0; i < 4; i++) {
            touch(id, "tab", i); assertEquals(i, s.tab(id)); assertEquals(order[i], MeteoWidget.TABS[i]);
            show(new MeteoWidget(), id, 380, 166, "meteo-onglet-" + i);
            show(new MeteoWidget(), id, 300, 130, "meteo-petit-" + i);
        }
        // ville : les favorites, puis « + Ajouter » ; le choix ne touche que ce widget
        touch(id, "screen", MeteoWidget.CITIES);
        v = show(new MeteoWidget(), id, 380, 166, "meteo-villes");
        assertEquals(View.VISIBLE, v.findViewById(R.id.g_cities).getVisibility()); assertEquals(View.GONE, v.findViewById(R.id.g_main).getVisibility());
        assertEquals("Lyon", v.findViewById(R.id.c1).getContentDescription()); assertEquals("widget", url(v, R.id.c4)); assertEquals(View.INVISIBLE, v.findViewById(R.id.c5).getVisibility());
        touch(id, "city", "45.75,4.85");
        assertEquals("Lyon", s.cityOf(id).name); assertEquals("Grenoble", s.cityOf(99).name); assertEquals(MeteoWidget.MAIN, s.screen(id));
        // plus en favorite : retour à la ville de l'appli
        link("&cities=" + Uri.encode("[[\"Grenoble\",\"45.19\",\"5.72\"],[\"Faux\",\"x\",\"1\"]]"));
        assertEquals("Grenoble", s.cityOf(id).name); assertEquals(1, s.cities().size());
    }
    @Test public void meteoDeuxSemaines() throws Exception {
        int id = pose(MeteoWidget.class, R.layout.widget_meteo);
        link(CITIES + "&glass=black"); s.saveForecast("45.19,5.72", forecast());
        touch(id, "screen", MeteoWidget.DAYS);
        View v = show(new MeteoWidget(), id, 380, 166, "meteo-jours");
        for (int z : new int[]{R.id.p0, R.id.p6, R.id.p7, R.id.p13}) assertTrue(v.findViewById(z).getWidth() > 0 && v.findViewById(z).hasOnClickListeners());
        touch(id, "day", 13);
        assertEquals(13, s.selected(id)); assertEquals(MeteoWidget.MAIN, s.screen(id));
        v = show(new MeteoWidget(), id, 380, 166, "meteo-jour-13");  // pas encore de risque de pluie si loin
        assertEquals("meteo/" + day(13), url(v, R.id.chart));
        assertEquals(View.INVISIBLE, v.findViewById(R.id.next).getVisibility()); assertEquals(new Model(s, id).date(12), v.findViewById(R.id.prev).getContentDescription());
        touch(id, "tab", MeteoWidget.TEMP); show(new MeteoWidget(), id, 380, 166, "meteo-jour-13-temp");
        touch(id, "tab", MeteoWidget.RAIN); touch(id, "day", 1);
        show(new MeteoWidget(), id, 380, 166, "meteo-neige"); show(new MeteoWidget(), id, 390, 230, "meteo-haut");
        MeteoWidget.State st = new MeteoWidget.State(s, id);
        assertArrayEquals(new String[]{"85 %", "à 16 h · 5,6 cm"}, MeteoWidget.read(st, new Model(s, id)));
        // réponse illisible : rien n'est inventé
        assertNull(Forecast.of("{}")); assertNull(Forecast.of(null));
        s.saveForecast("1,2", "{}"); s.cleanForecasts();
        assertNull(s.forecast("1,2")); assertNotNull(s.forecast("45.19,5.72"));
    }

    @Test public void lieuDeLaMeteo() throws Exception {
        link("&glass=black"); data();
        assertEquals("Grenoble", new Model(s, 3).cityName);
        s.p.edit().putString("city", "Saint-Remy-en-Bouzemont-Saint-Genest-et-Isson").commit(); show(new BigWidget(), 3, 340, 236, "grand-lieu-long");
        s.p.edit().remove("city").commit(); show(new BigWidget(), 3, 380, 252, "grand-sans-lieu");  // réglages envoyés par une ancienne version
        Robolectric.buildActivity(LinkActivity.class, new Intent(Intent.ACTION_VIEW, Uri.parse("leptigrp://link?token=" + TOKEN))).create();  // météo coupée
        assertEquals("", new Model(s, 3).cityName);
    }

    /** Aperçus de Paramètres > Widgets (public/widgets/) et du choix de widgets d'Android : 10 h 08, journée type */
    @Test public void apercus() throws Exception {
        java.util.TimeZone old = java.util.TimeZone.getDefault();
        java.time.LocalTime utc = java.time.LocalTime.now(java.time.ZoneOffset.UTC);
        int off = Math.floorMod(608 - utc.getHour() * 60 - utc.getMinute() + 720, 1440) - 720;
        java.util.TimeZone.setDefault(java.util.TimeZone.getTimeZone(String.format("GMT%s%02d:%02d", off < 0 ? "-" : "+", Math.abs(off) / 60, Math.abs(off) % 60)));
        android.os.SystemClock.setCurrentTimeMillis(java.time.Instant.now().toEpochMilli());  // sinon l'horloge de Robolectric part de 1970
        try {
            for (String k : new String[]{"light", "dark", "black", "white"}) {
                link("&theme=" + (k.equals("dark") ? "dark" : "light") + "&glass=" + (k.equals("black") || k.equals("white") ? k : "theme")); data();
                s.setList(5, L1); s.saveLists(lists(), new org.json.JSONObject());
                show(new BigWidget(), 3, 380, 252, "apercu-big-" + k); show(new DayWidget(), 1, 380, 166, "apercu-day-" + k);
                s.saveForecast("45.19,5.72", forecast()); show(new MeteoWidget(), 7, 380, 166, "apercu-meteo-" + k);
                show(new WeekWidget(), 2, 380, 92, "apercu-week-" + k); showList(5, 380, 252, "apercu-list-" + k);
            }
        } finally { java.util.TimeZone.setDefault(old); }
    }
}

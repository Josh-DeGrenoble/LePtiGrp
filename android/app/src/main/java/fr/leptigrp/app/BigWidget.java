package fr.leptigrp.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.util.TypedValue;
import android.view.View;
import android.widget.RemoteViews;

import java.time.LocalTime;
import java.util.List;

/** Widget 4 × 3 « Heure + météo + calendrier » : heure, météo du jour choisi, semaine (flèches pour en changer), événements du jour, trois boutons */
public class BigWidget extends BaseWidget {
    private static final int[] EVENTS = {R.id.e0, R.id.e1, R.id.e2, R.id.e3};
    private static final int MAX = 371;  // jours, dans chaque sens

    @Override int layout() { return R.layout.widget_big; }
    @Override int defaultHeight() { return 252; }
    @Override void draw(Draw d, Model m) { d.big(m, LocalTime.now()); }
    @Override Model model(Store s, int id) { return new Model(s, id, true); }

    @Override void redraw(Context c, AppWidgetManager m, int id) {
        super.redraw(c, m, id);
        m.notifyAppWidgetViewDataChanged(id, R.id.events);
    }
    @Override public void onReceive(Context c, Intent i) {
        super.onReceive(c, i);
        if (!SELECT.equals(i.getAction())) return;
        Store s = new Store(c);
        int id = i.getIntExtra("widget", 0), week = Math.floorDiv(s.offset(id), 7);
        if (week == 0 || s.token() == null) return;
        // autre semaine : affichée tout de suite avec ce qu'on connaît, complétée dès la réponse
        Context app = c.getApplicationContext();
        PendingResult r = goAsync();
        new Thread(() -> {
            if (!Sync.week(s, java.time.LocalDate.now().plusDays(week * 7L), 2 * 60_000)) Sync.ask(app, 0);  // pas de réseau : dès qu'il revient
            else redraw(app, AppWidgetManager.getInstance(app), id);
            if (r != null) r.finish();
        }).start();
    }

    /** L'horloge est une vraie horloge Android (à la minute près), posée sur l'image à la même échelle */
    @Override void extras(Context c, RemoteViews v, int w, int h, String theme) {
        float k = Draw.bigScale(w, h), px = c.getResources().getDisplayMetrics().density * k;
        v.setTextViewTextSize(R.id.clock, TypedValue.COMPLEX_UNIT_DIP, 43 * k);
        v.setViewPadding(R.id.clock, Math.round(16 * px), Math.round(3 * px), 0, 0);
        if (!theme.equals("auto")) v.setTextColor(R.id.clock, theme.equals("light") ? 0xff16181d : 0xffffffff);  // auto : couleur de layout/ ou layout-night/
    }

    @Override void zones(Context c, RemoteViews v, Model m, int id) {
        String day = m.day(m.sel).toString();
        if (m.weather.days.containsKey(m.day(m.sel))) opens(c, v, R.id.top, "meteo/" + day, "Météo, " + m.label(m.sel));
        else if (m.week != 0) opens(c, v, R.id.top, "calendar?day=" + day, m.label(m.sel));
        else opens(c, v, R.id.top, m.city ? "meteo/" + day : "widget", m.city ? "Météo" : "Choisir la ville de la météo");
        for (int i = 0; i < Days.COUNT; i++) selects(c, v, DAY_ZONES[i], id, m.week * 7 + i, m.label(m.week * 7 + i));
        selects(c, v, R.id.prev, id, Math.max(-MAX, m.sel - 7), "Semaine précédente");
        selects(c, v, R.id.next, id, Math.min(MAX, m.sel + 7), "Semaine suivante");
        selects(c, v, R.id.back, id, 0, "Revenir à aujourd'hui");
        v.setViewVisibility(R.id.back, m.week == 0 ? View.GONE : View.VISIBLE);

        List<Days.Event> evs = Days.on(m.events, m.day(m.sel));
        boolean empty = m.linked && !m.loading && evs.isEmpty(), scrolls = m.linked && evs.size() > Draw.VISIBLE;
        for (int z : EVENTS) v.setViewVisibility(z, View.GONE);
        v.setViewVisibility(R.id.events, scrolls ? View.VISIBLE : View.GONE);
        // une ligne par événement (cases de gauche, sur toute la largeur), 2 colonnes à partir de 3, liste qui défile à partir de 5
        if (!m.linked) for (int i = 0; i < 4; i += 2) opens(c, v, EVENTS[i], "widget?new=1", "Relier mon compte");
        else if (scrolls) {
            // l'adresse change avec le jour : la liste repart du début
            v.setRemoteAdapter(R.id.events, new Intent(c, ListService.class).setData(Uri.parse("widget://events/" + id + "/" + day)));
            // chaque événement complète cette intention avec son adresse : elle doit donc rester modifiable (Android 12+ l'exige écrit)
            v.setPendingIntentTemplate(R.id.events, PendingIntent.getActivity(c, 1, OpenActivity.open(c, "").setData(null),
                (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0) | PendingIntent.FLAG_UPDATE_CURRENT));
        } else if (evs.size() == 1 || evs.size() == 2) for (int i = 0; i < 2; i++) { Days.Event e = evs.get(Math.min(i, evs.size() - 1)); opens(c, v, EVENTS[i * 2], "calendar/" + e.id, e.title); }
        else if (!evs.isEmpty()) for (int i = 0; i < 4; i++) {
            if (i < evs.size()) opens(c, v, EVENTS[i], "calendar/" + evs.get(i).id, evs.get(i).title);
            else opens(c, v, EVENTS[i], "calendar?day=" + day, "Ouvrir le calendrier");
        }
        // boutons : en bas, et jusque sous les jours quand rien n'est prévu
        int[][] buttons = {{R.id.n0, R.id.m0}, {R.id.n1, R.id.m1}, {R.id.n2, R.id.m2}};
        String[] pages = {"calendar/new?day=" + day, "?rappel=" + day, "?photo=1"}, names = {"Créer un événement", "Créer un rappel", "Prendre une photo"};
        for (int i = 0; i < 3; i++) {
            opens(c, v, buttons[i][0], pages[i], names[i]);
            if (empty) opens(c, v, buttons[i][1], pages[i], names[i]); else v.setViewVisibility(buttons[i][1], View.GONE);
        }
    }
}

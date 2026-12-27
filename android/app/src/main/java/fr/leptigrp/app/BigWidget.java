package fr.leptigrp.app;

import android.content.Context;
import android.util.TypedValue;
import android.view.View;
import android.widget.RemoteViews;

import java.time.LocalTime;
import java.util.List;

/** Widget 4 × 3 « Heure et journée » : heure, météo du jour choisi, 7 jours, 4 événements, sur un fond noir ou blanc à moitié transparent */
public class BigWidget extends BaseWidget {
    private static final int[] EVENTS = {R.id.e0, R.id.e1, R.id.e2, R.id.e3};

    @Override int layout() { return R.layout.widget_big; }
    @Override int defaultHeight() { return 252; }
    @Override void draw(Draw d, Model m) { d.big(m, LocalTime.now()); }

    @Override void images(Context c, RemoteViews v, Store s, Model m, int w, int h) {
        Draw d = new Draw(c, s, w, h, !s.whiteGlass(), true);
        draw(d, m);
        v.setImageViewBitmap(R.id.img, d.bitmap);
        // l'horloge est une vraie horloge Android (à la minute près), posée sur l'image à la même échelle
        float k = Draw.bigScale(w, h), px = c.getResources().getDisplayMetrics().density * k;
        v.setTextViewTextSize(R.id.clock, TypedValue.COMPLEX_UNIT_DIP, 46 * k);
        v.setTextColor(R.id.clock, s.whiteGlass() ? 0xff16181d : 0xffffffff);
        v.setViewPadding(R.id.clock, Math.round(16 * px), Math.round(10 * px), 0, 0);
    }

    @Override void zones(Context c, RemoteViews v, Model m, int id) {
        String day = m.day(m.sel).toString(), list = "calendar?day=" + day;
        if (m.city) opens(c, v, R.id.top, "meteo/" + day, "Météo, " + m.label(m.sel));
        else opens(c, v, R.id.top, "widget", "Choisir la ville de la météo");
        for (int i = 0; i < Days.COUNT; i++) selects(c, v, DAY_ZONES[i], id, i, m.label(i));
        for (int z : EVENTS) v.setViewVisibility(z, View.GONE);
        List<Model.Next> evs = m.next();
        // une ligne par événement (cases de gauche, sur toute la largeur), ou 2 colonnes à partir de 3
        if (!m.linked) for (int i = 0; i < 4; i += 2) opens(c, v, EVENTS[i], "widget?new=1", "Relier mon compte");
        else if (evs.isEmpty()) for (int i = 0; i < 4; i += 2) opens(c, v, EVENTS[i], list, "Ouvrir le calendrier");
        else if (evs.size() <= 2) for (int i = 0; i < evs.size(); i++) opens(c, v, EVENTS[i * 2], "calendar/" + evs.get(i).e.id, evs.get(i).e.title);
        else for (int i = 0; i < 4; i++) {
            if (i >= evs.size()) opens(c, v, EVENTS[i], list, "Ouvrir le calendrier");
            else if (i == 3 && evs.size() > 4) opens(c, v, EVENTS[i], list, "Tous les événements du jour");
            else opens(c, v, EVENTS[i], "calendar/" + evs.get(i).e.id, evs.get(i).e.title);
        }
    }
}

package fr.leptigrp.app;

import android.content.Context;
import android.view.View;
import android.widget.RemoteViews;

import java.util.List;

/** Widget 4 × 2 « Météo + calendrier » : météo du jour choisi en barre, 7 jours, événements du jour choisi */
public class DayWidget extends BaseWidget {
    @Override int layout() { return R.layout.widget_day; }
    @Override int defaultHeight() { return 166; }
    @Override void draw(Draw d, Model m) { d.day(m); }

    @Override void zones(Context c, RemoteViews v, Model m, int id) {
        String day = m.day(m.sel).toString();
        if (m.city) opens(c, v, R.id.top, "meteo/" + day, "Météo, " + m.label(m.sel));
        else opens(c, v, R.id.top, "widget", "Choisir la ville de la météo");
        for (int i = 0; i < Days.COUNT; i++) selects(c, v, DAY_ZONES[i], id, i, m.label(i));
        List<Days.Event> evs = Days.on(m.events, m.day(m.sel));
        v.setViewVisibility(R.id.e1, evs.size() > 1 ? View.VISIBLE : View.GONE);
        if (!m.linked) opens(c, v, R.id.e0, "widget?new=1", "Relier mon compte");
        else if (evs.isEmpty()) opens(c, v, R.id.e0, "calendar?day=" + day, "Ouvrir le calendrier");
        else opens(c, v, R.id.e0, Days.page(evs.get(0), m.day(m.sel)), evs.get(0).title);
        // plus de 2 événements : la 2e case ouvre la liste du jour
        if (m.linked && evs.size() == 2) opens(c, v, R.id.e1, Days.page(evs.get(1), m.day(m.sel)), evs.get(1).title);
        else if (m.linked && evs.size() > 2) opens(c, v, R.id.e1, "calendar?day=" + day, "Tous les événements du jour");
    }
}

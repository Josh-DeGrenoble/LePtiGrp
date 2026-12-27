package fr.leptigrp.app;

import android.content.Context;
import android.widget.RemoteViews;

/** Widget 4 × 1 « Météo 7 jours » : la barre des jours de l'accueil, avec la météo des 7 jours */
public class WeekWidget extends BaseWidget {
    @Override int layout() { return R.layout.widget_week; }
    @Override int defaultHeight() { return 90; }
    @Override void draw(Draw d, Model m) { d.week(m); }

    @Override void zones(Context c, RemoteViews v, Model m, int id) {
        for (int i = 0; i < Days.COUNT; i++) opens(c, v, DAY_ZONES[i], m.linked ? "calendar?day=" + m.day(i) : "widget?new=1", m.label(i));
    }
}

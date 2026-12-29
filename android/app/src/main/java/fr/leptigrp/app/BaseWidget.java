package fr.leptigrp.app;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.widget.RemoteViews;

import java.time.LocalDate;
import java.time.ZoneId;

/** Commun aux widgets : dessin clair + sombre, zones à toucher, mises à jour */
public abstract class BaseWidget extends AppWidgetProvider {
    static final String SELECT = "fr.leptigrp.app.SELECT", MIDNIGHT = "fr.leptigrp.app.MIDNIGHT";
    static final int[] DAY_ZONES = {R.id.d0, R.id.d1, R.id.d2, R.id.d3, R.id.d4, R.id.d5, R.id.d6};
    private static final Class<?>[] ALL = {DayWidget.class, WeekWidget.class, BigWidget.class, ListWidget.class, MeteoWidget.class};

    abstract int layout();
    abstract void draw(Draw d, Model m);
    abstract void zones(Context c, RemoteViews v, Model m, int id);
    abstract int defaultHeight();

    static int[] ids(Context c, Class<?> k) { return AppWidgetManager.getInstance(c).getAppWidgetIds(new ComponentName(c, k)); }
    static boolean any(Context c) {
        for (Class<?> k : ALL) if (ids(c, k).length > 0) return true;
        return false;
    }
    static void redrawAll(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        for (BaseWidget w : new BaseWidget[]{new DayWidget(), new WeekWidget(), new BigWidget(), new ListWidget(), new MeteoWidget()})
            for (int id : ids(c, w.getClass())) w.redraw(c, m, id);
    }

    @Override public void onReceive(Context c, Intent i) {
        String a = i.getAction();
        if (SELECT.equals(a)) {
            int id = i.getIntExtra("widget", 0);
            new Store(c).select(id, i.getIntExtra("day", 0));
            redraw(c, AppWidgetManager.getInstance(c), id);
            Sync.askIfOlder(c, 2 * 60_000);
        } else if (MIDNIGHT.equals(a) || Intent.ACTION_TIME_CHANGED.equals(a) || Intent.ACTION_TIMEZONE_CHANGED.equals(a)) {
            if (any(c)) { redrawAll(c); nextMidnight(c); Sync.ask(c, 0); }
        } else super.onReceive(c, i);
    }
    @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
        for (int id : ids) redraw(c, m, id);
        nextMidnight(c);
        Sync.askIfOlder(c, 20 * 60_000);
    }
    @Override public void onAppWidgetOptionsChanged(Context c, AppWidgetManager m, int id, Bundle o) { redraw(c, m, id); }
    @Override public void onDeleted(Context c, int[] ids) { Store s = new Store(c); for (int id : ids) s.forget(id); }

    /** Changement de jour : redessiner juste après minuit */
    static void nextMidnight(Context c) {
        long at = LocalDate.now().plusDays(1).atStartOfDay(ZoneId.systemDefault()).toInstant().toEpochMilli() + 5000;
        PendingIntent p = PendingIntent.getBroadcast(c, 0, new Intent(c, DayWidget.class).setAction(MIDNIGHT), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        c.getSystemService(AlarmManager.class).setAndAllowWhileIdle(AlarmManager.RTC, at, p);
    }

    void redraw(Context c, AppWidgetManager m, int id) {
        int[] s = size(m, id);
        m.updateAppWidget(id, views(c, id, s[0], s[1]));
    }
    /** Largeur et hauteur en dp, téléphone à la verticale : largeur mini, hauteur maxi */
    int[] size(AppWidgetManager m, int id) {
        Bundle o = m.getAppWidgetOptions(id);
        int w = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH), h = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT);
        return new int[]{w > 0 ? w : 340, h > 0 ? h : defaultHeight()};
    }
    Model model(Store s, int id) { return new Model(s, id); }

    RemoteViews views(Context c, int id, int w, int h) {
        Store s = new Store(c);
        Model m = model(s, id);
        RemoteViews v = new RemoteViews(c.getPackageName(), layout());
        String theme = s.look();
        // thème Auto : les deux images, le téléphone affiche la bonne ; sinon la même des deux côtés
        android.graphics.Bitmap light = image(c, s, m, w, h, theme.equals("dark"));
        v.setImageViewBitmap(R.id.img_light, light);
        v.setImageViewBitmap(R.id.img_dark, theme.equals("auto") ? image(c, s, m, w, h, true) : light);
        extras(c, v, w, h, theme);
        zones(c, v, m, id);
        return v;
    }
    /** Ce qui s'ajoute à l'image ; theme : auto | light | dark */
    void extras(Context c, RemoteViews v, int w, int h, String theme) {}
    private android.graphics.Bitmap image(Context c, Store s, Model m, int w, int h, boolean dark) {
        Draw d = new Draw(c, s, w, h, dark, !s.glass().equals("theme"));
        draw(d, m);
        return d.bitmap;
    }

    static void opens(Context c, RemoteViews v, int zone, String path, String label) {
        v.setOnClickPendingIntent(zone, PendingIntent.getActivity(c, 0, OpenActivity.open(c, path), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        v.setContentDescription(zone, label);
        v.setViewVisibility(zone, View.VISIBLE);
    }
    void selects(Context c, RemoteViews v, int zone, int id, int day, String label) {
        // l'adresse rend chaque intention unique (sinon Android les confond)
        Intent i = new Intent(c, getClass()).setAction(SELECT).setData(Uri.parse("widget://" + id + "/" + day)).putExtra("widget", id).putExtra("day", day);
        v.setOnClickPendingIntent(zone, PendingIntent.getBroadcast(c, 0, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        v.setContentDescription(zone, label);
    }
}

package fr.leptigrp.app;

import android.appwidget.AppWidgetManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.view.View;
import android.widget.RemoteViews;
import android.widget.RemoteViewsService;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;

/** Journée chargée du widget 4 × 3 : liste qui défile de haut en bas, deux événements par ligne */
final class EventRows implements RemoteViewsService.RemoteViewsFactory {
    private final Context c;
    private final int widget;
    private final LocalDate day;
    private List<Days.Event> events = new ArrayList<>();
    private Store s;
    int[] size;

    EventRows(Context c, int widget, LocalDate day) { this.c = c; this.widget = widget; this.day = day; }

    @Override public void onCreate() {}
    @Override public void onDestroy() {}
    @Override public void onDataSetChanged() {
        s = new Store(c);
        LocalDate today = LocalDate.now();
        int week = (int) Math.floorDiv(day.toEpochDay() - today.toEpochDay(), 7L);
        List<Days.Event> all = week == 0 ? s.events() : s.week(today.plusDays(week * 7L));
        all.addAll(Holidays.between(day, day));
        events = Days.on(all, day);
        size = new BigWidget().size(AppWidgetManager.getInstance(c), widget);
    }
    @Override public int getCount() { return (events.size() + 1) / 2; }
    @Override public RemoteViews getViewAt(int i) {
        if (i < 0 || i >= getCount()) return null;  // liste raccourcie entre-temps
        Days.Event a = events.get(i * 2), b = i * 2 + 1 < events.size() ? events.get(i * 2 + 1) : null;
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_event_row);
        String theme = s.look();
        android.graphics.Bitmap light = Draw.eventRow(c, s, size[0], size[1], theme.equals("dark"), a, b, day).bitmap;
        v.setImageViewBitmap(R.id.img_light, light);
        v.setImageViewBitmap(R.id.img_dark, theme.equals("auto") ? Draw.eventRow(c, s, size[0], size[1], true, a, b, day).bitmap : light);
        opens(v, R.id.e0, a);
        if (b == null) v.setViewVisibility(R.id.e1, View.INVISIBLE); else { v.setViewVisibility(R.id.e1, View.VISIBLE); opens(v, R.id.e1, b); }
        return v;
    }
    private void opens(RemoteViews v, int zone, Days.Event e) {
        v.setOnClickFillInIntent(zone, new Intent().setData(Uri.parse(c.getString(R.string.site) + Days.page(e, day))));
        v.setContentDescription(zone, e.title);
    }
    @Override public RemoteViews getLoadingView() { return new RemoteViews(c.getPackageName(), R.layout.widget_event_row); }
    @Override public int getViewTypeCount() { return 1; }
    @Override public long getItemId(int i) { return i; }
    @Override public boolean hasStableIds() { return false; }
}

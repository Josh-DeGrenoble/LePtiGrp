package fr.leptigrp.app;

import android.content.Context;
import android.content.Intent;
import android.graphics.Paint;
import android.view.View;
import android.widget.RemoteViews;
import android.widget.RemoteViewsService;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;

/** Lignes des widgets qui défilent : pense-bête (ici) et événements du 4 × 3 (EventRows) */
public class ListService extends RemoteViewsService {
    /** widget://list/numéro (pense-bête) ou widget://events/numéro/jour (4 × 3) */
    @Override public RemoteViewsFactory onGetViewFactory(Intent i) {
        java.util.List<String> path = i.getData().getPathSegments();
        int widget = Integer.parseInt(path.get(0));
        return "events".equals(i.getData().getHost()) ? new EventRows(getApplicationContext(), widget, java.time.LocalDate.parse(path.get(1))) : new Rows(getApplicationContext(), widget);
    }

    static final class Rows implements RemoteViewsFactory {
        private final Context c;
        private final int widget;
        private List<Object> rows = new ArrayList<>();  // String = catégorie, Store.Item = élément
        private Store s;

        Rows(Context c, int widget) { this.c = c; this.widget = widget; }

        /** Comme dans l'appli : par catégorie, ce qui est déjà pris passe en bas */
        static List<Object> order(List<Store.Item> items) {
            Map<String, List<Store.Item>> cats = new LinkedHashMap<>();
            for (Store.Item e : items) cats.computeIfAbsent(Objects.toString(e.cat, ""), k -> new ArrayList<>()).add(e);
            List<Object> out = new ArrayList<>();
            for (Map.Entry<String, List<Store.Item>> g : cats.entrySet()) {
                if (cats.size() > 1 || !g.getKey().isEmpty()) out.add(g.getKey().isEmpty() ? "Sans catégorie" : g.getKey());
                for (Store.Item e : g.getValue()) if (!e.done) out.add(e);
                for (Store.Item e : g.getValue()) if (e.done) out.add(e);
            }
            return out;
        }

        @Override public void onCreate() {}
        @Override public void onDataSetChanged() {
            s = new Store(c);
            Store.Todo t = s.list(widget);
            rows = t == null ? new ArrayList<>() : order(t.items);
        }
        @Override public void onDestroy() {}
        @Override public int getCount() { return rows.size(); }

        @Override public RemoteViews getViewAt(int i) {
            if (i < 0 || i >= rows.size()) return null;  // liste raccourcie entre-temps
            boolean auto = s.look().equals("auto"), dark = s.look().equals("dark"), glass = !s.glass().equals("theme");
            int text = Draw.text(dark, glass), muted = Draw.muted(dark, glass);
            if (rows.get(i) instanceof String) {
                RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_list_cat);
                v.setTextViewText(R.id.text, (String) rows.get(i));
                if (!auto) v.setTextColor(R.id.text, muted);  // auto : couleurs de values/ ou values-night/
                return v;
            }
            Store.Item e = (Store.Item) rows.get(i);
            RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_list_row);
            v.setTextViewText(R.id.text, e.text);
            v.setTextViewText(R.id.qty, Objects.toString(e.qty, ""));
            v.setViewVisibility(R.id.qty, e.qty == null || e.qty.isEmpty() ? View.GONE : View.VISIBLE);
            v.setInt(R.id.text, "setPaintFlags", Paint.ANTI_ALIAS_FLAG | (e.done ? Paint.STRIKE_THRU_TEXT_FLAG : 0));
            if (!auto) { v.setTextColor(R.id.text, e.done ? muted : text); v.setTextColor(R.id.qty, muted); v.setInt(R.id.box, "setColorFilter", muted); }
            else if (e.done) v.setTextColor(R.id.text, 0xff8a919e);  // gris lisible sur clair et sur sombre
            // la case est la mienne : pris par quelqu'un d'autre = barré mais pas coché, comme dans l'appli
            v.setViewVisibility(R.id.box, e.mine ? View.GONE : View.VISIBLE);
            v.setViewVisibility(R.id.full, e.mine ? View.VISIBLE : View.GONE);
            v.setViewVisibility(R.id.tick, e.mine ? View.VISIBLE : View.GONE);
            v.setInt(R.id.full, "setColorFilter", s.color("c1", "#1a8cc2"));
            v.setInt(R.id.tick, "setColorFilter", s.color("on1", "#ffffff"));
            v.setContentDescription(R.id.row, e.text + (e.qty == null ? "" : ", " + e.qty) + (e.mine ? ", coché" : e.done ? ", déjà pris" : ", à prendre"));
            v.setOnClickFillInIntent(R.id.row, new Intent().putExtra("item", e.id).putExtra("on", !e.mine));
            return v;
        }
        @Override public RemoteViews getLoadingView() { return new RemoteViews(c.getPackageName(), R.layout.widget_list_cat); }
        @Override public int getViewTypeCount() { return 2; }
        @Override public long getItemId(int i) { Object r = i < rows.size() ? rows.get(i) : ""; return r instanceof Store.Item ? ((Store.Item) r).id : -1L - (r.hashCode() & 0x7fffffffL); }
        @Override public boolean hasStableIds() { return true; }
    }
}

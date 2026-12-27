package fr.leptigrp.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.widget.RemoteViews;
import android.widget.Toast;

/** Widget « Pense-bête » : une liste choisie dans LePtiGrp, à cocher sans ouvrir l'appli */
public class ListWidget extends BaseWidget {
    static final String CHECK = "fr.leptigrp.app.CHECK", REFRESH = "fr.leptigrp.app.REFRESH";

    @Override int layout() { return R.layout.widget_list; }
    @Override int defaultHeight() { return 252; }
    @Override void draw(Draw d, Model m) { d.list(m); }

    @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
        Store s = new Store(c);
        boolean fresh = false;
        for (int id : ids) if (s.listId(id) == null) { s.takeNextList(id); fresh |= s.listId(id) != null; }
        super.onUpdate(c, m, ids);
        if (fresh) Sync.ask(c, 0);
    }
    @Override void redraw(Context c, AppWidgetManager m, int id) {
        super.redraw(c, m, id);
        m.notifyAppWidgetViewDataChanged(id, R.id.items);
    }

    private static void redrawLists(Context c) { for (int id : ids(c, ListWidget.class)) new ListWidget().redraw(c, AppWidgetManager.getInstance(c), id); }

    @Override public void onReceive(Context c, Intent i) {
        boolean check = CHECK.equals(i.getAction());
        if (!check && !REFRESH.equals(i.getAction())) { super.onReceive(c, i); return; }
        if (check) {
            if (!i.hasExtra("item")) return;
            new Store(c).check(i.getLongExtra("item", 0), i.getBooleanExtra("on", true));
            redrawLists(c);  // la coche se voit tout de suite, l'envoi suit
        }
        Context app = c.getApplicationContext();
        PendingResult r = goAsync();
        new Thread(() -> {
            boolean ok = Sync.lists(app);
            if (ok) redrawLists(app); else Sync.ask(app, 0);  // pas de réseau : partira dès qu'il revient
            if (!check) new Handler(Looper.getMainLooper()).post(() -> Toast.makeText(app, ok ? "Pense-bête à jour" : "Pas de réseau", Toast.LENGTH_SHORT).show());
            if (r != null) r.finish();
        }).start();
    }

    @Override void zones(Context c, RemoteViews v, Model m, int id) {
        boolean rows = m.list != null && !m.list.items.isEmpty();
        v.setViewVisibility(R.id.items, rows ? View.VISIBLE : View.GONE);
        v.setViewVisibility(R.id.add, m.list != null ? View.VISIBLE : View.GONE);
        v.setViewVisibility(R.id.refresh, m.list != null ? View.VISIBLE : View.GONE);
        String page = !m.linked ? "widget?new=1" : m.list == null ? "widget?pick=" + id : "notes/" + m.list.id;
        String label = !m.linked ? "Relier mon compte" : m.list == null ? "Choisir un pense-bête" : "Ouvrir " + m.list.name;
        opens(c, v, R.id.top, page, label);
        opens(c, v, R.id.body, page, label);
        if (m.list == null) return;
        opens(c, v, R.id.add, page + "?edit=1", "Ajouter un élément");
        v.setOnClickPendingIntent(R.id.refresh, PendingIntent.getBroadcast(c, 0, new Intent(c, ListWidget.class).setAction(REFRESH), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        v.setContentDescription(R.id.refresh, "Actualiser");
        v.setRemoteAdapter(R.id.items, new Intent(c, ListService.class).setData(Uri.parse("widget://list/" + id)));
        // chaque ligne complète cette intention avec son élément : elle doit donc rester modifiable (Android 12+ l'exige écrit)
        v.setPendingIntentTemplate(R.id.items, PendingIntent.getBroadcast(c, 0, new Intent(c, ListWidget.class).setAction(CHECK),
            (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0) | PendingIntent.FLAG_UPDATE_CURRENT));
    }
}

package fr.leptigrp.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Nouvelle version installée : logo de saison et widgets à jour sans attendre l'ouverture */
public class UpdatedReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context c, Intent i) {
        if (!Intent.ACTION_MY_PACKAGE_REPLACED.equals(i.getAction())) return;
        Season.apply(c);
        BaseWidget.redrawAll(c);
        BaseWidget.nextMidnight(c);
    }
}

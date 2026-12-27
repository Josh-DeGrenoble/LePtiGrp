package fr.leptigrp.app;

import android.content.ComponentName;
import android.content.Context;
import android.content.pm.PackageManager;

import java.time.LocalDate;

/** Icône de l'appli selon la saison. ⚠ Mêmes dates que seasonOf() dans src/lib/season.ts */
final class Season {
    private static final String[] ALIASES = {"MainActivity", "Icon_nouvelan", "Icon_valentin", "Icon_avril", "Icon_paques", "Icon_halloween", "Icon_noel"};

    private static LocalDate easter(int y) {
        int a = y % 19, b = y / 100, c = y % 100, h = (19 * a + b - b / 4 - (b - (b + 8) / 25 + 1) / 3 + 15) % 30;
        int l = (32 + 2 * (b % 4) + 2 * (c / 4) - h - c % 4) % 7, x = h + l - 7 * ((a + 11 * h + 22 * l) / 451) + 114;
        return LocalDate.of(y, x / 31, x % 31 + 1);
    }

    /** Nom de l'alias du manifeste ; MainActivity = logo classique */
    static String alias(LocalDate d) {
        int md = d.getMonthValue() * 100 + d.getDayOfMonth();
        if (md >= 1227 || md <= 102) return "Icon_nouvelan";
        if (md >= 1201) return "Icon_noel";
        if (md >= 210 && md <= 214) return "Icon_valentin";
        if (md == 401) return "Icon_avril";
        LocalDate e = easter(d.getYear());
        if (!d.isBefore(e.minusDays(6)) && !d.isAfter(e.plusDays(1))) return "Icon_paques";
        if (md >= 1020 && md <= 1031) return "Icon_halloween";
        return "MainActivity";
    }

    private static ComponentName name(Context c, String alias) { return new ComponentName(c.getPackageName(), "fr.leptigrp.app." + alias); }
    private static boolean on(Context c, String alias) {
        int s = c.getPackageManager().getComponentEnabledSetting(name(c, alias));
        return s == PackageManager.COMPONENT_ENABLED_STATE_ENABLED || (s == PackageManager.COMPONENT_ENABLED_STATE_DEFAULT && alias.equals("MainActivity"));
    }
    static boolean upToDate(Context c) { return on(c, alias(LocalDate.now())); }

    /** Active la nouvelle icône AVANT de couper l'ancienne : l'appli ne disparaît jamais du téléphone */
    static void apply(Context c) { apply(c, alias(LocalDate.now())); }
    static void apply(Context c, String wanted) {
        PackageManager p = c.getPackageManager();
        if (!on(c, wanted)) p.setComponentEnabledSetting(name(c, wanted), PackageManager.COMPONENT_ENABLED_STATE_ENABLED, PackageManager.DONT_KILL_APP);
        for (String a : ALIASES) if (!a.equals(wanted) && on(c, a)) p.setComponentEnabledSetting(name(c, a), PackageManager.COMPONENT_ENABLED_STATE_DISABLED, PackageManager.DONT_KILL_APP);
    }

    private Season() {}
}

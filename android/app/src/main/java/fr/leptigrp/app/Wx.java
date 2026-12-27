package fr.leptigrp.app;

import java.util.ArrayList;
import java.util.List;

/** Météo : mêmes règles que toWeather() dans src/lib/weather.ts. Sans dépendance Android. */
final class Wx {
    enum Kind { SUN, PART, CLOUD, STORM }

    static final int FROM = 8;  // la barre de la journée va de 8 h à minuit
    private static final double SNOW_WATER = 10 / 7.0;

    final Kind kind;
    final int drops;
    final boolean snow, mix;
    int max, min;

    private Wx(Kind kind, int drops, boolean snow, boolean mix) { this.kind = kind; this.drops = drops; this.snow = snow; this.mix = mix; }

    static Wx of(int code, double mm, double snowCm) {
        boolean wet = (code >= 51 && code <= 67) || (code >= 71 && code <= 86);
        Kind kind = code >= 95 ? Kind.STORM : code <= 1 ? Kind.SUN : code == 2 ? Kind.PART : Kind.CLOUD;
        int drops = mm < 1 ? 0 : mm < 5 ? 1 : mm < 15 ? 2 : 3;
        if (wet && drops == 0) drops = 1;
        if (kind == Kind.SUN && drops > 0) kind = Kind.PART;
        if (kind == Kind.PART && drops >= 2) kind = Kind.CLOUD;
        boolean snowCode = (code >= 71 && code <= 77) || code == 85 || code == 86;
        double ratio = mm > 0 ? Math.min(1, snowCm * SNOW_WATER / mm) : snowCm > 0 ? 1 : 0;
        boolean snow = false, mix = false;
        if (drops > 0) {
            if (ratio >= 0.75) snow = true;
            else if (ratio >= 0.2 || (snowCode && ratio > 0)) mix = true;
            else snow = snowCode;
        }
        return new Wx(kind, drops, snow, mix);
    }

    boolean wet() { return drops > 0 || kind == Kind.STORM; }

    /** Regroupement pour la barre : 0 soleil, 1 nuages, 2 pluie, 3 neige, 4 orage */
    int group() {
        if (kind == Kind.STORM) return 4;
        if (drops > 0) return snow || mix ? 3 : 2;
        return kind == Kind.CLOUD ? 1 : 0;
    }

    static final class Seg {
        int from, to;
        Wx w;

        Seg(int from, int to, Wx w) { this.from = from; this.to = to; this.w = w; }
        int len() { return to - from; }
    }

    /**
     * La journée en 4 morceaux au plus (heures dans l'ordre, index = heure, null = inconnue).
     * Les heures de pluie ne disparaissent jamais au profit d'une éclaircie.
     */
    static List<Seg> segments(Wx[] hours) {
        List<Seg> s = new ArrayList<>();
        for (int h = FROM; h < 24; h++) {
            Wx w = h < hours.length ? hours[h] : null;
            if (w == null) continue;
            Seg p = s.isEmpty() ? null : s.get(s.size() - 1);
            if (p != null && p.to == h && p.w.group() == w.group()) { p.to++; if (w.drops > p.w.drops) p.w = w; }
            else s.add(new Seg(h, h + 1, w));
        }
        while (s.size() > 1) {
            int best = -1, score = Integer.MAX_VALUE;
            for (int i = 0; i + 1 < s.size(); i++) {
                Seg a = s.get(i), b = s.get(i + 1);
                boolean bothDry = !a.w.wet() && !b.w.wet();
                int shortest = Math.min(a.len(), b.len());
                // d'abord les petits changements de ciel sans pluie, puis, s'il reste trop de morceaux, les plus courts
                if (s.size() <= 4 && !(bothDry && shortest < 3)) continue;
                int v = shortest + (bothDry ? 0 : 100);
                if (v < score) { score = v; best = i; }
            }
            if (best < 0) break;
            Seg a = s.get(best), b = s.remove(best + 1);
            a.w = a.w.wet() == b.w.wet() ? (a.w.wet() ? (b.w.group() > a.w.group() ? b.w : a.w) : (b.len() > a.len() ? b.w : a.w)) : a.w.wet() ? a.w : b.w;
            a.to = b.to;
        }
        // une fusion peut laisser deux voisins identiques
        for (int i = s.size() - 2; i >= 0; i--) if (s.get(i).w.group() == s.get(i + 1).w.group()) { s.get(i).to = s.get(i + 1).to; s.remove(i + 1); }
        return s;
    }
}

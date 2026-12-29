package fr.leptigrp.app;

import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

/** Dates des événements : mêmes règles que src/lib/tools.ts (récurrence, plusieurs jours, traits). Sans dépendance Android. */
final class Days {
    static final int COUNT = 7;

    static final class Event {
        String id, title, repeat, scope;
        String time;  // HH:MM ou null
        LocalDate day, end, until;
        boolean refused;
        int born;  // anniversaire : année de naissance, 0 = inconnue

        long span() { return end != null && end.isAfter(day) ? ChronoUnit.DAYS.between(day, end) : 0; }
    }

    /** Page à ouvrir : l'événement, ou le calendrier ce jour-là pour un anniversaire ou une fête (calculés, sans page) */
    static String page(Event e, LocalDate d) { return e.id.equals("birthday") || e.id.equals("holiday") ? "calendar?day=" + d : "calendar/" + e.id; }

    static final class Bar {
        Event e;
        int col, len, lane;
        boolean first, last;
        LocalDate start;
    }

    static boolean startsOn(Event e, LocalDate d) {
        if (d.isBefore(e.day) || (e.until != null && d.isAfter(e.until))) return false;
        if (e.repeat == null) return d.equals(e.day);
        switch (e.repeat) {
            case "day": return true;
            case "week": return ChronoUnit.DAYS.between(e.day, d) % 7 == 0;
            case "month": return d.getDayOfMonth() == e.day.getDayOfMonth();
            // né un 29 février : le 28 les années non bissextiles
            case "year": return d.getMonth() == e.day.getMonth() && Math.min(e.day.getDayOfMonth(), d.lengthOfMonth()) == d.getDayOfMonth();
            default: return false;
        }
    }

    /** 1er jour de l'occurrence qui couvre ce jour, ou null */
    static LocalDate start(Event e, LocalDate d) {
        for (long k = 0; k <= e.span(); k++) if (startsOn(e, d.minusDays(k))) return d.minusDays(k);
        return null;
    }

    /** Événements d'un jour, sans heure d'abord, jours fériés et fêtes à la fin */
    static List<Event> on(List<Event> all, LocalDate d) {
        List<Event> out = new ArrayList<>();
        for (Event e : all) if (start(e, d) != null) out.add(e);
        out.sort(Comparator.comparing((Event e) -> e.scope.equals("holiday") ? "~" : e.time == null ? "" : e.time));
        return out;
    }

    /** Traits des événements de plusieurs jours sur les 7 jours, 2 lignes au plus */
    static List<Bar> bars(List<Event> all, LocalDate from) {
        List<Bar> found = new ArrayList<>();
        for (Event e : all) {
            if (e.span() == 0) continue;
            Bar cur = null;
            for (int i = 0; i < COUNT; i++) {
                LocalDate d = from.plusDays(i), s = start(e, d);
                if (s == null) { cur = null; continue; }
                boolean last = s.plusDays(e.span()).equals(d);
                if (cur != null && cur.start.equals(s)) { cur.len++; cur.last = last; continue; }
                cur = new Bar();
                cur.e = e; cur.col = i; cur.len = 1; cur.start = s; cur.first = s.equals(d); cur.last = last;
                found.add(cur);
            }
        }
        found.sort(Comparator.comparingInt((Bar b) -> b.col).thenComparingInt(b -> -b.len));
        int[] free = {0, 0};
        List<Bar> out = new ArrayList<>();
        for (Bar b : found) {
            int lane = free[0] <= b.col ? 0 : free[1] <= b.col ? 1 : -1;
            if (lane < 0) continue;
            free[lane] = b.col + b.len;
            b.lane = lane;
            out.add(b);
        }
        return out;
    }

    /** « 19h30 », « 16h », ou « 28 → 30 » sur plusieurs jours */
    static String when(Event e, LocalDate d) {
        if (e.born > 0) { int n = d.getYear() - e.born; return n > 0 ? n + (n > 1 ? " ans" : " an") : ""; }
        LocalDate s = start(e, d);
        if (e.span() > 0 && s != null) return s.getDayOfMonth() + " → " + s.plusDays(e.span()).getDayOfMonth();
        if (e.time == null) return "";
        int h = Integer.parseInt(e.time.substring(0, 2));
        String m = e.time.substring(3, 5);
        return h + "h" + (m.equals("00") ? "" : m);
    }

    private Days() {}
}

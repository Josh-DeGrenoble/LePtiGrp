package fr.leptigrp.app;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.temporal.TemporalAdjusters;
import java.util.ArrayList;
import java.util.List;

/** Jours fériés et fêtes de France : mêmes règles que src/lib/holidays.ts. Sans dépendance Android. */
final class Holidays {
    /** Coupé par les tests, dont les événements sont à des dates relatives à aujourd'hui */
    static boolean on = true;

    /** Dimanche de Pâques (calendrier grégorien) */
    static LocalDate easter(int y) {
        int a = y % 19, b = y / 100, c = y % 100;
        int h = (19 * a + b - b / 4 - (b - (b + 8) / 25 + 1) / 3 + 15) % 30;
        int l = (32 + 2 * (b % 4) + 2 * (c / 4) - h - c % 4) % 7;
        int n = h + l - 7 * ((a + 11 * h + 22 * l) / 451) + 114;
        return LocalDate.of(y, n / 31, n % 31 + 1);
    }

    /** Fêtes de `from` à `to` compris, comme des événements sans heure */
    static List<Days.Event> between(LocalDate from, LocalDate to) {
        List<Days.Event> out = new ArrayList<>();
        if (!on) return out;
        for (int y = from.getYear(); y <= to.getYear(); y++) {
            LocalDate e = easter(y), pentecost = e.plusDays(49), may = LocalDate.of(y, 5, 31).with(TemporalAdjusters.previousOrSame(DayOfWeek.SUNDAY));
            Object[][] all = {{LocalDate.of(y, 1, 1), "Jour de l'An"}, {LocalDate.of(y, 1, 6), "Épiphanie"}, {LocalDate.of(y, 2, 2), "Chandeleur"}, {LocalDate.of(y, 2, 14), "Saint-Valentin"},
                {e.minusDays(47), "Mardi gras"}, {sunday(y, 3, 1), "Fête des grands-mères"}, {LocalDate.of(y, 4, 1), "Poisson d'avril"}, {e, "Pâques"}, {e.plusDays(1), "Lundi de Pâques"},
                {LocalDate.of(y, 5, 1), "Fête du Travail"}, {LocalDate.of(y, 5, 8), "Victoire 1945"}, {e.plusDays(39), "Ascension"}, {pentecost, "Pentecôte"}, {e.plusDays(50), "Lundi de Pentecôte"},
                // dernier dimanche de mai, ou le premier de juin si c'est la Pentecôte
                {may.equals(pentecost) ? may.plusDays(7) : may, "Fête des mères"}, {sunday(y, 6, 3), "Fête des pères"}, {LocalDate.of(y, 6, 21), "Fête de la musique"},
                {LocalDate.of(y, 7, 14), "Fête nationale"}, {LocalDate.of(y, 8, 15), "Assomption"}, {LocalDate.of(y, 10, 31), "Halloween"}, {LocalDate.of(y, 11, 1), "Toussaint"},
                {LocalDate.of(y, 11, 11), "Armistice 1918"}, {LocalDate.of(y, 12, 25), "Noël"}, {LocalDate.of(y, 12, 31), "Saint-Sylvestre"}};
            for (Object[] h : all) {
                LocalDate d = (LocalDate) h[0];
                if (d.isBefore(from) || d.isAfter(to)) continue;
                Days.Event x = new Days.Event();
                x.day = d; x.title = (String) h[1]; x.id = "holiday"; x.scope = "holiday";
                out.add(x);
            }
        }
        return out;
    }
    /** n-ième dimanche du mois */
    private static LocalDate sunday(int y, int month, int n) { return LocalDate.of(y, month, 1).with(TemporalAdjusters.dayOfWeekInMonth(n, DayOfWeek.SUNDAY)); }

    private Holidays() {}
}

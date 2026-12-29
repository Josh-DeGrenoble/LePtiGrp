package fr.leptigrp.app;

import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Locale;

/** Ce qu'un widget affiche à un instant donné */
final class Model {
    final LocalDate today = LocalDate.now();
    final Store store;
    final int widget;
    /** Jour choisi, en jours depuis aujourd'hui */
    final int sel;
    /** Semaine affichée (0 = les 7 jours à partir d'aujourd'hui) ; toujours 0 sauf sur le 4 × 3 */
    final int week;
    /** Événements de cette semaine pas encore reçus */
    final boolean loading;
    final boolean linked, city;
    /** Lieu de la météo ; vide tant que LePtiGrp ne l'a pas transmis */
    final String cityName;
    final List<Days.Event> events;
    final List<Days.Bar> bars;
    final Store.Weather weather;
    /** Widget pense-bête seulement */
    final Store.Todo list;
    final boolean listChosen;

    Model(Store s, int widget) { this(s, widget, false); }
    Model(Store s, int widget, boolean weeks) {
        store = s; this.widget = widget;
        sel = weeks ? s.offset(widget) : s.selected(widget); week = weeks ? Math.floorDiv(sel, 7) : 0; linked = s.token() != null; city = s.hasCity(); cityName = s.p.getString("city", "");
        LocalDate from = today.plusDays(week * 7L);
        loading = week != 0 && linked && !s.hasWeek(from);
        events = week == 0 ? s.events() : s.week(from); events.addAll(Holidays.between(from, from.plusDays(6))); bars = Days.bars(events, from); weather = s.weather();
        list = s.list(widget); listChosen = s.listId(widget) != null && (list != null || !s.listGone(widget));
    }
    LocalDate day(int i) { return today.plusDays(i); }
    /** Jour de la colonne i de la semaine affichée */
    LocalDate col(int i) { return day(week * 7 + i); }

    String date(int i) { return day(i).format(DateTimeFormatter.ofPattern("EEEE d MMMM", Locale.FRANCE)); }
    /** Lecteur d'écran : « samedi 26 décembre, 9° / 2°, 1 événement » */
    String label(int i) {
        LocalDate d = day(i);
        Wx w = weather.days.get(d);
        int n = Days.on(events, d).size();
        return date(i) + (w != null ? ", " + w.max + "° / " + w.min + "°" : "")
            + (n > 0 ? ", " + n + (n > 1 ? " événements" : " événement") : "");
    }
}

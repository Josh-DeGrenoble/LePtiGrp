package fr.leptigrp.app;

import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Locale;

/** Ce qu'un widget affiche à un instant donné */
final class Model {
    final LocalDate today = LocalDate.now();
    final int sel;
    final boolean linked, city;
    /** Lieu de la météo ; vide tant que LePtiGrp ne l'a pas transmis */
    final String cityName;
    final List<Days.Event> events;
    final List<Days.Bar> bars;
    final Store.Weather weather;
    /** Widget pense-bête seulement */
    final Store.Todo list;
    final boolean listChosen;

    Model(Store s, int widget) {
        sel = s.selected(widget); linked = s.token() != null; city = s.hasCity(); cityName = s.p.getString("city", "");
        events = s.events(); bars = Days.bars(events, today); weather = s.weather();
        list = s.list(widget); listChosen = s.listId(widget) != null && (list != null || !s.listGone(widget));
    }
    LocalDate day(int i) { return today.plusDays(i); }

    /** Lecteur d'écran : « samedi 26 décembre, 9° / 2°, 1 événement » */
    String label(int i) {
        LocalDate d = day(i);
        Wx w = weather.days.get(d);
        int n = Days.on(events, d).size();
        return d.format(DateTimeFormatter.ofPattern("EEEE d MMMM", Locale.FRANCE)) + (w != null ? ", " + w.max + "° / " + w.min + "°" : "")
            + (n > 0 ? ", " + n + (n > 1 ? " événements" : " événement") : "");
    }
}

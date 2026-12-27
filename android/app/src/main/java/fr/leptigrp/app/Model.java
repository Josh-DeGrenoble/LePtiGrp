package fr.leptigrp.app;

import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/** Ce qu'un widget affiche à un instant donné */
final class Model {
    final LocalDate today = LocalDate.now();
    final int sel;
    final boolean linked, city;
    final List<Days.Event> events;
    final List<Days.Bar> bars;
    final Store.Weather weather;

    Model(Store s, int widget) {
        sel = s.selected(widget); linked = s.token() != null; city = s.hasCity();
        events = s.events(); bars = Days.bars(events, today); weather = s.weather();
    }
    LocalDate day(int i) { return today.plusDays(i); }

    static final class Next { final Days.Event e; final LocalDate day; Next(Days.Event e, LocalDate day) { this.e = e; this.day = day; } }

    /** Widget 4 × 3 : tous les événements du jour choisi ; s'il y en a moins de 2, complétés par les suivants */
    List<Next> next() {
        List<Next> out = new ArrayList<>();
        for (Days.Event e : Days.on(events, day(sel))) out.add(new Next(e, day(sel)));
        for (int i = sel + 1; i < Days.COUNT; i++) for (Days.Event e : Days.on(events, day(i)))
            if (out.size() < 2 && out.stream().noneMatch(n -> n.e == e)) out.add(new Next(e, day(i)));
        return out;
    }

    /** Lecteur d'écran : « samedi 26 décembre, 9° / 2°, 1 événement » */
    String label(int i) {
        LocalDate d = day(i);
        Wx w = weather.days.get(d);
        int n = Days.on(events, d).size();
        return d.format(DateTimeFormatter.ofPattern("EEEE d MMMM", Locale.FRANCE)) + (w != null ? ", " + w.max + "° / " + w.min + "°" : "")
            + (n > 0 ? ", " + n + (n > 1 ? " événements" : " événement") : "");
    }
}

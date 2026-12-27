package fr.leptigrp.app;

import static org.junit.Assert.*;

import org.junit.Test;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

public class LogicTest {
    private static final LocalDate SAT = LocalDate.parse("2026-12-26");

    private static Days.Event ev(String day, String end, String time, String repeat, String until) {
        Days.Event e = new Days.Event();
        e.id = e.title = day; e.scope = "solo"; e.day = LocalDate.parse(day); e.time = time; e.repeat = repeat;
        e.end = end == null ? null : LocalDate.parse(end); e.until = until == null ? null : LocalDate.parse(until);
        return e;
    }
    private static boolean on(Days.Event e, String d) { return Days.start(e, LocalDate.parse(d)) != null; }

    @Test public void recurrence() {
        Days.Event w = ev("2026-12-05", null, "08:00", "week", "2027-01-02");
        assertTrue(on(w, "2026-12-26")); assertTrue(on(w, "2027-01-02")); assertFalse(on(w, "2026-12-27")); assertFalse(on(w, "2027-01-09")); assertFalse(on(w, "2026-11-28"));
        assertTrue(on(ev("2026-01-31", null, null, "month", null), "2026-12-31"));
        assertFalse(on(ev("2026-01-31", null, null, "month", null), "2026-12-30"));
        assertTrue(on(ev("2000-12-26", null, null, "year", null), "2026-12-26"));
        assertTrue(on(ev("2026-12-18", "2026-12-20", null, "week", null), "2026-12-27"));  // week-end récurrent, 3e jour
    }

    @Test public void traitsEtHeures() {
        Days.Event past = ev("2026-12-20", "2026-12-27", null, null, null), ski = ev("2026-12-27", "2027-01-05", null, null, null);
        List<Days.Bar> b = Days.bars(Arrays.asList(ski, past, ev("2026-12-27", "2026-12-28", null, null, null)), SAT);
        assertEquals(2, b.size());  // le 3e ne tient pas sur 2 lignes
        assertEquals(0, b.get(0).col); assertEquals(2, b.get(0).len); assertFalse(b.get(0).first); assertTrue(b.get(0).last);
        assertEquals(1, b.get(1).col); assertEquals(6, b.get(1).len); assertTrue(b.get(1).first); assertFalse(b.get(1).last); assertEquals(1, b.get(1).lane);
        assertEquals("27 → 5", Days.when(ski, LocalDate.parse("2026-12-30")));
        assertEquals("19h30", Days.when(ev("2026-12-26", null, "19:30", null, null), SAT));
        assertEquals("8h", Days.when(ev("2026-12-26", null, "08:00", null, null), SAT));
        assertEquals("", Days.when(ev("2026-12-26", null, null, null, null), SAT));
        List<Days.Event> day = Days.on(Arrays.asList(ev("2026-12-26", null, "19:30", null, null), ev("2026-12-26", null, "08:00", null, null), ev("2026-12-26", null, null, null, null)), SAT);
        assertNull(day.get(0).time); assertEquals("08:00", day.get(1).time);
    }

    /** s soleil, n nuages, r pluie, o orage, f neige ; de 8 h à 23 h */
    private static String segs(String hours) {
        Wx[] h = new Wx[24];
        for (int i = 0; i < hours.length(); i++) switch (hours.charAt(i)) {
            case 's': h[8 + i] = Wx.of(0, 0, 0); break;
            case 'n': h[8 + i] = Wx.of(3, 0, 0); break;
            case 'r': h[8 + i] = Wx.of(61, 3, 0); break;
            case 'o': h[8 + i] = Wx.of(95, 3, 0); break;
            case 'f': h[8 + i] = Wx.of(73, 3, 3); break;
            default:
        }
        List<String> out = new ArrayList<>();
        for (Wx.Seg s : Wx.segments(h)) out.add(s.from + "" + "snrfo".charAt(s.w.group()));
        return String.join(" ", out);
    }

    @Test public void barreDeLaJournee() {
        assertEquals("8s 15r 23o", segs("sssssssrrrrrrrro"));  // l'exemple de Jo : 8h ☀ 15h 🌧 23h ⛈
        assertEquals("8s", segs("ssssssssssssssss"));
        assertEquals("8s", segs("sssnssssssssssss"));           // un nuage d'une heure n'encombre pas
        assertEquals("8s 14r 15s", segs("ssssssrsssssssss"));   // mais une averse d'une heure reste visible
        assertEquals("8f 12n", segs("ffffnnnnnnnnnnnn"));
        assertEquals("", segs(""));
        String busy = segs("rsrsrsrsrsrsrsrs");
        assertTrue(busy, busy.split(" ").length <= 4 && busy.contains("r"));
        assertTrue(segs("snrsnorsnrsnfsns").split(" ").length <= 4);
    }

    @Test public void memeMeteoQueLAppli() {
        assertEquals(Wx.Kind.PART, Wx.of(1, 2, 0).kind);
        assertEquals(Wx.Kind.CLOUD, Wx.of(2, 6, 0).kind);
        assertTrue(Wx.of(73, 10, 7).snow);
        assertTrue(Wx.of(73, 10, 3).mix);
        assertEquals(3, Wx.of(65, 20, 0).drops);
    }

    /** saisons.txt : changements de logo de 2026 à 2040, calculés par seasonOf() de l'appli web */
    @Test public void memesSaisonsQueLAppli() throws Exception {
        java.util.TreeMap<LocalDate, String> web = new java.util.TreeMap<>();
        try (java.util.Scanner in = new java.util.Scanner(getClass().getResourceAsStream("/saisons.txt"), "UTF-8")) {
            while (in.hasNextLine()) { String l = in.nextLine(); String k = l.substring(10).trim(); web.put(LocalDate.parse(l.substring(0, 10)), k.isEmpty() ? "MainActivity" : "Icon_" + k); }
        }
        for (LocalDate d = LocalDate.of(2026, 1, 1); d.getYear() < 2041; d = d.plusDays(1)) assertEquals(d.toString(), web.floorEntry(d).getValue(), Season.alias(d));
    }
}

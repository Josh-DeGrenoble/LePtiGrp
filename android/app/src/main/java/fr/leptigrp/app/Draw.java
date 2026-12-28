package fr.leptigrp.app;

import android.content.Context;
import android.content.res.Resources;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RadialGradient;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.Typeface;
import android.graphics.drawable.Drawable;
import android.os.Build;
import android.text.TextPaint;
import android.text.TextUtils;

import java.time.LocalDate;
import java.time.LocalTime;
import java.time.format.TextStyle;
import java.util.List;
import java.util.Locale;

/** Dessine les widgets (unités = dp, réduites si la case est petite). Couleurs et icônes de l'appli web. */
final class Draw {
    private static final Typeface MEDIUM = Typeface.create("sans-serif-medium", Typeface.NORMAL);
    final Bitmap bitmap;
    private final Canvas c;
    private final Context ctx;
    private final float W, H;
    private final boolean dark, glass;
    private final int today;
    private final int bg, surface, text, muted, solo, c1, c2, c3, on1, danger;
    private final Typeface bold;
    private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final TextPaint t = new TextPaint(Paint.ANTI_ALIAS_FLAG | Paint.SUBPIXEL_TEXT_FLAG);
    private float w, h;

    Draw(Context x, Store s, int widthDp, int heightDp, boolean dark) { this(x, s, widthDp, heightDp, dark, false); }
    /** glass : fond noir ou blanc à moitié transparent, posé sur la photo du téléphone */
    Draw(Context x, Store s, int widthDp, int heightDp, boolean dark, boolean glass) {
        ctx = x; this.dark = dark; this.glass = glass;
        W = widthDp; H = heightDp;
        float density = x.getResources().getDisplayMetrics().density;
        // Android refuse les images de widget trop lourdes : 1200 px de large suffisent
        float k = Math.min(density, 1200f / Math.max(widthDp, heightDp));
        bitmap = Bitmap.createBitmap(Math.max(1, Math.round(widthDp * k)), Math.max(1, Math.round(heightDp * k)), Bitmap.Config.ARGB_8888);
        c = new Canvas(bitmap);
        c.scale(k, k);
        bg = Color.parseColor(glass ? dark ? "#80000000" : "#80ffffff" : dark ? "#111318" : "#ffffff");
        surface = Color.parseColor(glass ? dark ? "#33ffffff" : "#8cffffff" : dark ? "#1c1f26" : "#f2f3f5");
        text = text(dark, glass); muted = muted(dark, glass);
        danger = Color.parseColor(dark ? "#fb7185" : "#e11d48");
        c1 = s.color("c1", "#1a8cc2");
        int a = s.color("c2", "#2f7d5b"), b = s.color("c3", "#d4901a");
        boolean lift = glass && dark;  // traits et points éclaircis : visibles sur une photo sombre
        c2 = lift ? mix(a, Color.WHITE, .6f) : a; c3 = lift ? mix(b, Color.WHITE, .75f) : b;
        solo = lift ? mix(c1, Color.WHITE, .6f) : c1; on1 = s.color("on1", "#ffffff");
        today = glass ? text : c1;  // sur une photo, la couleur de l'appli ne se lit pas toujours
        bold = x.getResources().getFont(R.font.sora_bold);
        float r = 22;
        if (Build.VERSION.SDK_INT >= 31) {
            try { r = x.getResources().getDimension(android.R.dimen.system_app_widget_background_radius) / density; } catch (Resources.NotFoundException e) { /* valeur par défaut */ }
        }
        p.setColor(bg);
        c.drawRoundRect(0, 0, W, H, r, r, p);
    }

    /** Réduit tout si la case est plus petite que le dessin d'origine */
    private void fit(float minW, float minH, float max) {
        float k = Math.min(max, Math.min(W / minW, H / minH));
        c.scale(k, k);
        w = W / k; h = H / k;
    }

    // ---------- 4 × 2 : météo + calendrier ----------
    void day(Model m) {
        fit(320, 158, 1.25f);
        float unit = h / 166, y1 = 60 * unit, y2 = 126 * unit;  // mêmes proportions que les zones de widget_day.xml
        LocalDate d = m.day(m.sel);
        Wx wx = m.weather.days.get(d);
        float mid = y1 / 2 + 3;
        if (wx != null) {
            icon(wx, 14, mid - 21, 40);
            float x = 60;
            x += put(wx.max + "°", x, mid + 9, 26, bold, text, Paint.Align.LEFT) + 5;
            x += put(wx.min + "°", x, mid + 9, 14, Typeface.DEFAULT, muted, Paint.Align.LEFT) + 14;
            Wx[] hours = m.weather.hours.get(d);
            if (hours != null) bar(Wx.segments(hours), x, w - 18, mid);
        } else put(!m.city ? "Touche ici pour choisir ta ville" : "La météo arrive…", w / 2, mid + 5, 14, Typeface.DEFAULT, muted, Paint.Align.CENTER);

        calendar(m, y1 + (y2 - y1 - 60) / 2);

        float ey = y2 + (h - y2) / 2 - 2;
        List<Days.Event> evs = Days.on(m.events, d);
        if (!m.linked) put("Touche ici pour relier ton compte", w / 2, ey + 5, 14, Typeface.DEFAULT_BOLD, today, Paint.Align.CENTER);
        else if (evs.isEmpty()) put("Rien de prévu", 16, ey + 5, 14, Typeface.DEFAULT, muted, Paint.Align.LEFT);
        else if (evs.size() == 1) event(evs.get(0), d, 16, w - 16, ey, "");
        else {
            float half = w / 2;
            event(evs.get(0), d, 16, half - 8, ey, "");
            event(evs.get(1), d, half + 6, w - 16, ey, evs.size() > 2 ? "+" + (evs.size() - 2) : "");
        }
    }

    // ---------- 4 × 3 : heure, météo, calendrier, événements ----------
    /** Échelle du 4 × 3 : BigWidget en a besoin pour placer l'horloge, qui n'est pas dans l'image */
    static float bigScale(int w, int h) { return Math.min(1.25f, Math.min(w / 320f, h / 236f)); }

    void big(Model m, LocalTime now) {
        fit(320, 236, 1.25f);
        float unit = h / 252, y1 = 70 * unit, y2 = 122 * unit, y3 = 190 * unit;  // mêmes proportions que les zones de widget_big.xml
        LocalDate d = m.day(m.sel);
        Wx wx = m.weather.days.get(d);
        float mid = y1 / 2 + 5, bar = y1 + (y2 - y1) / 2;
        if (wx != null) {
            float x = w - 16;
            if (!m.cityName.isEmpty()) {  // lieu sous les températures, qui remontent un peu
                t.setTypeface(Typeface.DEFAULT); t.setTextSize(12);
                put(TextUtils.ellipsize(m.cityName, t, w / 2 - 24, TextUtils.TruncateAt.END).toString(), x, mid + 22, 12, Typeface.DEFAULT, muted, Paint.Align.RIGHT);
                mid -= 6;
            }
            x -= put(wx.max + "°", x, mid + 10, 28, bold, text, Paint.Align.RIGHT) + 5;
            x -= put(wx.min + "° /", x, mid + 10, 18, Typeface.DEFAULT, muted, Paint.Align.RIGHT) + 6;
            icon(wx, x - 42, mid - 21, 42);
            Wx[] hours = m.weather.hours.get(d);
            if (hours != null) { bar(Wx.segments(hours), 16, w - 16, bar); onBar(m, d, now, Wx.segments(hours), 16, w - 16, bar); }
        } else put(!m.city ? "Touche ici pour choisir ta ville" : "La météo arrive…", w / 2, bar + 5, 14, Typeface.DEFAULT, muted, Paint.Align.CENTER);
        calendar(m, y2 + (y3 - y2 - 60) / 2 + 3);

        float line = 25 * unit, room = h - 6 - y3, ey = y3 + room / 2 - line / 2, half = w / 2;
        List<Days.Event> evs = Days.on(m.events, d);
        if (!m.linked) put("Touche ici pour relier ton compte", half, y3 + room / 2 + 5, 14, Typeface.DEFAULT_BOLD, text, Paint.Align.CENTER);
        else if (evs.isEmpty()) {  // créer un événement, un rappel, ou prendre une photo
            float r = Math.min(21, room / 2 - 3), y = y3 + room / 2;
            int[] icons = {R.drawable.ic_event, R.drawable.ic_remind, R.drawable.ic_photo};
            float bw = (w - 32 - 20) / 3;
            for (int i = 0; i < 3; i++) {
                float x = 16 + i * (bw + 10);
                p.setColor(surface); c.drawRoundRect(x, y - r, x + bw, y + r, r, r, p);
                line(icons[i], x + bw / 2, y, 24, text);
            }
        } else if (evs.size() == 1) event(evs.get(0), d, 16, w - 16, y3 + room / 2, "");
        else if (evs.size() == 2) for (int i = 0; i < 2; i++) event(evs.get(i), d, 16, w - 16, ey + line * i, "");
        else for (int i = 0; i < Math.min(4, evs.size()); i++)  // journée chargée : 2 colonnes
            event(evs.get(i), d, i % 2 == 0 ? 16 : half + 7, i % 2 == 0 ? half - 7 : w - 16, ey + line * (i / 2), i == 3 && evs.size() > 4 ? "+" + (evs.size() - 4) : "");
    }
    /** Sur la barre météo : un curseur à l'heure actuelle et un point par événement du jour choisi */
    private void onBar(Model m, LocalDate d, LocalTime now, List<Wx.Seg> segs, float x0, float x1, float mid) {
        if (segs.isEmpty()) return;
        int from = segs.get(0).from, to = segs.get(segs.size() - 1).to, ring = dark ? 0xb3000000 : 0xe6ffffff;
        float u = (x1 - x0) / (to - from), y = mid + 5;
        if (m.sel == 0 && now.getHour() >= from) {
            float x = Math.max(x0 + 2, Math.min(x0 + (now.getHour() + now.getMinute() / 60f - from) * u, x1 - 2));
            p.setColor(ring); c.drawRoundRect(x - 3.5f, y - 7.5f, x + 3.5f, y + 7.5f, 3.5f, 3.5f, p);
            p.setColor(text); c.drawRoundRect(x - 2, y - 6, x + 2, y + 6, 2, 2, p);
        }
        float last = -100;
        for (Days.Event e : Days.on(m.events, d)) {
            if (e.time == null || !d.equals(Days.start(e, d))) continue;  // sans heure, ou commencé un autre jour
            float at = Integer.parseInt(e.time.substring(0, 2)) + Integer.parseInt(e.time.substring(3, 5)) / 60f;
            float x = Math.min(x1 - 4, Math.max(Math.max(x0 + 4, x0 + (at - from) * u), last + 8));  // même heure : côte à côte
            p.setColor(ring); c.drawCircle(x, y, 5, p);
            p.setColor(color(e)); c.drawCircle(x, y, 3.6f, p);
            last = x;
        }
    }
    /** Les 7 jours et leur temps (sans températures) : le jour choisi a sa date sur fond plein, aujourd'hui est en couleur.
     *  Sans météo, le numéro prend la place du logo. */
    private void calendar(Model m, float y) {
        float cw = (w - 20) / 7;
        for (int i = 0; i < 7; i++) {
            LocalDate d = m.day(i);
            Wx wx = m.weather.days.get(d);
            float cx = 10 + cw * (i + .5f);
            boolean on = i == m.sel, today = i == 0;
            Typeface f = on || today ? Typeface.DEFAULT_BOLD : Typeface.DEFAULT;
            if (wx == null) {
                put(name(d), cx, y + 10, 12, f, on || today ? this.today : muted, Paint.Align.CENTER);
                p.setColor(on ? c1 : surface);
                c.drawCircle(cx, y + 31, 16, p);
                if (today && !on) {
                    p.setStyle(Paint.Style.STROKE); p.setStrokeWidth(2); p.setColor(c1);
                    c.drawCircle(cx, y + 31, 15, p);
                    p.setStyle(Paint.Style.FILL);
                }
                put(String.valueOf(d.getDayOfMonth()), cx, y + 36, 14, bold, on ? on1 : text, Paint.Align.CENTER);
                continue;
            }
            String label = name(d) + " " + d.getDayOfMonth();
            if (on) {
                t.setTypeface(f); t.setTextSize(12);
                float half = Math.min(cw / 2, t.measureText(label) / 2 + 6);
                p.setColor(c1); c.drawRoundRect(cx - half, y - 3, cx + half, y + 14, 8.5f, 8.5f, p);
            }
            put(label, cx, y + 10, 12, f, on ? on1 : today ? this.today : muted, Paint.Align.CENTER);
            icon(wx, cx - 15, y + 16, 30);
        }
        marks(m, 10, cw, y + 49);
    }

    private void event(Days.Event e, LocalDate d, float x, float right, float y, String more) {
        p.setColor(color(e));
        c.drawRoundRect(x, y - 9, x + 3, y + 9, 1.5f, 1.5f, p);
        if (!more.isEmpty()) right -= put(more, right, y + 5, 12, Typeface.DEFAULT_BOLD, today, Paint.Align.RIGHT) + 6;
        String when = Days.when(e, d);
        if (!when.isEmpty()) right -= put(when, right, y + 5, 12, Typeface.DEFAULT, muted, Paint.Align.RIGHT) + 6;
        t.setTypeface(Typeface.DEFAULT_BOLD); t.setTextSize(14);
        String s = TextUtils.ellipsize(e.title, t, Math.max(0, right - x - 10), TextUtils.TruncateAt.END).toString();
        put(s, x + 10, y + 5, 14, Typeface.DEFAULT_BOLD, e.refused ? danger : text, Paint.Align.LEFT);
    }

    /** Barre de la journée : couleur du temps, icône au-dessus, heure de chaque changement en dessous */
    private void bar(List<Wx.Seg> segs, float x0, float x1, float mid) {
        if (segs.isEmpty()) return;
        int[] colors = {0xfffbbf24, glass && !dark ? 0xff7c8797 : 0xffa9b2c0, 0xff3b9de0, glass && !dark ? 0xff5fb0ea : 0xff8ccbf7, dark ? 0xff8093b5 : 0xff475a78};
        int from = segs.get(0).from, to = segs.get(segs.size() - 1).to;
        float u = (x1 - x0) / (to - from), lastLabel = -100, lastIcon = -100;
        for (Wx.Seg s : segs) {
            float a = x0 + (s.from - from) * u, b = x0 + (s.to - from) * u;
            p.setColor(colors[s.w.group()]);
            c.drawRoundRect(a, mid + 2, Math.max(a + 3, b - 2), mid + 8, 3, 3, p);
            float ix = Math.max(x0, Math.min((a + b) / 2 - 11, x1 - 20));
            if (ix > lastIcon + 20) { icon(s.w, ix, mid - 21, 22); lastIcon = ix; }
            String label = s.from + "h";
            t.setTypeface(Typeface.DEFAULT); t.setTextSize(11);
            float lx = Math.min(a, x1 - t.measureText(label));
            if (lx > lastLabel + 4) lastLabel = lx + put(label, lx, mid + 19, 11, Typeface.DEFAULT, muted, Paint.Align.LEFT);
        }
    }

    // ---------- 4 × 1 : météo des 7 jours ----------
    void week(Model m) {
        fit(330, 88, 1.35f);
        float cw = (w - 16) / 7, y = (h - 78) / 2;
        for (int i = 0; i < 7; i++) {
            LocalDate d = m.day(i);
            Wx wx = m.weather.days.get(d);
            float cx = 8 + cw * (i + .5f);
            boolean today = i == 0;
            put(wx == null ? name(d) : name(d) + " " + d.getDayOfMonth(), cx, y + 10, 12, today ? Typeface.DEFAULT_BOLD : Typeface.DEFAULT, today ? this.today : muted, Paint.Align.CENTER);
            if (wx == null) {
                p.setColor(today ? c1 : surface);
                c.drawCircle(cx, y + 34, 17, p);
                put(String.valueOf(d.getDayOfMonth()), cx, y + 39, 15, bold, today ? on1 : text, Paint.Align.CENTER);
                continue;
            }
            if (today) {
                p.setColor(this.today != c1 ? surface : mix(c1, bg, dark ? .2f : .14f));
                c.drawRoundRect(cx - 21, y + 16, cx + 21, y + 50, 12, 12, p);
            }
            icon(wx, cx - 17, y + 16, 34);
            String max = wx.max + "°", min = " " + wx.min + "°";
            t.setTextSize(12); t.setTypeface(Typeface.DEFAULT_BOLD); float a = t.measureText(max);
            t.setTypeface(Typeface.DEFAULT); float b = t.measureText(min);
            float x = cx - (a + b) / 2;
            put(max, x, y + 63, 12, Typeface.DEFAULT_BOLD, text, Paint.Align.LEFT);
            put(min, x + a, y + 63, 12, Typeface.DEFAULT, muted, Paint.Align.LEFT);
        }
        marks(m, 8, cw, y + 68);
        // la météo reste lisible sans compte : on signale seulement que les événements manquent
        if (!m.linked) put("Touche pour relier ton compte", w / 2, y + 76, 11, Typeface.DEFAULT_BOLD, today, Paint.Align.CENTER);
    }

    // ---------- Pense-bête : en-tête et messages (les lignes sont une vraie liste Android, voir ListService) ----------
    static final int HEAD = 50;  // hauteur de l'en-tête dans widget_list.xml
    void list(Model m) {
        w = W; h = H;
        String say = !m.linked ? "Touche ici pour relier ton compte" : !m.listChosen ? "Touche ici pour choisir un pense-bête" : m.list == null ? "Chargement…" : m.list.items.isEmpty() ? "Rien pour l'instant" : null;
        float right = w - 12;
        if (m.list != null) {
            line(R.drawable.ic_add, w - 28, 27, 24, today); line(R.drawable.ic_refresh, w - 68, 27, 20, muted);
            right = w - 92;
            if (w > 230 && !m.list.items.isEmpty()) right -= put(m.list.done + "/" + m.list.items.size(), right, 32, 13, Typeface.DEFAULT, muted, Paint.Align.RIGHT) + 8;
        }
        t.setTypeface(bold); t.setTextSize(17);
        put(TextUtils.ellipsize(m.list == null ? "Pense-bête" : m.list.name, t, Math.max(0, right - 16), TextUtils.TruncateAt.END).toString(), 16, 33, 17, bold, text, Paint.Align.LEFT);
        if (say == null) return;
        t.setTypeface(Typeface.DEFAULT_BOLD); t.setTextSize(14);
        say = TextUtils.ellipsize(say, t, w - 24, TextUtils.TruncateAt.END).toString();
        put(say, w / 2, HEAD + (h - HEAD) / 2, 14, Typeface.DEFAULT_BOLD, m.linked && m.listChosen ? muted : today, Paint.Align.CENTER);
    }

    // ---------- Communs ----------
    static int text(boolean dark, boolean glass) { return Color.parseColor(glass && dark ? "#ffffff" : dark ? "#eceef2" : "#16181d"); }
    static int muted(boolean dark, boolean glass) { return Color.parseColor(glass ? dark ? "#f3f5f8" : "#1f242d" : dark ? "#9aa1ad" : "#6b7280"); }
    /** Icône au trait, centrée */
    private void line(int icon, float x, float y, float size, int color) {
        Drawable d = ctx.getDrawable(icon).mutate();
        d.setTint(color);
        c.save();
        c.translate(x - size / 2, y - size / 2);
        c.scale(size / 96, size / 96);  // dessinée en grand puis réduite : nette
        d.setBounds(0, 0, 96, 96);
        d.draw(c);
        c.restore();
    }
    private String name(LocalDate d) {
        Locale fr = Locale.FRANCE;
        if (d.getDayOfMonth() == 1) {
            String s = d.getMonth().getDisplayName(TextStyle.SHORT, fr).replace(".", "");
            return s.substring(0, 1).toUpperCase(fr) + s.substring(1);
        }
        return d.getDayOfWeek().getDisplayName(TextStyle.NARROW, fr).toUpperCase(fr);
    }
    private int color(Days.Event e) { return e.refused ? danger : e.scope.equals("conv") ? c2 : e.scope.equals("friends") ? c3 : solo; }

    /** Points et traits sous les jours, comme sur l'accueil */
    private void marks(Model m, float left, float cw, float y) {
        for (Days.Bar b : m.bars) {
            float a = left + cw * b.col + (b.first ? 5 : 0), z = left + cw * (b.col + b.len) - (b.last ? 5 : 0), top = y + b.lane * 6;
            p.setColor(color(b.e));
            Path path = new Path();
            float l = b.first ? 2 : 0, r = b.last ? 2 : 0;
            path.addRoundRect(new RectF(a, top, z, top + 4), new float[]{l, l, r, r, r, r, l, l}, Path.Direction.CW);
            c.drawPath(path, p);
        }
        for (int i = 0; i < 7; i++) {
            boolean under = false;
            for (Days.Bar b : m.bars) if (b.lane == 0 && b.col <= i && i < b.col + b.len) under = true;
            int n = 0;
            int[] col = new int[3];
            for (Days.Event e : Days.on(m.events, m.day(i))) {
                boolean drawn = false;
                for (Days.Bar b : m.bars) if (b.e == e && b.col <= i && i < b.col + b.len) drawn = true;
                if (!drawn && n < 3) col[n++] = color(e);
            }
            float cx = left + cw * (i + .5f) - (n - 1) * 3.5f, cy = y + (under ? 8 : 2.5f);
            for (int k = 0; k < n; k++) {
                if (under && Color.alpha(bg) == 255) { p.setColor(bg); c.drawCircle(cx + k * 7, cy, 3.2f, p); }
                p.setColor(col[k]);
                c.drawCircle(cx + k * 7, cy, under ? 2.2f : 2.5f, p);
            }
        }
    }

    /** Écrit un texte et renvoie sa largeur */
    private float put(String s, float x, float y, float size, Typeface f, int color, Paint.Align align) {
        if (glass && f == Typeface.DEFAULT) f = MEDIUM;  // texte fin peu lisible sur une photo
        t.setTypeface(f); t.setTextSize(size); t.setColor(color); t.setTextAlign(align);
        c.drawText(s, x, y, t);
        return t.measureText(s);
    }
    private static int mix(int a, int b, float k) {
        return Color.rgb(Math.round(Color.red(a) * k + Color.red(b) * (1 - k)), Math.round(Color.green(a) * k + Color.green(b) * (1 - k)), Math.round(Color.blue(a) * k + Color.blue(b) * (1 - k)));
    }

    // ---------- Icônes météo : mêmes dessins que src/components/WeatherIcon.tsx (40 × 40) ----------
    private static final float[][][] RAIN = {{{20, 31, 1}}, {{16.5f, 29, .9f}, {23, 33.5f, 1}}, {{14.5f, 29, .85f}, {25.5f, 29.5f, .85f}, {20, 34.5f, 1}}};
    private static final float[][][] STORM = {{{25, 31, 1}}, {{23.5f, 29, .9f}, {28.5f, 33.5f, 1}}, {{22.5f, 29, .85f}, {30, 29.5f, .85f}, {26.3f, 34.5f, 1}}};

    private void icon(Wx x, float left, float top, float size) {
        c.save();
        c.translate(left, top);
        c.scale(size / 40, size / 40);
        float up = x.drops > 0 ? -3 : 0;
        switch (x.kind) {
            case SUN: sun(20, 20, 6.5f, 2.2f); break;
            case PART: sun(14, 13 + up * .5f, 4.3f, 1.8f); cloud(22, 22 + up, 1, 0xffffffff, 0xffcfd8e3); break;
            case CLOUD:
                if (x.drops >= 3) cloud(20, 20 + up, 1.2f, 0xff8892a0, 0xff3f4a5a);
                else if (x.drops == 2) cloud(20, 20 + up, 1.2f, 0xffa3acb9, 0xff5f6b7c);
                else cloud(20, 20 + up, 1.2f, 0xffc3cad5, 0xff7c8797);
                break;
            case STORM: cloud(20, 17 + up * .4f, 1.2f, 0xff64748b, 0xff1e293b); bolt(x.drops > 0 ? 14 : 20, 29 + up * .3f); break;
        }
        int n = x.mix ? Math.max(2, x.drops) : x.drops;
        if (n > 0) {
            float[][] at = (x.kind == Wx.Kind.STORM ? STORM : RAIN)[n - 1];
            for (int i = 0; i < at.length; i++) {
                float k = x.mix && x.drops == 1 ? at[i][2] * .75f : at[i][2];
                if (x.snow || (x.mix && i % 2 == 1)) flake(at[i][0], at[i][1] - .5f, 3.6f * k); else drop(at[i][0], at[i][1], k);
            }
        }
        c.restore();
    }
    private Paint shaded(Shader s, boolean shadow) {
        Paint q = new Paint(Paint.ANTI_ALIAS_FLAG);
        q.setShader(s);
        if (shadow) q.setShadowLayer(1.8f, 0, 1.2f, 0x400f172a);
        return q;
    }
    private static Shader down(float y0, float y1, int a, int b) { return new LinearGradient(0, y0, 0, y1, a, b, Shader.TileMode.CLAMP); }

    private void sun(float x, float y, float r, float sw) {
        Paint q = new Paint(Paint.ANTI_ALIAS_FLAG);
        q.setColor(0xfffbbf24); q.setStrokeWidth(sw); q.setStrokeCap(Paint.Cap.ROUND);
        for (int i = 0; i < 8; i++) {
            float a = (float) Math.cos(i * Math.PI / 4), b = (float) Math.sin(i * Math.PI / 4);
            c.drawLine(x + a * (r + 2.4f), y + b * (r + 2.4f), x + a * (r + 5.6f), y + b * (r + 5.6f), q);
        }
        c.drawCircle(x, y, r, shaded(new RadialGradient(x - .2f * r, y - .3f * r, 1.4f * r, new int[]{0xfffde68a, 0xfffbbf24, 0xfff59e0b}, new float[]{0, .6f, 1}, Shader.TileMode.CLAMP), true));
    }
    private void cloud(float x, float y, float s, int a, int b) {
        Path q = new Path();
        q.moveTo(x - 10 * s, y + 6 * s);
        q.cubicTo(x - 15 * s, y + 6 * s, x - 15 * s, y - 2 * s, x - 9 * s, y - 2 * s);
        q.cubicTo(x - 8 * s, y - 9 * s, x + 2 * s, y - 11 * s, x + 4 * s, y - 4 * s);
        q.cubicTo(x + 9 * s, y - 7 * s, x + 15 * s, y - 3 * s, x + 12 * s, y + 2 * s);
        q.cubicTo(x + 15 * s, y + 3 * s, x + 15 * s, y + 6 * s, x + 11 * s, y + 6 * s);
        q.close();
        c.drawPath(q, shaded(down(y - 8.5f * s, y + 6 * s, a, b), true));
    }
    private void drop(float x, float y, float s) {
        Path q = new Path();
        q.moveTo(x, y - 4 * s);
        q.cubicTo(x + 3 * s, y, x + 2.6f * s, y + 3 * s, x, y + 3 * s);
        q.cubicTo(x - 2.6f * s, y + 3 * s, x - 3 * s, y, x, y - 4 * s);
        q.close();
        c.drawPath(q, shaded(down(y - 4 * s, y + 3 * s, 0xff7dd3fc, 0xff2563eb), false));
    }
    private void flake(float x, float y, float r) {
        Paint q = new Paint(Paint.ANTI_ALIAS_FLAG);
        q.setColor(0xff7cc4fa); q.setStrokeWidth(1.5f); q.setStrokeCap(Paint.Cap.ROUND);
        for (int i = 0; i < 3; i++) {
            float a = (float) Math.cos(i * Math.PI / 3) * r, b = (float) Math.sin(i * Math.PI / 3) * r;
            c.drawLine(x - a, y - b, x + a, y + b, q);
        }
    }
    private void bolt(float x, float y) {
        Path q = new Path();
        q.moveTo(x + 1.5f, y - 6); q.lineTo(x - 3.5f, y + 1); q.lineTo(x, y + 1); q.lineTo(x - 2, y + 7); q.lineTo(x + 4, y - 1); q.lineTo(x + .5f, y - 1);
        q.close();
        c.drawPath(q, shaded(down(y - 6, y + 7, 0xfffef08a, 0xfff59e0b), true));
    }
}

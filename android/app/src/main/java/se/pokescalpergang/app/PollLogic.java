package se.pokescalpergang.app;

import java.text.Normalizer;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Beslutar vilka notiser bakgrundspollningen ska visa. Ren logik utan
 * Android-beroenden så den kan testas på datorn (android/tests).
 *
 * Samma regler som webbsidan, så långt serverdatan räcker:
 *  - ⭐ Följer (marks=interested) på Tradera: notis när ≤20 min kvar
 *    (pollningen körs var 15:e minut, så 5-minutersregeln på webben
 *    skulle missas med stängd app).
 *  - Favoritsökord: nya annonser (id som inte setts förut) som matchar.
 *    Första pollningen seedar bara seen-listan, inga notiser.
 *  - Prislarm: favoritannons med bud/pris under maxbudet.
 *  - Nya fynd: värde ≥500 kr, bud/pris ≤10 % av värdet, maxbud finns,
 *    inte misstänkt felmatchning. Batch där >25 % (och >50) är nya
 *    seedas tyst (dygnsbyte/katalogrotation är inte nya uppläggningar).
 * Varje notisnyckel visas en gång; anroparen sparar notified/seen.
 */
public final class PollLogic {
    public static final class Note {
        public final String key, title, body, url;
        Note(String k, String t, String b, String u) { key = k; title = t; body = b; url = u; }
    }

    public static final class Result {
        public final List<Note> notes = new ArrayList<>();
        public final Set<String> notified = new HashSet<>();
        public final Set<String> seenTradera = new HashSet<>();
        public final Set<String> seenVinted = new HashSet<>();
        public boolean seededTradera, seededVinted;
    }

    private PollLogic() {}

    public static String norm(String s) {
        if (s == null) return "";
        String n = Normalizer.normalize(s.toLowerCase(Locale.ROOT), Normalizer.Form.NFD)
            .replaceAll("\\p{M}", "");
        return n.replaceAll("[^a-z0-9]+", " ").trim();
    }

    public static boolean keywordMatches(String keyword, JSONObject card) {
        String hay = norm(card.optString("title") + " " + cm(card, "name")
            + " " + cm(card, "setName") + " " + cm(card, "cardNumber"));
        String squashed = hay.replace(" ", "");
        String[] tokens = norm(keyword).split(" ");
        boolean any = false;
        for (String t : tokens) {
            if (t.length() <= 1) continue;
            any = true;
            if (!hay.contains(" " + t + " ") && !(" " + hay + " ").contains(" " + t + " ")
                    && !squashed.contains(t)) return false;
        }
        return any;
    }

    private static String cm(JSONObject card, String field) {
        JSONObject cm = card.optJSONObject("cardmarket");
        return cm == null ? "" : cm.optString(field);
    }

    private static long endMs(JSONObject card) {
        String end = card.optString("endDate");
        if (end.isEmpty()) return -1;
        try { return OffsetDateTime.parse(end).toInstant().toEpochMilli(); }
        catch (Exception e) {
            try { return Instant.parse(end).toEpochMilli(); }
            catch (Exception e2) { return -1; }
        }
    }

    private static String kr(double v) {
        return String.format(Locale.forLanguageTag("sv-SE"), "%,.0f kr", v)
            .replace('\u00A0', ' ');
    }

    /**
     * @param state      synkad sidstate: {marks, vintedMarks, markedCards,
     *                   favorites:[{keyword}], newDeal:bool}
     * @param today      data/today.json eller null
     * @param vinted     data/vinted.json eller null
     * @param notifiedIn redan visade notisnycklar
     * @param seenT      sedda Tradera-id:n (tom + seeded=false första gången)
     */
    public static Result decide(JSONObject state, JSONObject today, JSONObject vinted, long nowMs,
                         Set<String> notifiedIn, Set<String> seenT, boolean seededT,
                         Set<String> seenV, boolean seededV) {
        Result r = new Result();
        r.notified.addAll(notifiedIn);
        r.seenTradera.addAll(seenT);
        r.seenVinted.addAll(seenV);
        r.seededTradera = seededT;
        r.seededVinted = seededV;
        if (state == null) state = new JSONObject();

        List<String> keywords = new ArrayList<>();
        JSONArray favs = state.optJSONArray("favorites");
        if (favs != null) for (int i = 0; i < favs.length(); i++) {
            JSONObject f = favs.optJSONObject(i);
            String kw = f != null ? f.optString("keyword") : favs.optString(i);
            if (!kw.isEmpty()) keywords.add(kw);
        }
        boolean newDeal = state.optBoolean("newDeal", true);

        // ⭐ Följer som slutar snart — ur markedCards-kopian så det
        // fungerar även om annonsen lämnat today.json.
        JSONObject marks = state.optJSONObject("marks");
        JSONObject marked = state.optJSONObject("markedCards");
        if (marks != null && marked != null) {
            Iterator<String> it = marks.keys();
            while (it.hasNext()) {
                String id = it.next();
                if (!"interested".equals(marks.optString(id))) continue;
                JSONObject card = marked.optJSONObject(id);
                if (card == null) continue;
                long end = endMs(card);
                if (end < 0) continue;
                long left = end - nowMs;
                String key = "soon:" + id;
                if (left > 0 && left <= 20 * 60_000L && !r.notified.contains(key)) {
                    long min = Math.max(1, Math.round(left / 60_000.0));
                    r.notes.add(new Note(key, "⏳ " + min + " min kvar",
                        card.optString("title") + " — bud "
                            + kr(card.optDouble("currentPriceSek", 0)),
                        card.optString("url")));
                    r.notified.add(key);
                }
            }
        }

        scan(r, today, "tradera", "Tradera", keywords, newDeal, nowMs);
        scan(r, vinted, "vinted", "Vinted", keywords, newDeal, nowMs);
        return r;
    }

    private static void scan(Result r, JSONObject data, String source, String label,
                             List<String> keywords, boolean newDeal, long nowMs) {
        if (data == null) return;
        JSONArray cards = data.optJSONArray("cards");
        if (cards == null) return;
        Set<String> seen = "vinted".equals(source) ? r.seenVinted : r.seenTradera;
        boolean seeded = "vinted".equals(source) ? r.seededVinted : r.seededTradera;

        List<JSONObject> fresh = new ArrayList<>();
        for (int i = 0; i < cards.length(); i++) {
            JSONObject c = cards.optJSONObject(i);
            if (c == null) continue;
            String id = c.optString("id", c.optString("url"));
            if (id.isEmpty()) continue;
            if (seeded && !seen.contains(id)) fresh.add(c);
            seen.add(id);
        }
        if ("vinted".equals(source)) r.seededVinted = true; else r.seededTradera = true;
        if (!seeded) return; // första pollningen: seeda tyst

        boolean batchRotation = fresh.size() > 50 && fresh.size() > cards.length() * 0.25;

        // Favoritträffar bland nya annonser.
        int favNotes = 0;
        for (JSONObject c : fresh) {
            if (batchRotation || favNotes >= 5) break;
            if (endMs(c) > 0 && endMs(c) <= nowMs) continue;
            for (String kw : keywords) {
                if (!keywordMatches(kw, c)) continue;
                String key = "fav:" + source + ":" + c.optString("id");
                if (r.notified.contains(key)) break;
                r.notes.add(new Note(key, "★ Ny favoritannons på " + label,
                    c.optString("title"), c.optString("url")));
                r.notified.add(key);
                favNotes++;
                break;
            }
        }

        // Prislarm + nya fynd på alla aktuella annonser (dedupe via nyckel).
        int dealNotes = 0;
        for (int i = 0; i < cards.length(); i++) {
            JSONObject c = cards.optJSONObject(i);
            if (c == null) continue;
            long end = endMs(c);
            if (end > 0 && end <= nowMs) continue;
            double price = c.optDouble("currentPriceSek", Double.NaN);
            if (Double.isNaN(price)) continue;
            double maxBid = c.optDouble("maxBidSek", Double.NaN);
            String id = c.optString("id");

            boolean fav = false;
            for (String kw : keywords) if (keywordMatches(kw, c)) { fav = true; break; }
            if (fav && !Double.isNaN(maxBid) && price <= maxBid) {
                String key = "alarm:" + source + ":" + id;
                if (!r.notified.contains(key)) {
                    r.notes.add(new Note(key, "🔔 Prislarm under maxbud",
                        c.optString("title") + " — pris " + kr(price)
                            + ", maxbud " + kr(maxBid), c.optString("url")));
                    r.notified.add(key);
                }
            }

            if (newDeal && !batchRotation && dealNotes < 5 && fresh.contains(c)
                    && !c.optBoolean("suspect", false)) {
                double value = c.optDouble("normalPriceSek", Double.NaN);
                if (!Double.isNaN(value) && value >= 500 && price <= value * 0.10
                        && !Double.isNaN(maxBid)) {
                    String key = "newdeal:" + source + ":" + id;
                    if (!r.notified.contains(key)) {
                        r.notes.add(new Note(key, "💎 Nytt kort, lågt bud på " + label,
                            c.optString("title") + " — bud " + kr(price)
                                + ", värde " + kr(value) + ", maxbud " + kr(maxBid),
                            c.optString("url")));
                        r.notified.add(key);
                        dealNotes++;
                    }
                }
            }
        }
    }
}

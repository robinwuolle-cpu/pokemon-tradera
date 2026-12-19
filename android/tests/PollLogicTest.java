import java.util.HashSet;
import java.util.Set;
import org.json.JSONObject;
import se.pokescalpergang.app.PollLogic;

/** Host-tester för notislogiken: javac med org.json-jar, kör main. */
public class PollLogicTest {
    static int ok = 0;
    static void check(boolean cond, String name) {
        if (!cond) throw new AssertionError("FAIL: " + name);
        ok++;
        System.out.println("OK " + name);
    }

    public static void main(String[] args) throws Exception {
        long now = java.time.OffsetDateTime.parse("2026-12-19T18:00:00+01:00")
            .toInstant().toEpochMilli();
        JSONObject state = new JSONObject()
            .put("marks", new JSONObject().put("111", "interested").put("222", "uninterested"))
            .put("markedCards", new JSONObject()
                .put("111", new JSONObject().put("id", 111).put("title", "Charizard 4/102")
                    .put("url", "https://www.tradera.com/item/111")
                    .put("currentPriceSek", 900)
                    .put("endDate", "2026-12-19T18:12:00+01:00"))
                .put("222", new JSONObject().put("id", 222).put("title", "Pikachu")
                    .put("endDate", "2026-12-19T18:05:00+01:00")))
            .put("favorites", new org.json.JSONArray()
                .put(new JSONObject().put("keyword", "Umbreon VMAX 215")))
            .put("newDeal", true);
        JSONObject today = new JSONObject().put("cards", new org.json.JSONArray()
            .put(new JSONObject().put("id", 333).put("title", "Umbreon VMAX 215/203")
                .put("url", "https://www.tradera.com/item/333")
                .put("currentPriceSek", 100).put("maxBidSek", 800)
                .put("normalPriceSek", 2000)
                .put("endDate", "2026-12-19T23:00:00+01:00"))
            .put(new JSONObject().put("id", 444).put("title", "Bulbasaur 1/102")
                .put("currentPriceSek", 10).put("maxBidSek", 300)
                .put("normalPriceSek", 1000)
                .put("endDate", "2026-12-19T23:00:00+01:00")));

        // Första pollningen seedar seen tyst, men Följer-notisen går ändå.
        PollLogic.Result r1 = PollLogic.decide(state, today, null, now,
            new HashSet<>(), new HashSet<>(), false, new HashSet<>(), false);
        check(r1.notes.size() == 1 && r1.notes.get(0).key.equals("soon:111"),
            "foljer slutar snart, ointressant ignoreras, seed tyst");
        check(r1.seededTradera && r1.seenTradera.size() == 2, "seen seedad");

        // Andra pollningen med ny favoritannons + fynd.
        JSONObject today2 = new JSONObject(today.toString());
        today2.getJSONArray("cards").put(new JSONObject().put("id", 555)
            .put("title", "Umbreon VMAX 215 alt art")
            .put("url", "https://www.tradera.com/item/555")
            .put("currentPriceSek", 50).put("maxBidSek", 900)
            .put("normalPriceSek", 3000)
            .put("endDate", "2026-12-20T20:00:00+01:00"));
        PollLogic.Result r2 = PollLogic.decide(state, today2, null, now,
            r1.notified, r1.seenTradera, true, new HashSet<>(), false);
        Set<String> keys = new HashSet<>();
        for (PollLogic.Note n : r2.notes) keys.add(n.key);
        check(keys.contains("fav:tradera:555"), "ny favoritannons notifieras");
        check(keys.contains("alarm:tradera:333"), "prislarm under maxbud");
        check(!keys.contains("soon:111"), "foljer-notis bara en gang");

        // Tredje pollningen: inget nytt, inga dubbletter.
        PollLogic.Result r3 = PollLogic.decide(state, today2, null, now,
            r2.notified, r2.seenTradera, true, new HashSet<>(), false);
        check(r3.notes.isEmpty(), "inga dubbelnotiser");

        check(PollLogic.keywordMatches("Pokémon 151", new JSONObject()
            .put("title", "Pokemon 151 booster")), "keyword normaliserar accenter");
        System.out.println("ALLA " + ok + " TESTER OK");
    }
}

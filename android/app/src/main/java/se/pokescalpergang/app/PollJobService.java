package se.pokescalpergang.app;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.HashSet;
import java.util.Set;
import org.json.JSONObject;

/**
 * Bakgrundspollning var 15:e minut (Androids minimum för periodiska jobb;
 * systemet kan fördröja vid batterisparläge). Hämtar samma publika
 * datafiler som sidan — ingen server, ingen FCM, ingen Blaze-plan.
 * Notiserna är alltså lokala och kommer med appen stängd, men inte
 * sekundsnabbt som riktig push.
 */
public class PollJobService extends JobService {
    static final String PREFS = "pokescalpergang";
    static final String SITE = "https://robinwuolle-cpu.github.io/pokemon-tradera/";
    private static final int JOB_PERIODIC = 1;
    private static final int JOB_ONCE = 2;

    static void schedule(Context ctx) {
        JobScheduler js = ctx.getSystemService(JobScheduler.class);
        if (js == null) return;
        ComponentName svc = new ComponentName(ctx, PollJobService.class);
        js.schedule(new JobInfo.Builder(JOB_PERIODIC, svc)
            .setPeriodic(15 * 60_000L, 5 * 60_000L)
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
            .setPersisted(true)
            .build());
    }

    static void runOnce(Context ctx) {
        JobScheduler js = ctx.getSystemService(JobScheduler.class);
        if (js == null) return;
        js.schedule(new JobInfo.Builder(JOB_ONCE,
                new ComponentName(ctx, PollJobService.class))
            .setMinimumLatency(1_000)
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
            .build());
    }

    @Override
    public boolean onStartJob(JobParameters params) {
        new Thread(() -> {
            try { poll(getApplicationContext()); }
            catch (Exception ignored) { /* nästa körning tar igen det */ }
            jobFinished(params, false);
        }).start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) { return true; }

    static void poll(Context ctx) throws Exception {
        SharedPreferences p = ctx.getSharedPreferences(PREFS, MODE_PRIVATE);
        String stateJson = p.getString("state", null);
        if (stateJson == null) return; // inget synkat ännu (appen ej öppnad)
        JSONObject state = new JSONObject(stateJson);
        JSONObject today = fetchJson(SITE + "data/today.json");
        JSONObject vinted = fetchJson(SITE + "data/vinted.json");

        PollLogic.Result r = PollLogic.decide(state, today, vinted,
            System.currentTimeMillis(),
            p.getStringSet("notified", new HashSet<>()),
            p.getStringSet("seenTradera", new HashSet<>()),
            p.getBoolean("seededTradera", false),
            p.getStringSet("seenVinted", new HashSet<>()),
            p.getBoolean("seededVinted", false));

        // Annonsprofilen i appen först (Robin 2026-12-20): notisen
        // öppnar djup-länken #annons=<url>, inte annonsen direkt.
        // Kräver ny APK för bakgrundsnotiserna; sidnotiserna går
        // via android-bridge.js och fungerar med befintlig APK.
        for (PollLogic.Note n : r.notes)
            Notify.show(ctx, n.key, n.title, n.body, profileUrl(n.url));

        // Begränsa lagringen: behåll senaste ~5000 id:n / 1000 nycklar.
        p.edit()
            .putStringSet("notified", cap(r.notified, 1000))
            .putStringSet("seenTradera", cap(r.seenTradera, 5000))
            .putStringSet("seenVinted", cap(r.seenVinted, 5000))
            .putBoolean("seededTradera", r.seededTradera)
            .putBoolean("seededVinted", r.seededVinted)
            .apply();
    }

    static String profileUrl(String url) {
        try {
            URL u = new URL(url);
            String host = u.getHost();
            if ((host.endsWith("tradera.com") || host.contains("vinted."))
                    && u.getPath().matches("/(item|items)/\\d+.*"))
                return SITE + (host.contains("vinted.")
                        ? "vinted.html" : "index.html")
                        + "#annons=" + URLEncoder.encode(url, "UTF-8");
        } catch (Exception ignored) {}
        return url;
    }

    private static Set<String> cap(Set<String> in, int max) {
        if (in.size() <= max) return new HashSet<>(in);
        Set<String> out = new HashSet<>();
        for (String s : in) { out.add(s); if (out.size() >= max) break; }
        return out;
    }

    private static JSONObject fetchJson(String url) {
        try {
            HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
            c.setConnectTimeout(15_000);
            c.setReadTimeout(30_000);
            c.setRequestProperty("User-Agent", "PokeScalperGangAndroid/1.0");
            if (c.getResponseCode() != 200) return null;
            StringBuilder sb = new StringBuilder();
            try (BufferedReader br = new BufferedReader(new InputStreamReader(
                    c.getInputStream(), StandardCharsets.UTF_8))) {
                char[] buf = new char[8192];
                int n;
                while ((n = br.read(buf)) > 0) sb.append(buf, 0, n);
            }
            return new JSONObject(sb.toString());
        } catch (Exception e) {
            return null;
        }
    }
}

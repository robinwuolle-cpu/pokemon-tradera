package se.pokescalpergang.app;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

/**
 * PokéScalperGang som Android-app: samma sida som på webben i en WebView,
 * plus nativ notisbrygga (assets/android-bridge.js på sidan) och
 * bakgrundspollning för notiser med stängd app.
 *
 * Inloggningen är sidans Google Identity Services-flöde. Google kan
 * blockera OAuth i inbäddade WebViews, så: "; wv" tas bort ur
 * user-agenten, popup-fönster stöds (onCreateWindow) och cookies
 * (inkl. tredjepart) är på — det är det som krävs för att GIS/Firebase
 * ska ha en chans. Slutbeviset är inloggning på riktig telefon.
 */
public class MainActivity extends Activity {
    private WebView web;
    private ValueCallback<Uri[]> fileCallback;
    private static final int REQ_FILE = 10;
    private static final int REQ_NOTIF = 11;
    private static final int REQ_CAMERA = 12;

    /** Brygga som sidan når via window.PokeScalperGangAndroid. */
    public class Bridge {
        @JavascriptInterface
        public void notify(String title, String body, String url) {
            runOnUiThread(() -> Notify.show(MainActivity.this,
                "web:" + title + ":" + body + ":" + url, title, body, url));
        }

        @JavascriptInterface
        public String permissionState() {
            return Notify.permitted(MainActivity.this) ? "granted" : "default";
        }

        @JavascriptInterface
        public void requestNotifications() {
            runOnUiThread(MainActivity.this::askNotificationPermission);
        }

        /** Sidan synkar ⭐ Följer/favoriter hit så bakgrundsjobbet
         *  vet vad den ska bevaka när appen är stängd. */
        @JavascriptInterface
        public void syncState(String json) {
            SharedPreferences p = getSharedPreferences(PollJobService.PREFS, MODE_PRIVATE);
            if (json != null && !json.equals(p.getString("state", null))) {
                p.edit().putString("state", json).apply();
                PollJobService.runOnce(MainActivity.this);
            }
        }
    }

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        Notify.ensureChannel(this);
        PollJobService.schedule(this);
        askNotificationPermission();

        web = new WebView(this);
        setContentView(web);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setSupportMultipleWindows(true);
        s.setJavaScriptCanOpenWindowsAutomatically(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        // Ingen sidzoom i appen (Robin 2026-12-19): WebViewens egen
        // nypzoom av — bildvisningens zoom är sidans egen JS och
        // påverkas inte.
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        // Ta bort WebView-markören ("; wv") — Google avvisar annars
        // inloggning med disallowed_useragent.
        String ua = s.getUserAgentString();
        if (ua != null) s.setUserAgentString(ua.replace("; wv", ""));
        CookieManager cm = CookieManager.getInstance();
        cm.setAcceptCookie(true);
        cm.setAcceptThirdPartyCookies(web, true);
        web.addJavascriptInterface(new Bridge(), "PokeScalperGangAndroid");

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) {
                String scheme = req.getUrl().getScheme();
                if ("http".equals(scheme) || "https".equals(scheme)) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, req.getUrl())); }
                catch (Exception ignored) {}
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onCreateWindow(WebView v, boolean dialog,
                                          boolean userGesture, android.os.Message result) {
                // Popup (Google-inloggning): öppna i samma WebView.
                WebView popup = new WebView(MainActivity.this);
                popup.getSettings().setJavaScriptEnabled(true);
                popup.getSettings().setDomStorageEnabled(true);
                String pua = popup.getSettings().getUserAgentString();
                if (pua != null) popup.getSettings().setUserAgentString(pua.replace("; wv", ""));
                CookieManager.getInstance().setAcceptThirdPartyCookies(popup, true);
                popup.setWebViewClient(new WebViewClient() {
                    @Override
                    public boolean shouldOverrideUrlLoading(WebView pv, WebResourceRequest req) {
                        web.loadUrl(req.getUrl().toString());
                        return true;
                    }
                });
                WebView.WebViewTransport transport =
                    (WebView.WebViewTransport) result.obj;
                transport.setWebView(popup);
                result.sendToTarget();
                return true;
            }

            @Override
            public void onPermissionRequest(PermissionRequest req) {
                // Kameraskanningen (getUserMedia) i WebView.
                runOnUiThread(() -> {
                    if (checkSelfPermission(Manifest.permission.CAMERA)
                            == PackageManager.PERMISSION_GRANTED) {
                        req.grant(req.getResources());
                    } else {
                        pendingPermission = req;
                        requestPermissions(new String[]{Manifest.permission.CAMERA}, REQ_CAMERA);
                    }
                });
            }

            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb,
                                             FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = cb;
                Intent i = new Intent(Intent.ACTION_GET_CONTENT);
                i.setType("image/*");
                i.addCategory(Intent.CATEGORY_OPENABLE);
                try {
                    startActivityForResult(Intent.createChooser(i, "Välj kortbild"), REQ_FILE);
                } catch (Exception e) {
                    fileCallback = null;
                    return false;
                }
                return true;
            }
        });

        String start = PollJobService.SITE;
        String extra = getIntent() != null ? getIntent().getStringExtra("url") : null;
        if (extra != null && extra.startsWith("http")) {
            getIntent().removeExtra("url");
            web.loadUrl(extra);
        } else if (saved != null) web.restoreState(saved);
        else web.loadUrl(start);
    }

    private PermissionRequest pendingPermission;

    private void askNotificationPermission() {
        if (Build.VERSION.SDK_INT >= 33 && !Notify.permitted(this))
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQ_NOTIF);
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] results) {
        super.onRequestPermissionsResult(code, perms, results);
        boolean granted = results.length > 0
            && results[0] == PackageManager.PERMISSION_GRANTED;
        if (code == REQ_CAMERA && pendingPermission != null) {
            if (granted) pendingPermission.grant(pendingPermission.getResources());
            else pendingPermission.deny();
            pendingPermission = null;
        }
        if (code == REQ_NOTIF && !granted)
            Toast.makeText(this,
                "Utan notistillstånd kan PokéScalperGang inte varna om följda auktioner.",
                Toast.LENGTH_LONG).show();
    }

    @Override
    protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code == REQ_FILE && fileCallback != null) {
            Uri[] uris = null;
            if (result == RESULT_OK && data != null && data.getData() != null)
                uris = new Uri[]{data.getData()};
            fileCallback.onReceiveValue(uris);
            fileCallback = null;
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        String url = intent != null ? intent.getStringExtra("url") : null;
        if (url != null && url.startsWith("http") && web != null) web.loadUrl(url);
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        if (web != null) web.saveState(out);
    }

    @Override
    public void onBackPressed() {
        if (web != null && web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }
}

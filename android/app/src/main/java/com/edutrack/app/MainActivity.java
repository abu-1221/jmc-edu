package com.edutrack.app;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.JsPromptResult;
import android.webkit.JsResult;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebMessageCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import org.json.JSONObject;
import java.util.Collections;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.Toast;

import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

public class MainActivity extends Activity {
    private static final String APP_URL = "https://edutrack-two-mauve.vercel.app/";
    private static final int FILE_REQUEST = 1001;
    private static final int PERM_REQUEST = 1002;
    private static final int MAX_BLOB_BYTES = 20 * 1024 * 1024;
    private WebView webView;
    private View splash;
    private ValueCallback<Uri[]> fileCallback;
    private GeolocationPermissions.Callback geoCallback;
    private String geoOrigin;
    private AlertDialog jsDialog;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        FrameLayout root = new FrameLayout(this);
        webView = new WebView(this);
        webView.setLayoutParams(new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        splash = new View(this);
        splash.setBackgroundColor(Color.parseColor("#4f46e5"));
        splash.setLayoutParams(new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        root.addView(webView);
        root.addView(splash);
        setContentView(root);

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                if (url != null && url.startsWith("upi://")) {
                    Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                    i.setPackage("com.google.android.apps.nbu.paisa.user");
                    try {
                        startActivity(i);
                        Toast.makeText(MainActivity.this,
                                "Confirm payment with your college; EduTrack cannot verify it",
                                Toast.LENGTH_LONG).show();
                    } catch (ActivityNotFoundException e) {
                        Toast.makeText(MainActivity.this,
                                "No UPI app installed", Toast.LENGTH_LONG).show();
                    }
                    return true;
                }
                return false;
            }
            @Override
            public void onPageFinished(WebView view, String url) {
                if (SafeDl.isAllowedHttpUrl(url)) {
                    /* blob: downloads never reach DownloadListener, so intercept clicks on
                       blob download anchors in the MAIN frame of app-origin pages only.
                       The Java side re-checks the top-level origin in saveBlob; blob URLs
                       are themselves origin-bound. No new bridge surface is added. */
                    view.evaluateJavascript(
                        "(function(){if(window.__etDl||location.origin!=='https://edutrack-two-mauve.vercel.app')return;window.__etDl=1;"
                        + "window.__etBlobs={};window.__etBlobQ=[];var uo=URL.createObjectURL.bind(URL);URL.createObjectURL=function(b){var u=uo(b);try{window.__etBlobs[u]=b;window.__etBlobQ.push(u);while(window.__etBlobQ.length>8){var o=window.__etBlobQ.shift();delete window.__etBlobs[o];}}catch(e){}return u;};"
                        + "var ur=URL.revokeObjectURL.bind(URL);URL.revokeObjectURL=function(u){try{delete window.__etBlobs[u];var qi=window.__etBlobQ.indexOf(u);if(qi>=0)window.__etBlobQ.splice(qi,1);}catch(e){}return ur(u);};"
                        + "function etSave(a){var h=a.href||'';if(h.indexOf('blob:')!==0)return false;"
                        + "if(typeof etDl==='undefined')return false;"
                        + "var now=Date.now();if(a.__etDlT&&(now-a.__etDlT)<3000)return true;a.__etDlT=now;"
                        + "var dn=(a.getAttribute('download')||'download');"
                        + "function rd(b){var r=new FileReader();r.onloadend=function(){etDl.postMessage(JSON.stringify({d:r.result,n:dn,m:(b.type||'')}));};r.onerror=function(){try{etDl.postMessage(JSON.stringify({err:'fr',n:dn}));}catch(e){}};r.readAsDataURL(b);}"
                        + "var cb=window.__etBlobs[h];if(cb){rd(cb);return true;}"
                        + "var x=new XMLHttpRequest();x.open('GET',h);x.responseType='blob';"
                        + "x.onload=function(){rd(x.response);};"
                        + "x.onerror=function(){try{etDl.postMessage(JSON.stringify({err:'xhr',n:dn}));}catch(e){}};x.send();return true;}"
                        + "document.addEventListener('click',function(e){"
                        + "var a=e.target&&e.target.closest?e.target.closest('a[download]'):null;if(!a)return;"
                        + "if(etSave(a))e.preventDefault();},true);"
                        + "var oc=HTMLAnchorElement.prototype.click;"
                        + "HTMLAnchorElement.prototype.click=function(){try{if(etSave(this))return;}catch(e){}return oc.apply(this,arguments);};"
                        + "window.__etRoutes=[location.hash||''];"
                        + "window.addEventListener('hashchange',function(){"
                        + "if(window.__etNav){window.__etNav=false;return;}"
                        + "var r=window.__etRoutes,h=location.hash;"
                        + "if(h==='#/login'||h===''||h==='#/'){window.__etRoutes=[h];return;}"
                        + "if(r.length>1&&h===r[r.length-2]){r.pop();return;}"
                        + "r.push(h);if(r.length>50)r.shift();});"
                        + "window.__etBack=function(){var r=window.__etRoutes;if(r&&r.length>1){r.pop();window.__etNav=true;location.hash=r[r.length-1];return true;}return false;};"
                        + "})()", null);
                }
                String t = view.getTitle();
                if (t != null && t.contains("JMC") && splash.getVisibility() == View.VISIBLE) {
                    splash.animate().alpha(0f).setDuration(300).withEndAction(new Runnable() {
                        @Override public void run() { splash.setVisibility(View.GONE); }
                    }).start();
                }
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                fileCallback = cb;
                Intent i = p.createIntent();
                try { startActivityForResult(i, FILE_REQUEST); }
                catch (ActivityNotFoundException e) { fileCallback = null; return false; }
                return true;
            }
            @Override
            public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback cb) {
                geoCallback = cb; geoOrigin = origin;
                requestPermissions(new String[]{
                        Manifest.permission.ACCESS_FINE_LOCATION,
                        Manifest.permission.ACCESS_COARSE_LOCATION}, PERM_REQUEST);
            }
            /* JS alert/confirm/prompt rendered as REAL native dialogs. The user
               decides; a dismissed dialog cancels the JS result (never auto-confirm). */
            @Override
            public boolean onJsAlert(WebView view, String url, String message, final JsResult result) {
                AlertDialog.Builder b = new AlertDialog.Builder(MainActivity.this)
                        .setTitle(getApplicationInfo().loadLabel(getPackageManager()))
                        .setMessage(message)
                        .setPositiveButton(android.R.string.ok, (d, w) -> result.confirm());
                showJsDialog(result, b);
                return true;
            }
            @Override
            public boolean onJsConfirm(WebView view, String url, String message, final JsResult result) {
                AlertDialog.Builder b = new AlertDialog.Builder(MainActivity.this)
                        .setTitle(getApplicationInfo().loadLabel(getPackageManager()))
                        .setMessage(message)
                        .setPositiveButton(android.R.string.ok, (d, w) -> result.confirm())
                        .setNegativeButton(android.R.string.cancel, (d, w) -> result.cancel());
                showJsDialog(result, b);
                return true;
            }
            @Override
            public boolean onJsPrompt(WebView view, String url, String message, String defaultValue,
                                      final JsPromptResult result) {
                final EditText input = new EditText(MainActivity.this);
                input.setText(defaultValue);
                input.setSelectAllOnFocus(true);
                int pad = (int) (20 * getResources().getDisplayMetrics().density);
                FrameLayout box = new FrameLayout(MainActivity.this);
                FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
                lp.leftMargin = pad; lp.rightMargin = pad;
                box.addView(input, lp);
                AlertDialog.Builder b = new AlertDialog.Builder(MainActivity.this)
                        .setTitle(getApplicationInfo().loadLabel(getPackageManager()))
                        .setMessage(message)
                        .setView(box)
                        .setPositiveButton(android.R.string.ok, (d, w) -> result.confirm(input.getText().toString()))
                        .setNegativeButton(android.R.string.cancel, (d, w) -> result.cancel());
                showJsDialog(result, b);
                input.requestFocus();
                return true;
            }
        });

        webView.setDownloadListener((url, userAgent, contentDisposition, mimetype, contentLength) -> handleDownload(url, userAgent, contentDisposition, mimetype));

        /* Origin-scoped web messaging for blob downloads. The WebView enforces
           allowedOriginRules: ONLY frames whose origin matches APP_ORIGIN receive the
           etDl JS object - untrusted frames/sites have no object to post to, and there
           is no global JavascriptInterface bridge any frame can reach. The framework
           supplies sourceOrigin and isMainFrame at call time (no top-URL race). */
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            /* Old WebView: blob downloads unavailable (secure path cannot be built);
               plain http(s) downloads via DownloadListener still work. */
            android.util.Log.w("EduTrack", "WEB_MESSAGE_LISTENER unsupported; blob downloads disabled");
        } else
        WebViewCompat.addWebMessageListener(webView, "etDl",
                Collections.singleton(SafeDl.APP_ORIGIN),
                new WebViewCompat.WebMessageListener() {
                    @Override
                    public void onPostMessage(WebView view, WebMessageCompat message,
                                              Uri sourceOrigin, boolean isMainFrame,
                                              JavaScriptReplyProxy replyProxy) {
                        android.util.Log.i("EduTrack", "etDl onPostMessage origin=" + sourceOrigin + " main=" + isMainFrame);
                        if (!SafeDl.maySave(sourceOrigin == null ? null : sourceOrigin.toString(), isMainFrame)) {
                            android.util.Log.w("EduTrack", "etDl rejected origin=" + sourceOrigin + " main=" + isMainFrame);
                            return;
                        }
                        try {
                            JSONObject o = new JSONObject(message.getData());
                            if (o.has("err")) {
                                android.util.Log.w("EduTrack", "saveBlob js error: " + o);
                                runOnUiThread(() -> Toast.makeText(MainActivity.this, "Download failed", Toast.LENGTH_LONG).show());
                                return;
                            }
                            saveBlobData(o.getString("d"), o.optString("n", "download"), o.optString("m", ""));
                        } catch (Exception e) {
                            android.util.Log.w("EduTrack", "saveBlob failed: " + e);
                            runOnUiThread(() -> Toast.makeText(MainActivity.this, "Download failed", Toast.LENGTH_LONG).show());
                        }
                    }
                });

        if (savedInstanceState != null) webView.restoreState(savedInstanceState);
        else webView.loadUrl(APP_URL);
    }


    /* JS dialog lifecycle: never show on a finishing/destroyed activity (WindowManager
       BadToken / WindowLeaked), single-flight, dismissed in onDestroy. A dismissed or
       unshowable dialog CANCELS the JS result - never auto-confirm. */
    private void showJsDialog(final JsResult result, AlertDialog.Builder b) {
        if (isFinishing() || isDestroyed()) { result.cancel(); return; }
        if (jsDialog != null && jsDialog.isShowing()) { try { jsDialog.dismiss(); } catch (RuntimeException ignored) {} }
        jsDialog = b.setOnCancelListener(d -> result.cancel()).create();
        try { jsDialog.show(); }
        catch (RuntimeException e) { jsDialog = null; result.cancel(); }
    }

    /* TRUE only while the WebView's current main-frame page is the app's own
       origin. The JS bridge and download listener must be inert on any other
       site the WebView may navigate to. */
    private boolean onAppPage() {
        final String[] u = new String[1];
        final CountDownLatch latch = new CountDownLatch(1);
        runOnUiThread(new Runnable() { @Override public void run() {
            u[0] = webView == null ? null : webView.getUrl(); latch.countDown();
        }});
        try { latch.await(2, TimeUnit.SECONDS); } catch (InterruptedException ignored) {}
        return SafeDl.isAllowedHttpUrl(u[0]);
    }

    /* User-initiated download (a tapped download link): blob: URLs are read back
       through the origin-scoped etDl web message; plain http(s) files go to
       DownloadManager. Only the app's own origin is allowed. */
    private void handleDownload(String url, String userAgent, String contentDisposition, String mimetype) {
        if (!onAppPage()) {
            Toast.makeText(this, "Downloads are only available inside EduTrack", Toast.LENGTH_LONG).show();
            return;
        }
        String name = SafeDl.pickFileName(contentDisposition, url, "download");
        if (SafeDl.isAllowedHttpUrl(url)) {
            try {
                DownloadManager.Request r = new DownloadManager.Request(Uri.parse(url));
                if (mimetype != null) r.setMimeType(mimetype);
                if (userAgent != null) r.addRequestHeader("User-Agent", userAgent);
                /* No Cookie/Authorization headers are attached: DownloadManager follows
                   redirects and would forward them cross-origin. The app's downloads are
                   public static assets and need no auth. */
                r.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                r.setTitle(name);
                if (Build.VERSION.SDK_INT >= 29) r.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name);
                else r.setDestinationInExternalFilesDir(this, Environment.DIRECTORY_DOWNLOADS, name);
                ((DownloadManager) getSystemService(DOWNLOAD_SERVICE)).enqueue(r);
                Toast.makeText(this, "Downloading " + name, Toast.LENGTH_SHORT).show();
            } catch (Exception e) {
                Toast.makeText(this, "Download failed to start", Toast.LENGTH_LONG).show();
            }
        } else {
            Toast.makeText(this, "This download is not supported in the app", Toast.LENGTH_LONG).show();
        }
    }

    private static String jsQuote(String s) {
        return "\"" + s.replace("\\", "\\\\").replace("\"", "\\\"").replace("'", "\\'") + "\"";
    }

    /* Writes a blob data URL to Downloads. The ONLY caller is the etDl web-message
       listener, which has already verified framework-supplied source origin + main
       frame via SafeDl.maySave. Filename sanitized, size capped. */
    private void saveBlobData(String dataUrl, String name, String mime) {
        String fname = SafeDl.sanitizeFileName(name);
        android.util.Log.i("EduTrack", "saveBlob start name=" + fname + " mime=" + mime + " dataLen=" + (dataUrl == null ? -1 : dataUrl.length()));
        try {
            if (dataUrl == null || dataUrl.length() > (long) MAX_BLOB_BYTES * 2) throw new IllegalStateException("too large");
            int comma = dataUrl.indexOf(',');
            if (comma < 0) throw new IllegalArgumentException("bad data url");
            byte[] raw = Base64.decode(dataUrl.substring(comma + 1), Base64.DEFAULT);
            if (raw.length > MAX_BLOB_BYTES) throw new IllegalStateException("too large");
            final String done;
            if (Build.VERSION.SDK_INT >= 29) {
                ContentValues v = new ContentValues();
                v.put(MediaStore.Downloads.DISPLAY_NAME, fname);
                v.put(MediaStore.Downloads.MIME_TYPE, (mime == null || mime.isEmpty()) ? "application/octet-stream" : mime);
                v.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                if (uri == null) throw new IllegalStateException("mediastore insert failed");
                try (OutputStream os = getContentResolver().openOutputStream(uri)) { os.write(raw); }
                done = "Downloads/" + fname;
            } else {
                File dir = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                File f = new File(dir, fname);
                try (OutputStream os = new FileOutputStream(f)) { os.write(raw); }
                done = f.getAbsolutePath();
            }
            runOnUiThread(() -> Toast.makeText(MainActivity.this, "Downloaded to " + done, Toast.LENGTH_LONG).show());
        } catch (Exception e) {
            runOnUiThread(() -> Toast.makeText(MainActivity.this, "Download failed", Toast.LENGTH_LONG).show());
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == FILE_REQUEST && fileCallback != null) {
            fileCallback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode, data));
            fileCallback = null;
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == PERM_REQUEST && geoCallback != null) {
            boolean granted = grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
            geoCallback.invoke(geoOrigin, granted, false);
            geoCallback = null; geoOrigin = null;
        }
    }

    @Override
    protected void onDestroy() {
        if (jsDialog != null && jsDialog.isShowing()) {
            try { jsDialog.dismiss(); } catch (RuntimeException ignored) {}
        }
        jsDialog = null;
        super.onDestroy();
    }

    @Override
    public void onBackPressed() {
        boolean cgb = webView != null && webView.canGoBack();
        android.util.Log.i("EduTrack", "onBackPressed canGoBack=" + cgb + " url=" + (webView == null ? null : webView.getUrl()));
        if (cgb) { webView.goBack(); return; }
        /* Hash routes create no WebView history, so Back would otherwise kill the app.
           Walk the SPA route stack instead; exit only when there is nowhere in-app to go. */
        String u = webView == null ? null : webView.getUrl();
        if (webView != null && u != null && SafeDl.isAllowedHttpUrl(u)) {
            webView.evaluateJavascript("(window.__etBack?window.__etBack():false)", v -> {
                if (!"true".equals(v) && !isFinishing() && !isDestroyed()) MainActivity.super.onBackPressed();
            });
            return;
        }
        super.onBackPressed();
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (webView != null) webView.saveState(outState);
    }
}

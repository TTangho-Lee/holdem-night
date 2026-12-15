package com.holdemnight.app;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.util.Log;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import androidx.webkit.WebViewAssetLoader;

import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;

/**
 * 홀덤 나잇 참가 앱.
 * 1) 앱 안에 든 시작 화면(assets/launcher)에서 초대 링크를 붙여 넣거나 QR을 찍음
 * 2) 그 링크의 방장 서버가 보내 주는 게임 화면을 이 앱 화면에서 그대로 엶
 *    (게임 화면이 늘 방장 서버와 같은 버전이라, 방장이 게임을 업데이트해도 앱을 다시 깔 필요 없음)
 * 카메라: 인터넷 링크(https) 게임 화면이 처음 카메라를 쓰려고 할 때 주소를 보여 주고 물어봄 (브라우저처럼).
 */
public class MainActivity extends Activity {
    private static final String TAG = "HoldemNight";
    private static final int REQ_CAMERA = 7;

    private FrameLayout root;
    private WebView web;
    private WebViewAssetLoader assets;
    private PermissionRequest pendingCamera;
    private AlertDialog cameraDialog;
    private final Set<String> cameraOkHosts = new HashSet<>(); // 이번에 앱을 켠 동안 카메라를 허락한 서버
    private long lastBack;
    static final String NO_AUTO = "hn_no_auto"; // 이 값을 켜고 앱을 열면 집 서버로 바로 들어가지 않고 시작 화면에 머묾 (에뮬레이터 확인용)

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); // 게임 중 화면 꺼짐 방지
        root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);
        setContentView(root);
        setupInsets();
        hideSystemBars();

        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG); // 시험판(debug)만: 컴퓨터에서 화면 점검
        assets = new WebViewAssetLoader.Builder()
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();
        createWebView();

        if (saved != null && web.restoreState(saved) != null) return;
        String link = sharedLink(getIntent());
        // 링크 없이 앱을 켜면 시작 화면이 집 서버(고정 링크와 같은 알림판)로 바로 들어감 (#auto=1)
        if (link != null) openLauncher(link, null);
        else if (getIntent() != null && getIntent().getBooleanExtra(NO_AUTO, false)) openLauncher(null, null); // 에뮬레이터 확인용: 진짜 집 서버로 가지 않음
        else web.loadUrl(GameUrls.LAUNCHER_URL + "#auto=1");
    }

    private void createWebView() {
        web = new WebView(this);
        web.setBackgroundColor(Color.BLACK);
        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);              // 이름·설정(localStorage), 초대 토큰(sessionStorage)
        s.setMediaPlaybackRequiresUserGesture(false); // 소리·카메라 미리보기
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setSupportMultipleWindows(false);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setTextZoom(100);                         // 휴대폰 글자 크기 설정 때문에 게임 화면이 깨지지 않게
        s.setUserAgentString(s.getUserAgentString() + " HoldemNightApp/" + BuildConfig.VERSION_NAME);
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new Chrome());
        web.addJavascriptInterface(new Haptics(this), "HoldemHaptics"); // 내 차례 진동 (게임 메뉴에서 끌 수 있음)
    }

    /**
     * 게임 화면이 내 차례에 폰을 짧게 진동시킴: window.HoldemHaptics.vibrate("70,60,70") (진동·쉼·진동 ms).
     * WebView 의 navigator.vibrate 는 기기·버전에 따라 조용히 안 될 때가 있어 앱이 직접 진동함.
     * 할 수 있는 건 짧은 진동뿐 (한 번에 5칸, 칸마다 0.3초까지).
     */
    static final class Haptics {
        private final Vibrator vib;
        @SuppressWarnings("deprecation")
        Haptics(Context c) { vib = (Vibrator) c.getApplicationContext().getSystemService(Context.VIBRATOR_SERVICE); }

        @JavascriptInterface
        @SuppressWarnings("deprecation")
        public void vibrate(String pattern) {
            if (vib == null || !vib.hasVibrator() || pattern == null || pattern.length() > 40) return;
            String[] parts = pattern.split(",");
            if (parts.length == 0 || parts.length > 5) return;
            long[] p = new long[parts.length + 1]; // 맨 앞은 기다림 0
            long total = 0;
            try {
                for (int i = 0; i < parts.length; i++) {
                    long v = Math.max(0, Math.min(300, Long.parseLong(parts[i].trim())));
                    p[i + 1] = v; total += v;
                }
            } catch (NumberFormatException e) { return; }
            if (total <= 0) return;
            try {
                if (Build.VERSION.SDK_INT >= 26) vib.vibrate(VibrationEffect.createWaveform(p, -1));
                else vib.vibrate(p, -1);
            } catch (RuntimeException e) { Log.w(TAG, "진동 실패", e); }
        }
    }

    // ---------- 시작 화면과 공유받은 링크 ----------

    /** 공유하기(SEND)로 받은 글이나, 앱으로 연 링크(VIEW) */
    private static String sharedLink(Intent it) {
        if (it == null) return null;
        if (Intent.ACTION_SEND.equals(it.getAction())) return GameUrls.cleanShared(it.getStringExtra(Intent.EXTRA_TEXT));
        if (Intent.ACTION_VIEW.equals(it.getAction())) {
            String d = it.getDataString();
            // 브라우저의 "앱으로 열기"(holdemnight://open?u=…) 면 안의 초대 링크를, 아니면 받은 웹 링크 그대로
            if (d != null && d.regionMatches(true, 0, GameUrls.APP_SCHEME + ":", 0, GameUrls.APP_SCHEME.length() + 1)) d = GameUrls.fromAppLink(d);
            return GameUrls.cleanShared(d);
        }
        return null;
    }

    /** 시작 화면을 엶. link 가 있으면 시작 화면이 검사한 뒤 그 방으로 들어감 */
    private void openLauncher(String link, String errorHost) { openLauncher(link, errorHost, 0); }

    /** httpCode: 서버 대신 터널(Cloudflare)이 오류 화면을 보냈을 때 그 번호 (서버가 꺼졌다는 뜻). 0 이면 연결 자체가 안 됨 */
    private void openLauncher(String link, String errorHost, int httpCode) {
        String url = GameUrls.LAUNCHER_URL;
        if (link != null) url += "#open=" + Uri.encode(link);
        else if (errorHost != null) url += "#err=load&host=" + Uri.encode(errorHost) + (httpCode > 0 ? "&code=" + httpCode : "");
        web.loadUrl(url);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        String link = sharedLink(intent);
        if (link != null) openLauncher(link, null);
    }

    // ---------- 화면 (전체 화면, 노치·키보드 피하기) ----------

    private void setupInsets() {
        if (Build.VERSION.SDK_INT < 30) return; // 예전 안드로이드는 시스템이 알아서 피함
        getWindow().setDecorFitsSystemWindows(false);
        root.setOnApplyWindowInsetsListener((v, insets) -> {
            Insets i = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
            v.setPadding(i.left, i.top, i.right, i.bottom);
            return WindowInsets.CONSUMED;
        });
    }

    @SuppressWarnings("deprecation")
    private void hideSystemBars() {
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController c = getWindow().getInsetsController();
            if (c == null) return;
            c.hide(WindowInsets.Type.systemBars());
            c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        } else {
            getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                    | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION);
        }
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideSystemBars();
    }

    // ---------- 뒤로 가기 ----------

    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        String url = web.getUrl();
        if (url != null && GameUrls.isGame(url)) {
            long now = System.currentTimeMillis();
            if (now - lastBack > 2500) {
                lastBack = now;
                Toast.makeText(this, "한 번 더 누르면 게임에서 나가 처음 화면으로 가요", Toast.LENGTH_SHORT).show();
                return;
            }
            lastBack = 0;
            openLauncher(null, null);
            return;
        }
        if (url != null && GameUrls.isLauncher(url)) {
            // QR 찍는 중이면 그것만 닫음
            web.evaluateJavascript("window.hnBack ? window.hnBack() : false", r -> {
                if (!"true".equals(r)) finish();
            });
            return;
        }
        super.onBackPressed();
    }

    // ---------- 어디로 갈 수 있는지 ----------

    private void openOutside(Uri u) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, u).addCategory(Intent.CATEGORY_BROWSABLE));
        } catch (ActivityNotFoundException e) {
            Toast.makeText(this, "이 링크를 열 앱이 없어요", Toast.LENGTH_SHORT).show();
        }
    }

    private class Client extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
            return assets.shouldInterceptRequest(req.getUrl()); // 시작 화면 파일만 앱 안에서 줌
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
            Uri u = req.getUrl();
            String s = u.toString();
            if (GameUrls.allowedInApp(s)) return false;
            // 그 밖의 주소: 사람이 누른 http(s) 링크면 기본 브라우저로, 아니면 아무것도 안 함
            String scheme = u.getScheme() == null ? "" : u.getScheme().toLowerCase();
            if (req.isForMainFrame() && req.hasGesture() && (scheme.equals("https") || scheme.equals("http"))) openOutside(u);
            return true;
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest req, WebResourceError err) {
            if (!req.isForMainFrame()) return;
            String s = req.getUrl().toString();
            if (GameUrls.isGame(s)) openLauncher(null, GameUrls.label(s));
        }

        @Override
        public void onReceivedHttpError(WebView view, WebResourceRequest req, WebResourceResponse res) {
            // 방장 PC가 꺼지면 터널이 5xx 오류 화면을 보냄 → 시작 화면에서 알려 줌
            if (!req.isForMainFrame() || res.getStatusCode() < 500) return;
            String s = req.getUrl().toString();
            if (GameUrls.isGame(s)) openLauncher(null, GameUrls.label(s), res.getStatusCode());
        }

        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            // 화면 프로세스가 죽으면(메모리 부족 등) 화면을 새로 만들고 처음 화면으로
            Log.w(TAG, "render process gone");
            root.removeView(web);
            web.destroy();
            createWebView();
            openLauncher(null, null);
            return true;
        }
    }

    // ---------- 카메라 ----------

    private class Chrome extends WebChromeClient {
        @Override
        public void onPermissionRequest(PermissionRequest req) {
            runOnUiThread(() -> handlePermission(req));
        }

        @Override
        public void onPermissionRequestCanceled(PermissionRequest req) {
            if (pendingCamera == req) pendingCamera = null;
            if (cameraDialog != null && cameraDialog.isShowing()) cameraDialog.dismiss();
        }

        @Override
        public Bitmap getDefaultVideoPoster() {
            // 카메라 미리보기 <video> 에 회색 재생 버튼 그림이 뜨지 않게
            return Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888);
        }

        @Override
        public boolean onConsoleMessage(ConsoleMessage m) {
            if (BuildConfig.DEBUG) Log.d(TAG, "console: " + m.message());
            return true;
        }
    }

    private void handlePermission(PermissionRequest req) {
        String origin = req.getOrigin().toString();
        boolean video = Arrays.asList(req.getResources()).contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE);
        if (!video || !GameUrls.cameraAllowed(origin)) {
            req.deny(); // 마이크 등 다른 권한, 허용하지 않은 주소
            return;
        }
        String host = GameUrls.label(origin);
        if (GameUrls.isLauncher(origin) || cameraOkHosts.contains(host)) {
            grantCamera(req);
            return;
        }
        // 브라우저처럼 서버(주소)마다 한 번 물어봄. 인터넷 링크는 게임마다 바뀌어서 게임마다 한 번
        if (cameraDialog != null && cameraDialog.isShowing()) cameraDialog.dismiss();
        final boolean[] answered = {false};
        cameraDialog = new AlertDialog.Builder(this, android.R.style.Theme_DeviceDefault_Dialog_Alert)
                .setTitle("카메라 사용")
                .setMessage(host + " 게임 화면이 카메라를 쓰려고 해요.\n허용할까요?")
                .setPositiveButton("허용", (d, w) -> { answered[0] = true; cameraOkHosts.add(host); grantCamera(req); })
                .setNegativeButton("거부", (d, w) -> { answered[0] = true; req.deny(); })
                .setOnDismissListener(d -> { if (!answered[0]) req.deny(); })
                .create();
        cameraDialog.show();
    }

    private void grantCamera(PermissionRequest req) {
        if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
            req.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
            return;
        }
        if (pendingCamera != null) pendingCamera.deny();
        pendingCamera = req;
        requestPermissions(new String[]{Manifest.permission.CAMERA}, REQ_CAMERA);
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] results) {
        super.onRequestPermissionsResult(code, perms, results);
        if (code != REQ_CAMERA || pendingCamera == null) return;
        PermissionRequest req = pendingCamera;
        pendingCamera = null;
        if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) {
            req.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
        } else {
            req.deny();
            Toast.makeText(this, "카메라를 쓰려면 설정 → 앱 → 홀덤 나잇 → 권한에서 카메라를 허용해 주세요", Toast.LENGTH_LONG).show();
        }
    }

    // ---------- 앱 상태 ----------

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
    }

    @Override
    protected void onPause() {
        web.onPause();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        if (cameraDialog != null) cameraDialog.dismiss();
        if (web != null) {
            root.removeView(web);
            web.destroy();
        }
        super.onDestroy();
    }
}

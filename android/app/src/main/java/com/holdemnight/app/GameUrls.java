package com.holdemnight.app;

import java.net.URI;
import java.util.Locale;
import java.util.regex.Pattern;

/**
 * 앱 화면(WebView)이 어디로 갈 수 있는지 정하는 규칙.
 * 게임 화면의 초대 링크 규칙(client/js/invite.js 의 allowedServer)과 같게 맞춤:
 *  - 인터넷 링크: https://<이름>.trycloudflare.com (포트·아이디 없음)
 *  - 같은 와이파이: http://10.x / 172.16~31.x / 192.168.x (포트 있어도 됨)
 *  - 앱 안에 든 시작 화면: https://appassets.androidplatform.net/assets/launcher/...
 * 그 밖의 주소는 앱 안에서 열지 않음 (사람이 누른 링크면 기본 브라우저로).
 * 안드로이드 클래스를 쓰지 않아 컴퓨터에서 바로 시험할 수 있음 (app/src/test).
 */
public final class GameUrls {
    private GameUrls() {}

    public static final String LAUNCHER_HOST = "appassets.androidplatform.net";
    public static final String LAUNCHER_URL = "https://" + LAUNCHER_HOST + "/assets/launcher/index.html";

    private static final Pattern TUNNEL_HOST =
            Pattern.compile("^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.trycloudflare\\.com$");
    private static final Pattern IPV4 = Pattern.compile("^(\\d{1,3})\\.(\\d{1,3})\\.(\\d{1,3})\\.(\\d{1,3})$");

    private static URI parse(String s) {
        if (s == null || s.length() > 4000) return null;
        try {
            URI u = new URI(s);
            if (u.getScheme() == null || u.getHost() == null || u.getRawUserInfo() != null) return null;
            return u;
        } catch (Exception e) {
            return null;
        }
    }

    private static String host(URI u) {
        return u.getHost().toLowerCase(Locale.ROOT);
    }

    /** 방장 PC의 인터넷 링크 (Cloudflare 무료 터널) */
    public static boolean isTunnel(String s) {
        URI u = parse(s);
        return u != null && "https".equalsIgnoreCase(u.getScheme()) && u.getPort() == -1
                && TUNNEL_HOST.matcher(host(u)).matches();
    }

    /** 같은 와이파이(내부 네트워크) 주소. http 라서 카메라 기능은 꺼짐 (브라우저와 같음) */
    public static boolean isLan(String s) {
        URI u = parse(s);
        if (u == null || !"http".equalsIgnoreCase(u.getScheme())) return false;
        java.util.regex.Matcher m = IPV4.matcher(host(u));
        if (!m.matches()) return false;
        int[] o = new int[4];
        for (int i = 0; i < 4; i++) {
            o[i] = Integer.parseInt(m.group(i + 1));
            if (o[i] > 255) return false;
        }
        return o[0] == 10 || (o[0] == 192 && o[1] == 168) || (o[0] == 172 && o[1] >= 16 && o[1] <= 31);
    }

    /** 앱 안에 든 시작 화면 */
    public static boolean isLauncher(String s) {
        URI u = parse(s);
        return u != null && "https".equalsIgnoreCase(u.getScheme()) && u.getPort() == -1
                && LAUNCHER_HOST.equals(host(u));
    }

    /** 게임 화면을 열어도 되는 주소 */
    public static boolean isGame(String s) {
        return isTunnel(s) || isLan(s);
    }

    /** 앱 안에서 열어도 되는 주소 */
    public static boolean allowedInApp(String s) {
        return isLauncher(s) || isGame(s);
    }

    /** 카메라를 쓸 수 있는 곳 (https 만. 시작 화면의 QR 찍기와 인터넷 링크 게임 화면) */
    public static boolean cameraAllowed(String origin) {
        return isLauncher(origin) || isTunnel(origin);
    }

    /** 공유받은 글이나 링크를 시작 화면에 넘길 때 쓸 값 (너무 길면 버림) */
    public static String cleanShared(String text) {
        if (text == null) return null;
        String t = text.trim();
        if (t.isEmpty() || t.length() > 2000) return null;
        return t;
    }

    public static final String APP_SCHEME = "holdemnight";

    /**
     * 웹 화면의 "앱으로 열기"가 보낸 holdemnight://open?u=<초대 링크> 에서 초대 링크를 꺼냄.
     * 꺼낸 링크는 다른 링크와 똑같이 시작 화면이 검사함 (허용된 서버가 아니면 안 들어감)
     */
    public static String fromAppLink(String s) {
        if (s == null || s.length() > 4000) return null;
        try {
            URI u = new URI(s);
            if (!APP_SCHEME.equalsIgnoreCase(u.getScheme()) || !"open".equalsIgnoreCase(u.getHost())) return null;
            String q = u.getRawQuery();
            if (q == null) return null;
            for (String part : q.split("&")) {
                if (part.startsWith("u=")) return java.net.URLDecoder.decode(part.substring(2), "UTF-8");
            }
        } catch (Exception e) {
            return null;
        }
        return null;
    }

    /** 화면에 보일 주인 이름 (호스트만) */
    public static String label(String s) {
        URI u = parse(s);
        if (u == null) return "";
        return u.getPort() == -1 ? host(u) : host(u) + ":" + u.getPort();
    }
}

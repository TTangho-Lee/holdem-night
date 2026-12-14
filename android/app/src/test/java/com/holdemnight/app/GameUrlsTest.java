package com.holdemnight.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

/** ./gradlew testDebugUnitTest : 앱 화면이 갈 수 있는 주소 규칙 */
public class GameUrlsTest {
    private static final String T = "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_abcde";

    @Test public void tunnelLinks() {
        assertTrue(GameUrls.isTunnel("https://happy-tiger.trycloudflare.com/r/ABCD#v=1&token=" + T));
        assertTrue(GameUrls.isTunnel("https://Happy-Tiger.TryCloudflare.com/"));
        assertTrue(GameUrls.isGame("https://a1.trycloudflare.com/?room=ABCD"));
        assertFalse("http 터널은 안 됨", GameUrls.isTunnel("http://happy-tiger.trycloudflare.com/r/ABCD"));
        assertFalse("포트 붙은 주소", GameUrls.isTunnel("https://happy-tiger.trycloudflare.com:8443/"));
        assertFalse("뒤에 다른 도메인", GameUrls.isTunnel("https://x.trycloudflare.com.attacker.example/"));
        assertFalse("하위의 하위", GameUrls.isTunnel("https://a.b.trycloudflare.com/"));
        assertFalse("아이디 붙은 주소", GameUrls.isTunnel("https://user@x.trycloudflare.com/"));
        assertFalse("다른 사이트", GameUrls.isGame("https://example.com/r/ABCD"));
        assertFalse(GameUrls.isTunnel("https://trycloudflare.com/"));
        assertFalse(GameUrls.isTunnel("javascript:alert(1)"));
        assertFalse(GameUrls.isTunnel(null));
    }

    @Test public void lanLinks() {
        assertTrue(GameUrls.isLan("http://192.168.0.12:3000/r/ABCD#v=1&token=" + T));
        assertTrue(GameUrls.isLan("http://10.0.2.2:3000/"));
        assertTrue(GameUrls.isLan("http://172.16.5.4:3000/"));
        assertTrue(GameUrls.isLan("http://172.31.255.254/"));
        assertFalse("172.32 는 공용", GameUrls.isLan("http://172.32.0.1:3000/"));
        assertFalse("공용 IP", GameUrls.isLan("http://8.8.8.8:3000/"));
        assertFalse("https 내부 주소는 인증서가 없어 안 씀", GameUrls.isLan("https://192.168.0.12:3000/"));
        assertFalse("이 폰 자신", GameUrls.isLan("http://127.0.0.1:3000/"));
        assertFalse("이름 주소", GameUrls.isLan("http://router.local:3000/"));
        assertFalse("범위 밖 숫자", GameUrls.isLan("http://192.168.0.300:3000/"));
        assertFalse(GameUrls.isLan("http://192.168.0.1.evil.example/"));
    }

    @Test public void launcherAndCamera() {
        assertTrue(GameUrls.isLauncher(GameUrls.LAUNCHER_URL));
        assertTrue(GameUrls.allowedInApp(GameUrls.LAUNCHER_URL + "#open=x"));
        assertFalse(GameUrls.isLauncher("http://appassets.androidplatform.net/assets/launcher/index.html"));
        assertTrue(GameUrls.cameraAllowed("https://appassets.androidplatform.net/"));
        assertTrue(GameUrls.cameraAllowed("https://happy-tiger.trycloudflare.com/"));
        assertFalse("http 내부 주소는 카메라 안 됨", GameUrls.cameraAllowed("http://192.168.0.12:3000/"));
        assertFalse(GameUrls.cameraAllowed("https://example.com/"));
    }

    @Test public void helpers() {
        assertEquals("happy-tiger.trycloudflare.com", GameUrls.label("https://happy-tiger.trycloudflare.com/r/ABCD"));
        assertEquals("192.168.0.12:3000", GameUrls.label("http://192.168.0.12:3000/"));
        assertNull(GameUrls.cleanShared("   "));
        assertNull(GameUrls.cleanShared(new String(new char[2001]).replace('\0', 'a')));
        assertEquals("같이 하자 https://x", GameUrls.cleanShared("  같이 하자 https://x \n"));
    }

    @Test public void appLinkFromBrowser() {
        String link = "https://happy-tiger.trycloudflare.com/r/ABCD#v=1&token=" + T;
        String enc = "https%3A%2F%2Fhappy-tiger.trycloudflare.com%2Fr%2FABCD%23v%3D1%26token%3D" + T;
        assertEquals(link, GameUrls.fromAppLink("holdemnight://open?u=" + enc));
        assertEquals(link, GameUrls.fromAppLink("HoldemNight://open?x=1&u=" + enc));
        assertEquals("http://192.168.0.12:3000/r/WXYZ", GameUrls.fromAppLink("holdemnight://open?u=http%3A%2F%2F192.168.0.12%3A3000%2Fr%2FWXYZ"));
        assertNull("다른 이름", GameUrls.fromAppLink("https://open?u=" + enc));
        assertNull("다른 호스트", GameUrls.fromAppLink("holdemnight://evil?u=" + enc));
        assertNull("u 없음", GameUrls.fromAppLink("holdemnight://open"));
        assertNull(GameUrls.fromAppLink(null));
        // 꺼낸 링크도 평소처럼 검사됨
        assertFalse(GameUrls.isGame(GameUrls.fromAppLink("holdemnight://open?u=https%3A%2F%2Fevil.example.com%2Fr%2FABCD")));
    }
}

# Gemini 생성 그림 오른쪽 아래의 반짝이(✦) 워터마크 지우기 (주변보다 밝거나 어두운 네모꼴 작은 덩어리를 찾아 메움)
import numpy as np, cv2
FIXED = {(1152, 896): (752, 1008, 48, 48), (540, 800): (656, 396, 48, 48)}  # Gemini 그림 크기별 별 자리 (x, y, w, h)
def unmark(im, fx0=0.76, fy0=0.70):
    H, W = im.shape[:2]
    key = next((k for k in FIXED if abs(W / H - k[1] / k[0]) < 0.01 and W >= k[1] * 0.9), None)  # 같은 비율이면 크기만 다른 것 (예: 얼굴 1216×820)
    if key:
        f = W / key[1]; x, y, w, h = [int(round(v * f)) for v in FIXED[key]]; p = int(8 * f); mk = np.zeros((H, W), np.uint8); mk[y - p:y + h + p, x - p:x + w + p] = 1
        return cv2.inpaint(im, mk, 9, cv2.INPAINT_TELEA), (x, y, w, h)
    y0, x0 = int(H * fy0), int(W * fx0); cor = im[y0:, x0:]
    g = cv2.cvtColor(cor, cv2.COLOR_BGR2GRAY)
    s = cv2.resize(cv2.medianBlur(cv2.resize(g, None, fx=0.25, fy=0.25, interpolation=cv2.INTER_AREA), 31), (g.shape[1], g.shape[0]))
    d = np.abs(g.astype(np.int16) - s.astype(np.int16)); sc = max(H, W) / 1000
    best = None
    for th in (6, 9, 13):
        n, cc, st, _ = cv2.connectedComponentsWithStats((d > th).astype(np.uint8))
        for i in range(1, n):
            x, y, w, h, a = st[i]
            if 25 * sc < w < 110 * sc and 25 * sc < h < 110 * sc and 0.7 < w / h < 1.4 and 0.25 < a / (w * h) < 0.75:
                # 네 갈래 별: 가운데 칸은 차 있고 네 귀퉁이는 비어 있음
                m = cc[y:y + h, x:x + w] == i
                if m[h // 2 - 2:h // 2 + 3, w // 2 - 2:w // 2 + 3].mean() > 0.8 and m[:h // 5, :w // 5].mean() < 0.2 and m[-h // 5:, -w // 5:].mean() < 0.2:
                    best = (x, y, w, h); break
        if best: break
    if not best: return im, 0
    x, y, w, h = best; mk = np.zeros(g.shape, np.uint8); p = int(6 * sc)
    mk[max(0, y - p):y + h + p, max(0, x - p):x + w + p] = 1
    out = im.copy(); out[y0:, x0:] = cv2.inpaint(cor, mk, 9, cv2.INPAINT_TELEA); return out, (x0 + x, y0 + y, w, h)

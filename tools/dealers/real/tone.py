# 실사 딜러 옷 색 다듬기: 몸 삼각형(바인드 자세 cm)으로 고른 칸 안에서, 기준 색과 가까운 텍셀만 목표 색으로 옮김
#   python3 tone.py <딜러 번호...>        (설정: tone.json, 원본: 처음 돌릴 때 ~/.cache/hn-tone/d<n>/skin.jpg 에 남긴 것 → 여러 번 돌려도 같은 결과.
#   새 PC에서 다시 돌릴 땐 원본을 git 에서 꺼내 둠: git show <바꾸기 전 커밋>:client/avatars/dealers/d<n>/real/skin.jpg)
# 색은 Lab 에서 바꿈: 밝기는 칸 평균을 목표 밝기로 옮기고 큰 얼룩(흐린 밝기)은 contrast 배, 잔결(천 결·주름 선)은 detail 배로 남김. 색(a, b)은 목표 색 + 원래 색 차이 × keep
# 칸 고르기 (tone.json 한 줄):
#   y: [낮은, 높은] 삼각형 가운데 높이(cm, 바인드 자세), x: [최소 |x|, 최대 |x|], z: [낮은, 높은] (+z 앞)
#   bones_not: 이 뼈가 주인인 삼각형 빼기(이름 일부), key: 기준 색(이 색과 Lab 거리 keyR 안만), keyR, uvbox: [[x0, y0, x1, y1], ...] 텍스처 사각형(0~1)
#   cloth: true 면 옷감 지도(mat.png)의 옷 칸만
#   op: "lift" 이면 칸 안에서 밝기가 t: [t0, t1] 를 넘는 텍셀을 gain 만큼 밝힘
#   op: "skin" 이면 색을 옮기지 않고, 칸 안에서 밝기 below 아래(머리카락 색) 텍셀을 둘레 피부색으로 메움
#   to: 목표 색(#rrggbb), contrast, detail, keep, feather(가장자리 흐림 px, 3072 기준)
# skin_s.jpg 는 skin.jpg 를 같은 크기로 줄여 새로 씀
import sys, os, json, shutil, numpy as np, cv2
HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, '../../..'))
T = {'u16': np.uint16, 'u8': np.uint8, 'i8': np.int8, 'f32': np.float32, 'u32': np.uint32, 'i16': np.int16}

def load(d, name='body'):
    j = json.load(open(f'{d}/{name}.json')); buf = open(f'{d}/{j.get("bin", name + ".bin")}', 'rb').read()
    out = {}
    for k, v in j['layout'].items():
        o, n, c = v if len(v) > 2 else (*v, {'t': {'ind': 'u32', 'si': 'u16'}.get(k, 'f32'), 'k': [1.0] * (4 if k in ('str', 'sw', 'si') else 3 if k in ('pos', 'nrm', 'ind') else 2), 'b': [0.0] * (4 if k in ('str', 'sw', 'si') else 3 if k in ('pos', 'nrm', 'ind') else 2)})
        a = np.frombuffer(buf, T[c['t']], n // np.dtype(T[c['t']]).itemsize, o)
        m = len(c['k']); out[k] = a.reshape(-1, m).astype(np.float64) * np.array(c['k']) + np.array(c['b'])
    return j, out

def lab(rgb):  # uint8 RGB → float Lab (OpenCV: L 0..100, a·b 그대로)
    return cv2.cvtColor(rgb.astype(np.float32) / 255, cv2.COLOR_RGB2LAB)
def rgb(L):
    return np.clip(cv2.cvtColor(L.astype(np.float32), cv2.COLOR_LAB2RGB) * 255 + 0.5, 0, 255).astype(np.uint8)
def hexlab(h):
    c = np.array([[[int(h[1:3], 16), int(h[3:5], 16), int(h[5:7], 16)]]], np.uint8); return lab(c)[0, 0]

def region_mask(j, A, r, W, H):
    P, U, I = A['pos'], A['uv'], A['ind'].astype(int)
    c = P[I].mean(1); sel = np.ones(len(I), bool)
    if 'y' in r: sel &= (c[:, 1] >= r['y'][0]) & (c[:, 1] <= r['y'][1])
    if 'x' in r: sel &= (np.abs(c[:, 0]) >= r['x'][0]) & (np.abs(c[:, 0]) <= r['x'][1])
    if 'z' in r: sel &= (c[:, 2] >= r['z'][0]) & (c[:, 2] <= r['z'][1])
    if r.get('bones_not'):
        B = j['bones']; si = A['si'].astype(int); sw = A['sw']; dom = si[np.arange(len(si)), sw.argmax(1)]
        bad = np.array([any(s in B[k] for s in r['bones_not']) for k in range(len(B))])
        sel &= ~bad[dom[I]].any(1)
    m = np.zeros((H, W), np.uint8)
    pts = np.stack([U[I[sel]][..., 0] * W, (1 - U[I[sel]][..., 1]) * H], -1)
    for t in pts: cv2.fillConvexPoly(m, np.round(t * 4).astype(np.int32), 255, lineType=cv2.LINE_8, shift=2)
    m = cv2.dilate(m, np.ones((5, 5), np.uint8))
    if r.get('uvbox'):  # 텍스처 위 사각형들(그림 왼쪽 위 기준 0~1)로 더 좁힘
        b = np.zeros_like(m)
        for x0, y0, x1, y1 in r['uvbox']: b[int(y0 * H):int(y1 * H), int(x0 * W):int(x1 * W)] = 255
        m &= b
    return m, int(sel.sum())

def run(n, cfg):
    d = f'{REPO}/client/avatars/dealers/d{n}/real'
    keep = os.path.expanduser(os.environ.get('TONE_ORIG', '~/.cache/hn-tone') + f'/d{n}'); os.makedirs(keep, exist_ok=True)  # 원본 (저장소 밖)
    if not os.path.exists(f'{keep}/skin.jpg'): shutil.copy(f'{d}/skin.jpg', f'{keep}/skin.jpg')
    src = cv2.cvtColor(cv2.imread(f'{keep}/skin.jpg'), cv2.COLOR_BGR2RGB); H, W = src.shape[:2]
    j, A = load(d)
    L = lab(src); out = L.copy()
    for r in cfg:
        m, nt = region_mask(j, A, r, W, H)
        w = m.astype(np.float32) / 255
        if 'key' in r:
            k = hexlab(r['key']); dist = np.sqrt(((L[..., 1:] - k[1:]) ** 2).sum(-1) + (r.get('keyL', 0.5) * (L[..., 0] - k[0])) ** 2)
            w *= np.clip((r.get('keyR', 25) - dist) / (r.get('keyR', 25) * 0.35), 0, 1)
        if r.get('cloth'):  # 옷감 지도(mat.png B: 옷이면 0.5 이상, 피부 0)로 옷 칸만
            mt = cv2.resize(cv2.imread(f'{d}/mat.png')[..., 0], (W, H), interpolation=cv2.INTER_LINEAR).astype(np.float32) / 255
            w *= np.clip((mt - 0.05) / 0.12, 0, 1)  # 옷감 B: 면 0.35·반짝이 0.25·트위드 높음, 피부 0
        if r.get('op') == 'lift':  # 칸 안에서 밝기 t0~t1 를 넘는 텍셀만 gain 만큼 밝힘 (검은 옷 위 조금 밝은 라펠처럼 비슷한 어두운 색끼리 구분)
            t0, t1 = r['t']; ww = cv2.GaussianBlur(w, (0, 0), r.get('feather', 2))
            k = np.clip((cv2.GaussianBlur(L[..., 0], (0, 0), r.get('blur', 3)) - t0) / (t1 - t0), 0, 1); k = k * k * (3 - 2 * k)
            out[..., 0] += r['gain'] * k * ww
            print(f'd{n} {r.get("name", "")}: 밝힌 텍셀 {int(((k * ww) > 0.3).sum())}'); continue
        if r.get('op') == 'skin':  # 칸 안의 어두운 텍셀(머리카락 색)을 둘레 피부색으로 메움 (머리카락이 너무 내려온 곳)
            dk = ((w > 0.5) & (L[..., 0] < r.get('below', 40))).astype(np.uint8) * 255
            dk = cv2.dilate(dk, np.ones((5, 5), np.uint8))
            cur = rgb(out); fill = cv2.inpaint(cv2.cvtColor(cur, cv2.COLOR_RGB2BGR), dk, 9, cv2.INPAINT_TELEA)
            fill = cv2.GaussianBlur(fill, (0, 0), 2); ww = cv2.GaussianBlur(dk.astype(np.float32) / 255, (0, 0), r.get('feather', 4))[..., None]
            out = lab(np.clip(cur * (1 - ww) + cv2.cvtColor(fill, cv2.COLOR_BGR2RGB) * ww, 0, 255).astype(np.uint8))
            print(f'd{n} {r.get("name", "")}: 메운 텍셀 {int((dk > 0).sum())}'); continue
        f = r.get('feather', 6)
        if f: w = cv2.GaussianBlur(w, (0, 0), f)
        sel = w > 0.02
        if not sel.any(): print(n, '칸 없음', r); continue
        t = hexlab(r['to']); wt = w[sel]
        mL = np.average(L[..., 0][sel], weights=wt); ma = np.average(L[..., 1][sel], weights=wt); mb = np.average(L[..., 2][sel], weights=wt)
        low = cv2.GaussianBlur(L[..., 0], (0, 0), r.get('sigma', 10)); hi = L[..., 0] - low
        nl = t[0] + (low - mL) * r.get('contrast', 0.6) + hi * r.get('detail', 1.0)
        na = t[1] + (L[..., 1] - ma) * r.get('keep', 0.3); nb = t[2] + (L[..., 2] - mb) * r.get('keep', 0.3)
        for ch, v in ((0, nl), (1, na), (2, nb)): out[..., ch] = out[..., ch] * (1 - w) + v * w
        print(f'd{n} {r.get("name", "")}: 삼각형 {nt}, 텍셀 {int(sel.sum())}, 평균 L{mL:.0f} a{ma:.0f} b{mb:.0f} → {r["to"]}')
    img = rgb(out)
    cv2.imwrite(f'{d}/skin.jpg', cv2.cvtColor(img, cv2.COLOR_RGB2BGR), [cv2.IMWRITE_JPEG_QUALITY, 88])
    s = cv2.imread(f'{d}/skin_s.jpg').shape[:2]
    cv2.imwrite(f'{d}/skin_s.jpg', cv2.cvtColor(cv2.resize(img, (s[1], s[0]), interpolation=cv2.INTER_AREA), cv2.COLOR_RGB2BGR), [cv2.IMWRITE_JPEG_QUALITY, 86])

if __name__ == '__main__':
    C = json.load(open(f'{HERE}/tone.json'))
    for a in sys.argv[1:]: run(int(a), C[a])

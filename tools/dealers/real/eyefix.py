# 눈알 텍스처(head.jpg 의 눈 칸) 손질: 그림에 박힌 반사점 지움(반사점은 셰이더가 빛 방향 따라 그림), 홍채 테두리(림발 링) 진하게,
# 홍채 결 대비 살짝, 홍채 아래쪽 밝게(위에서 오는 빛이 속으로 비침), 흰자 회색 탁함 줄임. 원본은 ~/.cache/hn-tone/d<n>/head.jpg 에 한 번 저장하고 늘 거기서 다시 만듦
# python3 eyefix.py <n...> [--repo 경로]
import sys, os, shutil, numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter
args = [a for a in sys.argv[1:] if not a.startswith('--')]
REPO = os.environ.get('REPO', '/home/claude/holdem-night')
for n in args:
    src = f'{REPO}/client/avatars/dealers/d{n}/head.jpg'
    cache = os.path.expanduser(f'~/.cache/hn-tone/d{n}'); os.makedirs(cache, exist_ok=True)
    if not os.path.exists(f'{cache}/head.jpg'): shutil.copy(src, f'{cache}/head.jpg')
    im = np.asarray(Image.open(f'{cache}/head.jpg').convert('RGB')).astype(np.float32)
    H, W = im.shape[:2]; cx0, cy0 = 0.262 * W, 0.93 * H; R0 = 0.065 * W
    yy, xx = np.mgrid[0:H, 0:W]
    L = im.mean(2)
    # 홍채 = 눈 칸 가운데 근처의 어두운 원: 어두운 점들의 무게중심·반지름
    win = (np.hypot(xx - cx0, yy - cy0) < 0.5 * R0)
    Ls = gaussian_filter(L, 2)
    dark = win & (Ls < np.percentile(Ls[win], 1.5))  # 동공(가장 검은 곳)
    cy, cx = yy[dark].mean(), xx[dark].mean()
    d = np.hypot(xx - cx, yy - cy)
    # 반지름: 가운데에서 바깥으로 밝기가 확 오르는 곳
    # 반지름: 홍채 가장자리 = 아래쪽 반(흰자가 밝은 쪽)에서 밝기가 가장 가파르게 오르는 곳
    low = (yy > cy)
    prof = np.array([L[(d >= r) & (d < r + 1) & low].mean() for r in range(6, int(0.5 * R0))])
    g = np.diff(gaussian_filter(prof, 1.0)); R = 6 + int(np.argmax(g[4:])) + 4
    out = im.copy()
    # 1) 반사점: 홍채 안에서 둘레보다 훨씬 밝은 점 → 주변 홍채색으로 메움
    inI = d < R * 0.98
    med = gaussian_filter(L, 4)
    thr = np.percentile(L[inI & (d > 0.4 * R)], 92) + 12; spot = inI & (L > max(thr, 0)) & (L > med + 10)
    from scipy.ndimage import binary_dilation
    spot = binary_dilation(spot, iterations=4) & inI
    if spot.any():
        pup = d < 0.40 * R; pc = np.median(im[pup & ~spot], 0)  # 동공 안 = 동공 색, 밖 = 같은 거리의 홍채 색
        for c in range(3):
            ch = out[..., c]
            ring_mean = {r: np.percentile(v, 30) for r in range(0, R + 2) if (v := ch[(d >= r - 1) & (d < r + 1) & inI & ~spot]).size}
            ch[spot] = np.where(d[spot] < 0.34 * R, pc[c], [ring_mean.get(int(round(x)), pc[c]) for x in d[spot]])
        for c in range(3):  # 메운 곳 경계만 살짝 흐림
            ch = out[..., c]; bl = gaussian_filter(ch, 1.0); m2 = binary_dilation(spot, iterations=1); ch[m2] = bl[m2]
    # 동공을 깨끗한 원으로 다시 칠함 (반사점 번짐이 남지 않게)
    pr = float(os.environ.get('PUPIL', 0.36)) * R; a = np.clip((pr + 1.2 - d) / 2.4, 0, 1)[..., None]
    pcol = np.percentile(im[d < 0.25 * R].reshape(-1, 3), 10, axis=0)
    out = out * (1 - a) + pcol * a
    # 2) 홍채 결 대비 (고주파 1.35배) — 동공(가운데 0.38R) 빼고
    ring = (d > 0.38 * R) & (d < R)
    for c in range(3):
        ch = out[..., c]; lo = gaussian_filter(ch, 2.0); ch[ring] = (lo + (ch - lo) * 1.35)[ring]
    # 3) 홍채 아래쪽 밝게(빛이 홍채 안으로 들어가 아래쪽이 환함), 위쪽은 윗눈꺼풀 그늘로 조금 어둡게
    ang = (yy - cy) / np.maximum(d, 1)  # +1 아래(이미지 아래 = 텍스처 v 작음 → 실제 방향은 렌더로 확인)
    k = np.clip((d - 0.42 * R) / (0.5 * R), 0, 1) * np.clip(1 - (d - 0.85 * R) / (0.15 * R), 0, 1)
    f = 1 + float(os.environ.get('IRIS_LIT', 0.18)) * ang * k
    out[ring] *= f[ring][:, None]
    # 4) 림발 링: 홍채 바깥 14% 를 어둡게, 안쪽으로 부드럽게 풀림
    t = np.clip((d - 0.80 * R) / (0.20 * R), 0, 1); t = np.sin(np.pi * np.clip(t * 1.1, 0, 1)) ** 0.8
    band = (d > 0.78 * R) & (d < 1.10 * R)
    out[band] *= (1 - float(os.environ.get('LIMBAL', 0.38)) * t[band])[:, None]
    # 5) 흰자: 홍채 둘레 2.5R 안, 밝은 곳만 회색 탁함 줄이고 조금 밝게(아주 살짝 따뜻하게)
    scl = (d > 1.12 * R) & (d < 2.6 * R) & (L > 120)
    w = np.clip((L - 120) / 60, 0, 1) * np.clip((2.6 * R - d) / (0.8 * R), 0, 1)
    tgt = np.stack([out[..., 0] * 1.06 + 6, out[..., 1] * 1.05 + 5, out[..., 2] * 1.03 + 3], -1)
    out[scl] = out[scl] * (1 - w[scl, None]) + tgt[scl] * w[scl, None]
    Image.fromarray(np.clip(out, 0, 255).astype(np.uint8)).save(src, quality=92)
    print(n, 'iris', round(cx, 1), round(cy, 1), 'R', R, 'spot px', int(spot.sum()))

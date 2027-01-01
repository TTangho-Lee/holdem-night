# 실사 딜러 머리카락을 두피 쪽으로 붙임: 머리카락 카드가 두피에서 멀리 떠 있으면 머리가 실제보다 크고(정면 폭·옆 깊이), 옆에서 보면 헬멧처럼 보임
#   python3 hairfit.py <n...>    설정 hairfit.json {"7": {"k": 0.5, "g0": 0.6, "ycut": 154, "fade": 12}}
#   점마다 가장 가까운 두피(몸 메시의 머리 뼈 점)에서 두피 법선 방향 거리 g 를 재서, g0 보다 먼 만큼을 k 배로 줄임.
#   ycut(cm) 아래(늘어진 머리)는 위쪽 같은 가닥 근처 점이 옮긴 만큼을 fade(cm)에 걸쳐 줄여 가며 따라 옮김 (가닥이 꺾이지 않게)
#   자리는 늘 원본(~/.cache/hn-tone/d<n>/hair.bin, hairtrim.py 와 같은 원본)에서 다시 계산해 지금 hair.bin 의 자리 칸만 바꿈 → 여러 번 돌려도 같음. 끝나면 slim 다시
import sys, os, json, shutil, numpy as np
from scipy.spatial import cKDTree
HERE = os.path.dirname(os.path.abspath(__file__)); REPO = os.path.abspath(os.path.join(HERE, '../../..'))
sys.path.insert(0, HERE); from tone import load
CFG = json.load(open(f'{HERE}/hairfit.json'))
T = {'u16': np.uint16, 'u8': np.uint8, 'i8': np.int8}
for n in map(int, sys.argv[1:]):
    c = CFG[str(n)]; d = f'{REPO}/client/avatars/dealers/d{n}/real'
    keep = os.path.expanduser(os.environ.get('TONE_ORIG', '~/.cache/hn-tone') + f'/d{n}'); os.makedirs(keep, exist_ok=True)
    if not os.path.exists(f'{keep}/hair.bin'): shutil.copy(f'{d}/hair.bin', f'{keep}/hair.bin')
    jb, B = load(d, 'body'); bones = jb['bones']; si = B['si'].astype(int); sw = B['sw']
    face = {i for i, x in enumerate(bones) if x == 'Bip01_Head' or not x.startswith('Bip01_') or any(k in x for k in ('Eye', 'Lip', 'Jaw', 'brow', 'lid'))}
    hw = sum(np.where(np.isin(si[:, k], list(face)), sw[:, k], 0) for k in range(4))
    S = B['pos'][hw > 0.5]; SN = B['nrm'][hw > 0.5]; SN /= np.linalg.norm(SN, axis=1, keepdims=True) + 1e-9
    # 원본 자리
    jh = json.load(open(f'{d}/hair.json')); raw = open(f'{keep}/hair.bin', 'rb').read()
    o, nb, q = jh['layout']['pos']; k = np.array(q['k']); b = np.array(q['b'])
    H = np.frombuffer(raw, T[q['t']], nb // 2, o).reshape(-1, 3).astype(np.float64) * k + b
    tr = cKDTree(S); dist, idx = tr.query(H, k=8)
    w = 1 / (dist + 0.3) ** 2; w /= w.sum(1, keepdims=True)
    nrm = (SN[idx] * w[..., None]).sum(1); nrm /= np.linalg.norm(nrm, axis=1, keepdims=True)
    sp = (S[idx] * w[..., None]).sum(1)
    g = ((H - sp) * nrm).sum(1)
    g2 = np.where(g > c['g0'], c['g0'] + (g - c['g0']) * c['k'], g)
    disp = nrm * (g2 - g)[:, None]
    up = H[:, 1] >= c['ycut']
    lo = ~up
    if lo.any() and up.any():  # 아래 점: 위쪽(ycut 바로 위 띠) 점 중 xz 가 가까운 점들의 옮긴 양을 따라감
        band = up & (H[:, 1] < c['ycut'] + 3)
        tb = cKDTree(H[band][:, [0, 2]]); dd, ii = tb.query(H[lo][:, [0, 2]], k=6)
        ww = 1 / (dd + 0.5) ** 2; ww /= ww.sum(1, keepdims=True)
        dl = (disp[band][ii] * ww[..., None]).sum(1)
        f = np.exp(-(c['ycut'] - H[lo, 1]) / c['fade'])[:, None]
        disp[lo] = dl * f
    H2 = H + disp
    buf = bytearray(open(f'{d}/hair.bin', 'rb').read())
    qq = np.clip(np.round((H2 - b) / k), 0, 65535).astype(np.uint16)
    buf[o:o + nb] = qq.tobytes()
    open(f'{d}/hair.bin', 'wb').write(bytes(buf))
    m = np.linalg.norm(disp, axis=1)
    print(f'd{n} 머리카락 점 {len(H)} 옮김 평균 {m.mean():.2f} 최대 {m.max():.2f}cm  위쪽 바깥 거리 95% {np.percentile(g[up], 95):.2f} → {np.percentile(g2[up], 95):.2f}')

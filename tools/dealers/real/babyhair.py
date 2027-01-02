# 헤어라인 잔머리(베이비헤어) 카드 더하기: 이마·관자놀이·구레나룻 경계를 따라 짧고 가는 카드를 피부에 거의 붙여 얹음 → 머리카락과 얼굴이 이어져 보이게
#   python3 babyhair.py <n...>   설정 babyhair.json {"1": {"n": 90, "len": [0.5, 1.3], "w": [0.25, 0.4]}}
#   hairtrim.py → hairfit.py 다음에 돌림 (지금 hair.bin 에 덧붙임. 전에 붙인 잔머리는 hair.json 의 baby 칸 수만큼 잘라 내고 다시 만듦 → 여러 번 돌려도 같음)
#   텍스처는 hair.webp 의 가는 가닥 칸 일부를 짧게 줄여 씀 (뿌리는 흐리게 바랜 곳이라 빗살로 안 보임). 뼈는 머리 100%
import sys, os, json, numpy as np
from scipy.spatial import cKDTree
HERE = os.path.dirname(os.path.abspath(__file__)); REPO = os.path.abspath(os.path.join(HERE, '../../..'))
sys.path.insert(0, HERE); from tone import load
CFG = json.load(open(f'{HERE}/babyhair.json'))
T = {'u16': np.uint16, 'u8': np.uint8, 'i8': np.int8, 'f32': np.float32, 'u32': np.uint32, 'i16': np.int16}
def ss(a, b, v): t = np.clip((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
for n in sys.argv[1:]:
    c = CFG[n]; d = f'{REPO}/client/avatars/dealers/d{n}/real'; rng = np.random.default_rng(int(n) * 7 + 1)
    jh, H = load(d, 'hair')
    if jh.get('baby'): nv0, ni0 = jh['baby']; H = {k: (v[:nv0] if k != 'ind' else v[:ni0]) for k, v in H.items()}
    else: nv0, ni0 = len(H['pos']), len(H['ind'])
    if c.get('n', 90) == 0:  # 잔머리 끔: 붙였던 카드만 잘라 내고 끝 (카드 잔머리는 게임 화면에서 이마 위 검은 줄로 보여 뺐음)
        A = H; pick = []; L = []
    else:
        A = None
    jb, B = load(d, 'body'); bones = jb['bones']; si = B['si'].astype(int); sw = B['sw']
    hi = bones.index('Bip01_Head'); hw = np.where(si == hi, sw, 0).sum(1)
    P, N = B['pos'], B['nrm'] / (np.linalg.norm(B['nrm'], axis=1, keepdims=True) + 1e-9)
    used = np.zeros(len(P), bool); used[B['ind'].astype(int).ravel()] = True
    skin = used & (hw > 0.9) & (P[:, 1] > 150) & (P[:, 1] < 175) & (P[:, 2] > -5.5)
    S, SN = P[skin], N[skin]
    # 머리카락이 덮은 피부: 가장 가까운 머리카락 점이 0.7cm 안
    hp = H['pos'][H['pos'][:, 1] > 148]; dh, _ = cKDTree(hp).query(S)
    cov = dh < 0.7
    # 헤어라인: 머리 둘레를 각도 칸(4°)으로 나눠, 칸마다 정수리에서 아래로 내려오며 처음 덮이지 않은 피부 = 헤어라인
    # (얼굴 앞으로 늘어진 머리카락이 덮은 뺨·눈가는 정수리부터 이어진 덮임이 아니라 빠짐)
    phi = np.degrees(np.arctan2(S[:, 0], S[:, 2] + 1.0))
    cand = []
    for f0 in np.arange(-c.get('phimax', 96), c.get('phimax', 96) + 0.1, 3.0):
        k = np.where(np.abs(phi - f0) < 2.0)[0]
        if len(k) < 5: continue
        k = k[np.argsort(-S[k, 1])]
        run = 0
        for i in k:
            if cov[i]: run += 1; continue
            if run >= 3 and S[i, 1] > c.get('ymin', 157.5): cand.append(i)
            break
    L = np.array(cand); rng.shuffle(L)
    pick = []
    for i in L:
        if all(np.linalg.norm(S[i] - S[j]) > c.get('gap', 0.32) for j in pick): pick.append(i)
        if len(pick) >= c.get('n', 90): break
    tc = cKDTree(S[cov]); dcv, icv = tc.query(S)
    if A is not None: pick = []
    if A is None:
        V, NN, UV, ST, IX = [], [], [], [], []
        for i in pick:
            p0, nr = S[i], SN[i]; q = S[cov][icv[i]]  # 가장 가까운 덮인 곳 (머리카락 쪽)
            out = p0 - q; out -= nr * (out @ nr); out /= np.linalg.norm(out) + 1e-9          # 머리카락에서 얼굴 쪽 (피부 면 위)
            down = np.array([0, -1, 0.0]); down -= nr * (down @ nr); down /= np.linalg.norm(down) + 1e-9
            side = abs(p0[0]) / 8.0; dr = out * (0.55 - 0.25 * side) + down * (0.45 + 0.25 * side); dr /= np.linalg.norm(dr)
            ln = rng.uniform(*c.get('len', [0.45, 1.0])); wd = rng.uniform(*c.get('w', [0.12, 0.2]))
            root = p0 - dr * ln * 0.45 + nr * 0.03   # 뿌리는 머리카락 속에서 시작
            bt = np.cross(nr, dr); bt /= np.linalg.norm(bt) + 1e-9
            bend = nr * 0.02 + dr * 0.0
            pts = [root, root + dr * ln * 0.5 + bend, root + dr * ln]
            u0 = rng.uniform(1420, 1515) / 1536; uw = 10 / 1536; v0 = 1 - rng.uniform(70, 100) / 1536; v1 = v0 - rng.uniform(180, 280) / 1536  # 가는 가닥 칸 (위가 뿌리)
            o = len(V)
            for k, pk in enumerate(pts):
                t = k / 2; wk = wd * (1 - 0.35 * t)
                for sgn in (-1, 1):
                    V.append(pk + bt * sgn * wk / 2); NN.append(nr); UV.append([u0 + (sgn + 1) / 2 * uw, v0 + (v1 - v0) * t]); ST.append([*dr, 0.8])
            for k in range(2):
                a = o + k * 2; IX += [[a, a + 1, a + 2], [a + 1, a + 3, a + 2]]
        V, NN, UV, ST, IX = map(np.array, (V, NN, UV, ST, IX))
        nb = len(V)
        A = {'pos': np.r_[H['pos'], V], 'nrm': np.r_[H['nrm'], NN], 'uv': np.r_[H['uv'], UV], 'str': np.r_[H['str'], ST],
             'sw': np.r_[H['sw'], np.tile([1.0, 0, 0, 0], (nb, 1))], 'si': np.r_[H['si'], np.tile([jh['bones'].index('Bip01_Head'), 0, 0, 0], (nb, 1))],
             'ind': np.r_[H['ind'], IX + nv0] if H['ind'].shape[1] == 3 else np.r_[H['ind'].reshape(-1, 3), IX + nv0]}
    # 다시 담기 (같은 형식, 자리·uv 범위는 새로 잼)
    buf = bytearray(); lay = {}
    for k in ('pos', 'nrm', 'uv', 'sw', 'si', 'ind', 'str'):
        old = jh['layout'][k]; q = dict(old[2]) if len(old) > 2 else {'t': {'ind': 'u32', 'si': 'u16'}.get(k, 'f32')}
        a = A[k].astype(np.float64)
        if q['t'] in ('u16',) and k in ('pos', 'uv'):
            lo, hi_ = a.min(0), a.max(0); q['b'] = lo.tolist(); q['k'] = ((hi_ - lo) / 65535).tolist()
        if 'k' in q: r = (a - np.array(q['b'])) / np.array(q['k'])
        else: r = a
        if np.issubdtype(T[q['t']], np.integer): info = np.iinfo(T[q['t']]); r = np.clip(np.round(r), info.min, info.max)
        by = r.astype(T[q['t']]).tobytes()
        buf += b'\0' * (-len(buf) % 4); lay[k] = [len(buf), len(by)] + ([q] if len(old) > 2 else []); buf += by
    jh['layout'] = lay
    if pick: jh['baby'] = [nv0, ni0]
    else: jh.pop('baby', None)
    open(f'{d}/hair.bin', 'wb').write(bytes(buf)); json.dump(jh, open(f'{d}/hair.json', 'w'), ensure_ascii=False)
    print(f'd{n}: 잔머리 카드 {len(pick)}개' + (f' (헤어라인 후보 {len(L)}), 높이 {S[pick,1].min():.1f}~{S[pick,1].max():.1f}' if pick else ' (끔)'))

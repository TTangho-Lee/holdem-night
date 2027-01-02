# 실사 딜러 머리카락을 층으로 나눔 (3차 검수 후: "판자 같은 카드", "층이 없다", "두피가 비친다")
#   python3 hairlayer.py <n...>    설정 hairlayer.json {"7": {"split": 2, "minLen": 5, "spread": 0.18, "lift": 0.12, "under": 0.4, "underDark": 0.55}}
#   1) 가닥 쪼개기: 폭이 한 칸인 사다리 카드(점 둘씩 줄지음)를 세로로 split 개의 가는 가닥으로 나눔. 길이 minLen(cm) 넘는 카드만.
#      뿌리는 붙어 있고 끝으로 갈수록 가닥끼리 옆으로 spread(카드 폭 배), 앞뒤로 lift(cm) 만큼 벌어짐 → 넓은 판 한 장이 여러 가닥 묶음으로 보임
#   2) 밑머리 층: 정수리·옆머리 카드를 한 벌 더 만들어 두피 쪽으로 under(0~1, 두피까지 거리 배) 만큼 당기고 그늘(w)을 underDark 배로 어둡게
#      → 겉머리 사이로 두피 대신 어두운 머리카락이 보이고, 겉 실루엣(머리 크기)은 그대로
#   늘 층 나누기 전 머리(~/.cache/hn-tone/d<n>/hair_prelayer.*, 처음 돌릴 때 지금 파일을 남김)에서 다시 만듦 → 여러 번 돌려도 같음
#   순서: hairtrim → hairfit → babyhair → hairlayer → slim. hairfit 을 다시 돌렸으면 prelayer 캐시를 지우고 돌릴 것
import sys, os, json, shutil, numpy as np
from scipy.spatial import cKDTree
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
HERE = os.path.dirname(os.path.abspath(__file__)); REPO = os.path.abspath(os.path.join(HERE, '../../..'))
sys.path.insert(0, HERE); from tone import load
CFG = json.load(open(f'{HERE}/hairlayer.json'))
T = {'u16': np.uint16, 'u8': np.uint8, 'i8': np.int8, 'f32': np.float32, 'u32': np.uint32, 'i16': np.int16}

def save(d, jh, A):
    buf = bytearray(); lay = {}
    for k in ('pos', 'nrm', 'uv', 'sw', 'si', 'ind', 'str'):
        old = jh['layout'][k]; q = dict(old[2]) if len(old) > 2 else {'t': {'ind': 'u32', 'si': 'u16'}.get(k, 'f32')}
        a = A[k].astype(np.float64)
        if q['t'] == 'u16' and k in ('pos', 'uv'):
            lo, hi = a.min(0), a.max(0); q['b'] = lo.tolist(); q['k'] = ((hi - lo) / 65535).tolist()
        r = (a - np.array(q['b'])) / np.array(q['k']) if 'k' in q else a
        if np.issubdtype(T[q['t']], np.integer): info = np.iinfo(T[q['t']]); r = np.clip(np.round(r), info.min, info.max)
        by = r.astype(T[q['t']]).tobytes()
        buf += b'\0' * (-len(buf) % 4); lay[k] = [len(buf), len(by)] + ([q] if len(old) > 2 else []); buf += by
    jh['layout'] = lay
    open(f'{d}/hair.bin', 'wb').write(bytes(buf)); json.dump(jh, open(f'{d}/hair.json', 'w'), ensure_ascii=False)

for n in sys.argv[1:]:
    c = CFG[n]; d = f'{REPO}/client/avatars/dealers/d{n}/real'; keep = os.path.expanduser(f'~/.cache/hn-tone/d{n}')
    os.makedirs(keep, exist_ok=True)
    if not os.path.exists(f'{keep}/hair_prelayer.bin'):
        shutil.copy(f'{d}/hair.bin', f'{keep}/hair_prelayer.bin'); j0 = json.load(open(f'{d}/hair.json')); j0['bin'] = 'hair_prelayer.bin'
        json.dump(j0, open(f'{keep}/hair_prelayer.json', 'w'), ensure_ascii=False)
    # 휴대폰·화질 낮음용: 층 나누기 전 머리를 hair_lite 로 (dealers.js 가 LITE 일 때 씀)
    shutil.copy(f'{keep}/hair_prelayer.bin', f'{d}/hair_lite.bin'); jl = json.load(open(f'{keep}/hair_prelayer.json')); jl['bin'] = 'hair_lite.bin'
    json.dump(jl, open(f'{d}/hair_lite.json', 'w'), ensure_ascii=False)
    jh, H = load(keep, 'hair_prelayer'); jh['bin'] = 'hair.bin'
    P, N, U, SW, SI, ST = (H[k].copy() for k in ('pos', 'nrm', 'uv', 'sw', 'si', 'str')); I = H['ind'].astype(np.int64).reshape(-1, 3)
    nv = len(P); rng = np.random.default_rng(int(n) * 31 + 7)
    _, lab = connected_components(coo_matrix((np.ones(len(I) * 2), (np.r_[I[:, 0], I[:, 1]], np.r_[I[:, 1], I[:, 2]])), shape=(nv, nv)), directed=False)
    tlab = lab[I[:, 0]]; order = np.argsort(tlab, kind='stable'); tb = np.searchsorted(tlab[order], np.arange(lab.max() + 2))
    vorder = np.argsort(lab, kind='stable'); vb = np.searchsorted(lab[vorder], np.arange(lab.max() + 2))
    # 두피: 몸 메시에서 머리 뼈에 붙은 점
    jb, B = load(d, 'body'); hi = jb['bones'].index('Bip01_Head'); bsi = B['si'].astype(int)
    hw = np.where(bsi == hi, B['sw'], 0).sum(1); used = np.zeros(len(B['pos']), bool); used[B['ind'].astype(int).ravel()] = True
    scalp = B['pos'][used & (hw > 0.9) & (B['pos'][:, 1] > 152)]; tree = cKDTree(scalp)
    newP, newN, newU, newSW, newSI, newST, newI = [P], [N], [U], [SW], [SI], [ST], []
    keepTri = np.ones(len(I), bool); cur = nv; nsplit = nunder = 0
    S = max(1, int(c.get('split', 2)))
    for L in range(lab.max() + 1):
        vs = vorder[vb[L]:vb[L + 1]]; ts = order[tb[L]:tb[L + 1]]
        if len(ts) == 0: continue
        uu = np.round(U[vs, 0], 4); vv = np.round(U[vs, 1], 5); us = np.unique(uu); rows = np.unique(vv)
        if len(us) != 2 or len(rows) * 2 != len(vs): continue  # 사다리 모양이 아닌 카드는 그대로
        lenc = float(np.ptp(P[vs], 0).max())
        # 줄(행)마다 왼쪽(u 작은 쪽)·오른쪽 점, 뿌리(v 큰 쪽)부터 끝으로
        rows = rows[::-1]
        Lf = np.array([vs[(vv == r) & (uu == us[0])][0] for r in rows]); Rt = np.array([vs[(vv == r) & (uu == us[1])][0] for r in rows])
        t = np.linspace(0, 1, len(rows)); tt = t ** 1.4
        side = P[Rt] - P[Lf]; wdt = np.linalg.norm(side, axis=1, keepdims=True) + 1e-9; sdir = side / wdt
        nrm = (N[Lf] + N[Rt]); nrm /= np.linalg.norm(nrm, axis=1, keepdims=True) + 1e-9
        root_y = float(P[Lf[0], 1])
        # 꺾임 펴기: 카드 가운데 줄을 길이 방향으로 살짝 고르게 (뿌리는 그대로) → 옆에서 보이는 지그재그 접힌 판 느낌을 줄임
        if c.get('smooth', 0) and lenc >= c.get('minLen', 5) and len(rows) >= 4:
            cen0 = (P[Lf] + P[Rt]) / 2; cen = cen0.copy()
            for _ in range(int(c['smooth'])):
                cen[1:-1] = 0.25 * cen[:-2] + 0.5 * cen[1:-1] + 0.25 * cen[2:]
                cen[-1] = cen[-1] * 0.5 + (2 * cen[-2] - cen[-3]) * 0.5
            dlt = (cen - cen0) * np.minimum(1, t * 3)[:, None]
            P[Lf] += dlt; P[Rt] += dlt; side = P[Rt] - P[Lf]
        Sc = int(np.clip(np.median(wdt) / c.get('minW', 0.3), 1, S))  # 이미 가는 카드는 안 쪼갬: 화면 한 점보다 가늘어지면 그려지지 않아 머리가 비어 보임
        if 'frontZ' in c and P[Lf[-1], 2] > c['frontZ'] and P[Lf[-1], 1] > c.get('frontY', 152):
            Sc = 1  # 얼굴 앞으로 내려오는 앞머리는 안 쪼갬: 가늘게 나누면 사이로 이마가 비쳐 보임
        if 'splitTipY' in c and P[Lf[-1], 1] < c['splitTipY']:
            Sc = 1  # 목까지 내려오는 긴 카드는 안 쪼갬: 끝이 셋으로 갈라진 사이로 뒷목이 띠처럼 비침
        if c.get('wvar', 0) and not (Sc > 1 and lenc >= c.get('minLen', 5)):  # 안 쪼갠 카드도 카드마다 밝기 조금씩 달리
            ST[np.r_[Lf, Rt], 3] *= rng.uniform(1 - c['wvar'] * 0.6, 1 + c['wvar'] * 0.25)
        # 1) 쪼개기
        if Sc > 1 and lenc >= c.get('minLen', 5):
            S_ = Sc
            keepTri[ts] = False; nsplit += 1
            sgn = rng.permutation(np.linspace(-1, 1, S_)) if S_ > 2 else np.array([-1.0, 1.0]) * rng.choice([-1, 1])
            for s in range(S_):
                a0, a1 = s / S_, (s + 1) / S_
                pa = P[Lf] + side * a0; pb = P[Lf] + side * a1; cen = (a0 + a1) / 2 - 0.5
                off = (sdir * wdt * c.get('spread', 0.18) * cen * 2 + nrm * c.get('lift', 0.12) * sgn[s]) * tt[:, None]
                off += nrm * rng.normal(0, c.get('jit', 0.03), (len(rows), 1)) * tt[:, None]
                ua, ub = U[Lf], U[Rt]  # 가닥마다 카드 그림 폭 전체를 씀 (폭을 잘라 쓰면 가는 가닥 그림은 가운데만 남아 머리가 비어 보임)
                m = len(rows); base = cur
                newP.append(np.r_[pa + off, pb + off]); newN.append(np.r_[N[Lf], N[Rt]]); newU.append(np.r_[ua, ub])
                newSW.append(np.r_[SW[Lf], SW[Rt]]); newSI.append(np.r_[SI[Lf], SI[Rt]])
                stw = np.r_[ST[Lf], ST[Rt]].copy(); stw[:, 3] *= rng.uniform(1 - c.get('wvar', 0), 1 + c.get('wvar', 0) * 0.4); newST.append(stw)  # 가닥마다 밝기 조금씩 달리 (한 가지 톤으로 보이지 않게)
                for i in range(m - 1):
                    a, b, cc, dd = base + i, base + m + i, base + i + 1, base + m + i + 1
                    newI += [[a, b, cc], [b, dd, cc]]
                cur += 2 * m
        # 2) 밑머리: 뿌리가 머리 위쪽(root_y > underY)인 카드
        if c.get('under', 0) > 0 and root_y > c.get('underY', 158) and rng.random() < c.get('underFrac', 0.7):
            # 머리 위(두피 곁)에 있는 줄까지만: 어깨로 늘어진 부분은 두피가 멀어 당기면 겉머리 사이로 얼룩처럼 비침
            kk = 1
            while kk < len(rows) and min(P[Lf[kk], 1], P[Rt[kk], 1]) > c.get('underCut', 151): kk += 1
            if kk >= 2:
                dq0, _ = tree.query(np.r_[P[Lf[:kk]], P[Rt[:kk]]])
                if np.median(dq0) < c.get('underMin', 0.8): kk = 0  # 빗어 붙인 머리: 두피와 겹쳐 판처럼 비침
            if kk >= 2:
                Lk, Rk = Lf[:kk], Rt[:kk]
                pts = np.r_[P[Lk], P[Rk]]; dq, iq = tree.query(pts); tgt = scalp[iq]
                pull = c['under'] * np.clip(dq - 0.25, 0, None) / np.maximum(dq, 1e-6) * (dq < 5)
                q = pts + (tgt - pts) * pull[:, None]
                m = kk; base = cur; nunder += 1
                newP.append(q); newN.append(np.r_[N[Lk], N[Rk]]); newU.append(np.r_[U[Lk], U[Rk]])
                newSW.append(np.r_[SW[Lk], SW[Rk]]); newSI.append(np.r_[SI[Lk], SI[Rk]])
                stw = np.r_[ST[Lk], ST[Rk]].copy(); stw[:, 3] *= c.get('underDark', 0.55); newST.append(stw)
                for i in range(m - 1):
                    a, b, cc, dd = base + i, base + m + i, base + i + 1, base + m + i + 1
                    newI += [[a, b, cc], [b, dd, cc]]
                cur += 2 * m
    A = {'pos': np.concatenate(newP), 'nrm': np.concatenate(newN), 'uv': np.concatenate(newU), 'sw': np.concatenate(newSW),
         'si': np.concatenate(newSI), 'str': np.concatenate(newST)}
    A['ind'] = np.r_[I[keepTri], np.array(newI, np.int64).reshape(-1, 3)] if newI else I[keepTri]
    # 쓰이지 않는 점(쪼갠 카드의 옛 점)은 남겨도 그려지지 않음. 파일 크기를 줄이려고 지움
    usedv = np.zeros(len(A['pos']), bool); usedv[A['ind'].ravel()] = True; remap = np.cumsum(usedv) - 1
    for k in ('pos', 'nrm', 'uv', 'sw', 'si', 'str'): A[k] = A[k][usedv]
    A['ind'] = remap[A['ind']]
    jh['layer'] = {'split': nsplit, 'under': nunder}
    save(d, jh, A)
    print(f'd{n}: 가닥 쪼갠 카드 {nsplit}, 밑머리 카드 {nunder}, 점 {nv} → {len(A["pos"])}, 삼각형 {len(I)} → {len(A["ind"])}')

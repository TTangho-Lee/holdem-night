# 실사 딜러 얼굴 모양 손질 (body.bin 자리·법선): 코 높이, 얼굴 아래쪽 폭, 턱 밑 살
#   python3 facesculpt.py <n...>   설정 facesculpt.json {"7": {"nose": 0.5, "narrow": 0.08, "chin": 0.4}}
#   nose: 콧등~코끝을 앞으로 (cm, 코끝 기준). 사진 얼굴 점 깊이를 0.7배로 맞춘 탓에 옆에서 코가 낮고 얼굴이 납작해 보임
#   narrow: 눈 아래 얼굴 앞쪽(뺨·턱)을 가운데로 좁힘 (비율, 0.08 = 8%). 귀·뒤통수·눈 둘레는 그대로
#   chin: 턱 밑(턱끝~목 사이) 살을 위로 당겨 옆에서 턱선이 보이게 (cm)
#   눈 둘레(F08 눈알 + 2cm)는 건드리지 않음 (눈꺼풀이 원래 눈알과 어긋나지 않게)
#   원본은 ~/.cache/hn-tone/d<n>/body.bin 에 한 번만 남기고 늘 원본에서 다시 계산. 끝나면 slim 다시
import sys, os, json, shutil, numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); REPO = os.path.abspath(os.path.join(HERE, '../../..'))
sys.path.insert(0, HERE); from f08 import load as f08load
T = {'u16': np.uint16, 'u8': np.uint8, 'i8': np.int8, 'f32': np.float32, 'u32': np.uint32}
CFG = json.load(open(f'{HERE}/facesculpt.json'))
F8 = f08load(f'{HERE}/f08.json'); fn = [b['name'] for b in F8['bones']]
EYES = []
for bn in ('Bip01_LEye', 'Bip01_REye'):
    ev = F8['P'][(F8['si'][:, 0] == fn.index(bn)) & (F8['sw'][:, 0] > 0.9)].astype(float)
    A_ = np.c_[2 * ev, np.ones(len(ev))]; sol = np.linalg.lstsq(A_, (ev ** 2).sum(1), rcond=None)[0]; c = sol[:3]; EYES.append((c, np.sqrt(sol[3] + (c ** 2).sum())))
EC = (EYES[0][0] + EYES[1][0]) / 2
def ss(a, b, v): t = np.clip((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
for n in map(int, sys.argv[1:]):
    c = CFG[str(n)]; d = f'{REPO}/client/avatars/dealers/d{n}/real'; orig = os.path.expanduser(os.environ.get('TONE_ORIG', '~/.cache/hn-tone') + f'/d{n}/body.bin')
    os.makedirs(os.path.dirname(orig), exist_ok=True)
    if not os.path.exists(orig): shutil.copy(f'{d}/body.bin', orig)
    j = json.load(open(f'{d}/body.json')); buf = bytearray(open(orig, 'rb').read())
    def lay(k):
        v = j['layout'][k]
        if len(v) > 2: return v
        m = 4 if k in ('str', 'sw', 'si') else 3 if k in ('pos', 'nrm', 'ind') else 2
        return (*v, {'t': {'ind': 'u32', 'si': 'u16'}.get(k, 'f32'), 'k': [1.0] * m, 'b': [0.0] * m})  # 예전 파일: 눌러 담지 않은 값
    def get(k):
        o, nb, q = lay(k); a = np.frombuffer(bytes(buf[o:o + nb]), T[q['t']]); m = len(q['k'])
        return a.reshape(-1, m).astype(np.float64) * np.array(q['k']) + np.array(q['b'])
    def put(k, v):
        o, nb, q = lay(k); r = (v - np.array(q['b'])) / np.array(q['k'])
        if q['t'] == 'f32': r = r.astype(np.float32).ravel()
        else: info = np.iinfo(T[q['t']]); r = np.clip(np.round(r), info.min, info.max).astype(T[q['t']]).ravel(); assert r.nbytes == nb; buf[o:o + nb] = r.tobytes()
    P = get('pos'); N = get('nrm'); I = get('ind').astype(np.int64).reshape(-1, 3); si = get('si').astype(int); sw = get('sw'); bones = j['bones']
    face = {i for i, x in enumerate(bones) if x == 'Bip01_Head' or not x.startswith('Bip01_') or any(k in x for k in ('Eye', 'Lip', 'Jaw', 'brow', 'lid'))}
    hw = sum(np.where(np.isin(si[:, k], list(face)), sw[:, k], 0) for k in range(4))
    key = np.round(P * 200).astype(np.int64); _, gid, inv = np.unique(key, axis=0, return_index=True, return_inverse=True); inv = inv.ravel(); G = gid.size
    GP = np.zeros((G, 3)); np.add.at(GP, inv, P); GP /= np.bincount(inv, minlength=G)[:, None]
    ghw = np.zeros(G); np.maximum.at(ghw, inv, hw)
    x = GP[:, 0] - EC[0]; y = GP[:, 1] - EC[1]; z = GP[:, 2] - EC[2]
    eyem = np.ones(G)
    for e, r in EYES: eyem *= ss(r + 0.4, r + 2.0, np.linalg.norm(GP - e, axis=1))
    D = np.zeros((G, 3))
    if c.get('nose'):  # 콧등(눈 사이)은 0.35, 코끝(y≈-3.5)에서 1, 콧방울·인중 쪽은 줄어듦
        sx = np.interp(y, [-5.5, -3.5, -1.0, 1.0], [1.5, 1.35, 0.75, 0.7])
        h = np.interp(y, [-5.6, -4.6, -3.4, -1.5, 0.3, 1.6], [0, 0.55, 1.0, 0.65, 0.35, 0])
        wn = np.exp(-(x / sx) ** 2) * h * ss(-2.0, 0.5, z) * eyem
        D[:, 2] += c['nose'] * wn
    if c.get('narrow'):  # 눈 밑~턱: 앞쪽일수록 가운데로
        wy = ss(-0.5, -3.5, y) * ss(-14.5, -11.5, y)
        wz = ss(-6.0, -1.5, z)
        D[:, 0] -= c['narrow'] * x * wy * wz * eyem * ss(0.3, 0.8, ghw)
    if c.get('chin'):  # 턱 밑: 턱끝 뒤 ~ 목 앞, 가운데일수록
        wc = ss(-14.5, -12.0, y) * ss(-8.5, -10.5, y) * ss(-6.0, -2.5, z) * ss(1.5, -1.0, z) * ss(6.5, 3.0, np.abs(x))
        D[:, 1] += c['chin'] * wc
    if c.get('band'):  # 1번 머리띠: 머리카락을 두피 쪽으로 당긴 뒤(hairfit) 띠가 옆에서 떠 보임 → 지금 머리카락 겉면 + gap 에 붙이고, 끝은 귀 뒤 머리카락 속으로 살짝 넣음. 토끼귀는 띠 꼭대기와 같이 옮김
        from scipy.sparse import coo_matrix as _coo
        from scipy.sparse.csgraph import connected_components as _cc
        bd = c['band']; nv = len(P)
        _, lab = _cc(_coo((np.ones(len(I) * 2), (np.r_[I[:, 0], I[:, 1]], np.r_[I[:, 1], I[:, 2]])), shape=(nv, nv)), directed=False)
        top = lab[np.argmin(np.linalg.norm(P - np.array([0, 173.3, -5.0]), axis=1))]
        bv = np.where(lab == top)[0]; ears = np.where(np.isin(lab, [l for l in np.unique(lab) if (P[lab == l, 1].min() > 171) and (P[lab == l, 1].max() > 180)]))[0]
        sys.path.insert(0, HERE); from tone import load as _tl
        _, HA = _tl(d, 'hair'); HP = HA['pos']
        cy0 = 158.0; zr = (P[bv, 2].min() - 1.0, P[bv, 2].max() + 1.0)
        surf = np.r_[HP[(HP[:, 2] > zr[0]) & (HP[:, 2] < zr[1])], P[(hw > 0.9) & (P[:, 2] > zr[0]) & (P[:, 2] < zr[1]) & ~np.isin(np.arange(nv), np.r_[bv, ears])]]
        ang = lambda Q: np.degrees(np.arctan2(Q[:, 0], Q[:, 1] - cy0)); rad = lambda Q: np.hypot(Q[:, 0], Q[:, 1] - cy0)
        sa, sr, ba, br = ang(surf), rad(surf), ang(P[bv]), rad(P[bv])
        th = np.arange(-120, 121, 2.0)
        bi = np.array([br[np.abs(ba - t) < 2].min() if (np.abs(ba - t) < 2).any() else np.nan for t in th])
        hr = np.array([np.percentile(sr[m_], 95) if (m_ := (np.abs(sa - t) < 3) & (sr < (bi[k] if not np.isnan(bi[k]) else 0) + 1.5)).sum() > 5 else np.nan for k, t in enumerate(th)])
        dl = hr + bd.get('gap', 0.15) + bd.get('gapLow', 0) * ss(45, 75, np.abs(th)) - bi; ok = ~np.isnan(dl)  # gapLow: 귀 쪽 끝은 머리카락 위로 조금 더 띄워 가닥이 띠를 뚫고 나와 끝이 찢어져 보이지 않게
        if os.environ.get('BANDDBG'): print(np.c_[th, hr, bi, dl][::3].round(2))
        dl = np.clip(np.interp(th, th[ok], dl[ok]), -0.6, 0.3 + bd.get('gapLow', 0)); dl = np.convolve(np.r_[dl[:2], dl, dl[-2:]], np.ones(5) / 5, 'valid')
        amax = np.abs(ba).max(); tuck = bd.get('tuck', 1.0) * ss(amax - 14, amax, np.abs(ba))
        dv = np.interp(ba, th, dl) - tuck
        u = np.c_[P[bv, 0], P[bv, 1] - cy0, np.zeros(len(bv))]; u /= np.linalg.norm(u, axis=1, keepdims=True)
        Dv = np.zeros((nv, 3)); Dv[bv] = u * dv[:, None]; Dv[ears, 1] = np.interp(0, th, dl)
        D += np.array([np.bincount(inv, Dv[:, k], G) / np.bincount(inv, minlength=G) for k in range(3)]).T
        print(f'  band: 점 {len(bv)}, 귀 {len(ears)}, 옮김 {dl.min():.2f}~{dl.max():.2f}cm, 끝 {amax:.0f}°')
    if c.get('pin'):  # 4번 비녀: 쪽머리 뒤를 가로로 19cm 지나가 앞에서 보면 머리를 꿰뚫은 꼬챙이처럼 보임 → 조금 짧게, 비스듬히(장식 쪽이 위), 쪽머리 안쪽(뒤)으로
        from scipy.sparse import coo_matrix as _coo
        from scipy.sparse.csgraph import connected_components as _cc
        pn = c['pin']; nv = len(P)
        _, lab = _cc(_coo((np.ones(len(I) * 2), (np.r_[I[:, 0], I[:, 1]], np.r_[I[:, 1], I[:, 2]])), shape=(nv, nv)), directed=False)
        sel = np.zeros(nv, bool)
        for l in np.unique(lab):
            q = P[lab == l]
            if len(q) < 400 and q[:, 1].min() > 152.5 and q[:, 1].max() < 158 and q[:, 2].max() < -10 and (np.abs(q[:, 0]).max() > 9): sel |= lab == l
        ctr = np.array([P[sel, 0].mean() * 0 + pn.get('cx', -0.35), 155.0, -12.4]); Q = P[sel] - ctr
        Q[:, 0] *= pn.get('len', 0.8); a = pn.get('tilt', -0.3); ca, sa_ = np.cos(a), np.sin(a)
        Q = np.c_[Q[:, 0] * ca - Q[:, 1] * sa_, Q[:, 0] * sa_ + Q[:, 1] * ca, Q[:, 2] + pn.get('back', -1.2)]
        Dv = np.zeros((nv, 3)); Dv[sel] = Q + ctr - P[sel]
        D += np.array([np.bincount(inv, Dv[:, k], G) / np.bincount(inv, minlength=G) for k in range(3)]).T
        print(f'  pin: 점 {int(sel.sum())}')
    if c.get('parts'):  # 작은 장식 덩어리 옮기기 (어깨 리본이 살에 파묻힘 등): box 안에 통째로 든 덩어리(점 maxv 개 이하)를 d cm 만큼. absx 면 x 는 |x| 로 보고 d[0] 도 바깥쪽으로
        from scipy.sparse import coo_matrix as _coo
        from scipy.sparse.csgraph import connected_components as _cc
        nv = len(P); _, lab = _cc(_coo((np.ones(len(I) * 2), (np.r_[I[:, 0], I[:, 1]], np.r_[I[:, 1], I[:, 2]])), shape=(nv, nv)), directed=False)
        cnt = np.bincount(lab); Dv = np.zeros((nv, 3))
        for pt in c['parts']:
            lo, hi = np.array(pt['box'][0]), np.array(pt['box'][1]); k = 0
            for l in np.where(cnt <= pt.get('maxv', 200))[0]:
                v = np.where(lab == l)[0]; q = P[v].copy(); sx = np.sign(q[:, 0].mean()) or 1
                if pt.get('absx'): q[:, 0] = np.abs(q[:, 0])
                if (q >= lo).all() and (q <= hi).all():
                    dd = np.array(pt['d'], float); dd[0] *= sx if pt.get('absx') else 1; Dv[v] += dd; k += 1
            print(f"  parts {pt.get('name', '')}: {k}개")
        D += np.array([np.bincount(inv, Dv[:, k], G) / np.bincount(inv, minlength=G) for k in range(3)]).T
    if c.get('torso'):  # 체형 과장 완화(마네킹 평가): bust 가슴 앞 돌출(z0 앞부분)을 배수로, waist 허리 폭을 배수로, hip 엉덩이 뒤 돌출을 배수로. 팔·머리는 빼고 몸통 가운데만
        tz = c['torso']; Yc = GP[:, 1]; Xc = GP[:, 0]; Zc = GP[:, 2]
        trunk = ss(21, 17, np.abs(Xc))
        if tz.get('bust'):
            wy = ss(114, 120, Yc) * ss(138, 131, Yc); z0 = 4.0
            D[:, 2] += (tz['bust'] - 1) * np.maximum(Zc - z0, 0) * wy * trunk
        if tz.get('waist'):
            wy = ss(100, 107, Yc) * ss(122, 115, Yc)
            D[:, 0] += (tz['waist'] - 1) * Xc * wy * ss(18, 14, np.abs(Xc))
        if tz.get('hip'):
            wy = ss(80, 86, Yc) * ss(104, 98, Yc); z0 = -8.0
            D[:, 2] += (tz['hip'] - 1) * np.minimum(Zc - z0, 0) * wy * ss(20, 16, np.abs(Xc))
        print(f"  torso {tz}")
    SPH = None
    if c.get('spheres'):  # 진주(목걸이·트림·귀걸이): 점 50~90개짜리 낮은 구라 각져 보임 → 법선을 구 가운데에서 바깥으로(둥글게 보임), 옷에 파묻히지 않게 몸 바깥쪽으로 lift cm
        from scipy.sparse import coo_matrix as _coo
        from scipy.sparse.csgraph import connected_components as _cc
        sp_ = c['spheres']; nv = len(P)
        _, lab = _cc(_coo((np.ones(len(I) * 2), (np.r_[I[:, 0], I[:, 1]], np.r_[I[:, 1], I[:, 2]])), shape=(nv, nv)), directed=False)
        cnt = np.bincount(lab); SPH = []
        Dv = np.zeros((nv, 3))
        for l in np.where((cnt >= 30) & (cnt <= 100))[0]:
            v = np.where(lab == l)[0]; q = P[v]; ext = q.max(0) - q.min(0)
            if ext.max() > 1.6 or ext.min() < 0.5 * ext.max() or q[:, 1].mean() < 100: continue
            cc = q.mean(0); SPH.append((v, cc))
            out = np.array([cc[0], 0, cc[2] - (-2.0)]); out[1] = 0; out /= np.linalg.norm(out) + 1e-9  # 목·가슴 가운데 축(x=0, z=-2)에서 바깥으로
            Dv[v] = out * sp_.get('lift', 0.0)
        D += np.array([np.bincount(inv, Dv[:, k], G) / np.bincount(inv, minlength=G) for k in range(3)]).T
        print(f'  spheres: {len(SPH)}개')
    GP2 = GP + D; P2 = GP2[inv]
    def gn(Q):
        f = np.cross(Q[inv[I[:, 1]]] - Q[inv[I[:, 0]]], Q[inv[I[:, 2]]] - Q[inv[I[:, 0]]]); R = np.zeros((G, 3))
        for k in range(3): np.add.at(R, inv[I[:, k]], f)
        return R / (np.linalg.norm(R, axis=1, keepdims=True) + 1e-12)
    GN0, GN1 = gn(GP), gn(GP2)
    ch = np.linalg.norm(D, axis=1) > 1e-4
    import scipy.sparse as sp
    E = np.concatenate([inv[I[:, [0, 1]]], inv[I[:, [1, 2]]], inv[I[:, [2, 0]]]])
    A = sp.coo_matrix((np.ones(len(E)), (E[:, 0], E[:, 1])), shape=(G, G)).tocsr(); A = A + A.T
    ch = ch | (A @ ch.astype(float) > 0)
    upd = ch[inv]; N2 = N.copy(); N2[upd] = N[upd] + (GN1 - GN0)[inv][upd]; N2[upd] /= np.linalg.norm(N2[upd], axis=1, keepdims=True)
    if SPH:
        for v, cc in SPH: q = P2[v] - P2[v].mean(0); N2[v] = q / (np.linalg.norm(q, axis=1, keepdims=True) + 1e-9)
    put('pos', P2); put('nrm', N2)
    open(f'{d}/body.bin', 'wb').write(bytes(buf))
    mv = np.linalg.norm(D, axis=1)
    print(f'd{n} {c}  점 {int((mv > 0.02).sum())} 옮김, 최대 {mv.max():.2f}cm')

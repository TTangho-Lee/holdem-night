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
    put('pos', P2); put('nrm', N2)
    open(f'{d}/body.bin', 'wb').write(bytes(buf))
    mv = np.linalg.norm(D, axis=1)
    print(f'd{n} {c}  점 {int((mv > 0.02).sum())} 옮김, 최대 {mv.max():.2f}cm')

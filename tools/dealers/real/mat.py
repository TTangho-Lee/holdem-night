# 실사풍 몸 옷감 재질 지도(mat.png): 몸 텍스처(skin.jpg)와 같은 좌표. 텍셀마다
#   R = 거칠기, G = 광택(sheen) 세기, B = 옷감이면 0.5 + 0.5 × 천 결(노멀) 세기, 피부면 0
#   (알파 채널은 안 씀: 브라우저가 알파 0인 곳의 색을 지워 버릴 수 있어서)
# 옷감 칸: 그림체 몸 텍스처(body.jpg)를 bodysty.py 로 다시 나눈 칸(LABELS=… 로 저장) → bodysty.json 의 fabric(칸 이름 → 옷감 종류)
# 얼굴·목(F08 머리 텍스처 자리): 피부 값, 입술은 조금 매끈, 몸 텍스처에서 피부보다 많이 어두운 곳은 머리카락
# 치마·모자(따로 있는 껍데기)는 지도 없이 옷감 하나: dealer.json 의 fabric.skirt / fabric.hat 에 [R, G, B] 로 넣음
# 사용: mat.py <n> <skin.jpg> <out mat.png> [body.json] [dealer.json]   (skin.jpg 자리에 - : 지도 없이 dealer.json 의 치마·모자 옷감만)
#   LBMH=clothlb.npz: cloth.py 가 다듬은 옷 칸을 그대로 씀
#   BAKE=bake_tex.npz (bake.py 결과: 몸 텍스처 텍셀 ↔ F08 텍스처 좌표), LB=lb<n>.npz (bodysty.py LABELS 결과)
# 옷감 값은 사진에서 나온 값이 아님(옷감 종류별로 정한 값). 얼굴 묶음 skin.jpg 로 만들면 머리카락 칸이 사진 따라 달라지니 그 mat.png 는 얼굴 묶음에만 둠
import sys, os, json, numpy as np, cv2
from scipy.ndimage import distance_transform_edt
HERE = os.path.dirname(os.path.abspath(__file__)); REPO = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
FAB = {  # 거칠기, 광택 세기, 결 세기 (None = 피부)
    'skin': (0.52, 0.25, None), 'hair': (0.80, 0.12, 0.0),
    'satin': (0.32, 0.35, 0.05), 'silk': (0.38, 0.35, 0.10), 'velvet': (0.90, 0.70, 0.0), 'fur': (0.95, 0.85, 0.40),
    'tulle': (0.75, 0.80, 0.35), 'tweed': (0.95, 0.45, 1.0), 'wool': (0.88, 0.55, 0.45), 'jersey': (0.85, 0.35, 0.30),
    'denim': (0.80, 0.30, 0.70), 'leather': (0.38, 0.12, 0.0), 'nylon': (0.45, 0.40, 0.0), 'pearl': (0.18, 0.20, 0.0), 'lace': (0.80, 0.50, 0.35)}
def enc(t):
    r, g, w = FAB[t]; return np.array([r, g, 0.0 if w is None else 0.5 + 0.5 * w], np.float32)

n, skin_p, out_p = sys.argv[1:4]
body_json = sys.argv[4] if len(sys.argv) > 4 else None
dealer_json = sys.argv[5] if len(sys.argv) > 5 else None
CFG = json.load(open(f'{REPO}/tools/dealers/bodysty.json'))['dealers'][n]
fab = CFG.get('fabric', {})
def make_map():
    b = np.load(os.environ.get('BAKE', '/home/user/rt/bake_tex.npz'))
    L = np.load(os.environ.get('LB', f'/home/user/mat/lb{n}.npz'))
    X, Y, M, UV = b['X'], b['Y'], b['mat'], b['uv8']
    lb, names = L['lb'], [str(x) for x in L['names']]
    R = 2048
    skin = cv2.cvtColor(cv2.imread(skin_p), cv2.COLOR_BGR2RGB).astype(np.float32) / 255
    if skin.shape[0] != R: skin = cv2.resize(skin, (R, R), interpolation=cv2.INTER_AREA)
    out = np.zeros((R, R, 3), np.float32); cov = np.zeros((R, R), bool); cov[Y, X] = True
    def px(uv, S):  # F08 텍스처 좌표 → 그림 칸 (v는 아래가 0)
        return np.clip((uv[:, 0] * S).astype(int), 0, S - 1), np.clip(((1 - uv[:, 1]) * S).astype(int), 0, S - 1)
    # 몸: 옷감 칸
    bm = M == 0; S = lb.shape[0]; xx, yy = px(UV[bm], S); lab = lb[yy, xx]
    if os.environ.get('LBMH'):  # cloth.py 가 다듬은 칸 (몸 텍스처 좌표 그대로)
        C = np.load(os.environ['LBMH']); names[:] = [str(x) for x in C['names']]; lab = C['lb'][Y[bm], X[bm]].astype(int)
    tab = np.stack([enc('skin' if nm == 'skin' else fab.get(nm, 'jersey')) for nm in names] + [enc('skin')])
    out[Y[bm], X[bm]] = tab[np.where(lab < 0, len(names), lab)]
    for i, nm in enumerate(names): print(f'{nm:7s} → {("skin" if nm == "skin" else fab.get(nm, "jersey (기본)")):8s} {int((lab == i).sum())} 텍셀')
    # 얼굴·목: 피부 값, 입술(피부보다 붉은 곳)은 조금 매끈, 피부보다 많이 어두운 곳은 머리카락(눈썹 포함)
    # (원래 모델 거칠기맵 값은 얼굴 모양이 딜러마다 달라 자리가 어긋나서 그대로 쓰지 않음)
    hm = M == 1
    lab = cv2.cvtColor(skin, cv2.COLOR_RGB2LAB)[Y[hm], X[hm]]  # L 0~100
    # 피부 기준색: 원래 모델 거칠기맵에서 머리카락 자리가 아닌 곳의 가운데값 (긴 머리 딜러는 머리 칸이 넓어서 전체 가운데값이 머리색 쪽으로 감)
    hr = cv2.imread(f'{REPO}/client/avatars/dealers/head_rough.jpg', cv2.IMREAD_GRAYSCALE).astype(np.float32) / 255
    xx, yy = px(UV[hm], hr.shape[0]); ref = np.median(lab[hr[yy, xx] < 0.7], 0)
    lip = np.clip((lab[:, 1] - ref[1] - 8) / 6, 0, 1)
    # 머리카락: 피부보다 어둡고(밝은 갈색 머리도) 피부보다 붉지 않은 곳 (입술은 어두워도 붉어서 빠짐)
    hair = np.clip((ref[0] - lab[:, 0] - 10) / 8, 0, 1) * np.clip((ref[1] + 6 - lab[:, 1]) / 4, 0, 1)
    sk = enc('skin'); v = np.tile(sk, (len(lab), 1)); v[:, 0] = sk[0] * (1 - lip) + 0.38 * lip
    out[Y[hm], X[hm]] = v * (1 - hair[:, None]) + enc('hair')[None] * hair[:, None]
    print('머리카락 텍셀', int((hair > 0.5).sum()))
    if os.environ.get('LBMH'):  # 머리 텍스처 자리(목·윗가슴)까지 올린 옷(cloth.py raise_): 옷감 값으로
        lbh = C['lb'][Y[hm], X[hm]].astype(int); okh = (lbh >= 0) & (np.array([nm != 'skin' for nm in names] + [False])[np.where(lbh < 0, len(names), lbh)])
        out[Y[hm][okh], X[hm][okh]] = tab[lbh[okh]]; print('목 쪽 옷 텍셀', int(okh.sum()))
    _, (iy, ix) = distance_transform_edt(~cov, return_indices=True); out = out[iy, ix]
    out = cv2.resize(out, (1024, 1024), interpolation=cv2.INTER_AREA)
    return out

if skin_p != '-':
    out = make_map()
    cv2.imwrite(out_p, cv2.cvtColor((np.clip(out, 0, 1) * 255 + 0.5).astype(np.uint8), cv2.COLOR_RGB2BGR))
def smooth_cloth_normals(body_json, fabmap):
    # 옷 칸 법선 고르기: 옷은 몸의 작은 굴곡(가슴 끝·쇄골 아래 잔턱)을 따라가지 않고 덮어서, 매끈한 천(새틴) 광택이 그 굴곡에서 점처럼 튀지 않게
    # 같은 자리 점(텍스처 이음새로 나뉜 점)은 묶어서 같이 → 이음새에 줄이 안 생김. body.bin 의 법선만 바꿈
    j = json.load(open(body_json)); bp = os.path.join(os.path.dirname(body_json), 'body.bin'); buf = bytearray(open(bp, 'rb').read())
    def at(k, dt):
        o, nb = j['layout'][k]; return np.frombuffer(buf, dt, nb // np.dtype(dt).itemsize, o)
    P = at('pos', np.float32).reshape(-1, 3); N = at('nrm', np.float32).reshape(-1, 3).copy(); U = at('uv', np.float32).reshape(-1, 2); I = at('ind', np.uint32).reshape(-1, 3)
    H, W = fabmap.shape[:2]
    c = fabmap[np.clip(((1 - U[:, 1]) * H).astype(int), 0, H - 1), np.clip((U[:, 0] * W).astype(int), 0, W - 1), 2]
    c = np.clip((c - 0.05) / 0.4, 0, 1)
    key = np.round(P * 100).astype(np.int64); _, gid, inv = np.unique(key, axis=0, return_index=True, return_inverse=True); inv = inv.ravel(); m = inv.max() + 1
    cn = np.zeros(m); np.maximum.at(cn, inv, c)
    n = np.zeros((m, 3)); np.add.at(n, inv, N); n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
    # 거리로 고름(가우스, 반지름 σ cm): 가슴 끝처럼 삼각형이 촘촘한 곳도 같은 크기로 퍼짐
    from scipy.spatial import cKDTree
    pu = np.zeros((m, 3)); np.add.at(pu, inv, P); pu /= np.bincount(inv, minlength=m)[:, None]
    act = np.where(cn > 0)[0]; tr = cKDTree(pu); sg = 1.3; nn = n.copy()
    for a, nb in zip(act, tr.query_ball_point(pu[act], 3 * sg)):
        nb = np.array(nb); w = np.exp(-((pu[nb] - pu[a]) ** 2).sum(1) / (2 * sg * sg)) * np.maximum(cn[nb], 0.3)
        v = (n[nb] * w[:, None]).sum(0); nn[a] = n[a] + (v / max(np.linalg.norm(v), 1e-9) - n[a]) * cn[a]
    n = nn / np.maximum(np.linalg.norm(nn, axis=1, keepdims=True), 1e-9)
    sel = c > 0
    N[sel] = (N[sel] * (1 - c[sel, None]) + n[inv[sel]] * c[sel, None]); N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
    o, nb = j['layout']['nrm']; buf[o:o + nb] = N.astype(np.float32).tobytes(); open(bp, 'wb').write(buf)
    print('옷 칸 법선 고름', int(sel.sum()), '점')

if body_json and body_json != '-':
    j = json.load(open(body_json))
    if skin_p != '-' and not j.get('mat'): smooth_cloth_normals(body_json, out)  # 한 번만 (다시 돌려도 더 뭉개지지 않게)
    j['mat'] = os.path.basename(out_p); json.dump(j, open(body_json, 'w'))
if dealer_json:
    d = json.load(open(dealer_json)); f = {}
    allp = json.load(open(f'{REPO}/tools/dealers/bodysty.json'))['dealers'][n]
    for part in ('skirt', 'hat'):
        if part in allp:
            nm = next((p['n'] for p in allp[part]['pal'] if p['n'] != 'skin'), None)
            if nm: f[part] = [round(float(x), 3) for x in enc(fab.get(nm, 'jersey'))]
    if f: d['fabric'] = f
    else: d.pop('fabric', None)
    json.dump(d, open(dealer_json, 'w'), ensure_ascii=False)
print('mat', out_p if skin_p != '-' else '(지도 없음)', 'dealer fabric' if dealer_json else '')

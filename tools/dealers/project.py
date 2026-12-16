# Project the front/back/side photos of one dealer onto the baked body (+ skirt/hat shells).
# usage: project.py <bake dir> <photo dir> <out dir> [opts json]
import sys, json, numpy as np, cv2
from scipy.spatial import Delaunay
bk, ph, out = sys.argv[1:4]
O = json.loads(sys.argv[4]) if len(sys.argv) > 4 else {}
info = json.load(open(f'{bk}/info.json')); W, H = info['W'], info['H']; B = info['bones']
FX0, FY1, PX = -info['frame']['w'] / 2, info['frame']['y1'], info['frame']['px']
VIEWS = {'front': ((0, 0, 1), (1, 0, 0)), 'back': ((0, 0, -1), (-1, 0, 0)), 'left': ((1, 0, 0), (0, 0, -1)), 'right': ((-1, 0, 0), (0, 0, 1))}
def rd(f, s): return np.fromfile(f, np.float32).reshape(s, s, 4)[::-1].copy()
def proj(P, r):  # world (cm) -> render px
    P = np.asarray(P, np.float32); return np.stack([((P[..., 0] * r[0] + P[..., 2] * r[2]) - FX0) / PX, (FY1 - P[..., 1]) / PX], -1)
# ---------- photos
POSE = {11: 'L_UpperArm', 13: 'L_Forearm', 15: 'L_Hand', 23: 'L_Thigh', 25: 'L_Calf', 27: 'L_Foot', 31: 'L_Toe0',
        12: 'R_UpperArm', 14: 'R_Forearm', 16: 'R_Hand', 24: 'R_Thigh', 26: 'R_Calf', 28: 'R_Foot', 32: 'R_Toe0'}
SW = {11: 12, 13: 14, 15: 16, 17: 18, 19: 20, 21: 22, 23: 24, 25: 26, 27: 28, 29: 30, 31: 32, 7: 8, 1: 4, 2: 5, 3: 6}
SW.update({b: a for a, b in list(SW.items())})
def load(v):
    im = cv2.imread(f'{ph}/{v}.png'); cls = cv2.imread(f'{ph}/{v}_cls.png', 0)
    seg = cv2.imread(f'{ph}/{v}_seg.png', 0); K = np.array(json.load(open(f'{ph}/{v}_pose.json')), np.float32)
    return im, cls, seg, K
def flipK(K, w):
    K2 = K.copy(); K2[:, 0] = w - 1 - K[:, 0]
    for a, b in SW.items(): K2[a] = K[b].copy(); K2[a, 0] = w - 1 - K[b, 0]
    return K2
photos = {}
im, cls, seg, K = load('front')
if K[11, 0] < K[12, 0]: K = flipK(flipK(K, im.shape[1]) * [1, 1, 1], im.shape[1]); K[[11, 12]] = K[[12, 11]]  # unreachable guard
photos['front'] = (im, cls, seg, K)
im, cls, seg, K = load('back')
if K[23, 0] > K[24, 0]:  # person's left should be image-left from behind
    for a, b in [(a, b) for a, b in SW.items() if a < b]: K[[a, b]] = K[[b, a]]
photos['back'] = (im, cls, seg, K)
im, cls, seg, K = load('side')
facesLeft = K[0, 0] < (K[7, 0] + K[8, 0]) / 2
w = im.shape[1]
fl = lambda a: a[:, ::-1].copy()
if facesLeft: photos['left'] = (im, cls, seg, K); photos['right'] = (fl(im), fl(cls), fl(seg), flipK(K, w))
else: photos['right'] = (im, cls, seg, K); photos['left'] = (fl(im), fl(cls), fl(seg), flipK(K, w))
near = {'left': 'L', 'right': 'R'}
# ---------- render views
views = {}
for vn in VIEWS:
    V = np.fromfile(f'{bk}/view_{vn}.f32', np.float32).reshape(H, W, 4)[::-1].copy()
    views[vn] = V
def sil_rows(mask, rows):
    out = []
    for y in rows:
        y = int(round(y))
        if y < 0 or y >= mask.shape[0]: out.append(None); continue
        xs = np.flatnonzero(mask[y]); out.append((xs[0], xs[-1]) if len(xs) > 3 else None)
    return out
nose = np.array(B['Bip01_Head']) + [0, 5.5, 12.5]
ears = {'L': np.array(B['Bip01_Head']) + [7.4, 5.5, 0.5], 'R': np.array(B['Bip01_Head']) + [-7.4, 5.5, 0.5]}
dbg = {}
warped = {}
dbgL = {}
for vn, (D, r) in VIEWS.items():
    im, cls, seg, K = photos[vn]; V = views[vn]
    src, dst = [], []
    for i, bn in POSE.items():
        side = bn[0]
        if vn in near and side != near[vn]: continue
        if K[i, 2] < 0.5: continue
        P = B['Bip01_' + bn]
        if bn.endswith('Toe0'): P = np.array(P) + [0, -6, 0]
        src.append(K[i, :2]); dst.append(proj(P, r))
    # head: nose / ears / eyes (front, back: ears only; sides: near ear + nose)
    hb = np.array(B['Bip01_Head'])
    HEADP = {0: hb + [0, 5.5, 12.5], 7: hb + [7.6, 5.0, 0.0], 8: hb + [-7.6, 5.0, 0.0], 2: hb + [3.1, 8.5, 9.5], 5: hb + [-3.1, 8.5, 9.5]}
    use = {'front': [0, 2, 5, 7, 8], 'back': [7, 8], 'left': [0, 7, 2], 'right': [0, 8, 5]}[vn]
    for i in use:
        if K[i, 2] < 0.5 and vn != 'back': continue
        src.append(K[i, :2]); dst.append(proj(HEADP[i], r))
    # top of the silhouette (hair or hat) <-> top of the render silhouette
    pmh = (cls > 0) | (seg > 140)
    rr = np.flatnonzero((V[..., 3] > 0).any(1)); pr_ = np.flatnonzero(pmh[:, int(im.shape[1] * 0.2):int(im.shape[1] * 0.8)].any(1))
    if len(rr) and len(pr_):
        ry = rr[0]; rx = np.flatnonzero(V[ry, :, 3] > 0).mean(); py = pr_[0]; px_ = np.flatnonzero(pmh[py]).mean()
        src.append((px_, py)); dst.append((rx, ry))
    # vertical map: model y -> photo row from matched pairs
    ys_m = np.array([(FY1 - d[1] * PX) for d in dst]); ys_p = np.array([s[1] for s in src])
    o = np.argsort(-ys_m); ys_m, ys_p = ys_m[o], ys_p[o]
    A = np.polyfit(ys_m, ys_p, 1)
    def row(y):
        if y > ys_m[0]: return ys_p[0] + (y - ys_m[0]) * A[0]
        if y < ys_m[-1]: return ys_p[-1] + (y - ys_m[-1]) * A[0]
        return np.interp(-y, -ys_m, ys_p)
    pm = ((cls > 0) | (seg > 140)) & (cls != 1)  # person without hair
    if O.get('noSegHat') is None: pass
    rm = V[..., 3] > 0
    ylev = np.arange(O.get('edgeMin', 14), O.get('edgeMax', 128), 2.0)
    rs = sil_rows(rm, [(FY1 - y) / PX for y in ylev]); ps = sil_rows(pm, [row(y) for y in ylev])
    for y, a, b in zip(ylev, rs, ps):
        if a is None or b is None: continue
        pr = row(y)
        src += [(b[0], pr), (b[1], pr)]; dst += [(a[0], (FY1 - y) / PX), (a[1], (FY1 - y) / PX)]
    src = np.float32(src); dst = np.float32(dst)
    # global affine for far anchors
    Mg, _ = cv2.estimateAffine2D(dst, src)
    anchors = np.float32([[-W, -H], [2 * W, -H], [-W, 2 * H], [2 * W, 2 * H], [W / 2, -H], [W / 2, 2 * H], [-W, H / 2], [2 * W, H / 2]])
    dst2 = np.vstack([dst, anchors]); src2 = np.vstack([src, (anchors @ Mg[:, :2].T + Mg[:, 2])])
    tri = Delaunay(dst2)
    gy, gx = np.mgrid[0:H, 0:W]; pts = np.stack([gx.ravel(), gy.ravel()], -1).astype(np.float32)
    s = tri.find_simplex(pts); T = tri.transform[s]; b2 = np.einsum('nij,nj->ni', T[:, :2], pts - T[:, 2]); bc = np.c_[b2, 1 - b2.sum(1)]
    sp = np.einsum('ni,nij->nj', bc, src2[tri.simplices[s]])
    mx = sp[:, 0].reshape(H, W).astype(np.float32); my = sp[:, 1].reshape(H, W).astype(np.float32)
    col = cv2.remap(im, mx, my, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    cl = cv2.remap(cls, mx, my, cv2.INTER_NEAREST, borderMode=cv2.BORDER_CONSTANT, borderValue=0)
    pmw = cv2.remap((((cls > 0) | (seg > 140)) * 255).astype(np.uint8), mx, my, cv2.INTER_LINEAR, borderValue=0)
    # 사진 가장자리(배경과 맞닿은 몇 픽셀)는 배경 회색이 섞여 어깨·옆구리에 줄무늬로 번짐 → 안쪽만 씀
    core = cv2.erode(((cls > 0) & (cls != 1)).astype(np.uint8), np.ones((O.get('edgeErode', 9),) * 2, np.uint8))
    corew = cv2.remap(core * 255, mx, my, cv2.INTER_NEAREST, borderMode=cv2.BORDER_CONSTANT, borderValue=0) > 0
    # photo forearms + hands: never painted onto the torso, legs or skirt (clasped hands on a hanbok, a hand resting on a coat)
    lm = np.zeros(cls.shape, np.uint8)
    for e, wr, fs in ((13, 15, (17, 19, 21)), (14, 16, (18, 20, 22))):
        if K[e, 2] < 0.3 or K[wr, 2] < 0.3: continue
        E, Wr = K[e, :2], K[wr, :2]; L = float(np.linalg.norm(Wr - E))
        cv2.line(lm, tuple(map(int, E + (Wr - E) * 0.25)), tuple(map(int, Wr)), 1, max(3, int(L * 0.42)))
        tip = Wr + (Wr - E) * 0.55
        for f in fs:
            if K[f, 2] > 0.3: tip = K[f, :2] + (K[f, :2] - Wr) * 0.35
        cv2.line(lm, tuple(map(int, Wr)), tuple(map(int, tip)), 1, max(3, int(L * 0.5)))
        cv2.circle(lm, tuple(map(int, (Wr + tip) / 2)), int(L * 0.32), 1, -1)
    near = cv2.dilate(lm, np.ones((81, 81), np.uint8)) & np.isin(cls, [2, 5]).astype(np.uint8)
    lm = cv2.dilate(lm, np.ones((21, 21), np.uint8)) | near
    limbw = cv2.remap(lm * 255, mx, my, cv2.INTER_NEAREST, borderMode=cv2.BORDER_CONSTANT, borderValue=0) > 0
    warped[vn] = (col, cl, pmw, limbw, corew)
    dbg_l = col.copy(); dbg_l[limbw] = (dbg_l[limbw] * 0.4 + np.array([0, 0, 255]) * 0.6).astype(np.uint8); dbgL[vn] = dbg_l
    sh = (np.clip(V[..., 1], 0, 1) * 160 + 60).astype(np.uint8); sh[~rm] = 0
    ov = cv2.addWeighted(cv2.cvtColor(sh, cv2.COLOR_GRAY2BGR), 0.45, col, 0.55, 0)
    dbg[vn] = ov
cv2.imwrite(f'{out}/_limb.jpg', cv2.resize(np.hstack([dbgL[v] for v in ['front', 'left', 'back', 'right']]), None, fx=0.3, fy=0.3))
cv2.imwrite(f'{out}/_warp.jpg', cv2.resize(np.hstack([dbg[v] for v in ['front', 'left', 'back', 'right']]), None, fx=0.35, fy=0.35))
np.save(f'{out}/_tmp.npy', np.array([0]))
# ---------- texture parts
def bake_part(name, size, base=None, keep=None, headmode=False):
    Pp = rd(f'{bk}/uv_{name}_pos.f32', size); Nn = rd(f'{bk}/uv_{name}_nrm.f32', size)
    valid = Pp[..., 3] > 0; P = Pp[..., :3]; N = Nn[..., :3]
    acc = np.zeros((size, size, 3), np.float32); wsum = np.zeros((size, size), np.float32); alpha = np.zeros((size, size), np.float32)
    acc2 = np.zeros((size, size, 3), np.float32); wsum2 = np.zeros((size, size), np.float32)  # grazing views, for tops of shoulders no view faces
    for vn, (D, r) in VIEWS.items():
        col, cl, pmw, limbw, corew = warped[vn]; V = views[vn]
        xy = proj(P, r); x, y = xy[..., 0], xy[..., 1]
        xi = np.clip(np.round(x).astype(int), 0, W - 1); yi = np.clip(np.round(y).astype(int), 0, H - 1)
        d = P[..., 0] * D[0] + P[..., 2] * D[2]
        vis = valid & (V[yi, xi, 3] > 0) & (d >= V[yi, xi, 0] - O.get('depthTol', 0.8))
        nd = N[..., 0] * D[0] + N[..., 2] * D[2]
        w = np.clip(nd, 0, 1) ** 2 * vis
        w2 = (0.05 + np.clip(nd, 0, 1) ** 2) * vis * (vn in ('front', 'back'))
        if vn in ('left', 'right'): w *= O.get('sideW', 1.0)
        c = cv2.remap(col, x.astype(np.float32), y.astype(np.float32), cv2.INTER_LINEAR)
        k = cl[yi, xi]
        ex = np.ones(w.shape, bool)
        if headmode: ex &= (k == 1) | ((k != 3) & (k != 1) & (P[..., 1] < 146))  # head: hair, and the neck below the chin; never facial features
        if keep is not None: ex &= ~keep
        if name == 'skirt': ex &= ~limbw[yi, xi]
        if name == 'body': ex &= ~(limbw[yi, xi] & LOWB)
        if name in ('body', 'skirt'): ex &= (k != 0)  # background between the legs or beside the body
        if name in ('body', 'skirt'): ex &= corew[yi, xi]
        if name == 'body':  # 맨팔이면 팔에는 사진의 피부만, 소매면 옷만 (빨간 드레스·검은 옷이 팔에 번지던 것)
            for m_, bare in ARMSEG: ex &= ~m_ | ((k == 2) if bare else ((k == 4) | (k == 5)))
        if name in ('body', 'skirt'): ex &= ~((k == 1) & ((P[..., 2] > -3) | (N[..., 2] > -0.6) | (ARMB if name == 'body' else False)))  # long hair over the back and shoulders belongs to the hair, not the clothes
        # skin seen in a photo is never painted onto the skirt, hat or lower torso (that skin is a hand or arm in front of it)
        if name == 'body': ex &= ~(TORSO & (P[..., 1] < 112) & (k == 2))
        if O.get('noFrontArms') and vn == 'front' and name == 'body': ex &= ~ARM
        w = w * ex; w2 = w2 * ex
        acc += c * w[..., None]; wsum += w; acc2 += c * w2[..., None]; wsum2 += w2
        alpha += (pmw[yi, xi] / 255.0) * w
    got = wsum > 0.02
    res = np.zeros_like(acc); res[got] = acc[got] / wsum[got, None]
    if not headmode:
        g2 = ~got & (wsum2 > 0.02) & (N[..., 1] > 0.35); res[g2] = acc2[g2] / wsum2[g2, None]; got = got | g2
    g1 = wsum > 0.02; al = np.ones((size, size), np.float32); al[g1] = alpha[g1] / wsum[g1]
    return res, got, valid, al
def fill(img, have, iters=10):
    # push-pull fill of holes in UV space
    img = img.astype(np.float32); m = have.astype(np.float32)
    pyr = [(img * m[..., None], m)]
    for _ in range(iters):
        a, b = pyr[-1]
        if a.shape[0] < 4: break
        pyr.append((cv2.pyrDown(a), cv2.pyrDown(b)))
    a, b = pyr[-1]; cur = a / np.maximum(b, 1e-6)[..., None]
    for a, b in reversed(pyr[:-1]):
        up = cv2.resize(cur, (a.shape[1], a.shape[0]), interpolation=cv2.INTER_LINEAR)
        cur = np.where((b > 1e-3)[..., None], a / np.maximum(b, 1e-6)[..., None], up)
        cur = cur * np.minimum(1, b / 0.5)[..., None] + up * (1 - np.minimum(1, b / 0.5))[..., None] if False else cur
    return cur
# hand / finger texels keep the base texture (skin shifted)
Q = rd('bk/f08_body_pos.f32', 1024); BN = json.load(open('bk/f08_body.json'))['bones']
bi = np.round(Q[..., 3]).astype(int) - 1
HAND = np.isin(bi, [i for i, n in enumerate(BN) if 'Hand' in n or 'Finger' in n])
ARM = np.isin(bi, [i for i, n in enumerate(BN) if any(s in n for s in ['UpperArm', 'Forearm', 'Hand', 'Finger'])])
FAH = np.isin(bi, [i for i, n in enumerate(BN) if any(s in n for s in ['Forearm', 'Hand', 'Finger'])])
TORSO = np.isin(bi, [i for i, n in enumerate(BN) if n in ('Bip01_Spine', 'Bip01_Spine1', 'Bip01_Pelvis')])
ARMB = np.isin(bi, [i for i, n in enumerate(BN) if any(t in n for t in ['UpperArm', 'Forearm', 'Hand', 'Finger', 'Clavicle'])])
LOWB = np.isin(bi, [i for i, n in enumerate(BN) if n in ('Bip01_Spine', 'Bip01_Spine1', 'Bip01_Pelvis') or 'Thigh' in n or 'Calf' in n])
HANDS = cv2.dilate(HAND.astype(np.uint8), np.ones((3, 3), np.uint8)).astype(bool)
def bareFrac(a, b):  # front photo: fraction of skin along shoulder->elbow or elbow->wrist
    im_, cl_, seg_, K_ = photos['front']
    if K_[a, 2] < 0.3 or K_[b, 2] < 0.3: return None
    m = np.zeros(cl_.shape, np.uint8); A_, B_ = K_[a, :2], K_[b, :2]
    cv2.line(m, tuple(map(int, A_ + (B_ - A_) * 0.15)), tuple(map(int, A_ + (B_ - A_) * 0.85)), 1, max(3, int(np.linalg.norm(B_ - A_) * 0.18)))
    c = cl_[m > 0]; sk_, cl4 = (c == 2).sum(), ((c == 4) | (c == 5)).sum()
    return sk_ / max(1, sk_ + cl4)
ARMSEG = []
for side, (sh_, el_, wr_) in (('L', (11, 13, 15)), ('R', (12, 14, 16))):
    for bn, (a, b) in ((f'Bip01_{side}_UpperArm', (sh_, el_)), (f'Bip01_{side}_Forearm', (el_, wr_))):
        f = bareFrac(a, b)
        if f is None: continue
        bare = f > 0.6; cloth = f < 0.25
        if not bare and not cloth: continue
        ARMSEG.append((bi == BN.index(bn), bare)); print('arm', bn, 'skin', round(float(f), 2), 'bare' if bare else 'sleeve')
ARMBARE = np.zeros(bi.shape, bool)
for m_, bare in ARMSEG:
    if bare: ARMBARE |= m_
body, got, valid, al = bake_part('body', 1024, keep=HANDS)
basebody = cv2.resize(cv2.imread('src/Female_Adult_08/body_color.png'), (1024, 1024), interpolation=cv2.INTER_AREA).astype(np.float32)
# skin tone from the photos (body skin class)
sk = []
for vn in ['front', 'back']:
    im_, cl_, seg_, K_ = photos[vn]
    m = np.zeros(cl_.shape, np.uint8)
    for i in (15, 16, 17, 18, 19, 20, 21, 22):
        if K_[i, 2] > 0.3: cv2.circle(m, (int(K_[i, 0]), int(K_[i, 1])), 28, 1, -1)
    sel = (m > 0) & (cl_ == 2); sk.append(im_[sel])
sk = np.concatenate(sk)
if len(sk) < 200:  # hands hidden: neck / chest skin near the shoulders instead
    im_, cl_, seg_, K_ = photos['front']; y0 = int(min(K_[11, 1], K_[12, 1]))
    sel = (cl_ == 2); sel[y0 + 80:] = False; sk = im_[sel]
sk = sk.astype(np.uint8).reshape(-1, 1, 3)
lab_p = np.median(cv2.cvtColor(sk, cv2.COLOR_BGR2LAB).reshape(-1, 3).astype(np.float32), 0)
hb = basebody[HAND].astype(np.uint8).reshape(-1, 1, 3)
lab_b = cv2.cvtColor(hb, cv2.COLOR_BGR2LAB).reshape(-1, 3).astype(np.float32).mean(0)
shift = lab_p - lab_b
lb = cv2.cvtColor(basebody.astype(np.uint8), cv2.COLOR_BGR2LAB).astype(np.float32) + shift
handcol = cv2.cvtColor(np.clip(lb, 0, 255).astype(np.uint8), cv2.COLOR_LAB2BGR).astype(np.float32)
filled = fill(body, got)
res = np.where(got[..., None], body, filled)
skinbgr = cv2.cvtColor(np.uint8([[lab_p]]), cv2.COLOR_LAB2BGR)[0, 0].astype(np.float32)
hole = ARMBARE & ~got
if hole.any():  # 사진에서 안 보인 맨팔: 피부색 (주변 칠과 부드럽게)
    hb_ = cv2.GaussianBlur(hole.astype(np.float32), (0, 0), 3)[..., None]
    res = res * (1 - hb_) + skinbgr * hb_
if ARMBARE.any():  # 맨팔에 남은 옷 색 얼룩(빨강·검정)은 피부로 메움
    rl = cv2.cvtColor(np.clip(res, 0, 255).astype(np.uint8), cv2.COLOR_BGR2LAB).astype(np.float32)
    bad = ARMBARE & ((np.abs(rl[..., 1] - lab_p[1]) > 16) | (np.abs(rl[..., 2] - lab_p[2]) > 22) | (rl[..., 0] < lab_p[0] - 55))
    bad = cv2.dilate(bad.astype(np.uint8), np.ones((5, 5), np.uint8)).astype(bool) & ARMBARE
    if bad.any():
        r8 = np.clip(res, 0, 255).astype(np.uint8); res = cv2.inpaint(r8, bad.astype(np.uint8) * 255, 6, cv2.INPAINT_TELEA).astype(np.float32)
        print('arm stains fixed px', int(bad.sum()))
res = np.where(HAND[..., None], handcol, res)
# soften the seam around the hands
hm = cv2.GaussianBlur(HAND.astype(np.float32), (9, 9), 2)[..., None]
res = res * (1 - hm) + handcol * hm
cv2.imwrite(f'{out}/body_color.jpg', np.clip(res, 0, 255).astype(np.uint8), [cv2.IMWRITE_JPEG_QUALITY, 90])
json.dump({'skinLab': lab_p.tolist(), 'shift': shift.tolist()}, open(f'{out}/skin.json', 'w'))
for part, sz in [('skirt', 512), ('hat', 512)]:
    try: open(f'{bk}/uv_{part}_pos.f32').close()
    except OSError: continue
    c, g, v, a = bake_part(part, sz)
    r2 = np.where(g[..., None], c, fill(c, g))
    if part == 'skirt':
        cv2.imwrite(f'{out}/_skirt_hole.png', ((~g & v) * 255).astype(np.uint8))
        # holes left by hands in front of the skirt: carry the pleats up from the cloth just below them
        # clone the cloth beside each hole into it (keeps pleats and checks), then feather the edge
        vv = r2.copy(); hole = ~g & v
        h2 = cv2.morphologyEx(hole.astype(np.uint8), cv2.MORPH_OPEN, np.ones((7, 7), np.uint8)); h2[int(sz * 0.93):] = 0  # hem strip apart
        nlab, lab = cv2.connectedComponents(h2)
        for c_ in range(1, nlab):
            m_ = lab == c_; ys, xs = np.nonzero(m_)
            wdt = xs.max() - xs.min() + 1; todo = np.ones(len(xs), bool)
            for sh in (wdt + 6, -(wdt + 6), wdt // 2 + 6, -(wdt // 2 + 6), wdt * 2 + 12, -(wdt * 2 + 12)):
                xs2 = xs + sh; inb = (xs2 >= 0) & (xs2 < sz)
                ok = todo & inb; ok[ok] = g[ys[ok], xs2[ok]]
                vv[ys[ok], xs[ok]] = r2[ys[ok], xs2[ok]]; todo &= ~ok
        hm = cv2.GaussianBlur(hole.astype(np.float32), (0, 0), 2.5)[..., None]
        r2 = vv * hm + r2 * (1 - hm)
    cv2.imwrite(f'{out}/{part}_color' + ('_proj' if part == 'hat' else '') + '.jpg', np.clip(r2, 0, 255).astype(np.uint8), [cv2.IMWRITE_JPEG_QUALITY, 90])
# head: hair only (face comes from the 1:1 photo separately)
hc, hg, hv, ha = bake_part('head', 1024, headmode=True)
cv2.imwrite(f'{out}/_head_hair.png', np.dstack([np.clip(hc, 0, 255).astype(np.uint8), (hg * 255).astype(np.uint8)]))
print('ok', vn, 'skin', lab_p.round(1), 'shift', shift.round(1), 'coverage', got[valid].mean().round(3))

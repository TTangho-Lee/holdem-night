# Eyelid fit: reshape the base head's eye openings (lid rim vertices) to the photo's eye outline.
# The base head (Rocketbox Female_Adult_08) already has separate 3D eyeballs; the face texture has empty sockets, so nothing
# is baked on the eyeball. This moves the lid rim (where the lids meet the eyeball) to the photo's upper/lower lid lines and
# corner tilt, carries the lid skin around it along, and keeps the rim on the eyeball surface.
# usage: eyelid.py <face photo> <morph json (updated in place)> [gain]
# Adds "e": {"k": [x,y,z,...] original vertex positions (geometry space, cm, 2 decimals), "d": [dx,dy,dz,...]} to the json.
import sys, json, numpy as np, cv2
import mediapipe as mp
from mediapipe.tasks import python as mpt
from mediapipe.tasks.python import vision
photo, mj = sys.argv[1:3]; GAIN = float(sys.argv[3]) if len(sys.argv) > 3 else 1.0
det = vision.FaceLandmarker.create_from_options(vision.FaceLandmarkerOptions(base_options=mpt.BaseOptions(model_asset_path='/home/claude/holdem-night/client/vendor/mediapipe/face_landmarker.task'), num_faces=1))
def lm(img):
    r = det.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(img, cv2.COLOR_BGR2RGB)))
    if not r.face_landmarks: raise SystemExit('no face')
    h, w = img.shape[:2]; return np.array([[p.x * w, p.y * h] for p in r.face_landmarks[0]], np.float64)
# per eye (eye 0 = model -x side = image left in a front view = landmarks 33..133): outer, inner, upper (outer→inner), lower (outer→inner)
EYE = [(33, 133, [246, 161, 160, 159, 158, 157, 173], [7, 163, 144, 145, 153, 154, 155]),
       (263, 362, [466, 388, 387, 386, 385, 384, 398], [249, 390, 373, 374, 380, 381, 382])]
def shape(L):
    """normalized lid lines: t along inner->outer (0..1), h up (eye widths); tilt = outer corner above the eye line (rad)"""
    mids = [(L[o] + L[i]) / 2 for o, i, _, _ in EYE]
    hz = mids[1] - mids[0]; hz /= np.linalg.norm(hz)
    res = []
    for e, (o, i, up, lo) in enumerate(EYE):
        a = L[o] - L[i]; w = np.linalg.norm(a); a /= w
        n = np.array([a[1], -a[0]])            # image y is down: perpendicular pointing up on screen
        if n[1] > 0: n = -n
        f = lambda idx: (((L[idx] - L[i]) @ a) / w, ((L[idx] - L[i]) @ n) / w)
        tu, hu = f(up); tl, hl = f(lo)
        hzs = hz if e == 1 else -hz             # eye line pointing outward
        # tilt sign: outer corner higher on screen → positive
        up_ = np.array([0, -1.0]); tilt = np.arcsin(np.clip(a @ up_ - (hzs @ up_) * (a @ hzs), -1, 1))
        res.append(dict(tu=np.r_[0, tu, 1], hu=np.r_[0, hu, 0], tl=np.r_[0, tl, 1], hl=np.r_[0, hl, 0], tilt=tilt, w=w))
    return res
def lid(s, which, t):
    tt, hh = (s['tu'], s['hu']) if which == 'u' else (s['tl'], s['hl'])
    o = np.argsort(tt); return np.interp(t, tt[o], hh[o])
Sr = shape(lm(cv2.imread('/home/user/dz/bk/f08_head_color.png')))
Sp = shape(lm(cv2.imread(photo)))
def sym(S):  # both eyes get the same (averaged) shape and tilt, so a tilted head or squint in the photo doesn't make them uneven
    m = {k: (S[0][k] + S[1][k]) / 2 for k in S[0]}; return [m, m]
Sr, Sp = sym(Sr), sym(Sp)

# base head (geometry space: x right, y back, z up), eyeballs found by their texture disc
J = json.load(open('/home/user/dz/bk/hg_F08.json'))
P = np.array(J['P']).reshape(-1, 3); U = np.array(J['U']).reshape(-1, 2)
key = np.round(P, 2); _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
V = P[first]; UVv = U[first]; TR = inv.reshape(-1, 3)
R = 1.565
eyeball = ((UVv[:, 0] - 0.262) ** 2 + ((1 - UVv[:, 1]) - 0.93) ** 2) < 0.065 ** 2

def rim_verts(C, px=0.005):
    W, H = int(5 / px), int(3.4 / px)
    to2 = lambda X: np.c_[(X[..., 0] - C[0] + 2.5) / px, (C[2] + 1.7 - X[..., 2]) / px]
    yy, xx = np.mgrid[0:H, 0:W]; disk = (xx * px - 2.5) ** 2 + (1.7 - yy * px) ** 2 < R * R
    occ = np.zeros((H, W), np.uint8); skin_t = []
    for t in TR:
        if eyeball[t].any(): continue
        cen = V[t].mean(0)
        if np.linalg.norm(cen - C) > 3.0: continue
        skin_t.append(t); ddx, ddz = cen[0] - C[0], cen[2] - C[2]
        if ddx ** 2 + ddz ** 2 < R * R:
            if cen[1] > C[1] - np.sqrt(R * R - ddx ** 2 - ddz ** 2) + 0.02: continue
        elif cen[1] > C[1]: continue
        cv2.fillPoly(occ, [np.round(to2(V[t]) * 16).astype(np.int32)], 1, shift=4)
    op = (disk & (occ == 0)).astype(np.uint8)
    _, lab, st, _ = cv2.connectedComponentsWithStats(op); op = (lab == 1 + np.argmax(st[1:, 4])).astype(np.uint8)
    cont = cv2.findContours(op, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)[0][0][:, 0, :].astype(float)
    vs = np.unique(np.array(skin_t).ravel())
    d = np.min(np.linalg.norm(to2(V[vs])[:, None] - cont[None], axis=2), 1) * px
    return vs[(d < 0.04) & (V[vs, 1] < C[1] - 0.3)]
M = json.load(open(mj)); c = np.array(M['c']).reshape(-1, 3); w = np.array(M['w']).reshape(-1, 3); s = M['s']
rbf = lambda X: np.exp(-((X[:, None] - c[None]) ** 2).sum(-1) / s ** 2) @ w
Vm = V + rbf(V)
import os; DBG = os.environ.get("DBG")
out = np.zeros_like(V)
for e in range(2):
    sx = -1 if e == 0 else 1
    eb = eyeball & (np.sign(V[:, 0]) == sx)
    C0 = np.array([3.0 * sx, -2.92, 161.26]); Cm = C0 + (Vm[eb] - V[eb]).mean(0)
    rel = V - C0; r = np.linalg.norm(rel, axis=1)
    rim = rim_verts(C0)
    inner = rim[np.argmax(V[rim, 0] * -sx)]; outer = rim[np.argmax(V[rim, 0] * sx)]
    def frame(X):
        a = X[outer, [0, 2]] - X[inner, [0, 2]]; wd = np.linalg.norm(a); a = a / wd
        n = np.array([-a[1], a[0]]);  n = n if n[1] > 0 else -n
        d = X[:, [0, 2]] - X[inner, [0, 2]]
        return d @ a / wd, d @ n / wd, wd, a, n
    t0, h0, w0, _, _ = frame(V); tc, hc, wc, ac, nc = frame(Vm)
    sp, sr = Sp[e], Sr[e]
    dtilt = sp['tilt'] - sr['tilt']
    delta = np.zeros((len(V), 3))
    for i in rim:
        if i in (inner, outer): continue
        lidk = 'u' if h0[i] > 0 else 'l'
        tt = np.clip(t0[i], 0, 1)
        dh = (lid(sp, lidk, tt) - lid(sr, lidk, tt)) * GAIN + tt * np.tan(dtilt) * GAIN
        dh_now = h0[i] + dh - hc[i]
        if lidk == 'u': dh_now = max(dh_now, -h0[i] * 0.85 + (h0[i] - hc[i]))  # never close the upper lid more than 85%
        mv = dh_now * wc * nc
        if DBG: print(e, lidk, round(tt,2), "h0", round(h0[i],3), "hc", round(hc[i],3), "move", round(dh_now,3))
        delta[i, [0, 2]] = mv
    # outer corner follows the tilt
    delta[outer, [0, 2]] = np.tan(dtilt) * GAIN * wc * nc
    # carry the lid skin with the rim (falloff 0.55 cm from the rim)
    zone = np.flatnonzero(~eyeball & (r < 3.2))
    RP = V[rim]; RD = delta[rim]
    for i in zone:
        if i in rim: continue
        d = np.linalg.norm(RP - V[i], axis=1)
        g = np.exp(-(d / 0.35) ** 2); f = np.exp(-(d.min() / 0.55) ** 2)
        if f < 0.02: continue
        delta[i] = (g @ RD) / (g.sum() + 1e-9) * f
    # keep the rim on the eyeball (same gap as the base head), keep lid skin from cutting into it
    New = Vm + delta
    for i in zone:
        if eyeball[i]: continue
        v = New[i] - Cm; rr = np.linalg.norm(v)
        if v[1] > -0.3: continue
        if i in rim: New[i] = Cm + v / rr * max(r[i], R - 0.04)
        elif rr < R + 0.03: New[i] = Cm + v / rr * (R + 0.03)
    out[zone] = (New - Vm)[zone]
    print(f'eye {e}: rim {len(rim)} verts, width {wc:.2f}cm, tilt {np.degrees(dtilt):+.1f}deg, '
          f'upper mid {np.degrees(0):.0f} photo {lid(sp,"u",0.5):.3f} vs base {lid(sr,"u",0.5):.3f}, lower {lid(sp,"l",0.5):.3f} vs {lid(sr,"l",0.5):.3f}, max move {np.linalg.norm(out[zone],axis=1).max():.2f}cm')
sel = np.flatnonzero(np.linalg.norm(out, axis=1) > 0.003)
M['e'] = {'k': np.round(V[sel], 2).ravel().tolist(), 'd': np.round(out[sel], 3).ravel().tolist()}
json.dump(M, open(mj, 'w'))
print('eyelid verts', len(sel))

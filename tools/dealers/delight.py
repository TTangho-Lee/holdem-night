# De-light: take the photo's baked shadows and highlights out of a texture, so the game lights do the shading.
# usage: delight.py head|body <in jpg> <out jpg> [strength]
# Method (Lab): S = skin lightness smoothed at a small scale (nose-side shadows, chin shadow, shine spots),
# T = the same at a large scale (overall tone of face / neck / each garment). L -= k * (S - T); shine spots are squashed.
# Eyes, brows, lips and nostrils are left out of the estimate (their colour is real) but still get the shading fix around them.
import sys, numpy as np, cv2
mode, src, out = sys.argv[1:4]; K = float(sys.argv[4]) if len(sys.argv) > 4 else (0.85 if mode == 'head' else 0.5)
I = cv2.imread(src); S0 = I.shape[0]; F = 1024 / S0
lab = cv2.cvtColor(I, cv2.COLOR_BGR2LAB).astype(np.float32)
L = lab[..., 0]
yy, xx = np.mgrid[0:S0, 0:S0] / S0

def nconv(v, w, sig, fill):
    # weighted blur; where no weighted pixel is near, fall back to fill (so big holes like the lips don't go wild)
    k = int(sig * 6) | 1
    a = cv2.GaussianBlur(v * w, (k, k), sig); b = cv2.GaussianBlur(w, (k, k), sig)
    e = 0.03
    return (a + e * fill) / (b + e), b

def ell(cu, cv, ru, rv):
    return ((xx - cu) / ru) ** 2 + ((yy - cv) / rv) ** 2 <= 1

if mode == 'head':
    hair = cv2.resize(cv2.imread('/home/user/dz/bk/f08_hairmask.png', 0), (S0, S0)) > 128
    hair |= (xx < 0.36) & (yy > 0.83)            # eye / mouth-inside island
    hair |= yy > 0.80
    feat = np.zeros_like(hair)
    for e in [(0.426, 0.280, 0.042, 0.020), (0.573, 0.281, 0.042, 0.020),   # eyes
              (0.440, 0.252, 0.050, 0.014), (0.560, 0.252, 0.050, 0.014),   # brows
              (0.4995, 0.410, 0.060, 0.026),                                 # lips
              (0.4873, 0.3542, 0.013, 0.009), (0.5147, 0.3542, 0.013, 0.009)]:  # nostrils
        feat |= ell(*e)
    face = ell(0.50, 0.33, 0.13, 0.15)
    # lids and eye corners: gentler, or the sockets go chalky
    near_eye = cv2.GaussianBlur((ell(0.426, 0.280, 0.07, 0.035) | ell(0.573, 0.281, 0.07, 0.035)).astype(np.float32), (0, 0), 8 / F)
    med = np.median(L[face & ~feat & ~hair])
    # dark under-hair scalp patches (and leftover photo hair) are not skin: no estimate, no change
    inner = ell(0.50, 0.35, 0.17, 0.17)          # whole face incl. jaw: deep photo shadows count as skin too
    skin = ~hair & (L > med - np.where(inner, 75, 48))
    skin = cv2.morphologyEx(skin.astype(np.uint8), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8)).astype(bool)
    w = (skin & ~feat).astype(np.float32)
    apply = cv2.GaussianBlur((skin | feat & ~hair).astype(np.float32), (0, 0), 2 / F)
    s_small, s_big = 9 / F, 70 / F
    Kmap = K * (1 - 0.5 * near_eye)
else:
    w = (L > 12).astype(np.float32)               # everything inside the UV islands
    w = cv2.erode(w, np.ones((5, 5), np.uint8))
    apply = cv2.GaussianBlur(w, (0, 0), 2 / F)
    face = None
    s_small, s_big = 14 / F, 60 / F
    Kmap = K

o = lab.copy()
for c, kc in ((0, Kmap), (1, Kmap * 0.5), (2, Kmap * 0.5)):
    Tb, _ = nconv(lab[..., c], w, s_big, np.median(lab[..., c][w > 0]))
    Sm, _ = nconv(lab[..., c], w, s_small, Tb)
    o[..., c] = lab[..., c] - kc * (Sm - Tb) * apply
    if c == 0:
        # shine spots: squash detail that sits well above the smoothed skin
        r = o[..., 0] - (Sm - Kmap * (Sm - Tb))
        cap = 6 if mode == 'head' else 10
        hi = np.clip(r - cap, 0, None)
        o[..., 0] -= 0.55 * hi * apply * (w > 0)
o = np.clip(o, 0, 255).astype(np.uint8)
cv2.imwrite(out, cv2.cvtColor(o, cv2.COLOR_LAB2BGR), [cv2.IMWRITE_JPEG_QUALITY, 95])
print(f'{src}: {mode} k={K} shading removed (mean |S-T| on skin) {np.abs((cv2.cvtColor(o, cv2.COLOR_BGR2LAB) if False else o)[..., 0].astype(np.float32) - L)[w > 0].mean():.2f}')

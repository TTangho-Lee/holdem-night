"""플레이어 얼굴 그림 마무리: 입술·볼·코·귀의 혈색, 피부 결, 눈 (bake.py 로 구운 뒤 한 번만 돌림. 두 번 돌리면 진해짐)
  python3 tools/players/retouch.py <원본 폴더(이름/head.webp…)> <출력 폴더(client/avatars)> [이름…]
크기와 파일 수는 그대로라 휴대폰이 받는 양·그리는 양은 늘지 않음"""
import sys, os, json, struct, cv2, numpy as np
from PIL import Image
NAMES = ['Male_Adult_02', 'Female_Adult_01', 'Male_Adult_04', 'Female_Adult_04', 'Male_Adult_06', 'Female_Adult_12', 'Male_Adult_09', 'Female_Adult_15', 'Male_Adult_12', 'Male_Adult_16']
#        입술 a,b,L    볼     귀·코   결   (어두운 피부는 붉은 기를 줄이고 따뜻한 갈색 쪽으로)
STYLE = {'F': ((4.6, .8, -2.4), 4.4, 3.0, 1.30), 'M': ((1.8, .4, -1.4), 2.6, 3.0, 1.38), 'D': ((2.4, 1.0, -1.0), 2.0, 1.8, 1.35)}
def load(p):   # 뼈 자리에 가장 가까운 머리 꼭짓점의 그림 좌표
    b = open(p, 'rb').read(); n = struct.unpack('<I', b[4:8])[0]; h = json.loads(b[8:8 + n]); B = 8 + n; at = lambda k, t: np.frombuffer(b, t, h['layout'][k][1], B + h['layout'][k][0])
    P = at('pos', '<i2').reshape(-1, 4)[:, :3] / 32767. * h['s'] + h['c']; U = at('uv', '<u2').reshape(-1, 2) / 65535.; I = at('ind', '<u2')
    g = [x for x in h['groups'] if x[2] == 1][0]; V = np.unique(I[g[0]:g[0] + g[1]]); V = V[(abs(U[V, 0] - .5) < .17) & ((abs(U[V, 1] - .36) < .14) | (abs(1 - U[V, 1] - .36) < .14))]; W = []   # 얼굴 앞쪽만 (입안·눈알 조각은 뺌)
    for x in h['nodes']:
        q = x['q']; R = np.array([[1 - 2 * (q[1]**2 + q[2]**2), 2 * (q[0] * q[1] - q[2] * q[3]), 2 * (q[0] * q[2] + q[1] * q[3])], [2 * (q[0] * q[1] + q[2] * q[3]), 1 - 2 * (q[0]**2 + q[2]**2), 2 * (q[1] * q[2] - q[0] * q[3])], [2 * (q[0] * q[2] - q[1] * q[3]), 2 * (q[1] * q[2] + q[0] * q[3]), 1 - 2 * (q[0]**2 + q[1]**2)]]) * np.array(x['s'])
        M = np.eye(4); M[:3, :3] = R; M[:3, 3] = x['p']; W.append(W[x['u']] @ M if W else M)
    J = {x['n']: W[i][:3, 3] for i, x in enumerate(h['nodes'])}
    return {k: np.array([U[V[np.argmin(((P[V] - J['Bip01_' + k])**2).sum(1))]][0], 1 - U[V[np.argmin(((P[V] - J['Bip01_' + k])**2).sum(1))]][1]]) for k in ('LMouthCorner', 'RMouthCorner', 'MUpperLip', 'MBottomLip', 'MNose', 'LCheek', 'RCheek')}, U
def go(n, src, dst):
    S = f'{src}/{n}/'; im = np.array(Image.open(S + 'head.webp').convert('RGB')); K = np.array(Image.open(S + 'head_k.webp').convert('RGB')); R = im.shape[0]; K = cv2.resize(K, (R, R)).astype(np.float32) / 255; hr, ey = K[..., 1], K[..., 2]
    L = cv2.cvtColor(im.astype(np.float32) / 255, cv2.COLOR_RGB2LAB); lm, U = load(S + 'hi.bin'); yy, xx = np.mgrid[0:R, 0:R].astype(np.float32) / R
    flip = abs(lm['MNose'][1] - .36) > abs(1 - lm['MNose'][1] - .36)
    if flip: lm = {k: np.array([v[0], 1 - v[1]]) for k, v in lm.items()}
    sk = np.clip(1 - hr * 1.4, 0, 1) * (ey < .3); sk[int(R * .8):] = 0
    G = lambda c, rx, ry=None: np.exp(-((xx - c[0]) / rx)**2 - ((yy - c[1]) / (ry or rx))**2)
    c0, c1 = lm['LMouthCorner'], lm['RMouthCorner']; mc = np.array([(c0[0] + c1[0]) / 2, (lm['MUpperLip'][1] + lm['MBottomLip'][1]) / 2]); hw = abs(c0[0] - c1[0]) / 2
    ring = (((xx - mc[0]) / (hw * 1.9))**2 + ((yy - mc[1]) / (hw * 1.5))**2 < 1) & (((xx - mc[0]) / (hw * 1.25))**2 + ((yy - mc[1]) / (hw * .8))**2 > 1)
    med = np.median(L[ring], 0); base = np.median(L[(abs(abs(xx - .5) - .07) < .025) & (abs(yy - .335) < .02)], 0); dark = base[0] < 45; st = STYLE['D' if dark else n[0]]
    el = np.clip((1.12 - np.sqrt(((xx - mc[0]) / (hw * 1.12))**2 + ((yy - mc[1]) / (hw * .52))**2)) / .22, 0, 1)
    red = cv2.GaussianBlur(L[..., 1] - med[1] - .25 * (L[..., 2] - med[2]), (0, 0), R / 700); lip = el * np.clip((red - 1.) / 4., 0, 1); lip = cv2.GaussianBlur(lip, (0, 0), R / 900)
    if lip.max() < .5 or (lip > .4).sum() < 200: lip = el * .6
    # 피부 결: 잔결은 또렷하게, 이목구비 그늘은 조금 깊게
    l = L[..., 0]; b1, b2 = cv2.GaussianBlur(l, (0, 0), R / 640), cv2.GaussianBlur(l, (0, 0), R / 80); fc = np.clip(1.25 - np.sqrt(((xx - .5) / .2)**2 + ((yy - .33) / .19)**2), 0, .25) * 4
    L[..., 0] = l + sk * ((st[3] - 1) * (l - b1) + .16 * fc * np.clip(b1 - b2, -14, 14))
    nz = cv2.resize(cv2.GaussianBlur(np.random.default_rng(3).normal(size=(256, 256)).astype(np.float32), (0, 0), 3), (R, R), interpolation=cv2.INTER_CUBIC); nz = np.clip(1 + nz / nz.std() * .22, .4, 1.6)
    e = lm['MNose']; d = .088; ck = [np.array([.5 - d, e[1] - .008]), np.array([.5 + d, e[1] - .008])]; bl = sum(G(c, .042, .034) for c in ck) * st[1]
    er = (G((.25, .36), .03, .05) + G((.75, .36), .03, .05)) * st[2] + G((e[0], e[1] + .002), .02, .018) * st[2] * .9 + G((.5, .462), .03, .018) * st[2] * .5
    w = sk * (1 - lip) * nz; L[..., 1] += w * (bl + er); L[..., 0] -= w * (bl + er) * .28; L[..., 2] += w * (bl * .12 + (1.2 if dark else 0))
    for i, q in zip((1, 2, 0), st[0]): L[..., i] += lip * q
    # 눈: 흰자는 맑게, 홍채는 색과 밝기를 살리고 둘레는 진하게
    M = ey > .5
    if M.any():
        cy = np.array([np.average(xx[M]), np.average(yy[M])]); r = np.sqrt(M.sum() / np.pi) / R; near = np.sqrt((xx - cy[0])**2 + (yy - cy[1])**2) / r; a = np.hypot(L[..., 1], L[..., 2]); D = near < .75
        ir = cv2.GaussianBlur((D & (l < 58)).astype(np.float32), (0, 0), R / 500) * ey; pu = cv2.GaussianBlur((D & (l < 14)).astype(np.float32), (0, 0), R / 700); wh = np.clip(1 - ir * 1.6, 0, 1) * ey
        L[..., 0] += wh * np.clip(84 - L[..., 0], 0, 9) + ir * (1 - pu) * 5; L[..., 1:] *= (1 - .3 * wh + .35 * ir)[..., None]; L[..., 0] = np.where(pu > .5, L[..., 0] * .8, L[..., 0])
    out = np.clip(cv2.cvtColor(L.astype(np.float32), cv2.COLOR_LAB2RGB) * 255, 0, 255).astype(np.uint8)
    for s, z in (('', 2048), ('_m', 1024), ('_s', 512)): Image.fromarray(out if z == R else cv2.resize(out, (z, z), interpolation=cv2.INTER_AREA)).save(f'{dst}/{n}/head{s}.webp', quality=90, method=6)
    print(n, '어두운 피부' if dark else '', '입 자리', mc.round(3), '폭', round(float(hw), 3), '입술 칸', int((lip > .4).sum()), '코', e.round(3), os.path.getsize(f'{dst}/{n}/head.webp') // 1024, 'KB')
    return out
if __name__ == '__main__':
    for n in sys.argv[3:] or NAMES: go(n, sys.argv[1], sys.argv[2])

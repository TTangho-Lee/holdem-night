# Recolour a donor model's hair-card texture to a dealer's photo hair colour (same Lab mean/spread match as head.py)
# usage: hairtex.py <dealer n> <donor e.g. F15> <out.webp>
import sys, numpy as np, cv2
n, donor, out = sys.argv[1:4]
ph = f'/home/user/dz/in/{n}'
# 목표 색: 딜러 머리 텍스처의 머리카락 부분(머리 덩어리와 가닥 색이 같게)
import os  # HEADTEX=<jpg>: 목표 머리색을 가져올 머리 텍스처 (사진 얼굴 실사풍은 out/<n>/head_photo.jpg)
hd = cv2.resize(cv2.imread(os.environ.get('HEADTEX') or f'/home/user/dz/out/{n}/head.jpg'), (1024, 1024), interpolation=cv2.INTER_AREA)
hm = cv2.imread('/home/user/dz/bk/f08_hairmask.png', 0) > 128
pl = cv2.cvtColor(hd, cv2.COLOR_BGR2LAB)[hm].astype(np.float32)
m_p, s_p = pl.mean(0), pl.std(0) + 1e-3
op = cv2.imread(f'/home/user/dz/src/hair/{donor}/opacity.png', cv2.IMREAD_UNCHANGED)
olab = cv2.cvtColor(op[..., :3], cv2.COLOR_BGR2LAB).astype(np.float32); om = op[..., 3] > 100
# hair only (lashes are near-black and small; they stay dark anyway)
m_o, s_o = olab[om].mean(0), olab[om].std(0) + 1e-3
ko = np.minimum(s_p / s_o, 1.6); ko[1:] = np.minimum(ko[1:], 1.2)
nl = np.clip((olab - m_o) * ko + m_p, 0, 255).astype(np.uint8)
rgba = cv2.resize(np.dstack([cv2.cvtColor(nl, cv2.COLOR_LAB2BGR), op[..., 3]]), (1024, 1024), interpolation=cv2.INTER_AREA)
cv2.imwrite(out, rgba, [cv2.IMWRITE_WEBP_QUALITY, 85]); print(n, donor, 'head hair Lab', m_p.round(1))

# 머리카락 텍스처 색 맞추기: hairtex.py <원본 diffuse png> <사진> <out png>
import cv2, numpy as np, sys
src, ph, out = sys.argv[1:4]
a = cv2.imread(src, cv2.IMREAD_UNCHANGED); m = a[..., 3] > 128
p = cv2.imread(ph); h, w = p.shape[:2]
# 사진 머리: 얼굴 양옆 아래쪽(머리카락만 있는 자리)의 어두운 픽셀
roi = np.concatenate([p[int(h * .45):int(h * .75), :int(w * .12)].reshape(-1, 3), p[int(h * .45):int(h * .75), int(w * .88):].reshape(-1, 3)])
lum = roi.mean(1); hair = roi[lum < np.percentile(lum, 40)]
tgt = np.array([float(x) for x in sys.argv[4].split(',')]) if len(sys.argv) > 4 else cv2.cvtColor(hair.reshape(1, -1, 3).astype(np.uint8), cv2.COLOR_BGR2LAB).reshape(-1, 3).astype(float).mean(0)
L = cv2.cvtColor(a[..., :3], cv2.COLOR_BGR2LAB).astype(float)
mu = L[m].mean(0); sd = L[m][:, 0].std()
L[..., 0] = tgt[0] + (L[..., 0] - mu[0]) * 0.9; L[..., 1] = tgt[1] + (L[..., 1] - mu[1]) * 0.5; L[..., 2] = tgt[2] + (L[..., 2] - mu[2]) * 0.5
rgb = cv2.cvtColor(np.clip(L, 0, 255).astype(np.uint8), cv2.COLOR_LAB2BGR)
o = np.dstack([rgb, a[..., 3]]); S = int(sys.argv[5]) if len(sys.argv) > 5 else 1024
cv2.imwrite(out, cv2.resize(o, (S, S), interpolation=cv2.INTER_AREA))
print('target LAB', tgt.round(1), 'src LAB', mu.round(1))

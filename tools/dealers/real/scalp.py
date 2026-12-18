# 실사풍 몸 두피 머리색 맞추기 (얼굴 묶음 real/ 후처리): 사진에서 칠한 두피 머리카락이 배경 회색이 섞여 밝은 회갈색인 딜러가 있어,
# 머리카락 카드 사이로 정수리가 회색·살색으로 비침 → 두피 머리 칸 색을 그 딜러 머리카락 카드 텍스처 색(가운데값)으로, 밝기 결은 그대로
# 사용: scalp.py <n> <real 폴더> <머리카락 텍스처 opacity.webp>   (BAKE=bake_tex.npz). skin.jpg 를 덮어씀
import sys, os, numpy as np, cv2
HERE = os.path.dirname(os.path.abspath(__file__)); REPO = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
n, rd, opp = sys.argv[1:4]
b = np.load(os.environ.get('BAKE', '/home/user/rt/bake_tex.npz')); X, Y, M, UV = b['X'], b['Y'], b['mat'], b['uv8']
S = cv2.cvtColor(cv2.imread(rd + '/skin.jpg'), cv2.COLOR_BGR2RGB).astype(np.float32)
hm = M == 1; lab = cv2.cvtColor((S / 255).astype(np.float32), cv2.COLOR_RGB2LAB)[Y[hm], X[hm]]
hr = cv2.imread(f'{REPO}/client/avatars/dealers/head_rough.jpg', cv2.IMREAD_GRAYSCALE).astype(np.float32) / 255
s8 = hr.shape[0]; xx = np.clip((UV[hm, 0] * s8).astype(int), 0, s8 - 1); yy = np.clip(((1 - UV[hm, 1]) * s8).astype(int), 0, s8 - 1)
ref = np.median(lab[hr[yy, xx] < 0.7], 0)
# 머리카락 칸 (mat.py 와 같은 규칙): 피부보다 어둡고 피부보다 붉지 않은 곳
hair = np.clip((ref[0] - lab[:, 0] - 10) / 8, 0, 1) * np.clip((ref[1] + 6 - lab[:, 1]) / 4, 0, 1)
# 정수리 쪽(원래 모델의 머리카락 자리)은 조금 덜 어두워도 머리로 봄: 회색이 섞여 밝아진 곳
crown = (hr[yy, xx] > 0.75).astype(np.float32)
hair = np.maximum(hair, crown * np.clip((ref[0] - lab[:, 0] - 2) / 8, 0, 1) * np.clip((ref[1] + 4 - lab[:, 1]) / 4, 0, 1))
op = cv2.imread(opp, cv2.IMREAD_UNCHANGED); rgb = cv2.cvtColor(op[..., :3], cv2.COLOR_BGR2RGB).astype(np.float32); al = op[..., 3] > 150
card = np.median(rgb[al], 0); cl = cv2.cvtColor((rgb[al][None] / 255).astype(np.float32), cv2.COLOR_RGB2LAB)[0]
cur = S[Y[hm], X[hm]]; Lc = lab[:, 0]; Lm = np.median(Lc[hair > 0.5]) if (hair > 0.5).any() else 50
new = card[None] * np.clip(Lc / max(Lm, 1), 0.7, 1.3)[:, None]
S[Y[hm], X[hm]] = cur * (1 - hair[:, None]) + new * hair[:, None]
cv2.imwrite(rd + '/skin.jpg', cv2.cvtColor(np.clip(S, 0, 255).astype(np.uint8), cv2.COLOR_RGB2BGR), [cv2.IMWRITE_JPEG_QUALITY, 90])
print(f'두피 머리색: 카드 {card.round()}  두피 머리 텍셀 {int((hair > 0.5).sum())}  (예전 밝기 {Lm:.0f})')

# 흰 털 띠(산타 옷 목선 등)가 사진 구분에서 피부로 잡힌 것을 옷으로: whitetrim.py <n>
# 조건: 피부(2)/얼굴(3) 칸 중 흰색(가장 어두운 채널 > 175, 채도 낮음)이고 옷(4) 칸에서 60px 안
import sys, cv2, numpy as np
n = sys.argv[1]; IN = f'/home/user/dz/in/{n}'
for v in ('front', 'side', 'back'):
    im = cv2.imread(f'{IN}/{v}.png').astype(int); c = cv2.imread(f'{IN}/{v}_cls.png', 0)
    near = cv2.dilate((c == 4).astype(np.uint8), np.ones((121, 121), np.uint8)) > 0
    white = (im.min(2) > 175) & (im.max(2) - im.min(2) < 35)
    m = np.isin(c, [2, 3]) & white & near
    m = cv2.morphologyEx(m.astype(np.uint8), cv2.MORPH_OPEN, np.ones((5, 5), np.uint8)) > 0
    c[m] = 4; cv2.imwrite(f'{IN}/{v}_cls.png', c); print(v, '흰 띠 →옷', int(m.sum()))

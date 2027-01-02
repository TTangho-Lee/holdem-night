# 피부 부위 지도 (모든 실사 딜러가 같은 MH UV): client/avatars/dealers/skinzone.png 512²
#  R: 매끈한 곳(T존 이마·콧등·턱끝·입술) → 게임에서 거칠기를 낮춰 은은한 광택, 0 인 볼·턱선은 조금 더 매트
#  G: 얇아서 빛이 비치는 곳(귀·콧방울·입술) → 그늘 쪽에 따뜻한 붉은빛(피부 속 산란 흉내)
# python3 skinzone.py   (d1 몸으로 칸을 고름)
import os, sys, numpy as np, cv2
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE); import tone
d = f'{tone.REPO}/client/avatars/dealers/d1/real'; j, A = tone.load(d); S = 512
def m(r): return tone.region_mask(j, A, r, S, S)[0].astype(np.float32) / 255
R = np.maximum.reduce([m({'y': [163, 171], 'x': [0, 4.2], 'z': [2, 20]}), m({'y': [153.5, 161.5], 'x': [0, 1.7], 'z': [5.0, 20]}),
                       m({'y': [146.0, 150.0], 'x': [0, 2.2], 'z': [2.5, 20]}) * 0.7, m({'y': [150.3, 154.8], 'x': [0, 2.7], 'z': [4.0, 20]})])
G = np.maximum.reduce([m({'y': [154, 163], 'x': [7.3, 12], 'z': [-4, 0.8]}), m({'y': [153.5, 157.5], 'x': [0.7, 2.4], 'z': [3.8, 20]}) * 0.8,
                       m({'y': [150.3, 154.8], 'x': [0, 2.7], 'z': [4.0, 20]}) * 0.6, m({'y': [154, 160], 'x': [0, 0.9], 'z': [6.0, 20]}) * 0.5])
R = cv2.GaussianBlur(R, (0, 0), 3); G = cv2.GaussianBlur(G, (0, 0), 2.5)
img = np.zeros((S, S, 3), np.uint8); img[..., 2] = np.clip(R * 255, 0, 255); img[..., 1] = np.clip(G * 255, 0, 255)
cv2.imwrite(f'{tone.REPO}/client/avatars/dealers/skinzone.png', img); print('ok', R.max(), G.max())

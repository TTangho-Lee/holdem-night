# 머리카락 색 손질 (얼굴 묶음): 기증 머리 텍스처(opacity.webp, 알파 = 가닥 모양)의 색만 밝게·따뜻하게. 알파는 그대로
# 원본 사진보다 어둡고 무거워 보이는 머리(Gemini 의견: 2·7번 크게, 9번 중간, 나머지 조금)
# 사용: hairtone.py <n> <원본 opacity.webp> <out 폴더>   (opacity.webp, opacity_s.webp 를 out 에 씀; 원본 옆 _s 도 같이)
import sys, os, numpy as np, cv2
from PIL import Image
n, src, out = sys.argv[1:4]
# (밝기 +L, 따뜻함 +b, 붉은기 +a)  Lab
T = {'1': (3, 1, 0.5), '2': (0, 0, 0), '3': (4, 1, 0.5), '4': (3, 1, 0.5), '5': (7, 3, 1.5), '6': (4, 2, 1),
     '7': (13, 3, 0.5), '8': (6, 3, 1.5), '9': (11, 4, 2), '10': (5, 2, 1)}[n]
for suf in ('', '_s'):
    p = src.replace('opacity.webp', f'opacity{suf}.webp')
    if not os.path.exists(p): continue
    im = np.array(Image.open(p).convert('RGBA')); rgb = im[:, :, :3].astype(np.float32) / 255
    lab = cv2.cvtColor(rgb, cv2.COLOR_RGB2LAB)
    # 어두운 가닥일수록 더 올림(밝은 하이라이트는 덜): 머리 전체가 한 덩어리로 밝아지지 않게
    k = np.clip(1.15 - lab[:, :, 0] / 70, 0.4, 1.0)
    lab[:, :, 0] += T[0] * k; lab[:, :, 1] += T[2] * k; lab[:, :, 2] += T[1] * k
    rgb = np.clip(cv2.cvtColor(lab, cv2.COLOR_LAB2RGB), 0, 1)
    im[:, :, :3] = (rgb * 255 + 0.5).astype(np.uint8)
    os.makedirs(out, exist_ok=True)
    Image.fromarray(im, 'RGBA').save(f'{out}/opacity{suf}.webp', lossless=True)
print('머리색', n, T)

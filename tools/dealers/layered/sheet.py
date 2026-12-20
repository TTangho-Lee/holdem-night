# 비교 시트: 원본 사진(앞·옆·뒤·얼굴) | 게임 화면(정면 가까이, 3/4, 옆, 뒤, 넓게) : python3 sheet.py <shots dir> <n> <out>
import sys, numpy as np
from PIL import Image
d, n, out = sys.argv[1], int(sys.argv[2]), sys.argv[3]
H = 360
def fit(im): return im.resize((int(im.width * H / im.height), H))
row1 = [fit(Image.open(f'/home/user/dz/in/{n}/{k}.png').convert('RGB')) for k in ('face', 'front', 'side', 'back')]
row2 = [fit(Image.open(f'{d}/d{n}_v{i}.jpg')) for i in (0, 1, 2, 3, 4)]
W = max(sum(i.width for i in row1), sum(i.width for i in row2))
c = Image.new('RGB', (W, 2 * H), 'white')
x = 0
for i in row1: c.paste(i, (x, 0)); x += i.width
x = 0
for i in row2: c.paste(i, (x, H)); x += i.width
c.save(out, quality=85)

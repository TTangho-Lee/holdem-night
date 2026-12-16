# 딜러 얼굴 거칠기맵: Rocketbox F08 반사(specular) 맵에서 만듦 (MIT). 반사가 센 곳(입술·코끝·이마)은 매끈, 머리카락 자리는 거칠게
# 사용: roughmap.py <f008_head_specular.tga> <hair mask png> <out.jpg> [uv_head_pos.f32]
import sys, numpy as np
from PIL import Image, ImageFilter
spec, mask, out = sys.argv[1:4]
s = np.asarray(Image.open(spec).convert('L').resize((1024, 1024), Image.LANCZOS).filter(ImageFilter.GaussianBlur(1.2)), np.float32) / 255
hm = np.asarray(Image.open(mask).convert('L').resize((1024, 1024)).filter(ImageFilter.GaussianBlur(3)), np.float32) / 255
r = np.clip(0.55 - (s - 0.067) * 1.5, 0.32, 0.68)   # 피부 중앙값(spec≈17) → 0.55, 입술(≈47) → 0.36
r = r * (1 - hm) + 0.85 * hm
if len(sys.argv) > 4:  # 목(턱 아래)은 몸 재질(거칠기 0.8)에 가깝게: 목 밑 둘레선에서 머리·몸 빛 받는 게 달라 보이지 않게
    HP = np.fromfile(sys.argv[4], np.float32).reshape(1024, 1024, 4)[::-1]
    t = np.clip((152 - HP[..., 1]) / 8, 0, 1) * (HP[..., 3] > 0)
    t = np.asarray(Image.fromarray((t * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(4)), np.float32) / 255
    r = r * (1 - t) + 0.78 * t
v = (r * 255).round().astype(np.uint8)
Image.fromarray(np.stack([v, v, v], -1)).save(out, quality=88)
print('rough', np.percentile(r, [5, 50, 95]).round(3))

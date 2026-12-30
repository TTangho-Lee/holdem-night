# 딜러 윗옷(재질 지도에서 한 칸)의 색만 바꿈. 얼굴·피부·치마는 건드리지 않고, 반짝이의 밝고 어두운 무늬는 그대로 둠
#   python3 tools/dealers/real/topcolor.py client/avatars/dealers/d2/real "#cf4f86" [바탕 폴더]
# 바탕 폴더: 색을 바꾸기 전 skin.jpg·skin_s.jpg·mat.png 가 있는 곳 (여러 번 돌려도 색이 겹쳐 진해지지 않게). 없으면 지금 파일
import sys, os, numpy as np
from PIL import Image
from scipy import ndimage as nd
from skimage import color
OUT, HEX = sys.argv[1], sys.argv[2].lstrip('#'); SRC = sys.argv[3] if len(sys.argv) > 3 else OUT
MAT = (62, 103, 127)  # mat.png 에서 반짝이 윗옷 칸의 색
goal = color.rgb2lab(np.array([[[int(HEX[i:i + 2], 16) / 255 for i in (0, 2, 4)]]]))[0, 0]
mat = np.asarray(Image.open(f'{SRC}/mat.png').convert('RGB')).astype(int)
cell = nd.binary_opening(np.abs(mat - MAT).max(-1) < 14, iterations=2)
for f in ('skin.jpg', 'skin_s.jpg'):
    im = Image.open(f'{SRC}/{f}'); q = im.quantization; rgb = np.asarray(im.convert('RGB')).astype(np.float32) / 255; H, W = rgb.shape[:2]
    m = np.asarray(Image.fromarray((cell * 255).astype(np.uint8)).resize((W, H), Image.BILINEAR)).astype(np.float32) / 255
    m = nd.gaussian_filter(np.clip((m - .5) * 3 + .5, 0, 1), W / 3072 * 1.2)
    ys, xs = np.where(m > 0); s = np.s_[max(0, ys.min() - 16):ys.max() + 16, max(0, xs.min() - 16):xs.max() + 16]
    lab = color.rgb2lab(rgb[s]); a = m[s][..., None]; mean = (lab * a).sum((0, 1)) / a.sum(); d = lab - mean
    new = np.empty_like(lab); L = goal[0] + d[..., 0]; new[..., 0] = L
    fade = np.clip((96 - L) / 34, .18, 1)            # 가장 밝은 반짝이는 희게 남김
    dark = np.clip(L / goal[0], .45, 1)              # 어두운 틈은 덜 진하게
    new[..., 1] = goal[1] * fade * dark + d[..., 1] * .6; new[..., 2] = goal[2] * fade * dark + d[..., 2] * .6
    out = rgb.copy(); out[s] = rgb[s] * (1 - a) + np.clip(color.lab2rgb(new), 0, 1) * a
    kw = dict(qtables=q, subsampling=im.layer and {(1, 1): 0, (2, 1): 1, (2, 2): 2}[im.layer[0][1:3]])
    Image.fromarray((np.clip(out, 0, 1) * 255 + .5).astype(np.uint8)).save(f'{OUT}/{f}', 'JPEG', optimize=True, **kw)
    print(f, '전', (color.lab2rgb(mean[None, None])[0, 0] * 255).astype(int), '칸', int((m > .5).sum()))

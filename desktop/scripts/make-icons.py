# 앱 아이콘 만들기 (한 번 만들어 커밋해 둠. 다시 만들 때만 실행: python3 desktop/scripts/make-icons.py)
# 결과: desktop/build/icon.png (1024, 설치 파일용) · client/icons/*.png (폰 홈 화면용)
import os
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.join(os.path.dirname(__file__), '..', '..')
S = 1024

def felt(size):
    im = Image.new('RGB', (size, size), (10, 6, 5))
    d = ImageDraw.Draw(im)
    # 나무 레일 → 펠트 (가운데가 밝은 둥근 그라데이션)
    pad = int(size * 0.06)
    d.ellipse([pad, pad, size - pad, size - pad], fill=(120, 62, 28))
    pad2 = int(size * 0.13)
    for i in range(60):
        t = i / 59
        r = int(size / 2 - pad2 - t * (size / 2 - pad2) * 0.95)
        c = (int(30 + 40 * t), int(92 + 60 * t), int(48 + 30 * t))
        d.ellipse([size / 2 - r, size / 2 - r, size / 2 + r, size / 2 + r], fill=c)
    # 금색 베팅 라인
    pad3 = int(size * 0.2)
    d.ellipse([pad3, pad3, size - pad3, size - pad3], outline=(226, 196, 120), width=max(2, size // 128))
    return im

def spade(im):
    size = im.size[0]
    font = None
    for f in ['/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf']:
        if os.path.exists(f): font = ImageFont.truetype(f, int(size * 0.5)); break
    layer = Image.new('RGBA', im.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    box = d.textbbox((0, 0), '♠', font=font)
    w, h = box[2] - box[0], box[3] - box[1]
    x, y = (size - w) / 2 - box[0], (size - h) / 2 - box[1] - size * 0.01
    shadow = Image.new('RGBA', im.size, (0, 0, 0, 0))
    ImageDraw.Draw(shadow).text((x + size * 0.012, y + size * 0.02), '♠', font=font, fill=(0, 0, 0, 150))
    shadow = shadow.filter(ImageFilter.GaussianBlur(size * 0.012))
    d.text((x, y), '♠', font=font, fill=(250, 246, 236, 255))
    out = im.convert('RGBA')
    out.alpha_composite(shadow); out.alpha_composite(layer)
    # 빨간 칩 하나
    cd = ImageDraw.Draw(out)
    cx, cy, cr = size * 0.7, size * 0.7, size * 0.09
    cd.ellipse([cx - cr, cy - cr, cx + cr, cy + cr], fill=(196, 32, 38), outline=(250, 246, 236), width=max(2, size // 70))
    cd.ellipse([cx - cr * 0.55, cy - cr * 0.55, cx + cr * 0.55, cy + cr * 0.55], outline=(250, 246, 236), width=max(1, size // 140))
    return out

def rounded(im, radius):
    mask = Image.new('L', im.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, im.size[0] - 1, im.size[1] - 1], radius=radius, fill=255)
    out = Image.new('RGBA', im.size, (0, 0, 0, 0))
    out.paste(im, (0, 0), mask)
    return out

full = spade(felt(S))  # 네모 꽉 찬 그림 (폰 홈 화면: 기기가 알아서 모서리를 깎음)
os.makedirs(os.path.join(ROOT, 'desktop', 'build'), exist_ok=True)
os.makedirs(os.path.join(ROOT, 'client', 'icons'), exist_ok=True)
# PC 앱 아이콘: 둥근 네모, 가장자리 여백 (맥 아이콘 규격 비슷하게)
pc = Image.new('RGBA', (S, S), (0, 0, 0, 0))
inner = rounded(full.resize((int(S * 0.82), int(S * 0.82)), Image.LANCZOS), int(S * 0.82 * 0.22))
pc.alpha_composite(inner, (int(S * 0.09), int(S * 0.09)))
pc.save(os.path.join(ROOT, 'desktop', 'build', 'icon.png'))
for n, name in [(192, 'icon-192.png'), (512, 'icon-512.png'), (180, 'apple-touch-icon.png')]:
    full.convert('RGB').resize((n, n), Image.LANCZOS).save(os.path.join(ROOT, 'client', 'icons', name), optimize=True)
print('ok')

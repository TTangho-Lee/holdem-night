"""방에 걸리는 그림(상표·포스터·족보표·칠판·다트판)을 그림:  python3 tools/room/art.py <글꼴 폴더> <나갈 폴더>
  상표·포스터·간판의 이름과 그림은 모두 지어낸 것. 글꼴은 npm @fontsource/* (OFL·Apache): rye limelight bebas-neue playfair-display cinzel oswald special-elite pinyon-script cabin-sketch abril-fatface"""
import sys, math, random
from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageChops
import numpy as np
FD, OUT = sys.argv[1].rstrip('/'), sys.argv[2].rstrip('/')
random.seed(7); np.random.seed(7)
def F(n, s): return ImageFont.truetype(f'{FD}/{n}.ttf', int(s))
RYE, LIME, BEBAS, PLAY, CINZ, OSW, TYPE, PINY, SKET, ABR = 'rye-400', 'limelight-400', 'bebas-neue-400', 'playfair-display-900', 'cinzel-700', 'oswald-700', 'special-elite-400', 'pinyon-script-400', 'cabin-sketch-700', 'abril-fatface-400'
def text(d, xy, s, font, size, fill, maxw=None, sp=0):
    f = F(font, size)
    while maxw and d.textlength(s, font=f) + sp * (len(s) - 1) > maxw and size > 6: size *= .95; f = F(font, size)
    if not sp: d.text(xy, s, font=f, fill=fill, anchor='mm'); return size
    w = d.textlength(s, font=f) + sp * (len(s) - 1); x = xy[0] - w / 2
    for c in s: d.text((x, xy[1]), c, font=f, fill=fill, anchor='lm'); x += d.textlength(c, font=f) + sp
    return size
def bez(p, n=24):
    out = []
    for i in range(n + 1):
        t = i / n; q = [list(a) for a in p]
        while len(q) > 1: q = [[a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t] for a, b in zip(q, q[1:])]
        out.append(q[0])
    return out
def suit(s):  # 게임 카드와 같은 무늬 (100×100, 가운데 원점)
    ell = lambda cx, cy, r: [[cx + r * math.cos(a / 24 * math.pi), cy + r * math.sin(a / 24 * math.pi)] for a in range(48)]
    if s == 'h': return [bez([(0, 38), (-60, -5), (-52, -52), (-24, -50)]) + bez([(-24, -50), (-8, -49), (0, -36), (0, -26)]) + bez([(0, -26), (0, -36), (8, -49), (24, -50)]) + bez([(24, -50), (52, -52), (60, -5), (0, 38)])]
    if s == 'd': return [bez([(0, -50), (18, -18), (38, 0)]) + bez([(38, 0), (18, 18), (0, 50)]) + bez([(0, 50), (-18, 18), (-38, 0)]) + bez([(-38, 0), (-18, -18), (0, -50)])]
    stem = bez([(-5, 10), (-8, 36), (-20, 48)]) + bez([(20, 48), (8, 36), (5, 10)])
    if s == 's': return [bez([(0, -50), (10, -32), (52, -12), (44, 12)]) + bez([(44, 12), (38, 30), (14, 30), (5, 16)]) + bez([(-5, 16), (-14, 30), (-38, 30), (-44, 12)]) + bez([(-44, 12), (-52, -12), (-10, -32), (0, -50)]), stem]
    return [ell(0, -24, 22), ell(-24, 10, 22), ell(24, 10, 22), ell(0, 0, 9), stem]
def pip(d, s, x, y, size, fill):
    for P in suit(s): d.polygon([(x + a * size / 100, y + b * size / 100) for a, b in P], fill=fill)
def paper(w, h, col, amt=7, edge=.25, blot=10):
    a = np.ones((h, w, 3), np.float32) * np.array(col, np.float32); a += np.random.randn(h, w, 1) * amt * .5
    lo = lambda k: np.asarray(Image.fromarray((np.random.rand(k, k) * 255).astype(np.uint8)).resize((w, h), Image.BICUBIC), np.float32)[..., None] / 255 - .5
    a += lo(5) * blot * 2 + lo(17) * blot
    y, x = np.mgrid[0:h, 0:w]; e = np.minimum(np.minimum(x, w - 1 - x) / w, np.minimum(y, h - 1 - y) / h); a *= (1 - edge * np.exp(-e * 18))[..., None]
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
def save(im, n, down=2):
    im = im.convert('RGB'); im.resize((im.width // down, im.height // down), Image.LANCZOS).save(f'{OUT}/{n}.png')
def rule(d, x0, x1, y, col, w=3):
    d.line((x0, y, x1, y), fill=col, width=w); m = (x0 + x1) / 2; d.polygon([(m - 10, y), (m, y - 7), (m + 10, y), (m, y + 7)], fill=col)

# ---------- 술 상표 (지어낸 이름). 병 앞에 감기는 그림 16개 ----------
def label(k):
    W, H = 512, 640; ink = '#1d1712'
    names = [('HALDERMOOR', 'SINGLE MALT', RYE, '#e9dcc0', '#7a1f1a'), ('VESTIGA', 'DRY GIN', LIME, '#dfe8e2', '#1d4b46'), ('KORVANOFF', 'PURE GRAIN VODKA', BEBAS, '#eef0f2', '#20407a'), ('Mirellane', 'GRANDE RESERVE', PINY, '#f1ead8', '#5b1530'),
             ('TALLOWBY', 'STRAIGHT RYE', PLAY, '#d9b878', '#2a1a10'), ('ORSOVA', 'AMARO', CINZ, '#1c1a19', '#d9a441'), ('QUILLFEATHER', 'BOURBON', RYE, '#c98d3a', '#20130b'), ('Château Brenelle', 'GRAND VIN', PINY, '#f4f0e4', '#3a2a20'),
             ('DOVRIN', 'AQUAVIT', LIME, '#cfdde6', '#19324a'), ('SABLEWOOD', 'BLACK RUM', ABR, '#141210', '#e4d3a6'), ('MARROW & PINE', 'SMALL BATCH', TYPE, '#e6dcc6', '#2f3b2a'), ('Villa Torrenza', 'ROSSO', PINY, '#7a1524', '#f0ddb0'),
             ('PELLWICK', 'OLD TOM GIN', PLAY, '#f0e6cf', '#24563a'), ('ESTRAVEL', 'COGNAC X.O', CINZ, '#0f1420', '#cfa75a'), ('GRIMSBANE', 'PEATED', RYE, '#23211d', '#cfc4a8'), ('LUNARE', 'BIANCO', LIME, '#f3efe6', '#9a7b2c')]
    n, sub, f, bg, fg = names[k]; dark = sum(int(bg[i:i + 2], 16) for i in (1, 3, 5)) < 300; b = tuple(int(bg[i:i + 2], 16) for i in (1, 3, 5))
    im = paper(W, H, b, 5, .12, 5); d = ImageDraw.Draw(im); g = fg
    st = k % 4
    d.rectangle((16, 16, W - 17, H - 17), outline=g, width=6)
    if st in (0, 2): d.rectangle((30, 30, W - 31, H - 31), outline=g, width=2)
    if st == 0: pip(d, 'shdc'[k // 4], W / 2, 150, 150, g); text(d, (W / 2, 300), n, f, 84, g, W - 80); rule(d, 90, W - 90, 370, g); text(d, (W / 2, 425), sub, OSW, 40, g, W - 110, 5); text(d, (W / 2, 520), f'AGED {8 + k} YEARS', TYPE, 32, g, W - 120); text(d, (W / 2, 575), '70cl  43% vol', OSW, 24, g)
    if st == 1:
        d.ellipse((96, 60, W - 96, 380), outline=g, width=5); d.ellipse((110, 74, W - 110, 366), outline=g, width=2)
        for a in range(24): t = a / 24 * math.tau; d.line((W / 2 + 84 * math.cos(t), 220 + 84 * math.sin(t), W / 2 + 138 * math.cos(t), 220 + 138 * math.sin(t)), fill=g, width=4)
        pip(d, 'dcsh'[k // 4], W / 2, 220, 110, g); text(d, (W / 2, 450), n, f, 92, g, W - 70); text(d, (W / 2, 535), sub, OSW, 40, g, W - 100, 6)
    if st == 2:
        d.rectangle((30, 90, W - 31, 300), fill=g); text(d, (W / 2, 195), n, f, 120, bg, W - 90); text(d, (W / 2, 365), sub, OSW, 40, g, W - 90, 3); rule(d, 80, W - 80, 420, g)
        for i in range(5): d.line((90, 460 + i * 22, W - 90, 460 + i * 22), fill=g, width=2)
    if st == 3:
        d.polygon([(W / 2 - 120, 250), (W / 2 - 80, 120), (W / 2 - 40, 190), (W / 2, 90), (W / 2 + 40, 190), (W / 2 + 80, 120), (W / 2 + 120, 250)], outline=g, width=6); d.line((W / 2 - 120, 268, W / 2 + 120, 268), fill=g, width=6)
        text(d, (W / 2, 355), n, f, 100, g, W - 60); text(d, (W / 2, 450), sub, CINZ, 40, g, W - 110, 4); rule(d, 110, W - 110, 505, g, 2); text(d, (W / 2, 555), str(1861 + k * 7), PLAY, 46, g)
    return im
L = Image.new('RGB', (2048, 2560))
for k in range(16): L.paste(label(k), ((k % 4) * 512, (k // 4) * 640))
save(L, 'labels', 2)

# ---------- 포스터 ----------
def poster_cup():
    W, H = 1200, 1680; im = paper(W, H, (38, 52, 44), 6, .3, 8); d = ImageDraw.Draw(im); g, r, c = '#d8b066', '#b5372c', '#efe3c4'
    d.rectangle((46, 46, W - 47, H - 47), outline=g, width=10); d.rectangle((70, 70, W - 71, H - 71), outline=g, width=3)
    cx, cy = W / 2, 720
    for a in range(48):
        t0, t1 = (a - .25) / 48 * math.tau, (a + .25) / 48 * math.tau
        d.polygon([(cx + 300 * math.cos(t0), cy + 300 * math.sin(t0)), (cx + 505 * math.cos(t0), cy + 505 * math.sin(t0)), (cx + 505 * math.cos(t1), cy + 505 * math.sin(t1)), (cx + 300 * math.cos(t1), cy + 300 * math.sin(t1))], fill='#5e6b4c')
    d.ellipse((cx - 330, cy - 330, cx + 330, cy + 330), fill=r); d.ellipse((cx - 330, cy - 330, cx + 330, cy + 330), outline=g, width=12)
    for i, (a, s, col, rk) in enumerate([(-22, 'h', '#a3221c', 'A'), (0, 's', '#1b1b1b', 'A'), (22, 'd', '#a3221c', 'A')]):
        k = Image.new('RGBA', (330, 460), (0, 0, 0, 0)); q = ImageDraw.Draw(k); q.rounded_rectangle((2, 2, 327, 457), 26, fill='#f4ecd8', outline='#2a2118', width=5); q.text((48, 62), rk, font=F(PLAY, 84), fill=col, anchor='mm'); pip(q, s, 48, 140, 52, col); pip(q, s, 165, 235, 210, col)
        k = k.rotate(-a, expand=True, resample=Image.BICUBIC); im.paste(k, (int(cx + a * 9 - k.width / 2), int(cy + abs(a) * 1.4 - k.height / 2)), k)
    d = ImageDraw.Draw(im); text(d, (cx, 190), 'HOLD’EM NIGHT', LIME, 150, c, W - 220); text(d, (cx, 310), 'PRESENTS', OSW, 48, g, None, 24)
    text(d, (cx, 1290), 'WINTER CUP', LIME, 210, c, W - 200); rule(d, 200, W - 200, 1400, g, 6); text(d, (cx, 1470), 'NO LIMIT · NINE SEATS · ONE TABLE', OSW, 54, g, W - 240, 6); text(d, (cx, 1560), 'EVERY FRIDAY AFTER DARK', TYPE, 50, c, W - 260); save(im, 'poster_cup')
def poster_river():
    W, H = 1100, 1600; im = paper(W, H, (214, 190, 146), 8, .35, 14); d = ImageDraw.Draw(im); k, r = '#2b1d14', '#8f2a20'
    d.rectangle((40, 40, W - 41, H - 41), outline=k, width=12); text(d, (W / 2, 180), 'THE LAST', RYE, 130, k, W - 200); text(d, (W / 2, 350), 'RIVER', RYE, 260, r, W - 160)
    d.ellipse((190, 520, W - 190, 1240), fill='#c49a5b'); 
    for i in range(9): y = 1010 + i * 24; d.line([(210 + j * 20, y + 7 * math.sin(j * .55 + i)) for j in range(35)], fill='#6b4a2a', width=5)
    d.polygon([(330, 985), (760, 985), (710, 1060), (380, 1060)], fill=k); d.rectangle((400, 880, 690, 985), fill='#efe0bd'); d.rectangle((400, 880, 690, 985), outline=k, width=6); d.rectangle((440, 800, 650, 880), fill='#efe0bd'); d.rectangle((440, 800, 650, 880), outline=k, width=6)
    for x in (480, 590): d.rectangle((x, 640, x + 26, 800), fill=k); d.ellipse((x - 30, 560, x + 60, 640), fill='#8d7350'); d.ellipse((x - 70, 540, x + 10, 600), fill='#8d7350')
    for x in range(425, 680, 44): d.rectangle((x, 910, x + 22, 950), fill=k)
    text(d, (W / 2, 1330), 'CARD ROOM & SALOON', RYE, 84, k, W - 170); rule(d, 180, W - 180, 1410, r, 6); text(d, (W / 2, 1485), 'CHECK YOUR HAT AND YOUR TEMPER AT THE DOOR', TYPE, 40, k, W - 180); save(im, 'poster_river')
def chart():  # 족보표 (진짜 순서대로)
    W, H = 1100, 1560; im = paper(W, H, (226, 214, 186), 6, .3, 10); d = ImageDraw.Draw(im); k = '#251b14'; d.rectangle((36, 36, W - 37, H - 37), outline=k, width=8); text(d, (W / 2, 130), 'POKER HANDS', LIME, 120, '#7d211a', W - 160); rule(d, 120, W - 120, 210, k, 5)
    H_ = [('ROYAL FLUSH', 'As Ks Qs Js Ts'), ('STRAIGHT FLUSH', '9h 8h 7h 6h 5h'), ('FOUR OF A KIND', 'Qs Qh Qd Qc 4s'), ('FULL HOUSE', 'Js Jh Jd 8c 8h'), ('FLUSH', 'Kd Jd 9d 6d 3d'), ('STRAIGHT', 'Tc 9d 8s 7h 6c'), ('THREE OF A KIND', '7s 7h 7d Kc 2d'), ('TWO PAIR', 'Ah Ac 9s 9d 5c'), ('ONE PAIR', 'Ts Th Qc 6d 3s')]
    for i, (n, cs) in enumerate(H_):
        y = 300 + i * 136; d.text((90, y), str(i + 1), font=F(LIME, 64), fill='#7d211a', anchor='mm'); d.text((150, y), n, font=F(OSW, 46), fill=k, anchor='lm')
        for j, c in enumerate(cs.split()):
            x = 610 + j * 88; col = '#a3221c' if c[1] in 'hd' else '#1b1b1b'; d.rounded_rectangle((x - 38, y - 56, x + 38, y + 56), 9, fill='#fbf6e8', outline=k, width=3); d.text((x, y - 22), '10' if c[0] == 'T' else c[0], font=F(PLAY, 46), fill=col, anchor='mm'); pip(d, c[1], x, y + 26, 40, col)
    save(im, 'chart')
def ace(s, bg, fg, n, ttl):
    W, H = 760, 1040; im = paper(W, H, bg, 6, .3, 9); d = ImageDraw.Draw(im); d.rectangle((44, 44, W - 45, H - 45), outline=fg, width=5); pip(d, s, W / 2, H / 2 - 60, 520, fg)
    for q in range(5): pass
    pip(d, s, W / 2, H / 2 - 66, 330, tuple(int(x * .93) for x in bg)); pip(d, s, W / 2, H / 2 - 70, 220, fg); text(d, (W / 2, H - 170), ttl, PLAY, 74, fg, W - 160); text(d, (W / 2, H - 100), n, TYPE, 30, fg); save(im, 'print_' + s)
def chalk():
    W, H = 1500, 1360; im = paper(W, H, (30, 33, 31), 5, .1, 9)
    dust = Image.fromarray((np.random.rand(20, 26) * 60).astype(np.uint8)).resize((W, H), Image.BICUBIC).filter(ImageFilter.GaussianBlur(30)); im = Image.composite(Image.new('RGB', (W, H), (96, 100, 96)), im, dust)
    t = Image.new('L', (W, H), 0); d = ImageDraw.Draw(t); text(d, (W / 2, 150), 'TONIGHT', SKET, 200, 235, W - 200); d.line((160, 265, W - 160, 265), fill=190, width=6)
    for i, (a, b) in enumerate([('River Mule', '9'), ('Smoked Old Fashioned', '12'), ('Black Rum Sour', '11'), ('House Red', '8'), ('Dark Lager', '6')]): y = 370 + i * 128; d.text((120, y), a, font=F(SKET, 92), fill=215, anchor='lm'); d.text((W - 130, y), b, font=F(SKET, 100), fill=235, anchor='rm'); d.line((140 + d.textlength(a, font=F(SKET, 92)), y + 26, W - 280, y + 26), fill=70, width=4)
    text(d, (W / 2, 1060), 'BLINDS UP AT NINE', SKET, 120, 225, W - 220); [pip(d, s, W / 2 + x, 1220, 120, 205) for s, x in zip('shcd', (-300, -100, 100, 300))]
    n = (np.random.rand(H, W) * 110 + 145).astype(np.uint8); t = ImageChops.multiply(t, Image.fromarray(n)); t2 = t.filter(ImageFilter.GaussianBlur(1.2)); im.paste(Image.new('RGB', (W, H), (232, 226, 210)), (0, 0), t2); save(im, 'chalk')
def dart():
    S = 1400; im = Image.new('RGB', (S, S), (12, 11, 10)); d = ImageDraw.Draw(im); c = S / 2; k = S / 2 / 225.5; N = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5]
    d.ellipse((2, 2, S - 3, S - 3), fill=(15, 14, 13)); R = lambda r: (c - r * k, c - r * k, c + r * k, c + r * k)
    for r, (a, b) in ((170, ('r', 'g')), (162, ('k', 'w')), (107, ('r', 'g')), (99, ('k', 'w'))):
        for i in range(20): d.pieslice(R(r), i * 18 - 99, i * 18 - 81, fill={'r': (142, 28, 24), 'g': (22, 84, 48), 'k': (20, 18, 17), 'w': (206, 186, 142)}[a if i % 2 == 0 else b])
    d.ellipse(R(15.9), fill=(22, 84, 48)); d.ellipse(R(6.4), fill=(142, 28, 24)); w = (150, 150, 148)
    for r in (170, 162, 107, 99, 15.9, 6.4): d.ellipse(R(r), outline=w, width=3)
    for i in range(20): a = math.radians(i * 18 - 99); d.line((c + 15.9 * k * math.cos(a), c + 15.9 * k * math.sin(a), c + 170 * k * math.cos(a), c + 170 * k * math.sin(a)), fill=w, width=3)
    for i, n in enumerate(N): a = math.radians(i * 18 - 90); d.text((c + 196 * k * math.cos(a), c + 196 * k * math.sin(a)), str(n), font=F(OSW, 96), fill=(214, 208, 196), anchor='mm')
    save(im, 'dart')
def score():  # 다트 점수판
    W, H = 700, 1300; im = paper(W, H, (27, 29, 28), 5, .1, 8); t = Image.new('L', (W, H), 0); d = ImageDraw.Draw(t); f = F(SKET, 110); d.line((W / 2, 170, W / 2, H - 60), fill=170, width=6); d.line((60, 180, W - 60, 180), fill=170, width=6)
    for x, n, L_ in ((190, 'A', (501, 441, 356, 256, 199)), (510, 'B', (501, 420, 380, 290, 230))):
        d.text((x, 100), n, font=F(SKET, 130), fill=230, anchor='mm')
        for i, v in enumerate(L_):
            d.text((x, 280 + i * 190), str(v), font=f, fill=215, anchor='mm')
            if i < 4: d.line((x - 100, 296 + i * 190, x + 100, 262 + i * 190), fill=190, width=6)
    t = ImageChops.multiply(t, Image.fromarray((np.random.rand(H, W) * 110 + 145).astype(np.uint8))); im.paste(Image.new('RGB', (W, H), (232, 226, 210)), (0, 0), t); save(im, 'score')
def plate(n, s, w, h, bg, fg, f=CINZ):
    im = paper(w * 2, h * 2, bg, 4, .15, 4); d = ImageDraw.Draw(im); d.rectangle((12, 12, w * 2 - 13, h * 2 - 13), outline=fg, width=5); text(d, (w, h), s, f, h * .95, fg, w * 2 - 150, 6); save(im, n)
def poster_72():
    W, H = 1100, 1560; im = paper(W, H, (126, 30, 28), 7, .35, 10); d = ImageDraw.Draw(im); c, k, g = '#f1e4c4', '#1b1512', '#dfb35c'
    d.rectangle((44, 44, W - 45, H - 45), outline=c, width=10); text(d, (W / 2, 190), 'SEVEN', ABR, 230, c, W - 200)
    for a, s, rk, col, x in ((-9, 's', '7', '#1b1b1b', -150), (9, 'h', '2', '#a3221c', 150)):
        q_ = Image.new('RGBA', (430, 600), (0, 0, 0, 0)); q = ImageDraw.Draw(q_); q.rounded_rectangle((2, 2, 427, 597), 32, fill='#f6eed9', outline=k, width=6); q.text((70, 92), rk, font=F(PLAY, 130), fill=col, anchor='mm'); pip(q, s, 70, 205, 76, col); pip(q, s, 230, 330, 270, col); q_ = q_.rotate(-a, expand=True, resample=Image.BICUBIC); im.paste(q_, (int(W / 2 + x - q_.width / 2), int(690 - q_.height / 2)), q_)
    d = ImageDraw.Draw(im); text(d, (W / 2, 1185), 'DEUCE', ABR, 230, c, W - 200); rule(d, 170, W - 170, 1320, g, 6); text(d, (W / 2, 1410), 'WORST HAND · BEST STORY', OSW, 64, g, W - 200, 5); save(im, 'poster_72')
def clock():
    S = 1000; im = paper(S, S, (228, 216, 188), 5, .1, 9); d = ImageDraw.Draw(im); k = '#231a14'; c = S / 2
    d.ellipse((30, 30, S - 31, S - 31), outline=k, width=8); d.ellipse((70, 70, S - 71, S - 71), outline=k, width=3)
    for i in range(60): a = i / 60 * math.tau; r = 400 if i % 5 else 384; d.line((c + r * math.cos(a), c + r * math.sin(a), c + 428 * math.cos(a), c + 428 * math.sin(a)), fill=k, width=4 if i % 5 else 14)
    for i in range(12): a = math.radians(i * 30 - 90); d.text((c + 318 * math.cos(a), c + 318 * math.sin(a)), str(i or 12), font=F(PLAY, 118), fill=k, anchor='mm')
    text(d, (c, 330), 'HOLD’EM NIGHT', CINZ, 44, k)
    for a, L, w in ((math.radians(10.2 * 30 - 90), 230, 26), (math.radians(12 * 6 - 90), 340, 16)): d.line((c - 50 * math.cos(a), c - 50 * math.sin(a), c + L * math.cos(a), c + L * math.sin(a)), fill=k, width=w)
    d.ellipse((c - 26, c - 26, c + 26, c + 26), fill=k); save(im, 'clock')
def street():
    W, H = 1800, 1100; a = np.zeros((H, W, 3), np.float32) + np.array((8, 10, 14), np.float32); a[:, :, 2] += np.linspace(9, 0, H)[:, None]; im = Image.new('RGB', (W, H)); d = ImageDraw.Draw(im); rn = random.Random(4)
    for x, y, r, c in ((210, 300, 105, (255, 150, 60)), (420, 700, 80, (225, 60, 40)), (640, 420, 70, (255, 190, 120)), (1130, 360, 115, (80, 125, 220)), (1400, 250, 85, (255, 175, 95)), (1290, 760, 90, (60, 170, 120)), (1610, 560, 75, (255, 120, 60)), (90, 760, 65, (90, 130, 215)), (820, 800, 75, (255, 200, 140)), (980, 640, 60, (210, 70, 60))): d.ellipse((x - r, y - r, x + r, y + r), fill=tuple(int(q * .55) for q in c)); d.ellipse((x - r * .9, y - r * .9, x + r * .9, y + r * .9), fill=tuple(int(q * .42) for q in c))
    im = im.filter(ImageFilter.GaussianBlur(42)); a += np.asarray(im, np.float32); im = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)); d = ImageDraw.Draw(im, 'RGBA')
    for _ in range(420): x, y, l = rn.randrange(W), rn.randrange(H), rn.randrange(10, 60); d.line((x, y, x + 2, y + l), fill=(200, 215, 235, rn.randrange(12, 46)), width=2)   # 빗줄기
    save(im, 'street')
def poster_bluff():
    W, H = 1100, 1560; im = paper(W, H, (28, 44, 66), 6, .35, 9); d = ImageDraw.Draw(im); c, g, r = '#ecdfc0', '#d3a24d', '#b5372c'; d.rectangle((44, 44, W - 45, H - 45), outline=g, width=8)
    text(d, (W / 2, 170), 'NEVER SHOW', LIME, 120, c, W - 220); cx, cy = W / 2, 690
    for i in range(16): t = i / 16 * math.tau; d.polygon([(cx + 170 * math.cos(t - .09), cy + 170 * math.sin(t - .09)), (cx + 440 * math.cos(t), cy + 440 * math.sin(t)), (cx + 170 * math.cos(t + .09), cy + 170 * math.sin(t + .09))], fill=g)
    for k, (dx, a) in enumerate(((-120, -14), (120, 14))):   # 엎어 놓은 카드 두 장
        q_ = Image.new('RGBA', (380, 530), (0, 0, 0, 0)); q = ImageDraw.Draw(q_); q.rounded_rectangle((2, 2, 377, 527), 30, fill='#f4ecd8', outline='#1b1512', width=5); q.rounded_rectangle((28, 28, 351, 501), 16, fill=r)
        for y in range(60, 490, 48):
            for x in range(56, 350, 48): q.polygon([(x, y - 17), (x + 13, y), (x, y + 17), (x - 13, y)], fill='#f0d9b0')
        q_ = q_.rotate(-a, expand=True, resample=Image.BICUBIC); im.paste(q_, (int(cx + dx - q_.width / 2), int(cy - q_.height / 2)), q_)
    d = ImageDraw.Draw(im); text(d, (W / 2, 1230), 'A BLUFF', LIME, 200, c, W - 180); rule(d, 170, W - 170, 1350, g, 6); text(d, (W / 2, 1435), 'HOUSE RULE No. 7', OSW, 60, g, W - 240, 8); save(im, 'poster_bluff')
def print_chip():
    W, H = 760, 1040; im = paper(W, H, (222, 210, 182), 6, .3, 9); d = ImageDraw.Draw(im); k, r = (32, 28, 26), (30, 62, 46); d.rectangle((44, 44, W - 45, H - 45), outline=k, width=5); cx, cy, R_ = W / 2, 440, 255; C = lambda q, **kw: d.ellipse((cx - q, cy - q, cx + q, cy + q), **kw)
    C(R_, fill=r)
    for i in range(8): d.pieslice((cx - R_, cy - R_, cx + R_, cy + R_), i * 45 - 9, i * 45 + 9, fill=(222, 210, 182))
    C(R_, outline=k, width=6); C(190, fill=(222, 210, 182), outline=k, width=5); C(172, outline=k, width=3); pip(d, 's', cx, cy, 200, k); text(d, (W / 2, H - 170), 'The Chip', PLAY, 74, k, W - 160); text(d, (W / 2, H - 100), 'No. 5', TYPE, 30, k); save(im, 'print_chip')
poster_bluff(); print_chip(); street(); poster_72(); clock(); poster_cup(); poster_river(); chart(); chalk(); dart(); score()
ace('s', (222, 210, 182), (32, 28, 26), 'No. 1', 'The Spade'); ace('h', (222, 210, 182), (128, 34, 28), 'No. 2', 'The Heart'); ace('c', (222, 210, 182), (30, 62, 46), 'No. 3', 'The Club'); ace('d', (222, 210, 182), (134, 84, 26), 'No. 4', 'The Diamond')
plate('staff', 'STAFF ONLY', 400, 120, (176, 138, 70), '#2a1c0c'); plate('sign', 'HOLD’EM NIGHT', 1400, 240, (24, 34, 28), '#d3a955', LIME)

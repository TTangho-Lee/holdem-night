"""홀덤펍 방 (Blender): 네 벽 + 천장 + 빛. 그림 한 장마다 make.py 가 불러 씀"""
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
import proxy as px
from proxy import proxy_box, proxy_quad, proxy_lathe
from bar import *
DK = dict(dark='#170d07', mid='#41200f', lite='#69391c', rough=.4, gloss=.3); WT = .92   # WT: 징두리 높이
def begin(w): wall(w); C.tag = w; px.S['wall'] = w; random.seed({'front': 3, 'left': 11, 'back': 5, 'right': 8}[w])
def dado(u0, u1): panels(u0, u1, 0, WT); proxy_box(u0, u1, 0, .25, 0, .03, 2.); proxy_box(u0, u1, WT - .055, WT, 0, .058, 2.)
def cornice(u0=-R, u1=R):
    m = wood('u', **DK); box(u0, u1, HC - .16, HC, 0, .05, m, .01, 3); box(u0, u1, HC - .06, HC, 0, .11, m, .012, 3)
def door(u, w, h, glass_=None, plate=None, col=None, knob=1):
    """문틀 + 판문"""
    W = dict(dark='#170b05', mid='#43210f', lite='#6b3818', rough=.62, gloss=0.); mu, mv = wood('u', **W), wood('v', **W); f = .11
    box(u - w / 2 - f, u - w / 2, 0, h + .02, -.02, .045, mv, .01, 3); box(u + w / 2, u + w / 2 + f, 0, h + .02, -.02, .045, mv, .01, 3); box(u - w / 2 - f - .02, u + w / 2 + f + .02, h, h + .13, -.02, .055, mu, .012, 3); box(u - w / 2 - f - .04, u + w / 2 + f + .04, h + .13, h + .16, -.02, .08, mu, .01, 3)
    proxy_box(u - w / 2 - f, u - w / 2, 0, h, 0, .045, 1.2); proxy_box(u + w / 2, u + w / 2 + f, 0, h, 0, .045, 1.2); proxy_box(u - w / 2 - f - .03, u + w / 2 + f + .03, h, h + .15, 0, .06, 2)
def leaf(u, w, h, pane=False, knob=1, W=None):
    mu = mv = paint('#1c3327', .42, .25, .0004) if W == 'g' else None
    if not mu: W = dict(dark='#160c07', mid='#3d2010', lite='#64371b', rough=.38, gloss=.35); mu, mv = wood('u', **W), wood('v', **W)
    a, b, s = u - w / 2, u + w / 2, .11; d0, d1 = .002, .036
    for x0, x1 in ((a, a + s), (b - s, b)): box(x0, x1, .01, h, d0, d1, mv, .004)
    m = [(0.01, .22), (1.0, 1.13), (h - .13, h)]
    for v0, v1 in m: box(a + s, b - s, v0, v1, d0, d1, mu, .004)
    def pan(v0, v1): box(a + s, b - s, v0, v1, d0, d0 + .012, mv, 0); box(a + s + .035, b - s - .035, v0 + .035, v1 - .035, d0, d0 + .03, mv, .014, 3)
    pan(.22, 1.0)
    if not pane: pan(1.13, h - .13)
    else:
        g = Mat('frost'); g(Base_Color=(.85, .9, .88), Transmission_Weight=1., Roughness=.32, IOR=1.2); quad(a + s, b - s, 1.13, h - .13, d0 + .015, g.m)
        for i in range(1, 3): v = 1.13 + (h - .26 - 1.0 - .0) * i / 3; box(a + s, b - s, v - .012, v + .012, d0, d0 + .03, mu, .003)
        c = (a + b) / 2; box(c - .012, c + .012, 1.13, h - .13, d0, d0 + .03, mv, .003)
    br = metal('#a27a3c', .25); k = b - s / 2 if knob > 0 else a + s / 2; box(k - .025, k + .025, .93, 1.13, d1, d1 + .008, br, .004); lathe([(0, 0), (.012, 0), (.01, .025), (.027, .04), (.03, .055), (.02, .068), (0, .07)], 0, 0, 0, br).matrix_world = C.M @ Matrix.Translation(P(k, 1.06, d1 + .005)) @ Matrix.Rotation(math.pi / 2, 4, 'X')
def curtain(u0, u1, v0, v1, d, folds, mat, amp=.035, gather=0., seed=0):
    rn = random.Random(seed); n, m = folds * 14, 40; V = []; ph = [rn.uniform(-.5, .5) for _ in range(folds + 2)]; am = [rn.uniform(.7, 1.3) for _ in range(folds + 2)]
    for j in range(m + 1):
        t = j / m
        for i in range(n + 1):
            x = i / n; f = x * folds; k = int(f); a = am[k] * (1 - (f - k)) + am[min(k + 1, folds)] * (f - k); w = math.sin(math.tau * f + ph[k] * .6) ; sh = 1 - gather * math.exp(-((t - .42) / .16) ** 2)
            uu = u0 + (u1 - u0) * (x * sh); V.append(P(uu + .012 * math.sin(5 * t + k), v0 + (v1 - v0) * t, d + amp * a * (w * .8 + .2 * math.sin(2 * math.tau * f + 1)) * (.75 + .35 * (1 - t))))
    o = put(mesh('curtain', V, [(j * (n + 1) + i, j * (n + 1) + i + 1, (j + 1) * (n + 1) + i + 1, (j + 1) * (n + 1) + i) for j in range(m) for i in range(n)]), mat, True); return o
def shelf(u0, u1, v, d1, th=.034, led=3.):
    box(u0, u1, v - th, v, .02, d1, wood('u', dark='#190d07', mid='#41220f', lite='#6d3e1f', rough=.35, gloss=.4), .004, 3); proxy_box(u0, u1, v - th, v, .02, d1, .5)
    if led: # 선반 밑 뒤쪽에 숨긴 조명 줄: 병을 뒤에서 은은하게
        light('AREA', (u0 + u1) / 2, v - th - .012, .055, led * (u1 - u0), (1, .62, .30), (u1 - u0) * .97, ((u0 + u1) / 2, v - 1, .11), sy=.012)

# ---------- 앞벽: 딜러 뒤 (바, 네온, 커튼, 문, 칠판) ----------
def front():
    begin('front'); bar0, bar1 = -2.02, 2.02
    bricks(-R, R, WT - .02, HC, holes=[(bar0 + .1, bar1 - .1, .8, 2.14), (-5.14, -3.96, .8, 2.14), (3.93, 4.91, .8, 2.14)], seed=1); quad(-R, R, 0, WT, -.03, mortar()); proxy_quad(-R, R, 0, HC, 0, 1, 1); cornice()
    dado(-3.86, bar0); dado(bar1, 3.85)
    # 카운터
    t = wood('u', dark='#120904', mid='#341a0c', lite='#5a3218', rough=.22, gloss=.8); box(bar0 - .04, bar1 + .04, .88, .93, 0, .47, t, .012, 3); proxy_box(bar0 - .04, bar1 + .04, .88, .93, 0, .47, .5)
    mu, mv = wood('u', **DK), wood('v', **DK); box(bar0, bar1, 0, .88, 0, .40, mu, .003); box(bar0, bar1, 0, .10, .40, .42, mu, .006); proxy_box(bar0, bar1, 0, .88, 0, .42, .6)
    n = 6; s = (bar1 - bar0) / n
    for i in range(n):
        a, b = bar0 + i * s + .02, bar0 + (i + 1) * s - .02; box(a, b, .14, .85, .40, .418, mv, .004); box(a + .07, b - .07, .21, .78, .41, .432, mv, .014, 3)
        lathe([(0, 0), (.008, 0), (.007, .014), (.015, .022), (.013, .03), (0, .032)], 0, 0, 0, metal('#a27a3c', .25)).matrix_world = C.M @ Matrix.Translation(P(b - .035 if i % 2 == 0 else a + .035, .6, .418)) @ Matrix.Rotation(math.pi / 2, 4, 'X')
    # 뒤판: 오래된 거울 세 칸 + 기둥 + 윗대
    BB = .93; x = [bar0 + .04, -.68, .68, bar1 - .04]; top = 2.16
    box(bar0, bar1, BB, top, -.01, .02, mu, 0)
    for i in range(3): quad(x[i] + .05, x[i + 1] - .05, BB + .02, top - .03, .024, mirror())
    for q in x: box(q - .05, q + .05, BB, top, .0, .07, mv, .008, 3); box(q - .032, q + .032, BB + .08, top - .08, .07, .08, mv, .008, 3)
    box(bar0 - .02, bar1 + .02, top, top + .10, 0, .10, mu, .01, 3); box(bar0 - .06, bar1 + .06, top + .10, top + .15, 0, .16, mu, .014, 3); proxy_box(bar0 - .04, bar1 + .04, top, top + .15, 0, .13, .6)
    proxy_box(bar0, bar1, BB, top, 0, .024, .7)
    for q in x: proxy_box(q - .05, q + .05, BB, top, .024, .075, .8)
    light('AREA', 0, top - .012, .06, 1., (1, .55, .22), 3.7, (0, 1, .12), sy=.012)
    rows = [BB, 1.34, 1.74]
    for v in rows[1:]:
        for i in range(3): shelf(x[i] + .05, x[i + 1] - .05, v, .25)
    # 병과 잔: 칸마다 비슷한 것끼리 모으고 사이를 비움
    W, BO, WI, BU, VO, GI, CO, RU, AM, LI, CB = 'whisky bourbon wine burgundy vodka gin cognac rum amaro liqueur cobalt'.split()
    L = {W: (0, 4, 14), BO: (6, 4, 0), WI: (7, 11, 3), BU: (3, 7), VO: (2, 8, 15), GI: (1, 12), CO: (13, 3), RU: (9, 14), AM: (5, 13), LI: (15, 1), CB: (8, 2)}
    lay = {(0, 0): [BO, BO, W, None, 'tum', 'tum', None, CO, None, 'shaker', RU], (0, 1): [None, W, W, 'box', None, 'tum', None, BO, RU], (0, 2): ['wineg', 'wineg', 'wineg', None, WI, WI, WI, None, AM, AM],
           (1, 0): [GI, VO, None, 'mart', 'mart', None, VO, CB, None, LI], (1, 1): [RU, BO, None, 'tum', 'tum', None, W, 'box', None, CO], (1, 2): [AM, LI, None, 'coupe', 'coupe', 'coupe', None, BU, WI],
           (2, 0): [WI, BU, WI, None, 'box', W, None, RU, 'tum', 'tum'], (2, 1): [CO, None, VO, GI, GI, None, AM, 'tum'], (2, 2): [BO, W, None, RU, RU, None, 'coupe', 'coupe', None, CB]}
    wd = {'tum': .088, 'wineg': .09, 'coupe': .112, 'mart': .122, 'shaker': .11, 'box': .108, CO: .134, None: .06}
    C.tag = 'front_b'
    for (r, c), it in lay.items():
        a, b = x[c] + .1, x[c + 1] - .1; w = [wd.get(k, .092) for k in it]; gap = (b - a - sum(w)) / max(1, len(it) - 1); u = a
        for k, q in zip(it, w):
            cu = u + q / 2; d = .165 + random.uniform(-.035, .025); v = rows[r] + .0005; u += q + gap; j = random.uniform(-.006, .006); cu += j
            if k is None: continue
            if k == 'tum': tumbler(cu, v, d, liq=(.8, .32, .05) if random.random() < .15 else None)
            elif k == 'wineg': stem(cu, v, d)
            elif k == 'coupe': stem(cu, v, d, kind='coupe')
            elif k == 'mart': stem(cu, v, d, kind='martini')
            elif k == 'shaker': shaker(cu, v, d)
            elif k == 'box': cardbox(cu, v, d, random.randrange(4))
            else: bottle(k, cu, v, d, random.choice(L[k]), random.uniform(-.3, .3) if B[k]['sq'] < .5 else random.uniform(-.12, .12), lv=B[k]['lv'] * random.choice((1, 1, .82, .6)))
    C.tag = 'front'
    # 네온 (왼쪽 벽돌 위)
    neon_text("HOLD'EM", -2.95, 1.86, .33, (1, .07, .09), 1.); neon_text('NIGHT', -2.80, 1.50, .19, (1, .62, .30), .8, gap=.34)
    neon([[(-3.62 + a * .27, 1.595 + b * .27, .06) for a, b in suit_outline('s')]], (1, .62, .30), .8)
    # 커튼 문 (딜러가 들어오는 왼쪽)
    u = -4.55; door(u, 1.12, 2.12); quad(u - .56, u + .56, 0, 2.12, .004, paint('#070504', .9)); cu = cloth('#5c1420'); curtain(u - .57, u + .02, .03, 2.03, .075, 8, cu, seed=1); curtain(u - .01, u + .57, .03, 2.03, .07, 8, cu, seed=2)
    tube([(u - .64, 2.055, .085), (u + .64, 2.055, .085)], .014, metal('#a27a3c', .25)); [lathe([(0, 0), (.022, .008), (.026, .022), (.016, .04), (0, .044)], u + q * .64, 2.035, .085, metal('#a27a3c', .25)) for q in (-1, 1)]
    proxy_box(u - .60, u + .60, .02, 2.07, 0, .085, .7); dado(-R, u - .56 - .11)
    # 오른쪽: 칠판 + 직원 문
    frame(2.98, 1.60, .92, .83, 'chalk', .05, .035, glass_=False); proxy_box(2.98 - .51, 2.98 + .51, 1.60 - .465, 1.60 + .465, 0, .035, 2); piclight(2.98, 2.12, .42, 2.8)
    u = 4.42; door(u, .92, 2.12); leaf(u, .92, 2.12, knob=-1); quad(u - .13, u + .13, 1.60, 1.678, .040, image('staff', .3)); dado(u + .46 + .11, R)

# ---------- 왼벽: 다트와 액자 ----------
def left():
    begin('left'); bricks(-R, R, WT - .02, HC, seed=2); quad(-R, R, 0, WT, -.03, mortar()); proxy_quad(-R, R, 0, HC, 0); cornice(); dado(-R, R)
    u, v = 0., 1.62; mv = wood('v', **DK); mu = wood('u', **DK)
    # 다트판 상자 (양쪽 문짝은 점수판)
    box(u - .30, u + .30, v - .30, v + .30, 0, .05, mu, .008, 3)
    for s in (-1, 1): c = u + s * .47; box(c - .165, c + .165, v - .30, v + .30, 0, .035, mv, .008, 3); quad(c - .135, c + .135, v - .265, v + .265, .0365, image('score', .8)); proxy_box(c - .165, c + .165, v - .30, v + .30, 0, .035, 2)
    proxy_box(u - .30, u + .30, v - .30, v + .30, 0, .05, 2); n = 64; V = [P(u, v, .078)] + [P(u + .2255 * math.cos(i / n * math.tau), v + .2255 * math.sin(i / n * math.tau), .078) for i in range(n)]; UV = [(.5, .5)] + [(.5 + .5 * math.cos(i / n * math.tau), .5 + .5 * math.sin(i / n * math.tau)) for i in range(n)]
    put(mesh('dart', V, [(0, 1 + i, 1 + (i + 1) % n) for i in range(n)], UV), image('dart', .8)); lathe([(.231, 0), (.231, .03), (.2255, .03), (.2255, 0)], 0, 0, 0, paint('#17140f', .6), 64).matrix_world = C.M @ Matrix.Translation(P(u, v, .05)) @ Matrix.Rotation(math.pi / 2, 4, 'X')
    for a, b, c in ((.02, .055, '#a8201c'), (-.045, .09, '#a8201c'), (.07, -.01, '#1d4f8f')):
        q = lathe([(0, 0), (.0012, .0), (.003, .03), (.003, .07), (.0018, .075), (.0018, .11), (0, .11)], 0, 0, 0, metal('#c4c2bd', .2), 12); q.matrix_world = C.M @ Matrix.Translation(P(u + a, v + b, .075)) @ Matrix.Rotation(math.pi / 2 + .12, 4, 'X')
        for w in range(2): f = quad(-.014, .014, .10, .135, 0, paint(c, .5)); f.matrix_world = C.M @ Matrix.Translation(P(u + a, v + b, .075)) @ Matrix.Rotation(math.pi / 2 + .12, 4, 'X') @ Matrix.Rotation(w * math.pi / 2, 4, 'Z') @ Matrix.Translation((0, 0, 0))
    piclight(u, 2.05, .5, 6.)
    for a, b, w, h, im in ((-2.02, 1.58, .50, .69, 'print_s'), (-1.34, 1.58, .50, .69, 'print_h'), (1.36, 1.58, .50, .69, 'print_c'), (2.04, 1.58, .50, .69, 'print_d')): frame(a, b, w, h, im, .035, .028, mount=0); proxy_box(a - w / 2 - .035, a + w / 2 + .035, b - h / 2 - .035, b + h / 2 + .035, 0, .028, 2)
    for q in (-2.95, 2.95): sconce(q, 1.70, 9); proxy_lathe_wall(q, 1.70)
    # 벽 선반 테이블 (잔 놓는 곳) 두 개
    for a in (-4.35, 4.35):
        frame(a, 1.62, .62, .87, 'poster_river' if a < 0 else 'poster_bluff', .04, .03); proxy_box(a - .35, a + .35, 1.62 - .475, 1.62 + .475, 0, .03, 2)
def proxy_lathe_wall(u, v):  # 벽등: 갓만 입체로
    S = px.S; k = len(S['T']); proxy_lathe([(.03, 0), (.066, .06), (.074, .13), (0, .13)], u, v + .055, .13, n=10); S['T'][k:] = [(w, 'wall') for w, _ in S['T'][k:]]

# ---------- 오른벽: 대회 포스터, 족보표, 우승컵 선반 ----------
def right():
    begin('right'); bricks(-R, R, WT - .02, HC, holes=[(1.03, 2.29, 1.13, 2.25)], seed=3); quad(-R, R, 0, WT, -.03, mortar()); proxy_quad(-R, R, 0, HC, 0); cornice(); dado(-R, R)
    frame(0, 1.70, .86, 1.204, 'poster_cup', .055, .04); proxy_box(-.485, .485, 1.70 - .657, 1.70 + .657, 0, .04, 2); piclight(0, 2.43, .5, 5.)
    frame(-1.55, 1.62, .62, .88, 'chart', .04, .03); proxy_box(-1.9, -1.2, 1.62 - .48, 1.62 + .48, 0, .03, 2)
    # 우승컵 진열장: 초록 천을 댄 나무 상자, 선반 두 칸
    a, b, c0, c1, D = 1.02, 2.30, 1.12, 2.26, .22; W = dict(dark='#190d07', mid='#4a2712', lite='#7a4825', rough=.35, gloss=.35); mu, mv = wood('u', **W), wood('v', **W)
    quad(a, b, c0, c1, .017, cloth('#10231a', .35)); quad(a, b, c0, c1, .0165, paint('#0b0705', .9))
    for x0, x1 in ((a, a + .035), (b - .035, b)): box(x0, x1, c0, c1, 0, D, mv, .006, 3); proxy_box(x0, x1, c0, c1, 0, D, .6)
    for v0, v1 in ((c0, c0 + .035), (1.675, 1.70), (c1 - .035, c1)): box(a, b, v0, v1, 0, D - (.012 if 1.2 < v0 < 2 else 0), mu, .006, 3); proxy_box(a, b, v0, v1, 0, D - (.012 if 1.2 < v0 < 2 else 0), .5)
    box(a - .03, b + .03, c1, c1 + .035, 0, D + .03, mu, .01, 3); proxy_box(a - .03, b + .03, c1, c1 + .035, 0, D + .03, .6); proxy_quad(a, b, c0, c1, .017, 2, 2)
    for v, w in ((c1 - .045, 3.2), (1.665, 2.8)): light('AREA', (a + b) / 2, v, .15, w, (1, .70, .40), 1.1, ((a + b) / 2, v - 1, .07), sy=.015)
    g, s_, b_ = metal('#c79a3f', .2), metal('#b9b7b2', .2), metal('#9a5f34', .28); base = wood('v', dark='#0a0605', mid='#1a0f0a', lite='#2b1a10', rough=.2, gloss=1.)
    cup = lambda k: [(0, 0), (.036 * k, 0), (.034 * k, .008 * k), (.012 * k, .02 * k), (.009 * k, .05 * k), (.018 * k, .065 * k), (.05 * k, .1 * k), (.062 * k, .15 * k), (.066 * k, .19 * k), (.063 * k, .19 * k), (.055 * k, .14 * k), (0, .09 * k)]
    def trophy(u, v, k, m):
        lathe([(0, 0), (.05 * k, 0), (.05 * k, .045 * k), (.045 * k, .05 * k), (0, .05 * k)], u, v, .13, base, 40, 1.); lathe(cup(k), u, v + .05 * k, .13, m, 40)
        for s in (-1, 1): tube([(u + s * (.058 + .035 * math.sin(t)) * k, v + (.05 + .09 + .10 * (t / math.pi)) * k, .13) for t in [i / 12 * math.pi for i in range(13)]], .0035 * k, m)
        proxy_lathe([(.055 * k, 0), (.05 * k, .05 * k), (.036 * k, .055 * k), (.012 * k, .08 * k), (.05 * k, .15 * k), (.066 * k, .24 * k), (0, .24 * k)], u, v, .13, n=12)
    C.tag = 'right_b'; trophy(1.66, 1.7005, 1.95, g); trophy(1.25, 1.7005, 1.45, s_); trophy(2.07, 1.7005, 1.4, b_)
    trophy(1.22, 1.1555, 1.5, g)
    # 카드 상자와 칩 기둥 (장식)
    for i, (c, n) in enumerate((('#7a1a1c', 9), ('#1f4a86', 14), ('#c9bfa6', 11), ('#2d6a43', 6))):
        for j in range(n): lathe([(0, 0), (.0305, 0), (.0315, .001), (.0315, .0044), (.0305, .0054), (0, .0054)], 1.47 + i * .078, 1.1555 + j * .0056, .13 + random.uniform(-.0015, .0015), paint(c, .4), 32)
        proxy_lathe([(.0315, 0), (.0315, n * .0056), (0, n * .0056)], 1.47 + i * .078, 1.1555, .13, n=10)
    for i, c in enumerate(('#8a1c20', '#1d3f78')): box(1.80, 1.89, 1.1555 + i * .028, 1.1815 + i * .028, .07, .20, paint(c, .4, .4), .003)
    proxy_box(1.80, 1.89, 1.1555, 1.21, .07, .20, 1); trophy(2.08, 1.1555, 1.25, s_)
    C.tag = 'right'
    for q in (-2.75, 3.05): sconce(q, 1.70, 9); proxy_lathe_wall(q, 1.70)
    clock(-4.15, 1.80, .27)
    frame(4.35, 1.60, .62, .855, 'print_d', .04, .03); proxy_box(4.0, 4.7, 1.60 - .4675, 1.60 + .4675, 0, .03, 2)
def clock(u, v, r):  # 벽시계
    F_ = lambda o, d: setattr(o, 'matrix_world', C.M @ Matrix.Translation(P(u, v, d)) @ Matrix.Rotation(math.pi / 2, 4, 'X')); w = wood('u', dark='#190d07', mid='#41220f', lite='#6d3e1f', rough=.3, gloss=.6); br = metal('#a27a3c', .22)
    F_(lathe([(r * .9, 0), (r * 1.16, 0), (r * 1.2, .02), (r * 1.17, .05), (r * 1.05, .062), (r * .98, .05), (r * .98, .03)], 0, 0, 0, w, 64), 0); F_(lathe([(r * .98, .035), (r * 1.0, .052), (r * .95, .052), (r * .94, .036)], 0, 0, 0, br, 64), 0)
    n = 48; V = [P(u, v, .036)] + [P(u + r * math.cos(i / n * math.tau), v + r * math.sin(i / n * math.tau), .036) for i in range(n)]; UV = [(.5, .5)] + [(.5 + .5 * math.cos(i / n * math.tau), .5 + .5 * math.sin(i / n * math.tau)) for i in range(n)]
    put(mesh('clock', V, [(0, 1 + i, 1 + (i + 1) % n) for i in range(n)], UV), image('clock', .4, .3)); proxy_box(u - r * .85, u + r * .85, v - r * .85, v + r * .85, 0, .04, 2)

# ---------- 뒷벽: 들어오는 큰 문, 파란 네온 ----------
def back():
    begin('back'); bricks(-R, R, WT - .02, HC, holes=[(-.93, .93, .8, 2.18)], seed=4); quad(-R, R, 0, WT, -.03, mortar()); proxy_quad(-R, R, 0, HC, 0); cornice(); dado(-R, -1.02); dado(1.02, R)
    door(0, 1.8, 2.16); leaf(-.45, .9, 2.16, True, 1, 'g'); leaf(.45, .9, 2.16, True, -1, 'g'); quad(-.9, .9, 0, 2.2, .004, paint('#05070b', .9)); street()
    quad(-.80, .80, 2.40, 2.40 + 1.6 * 240 / 1400, .05, image('sign', .85)); box(-.84, .84, 2.365, 2.71, 0, .045, wood('u', dark='#0d0806', mid='#24140c', lite='#3d2415', rough=.35, gloss=.5), .01, 3); proxy_box(-.84, .84, 2.365, 2.71, 0, .05, 2); piclight(0, 2.80, .9, 5.)
    for i, s in enumerate('shcd'): c = (.16, .45, 1) if s in 'sc' else (1, .10, .16); neon([[(-3.72 + i * .46 + a * .34, 1.62 + b * .34, .06) for a, b in suit_outline(s)]], c, .9)
    for q in (-1.72, 1.72): sconce(q, 1.70, 9); proxy_lathe_wall(q, 1.70)
    frame(2.75, 1.64, .80, 1.12, 'poster_72', .05, .035); proxy_box(2.75 - .45, 2.75 + .45, 1.64 - .61, 1.64 + .61, 0, .035, 2)
    frame(3.85, 1.60, .60, .82, 'print_chip', .04, .03); proxy_box(3.85 - .34, 3.85 + .34, 1.60 - .45, 1.60 + .45, 0, .03, 2)
def street(): quad(-.9, .9, 1.0, 2.1, .006, image('street', .9, 0., 1., .32))   # 문 유리 너머 밤거리: 흐릿한 불빛

def ceiling():
    world(); C.tag = 'ceil'; m = wood('u', dark='#0f0805', mid='#24130a', lite='#432715', rough=.8, gloss=0.); n = 46; w = 2 * R / n
    for i in range(n): y = -R + i * w; a = bpy.data.objects.new('pl', mesh('pl', [(-R, y + .003, HC), (R, y + .003, HC), (R, y + w - .003, HC), (-R, y + w - .003, HC)], [(0, 3, 2, 1)]).data); put(a, m)
    put(mesh('up', [(-R, -R, HC + .01), (R, -R, HC + .01), (R, R, HC + .01), (-R, R, HC + .01)], [(0, 3, 2, 1)]), paint('#040302', .9))
    bm = wood('d', dark='#120a06', mid='#2d180c', lite='#4a2a15', rough=.75, gloss=0.)
    for x in BEAMS: V = [(x + a * .09, y, z) for z in (HC - .17, HC) for y in (-R, R) for a in (-1, 1)]; put(bevel(mesh('beam', V, [(0, 2, 3, 1), (4, 5, 7, 6), (0, 1, 5, 4), (2, 6, 7, 3), (0, 4, 6, 2), (1, 3, 7, 5)]), .012, 3), bm)
BEAMS = (-4.4, -2.2, 0, 2.2, 4.4)
def floor_and_table():
    world(); C.tag = 'floor'; m = wood('u', dark='#1c0f07', mid='#4b2b15', lite='#7d5029', rough=.45, gloss=.15); n = 74; w = 2 * R / n
    for i in range(n): y = -R + i * w; put(mesh('fl', [(-R, y + .001, 0), (R, y + .001, 0), (R, y + w - .001, 0), (-R, y + w - .001, 0)], [(0, 1, 2, 3)]), m)
    C.tag = 'table'; felt = paint('#1d5a3a', .95); rail = wood('u', dark='#120904', mid='#341a0c', lite='#5a3218', rough=.3, gloss=.8)
    for r, z0, z1, mt in ((1, .70, .77, felt), (1.14, .62, .755, rail)):
        V = []
        for z in (z0, z1): V += [((.75 if math.cos(a) > 0 else -.75) + .83 * r * math.cos(a), .83 * r * math.sin(a), z) for a in [i / 64 * math.tau + .001 for i in range(64)]]
        put(mesh('tb', V, [tuple(range(64, 128))] + [(i, (i + 1) % 64, 64 + (i + 1) % 64, 64 + i) for i in range(64)]), mt)
def lamps(w=70):
    world(); C.tag = 'lamp'; ins = paint('#efe6d2', .5); out = paint('#16271b', .3, .5)
    for x in (-.75, .75):
        lathe([(.10, .24), (.34, 0)], x, 2.48, 0, ins, 48); lathe([(.102, .243), (.343, 0)], x, 2.481, 0, out, 48)
        l = light('POINT', x, 2.56, 0, w, (1, .74, .45), .05)
def lights_all(): ceiling(); floor_and_table(); lamps()
def fill():
    # 여러 번 튕긴 은은한 빛 (방이 완전히 검게 묻히지 않게)
    world(); C.tag = 'fill'; light('AREA', 0, 3.2, 0, 185, (1, .74, .52), 6, (0, 0, 0))

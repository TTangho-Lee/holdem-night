# 굽기 결과(out/<n>)를 게임 폴더로: client/avatars/dealers/d<n>/ (대체 얼굴=head.jpg) + 연예인 얼굴 묶음(따로)
import json, os, sys, cv2
REPO = '/home/claude/holdem-night/client/avatars/dealers'
PACK = '/mnt/project-files/holdem-night/dealers-10/face-pack'
NAMES = ['산타', '핑크 튤', '블랙 벨벳', '한복', '트위드', '블랙 코트', '하늘 튤', '레드 새틴', '핑크 트위드', '화이트 티']
LOOK = [('#b3121c', '#f4f1ea', '#1a1210', 'santa'), ('#f2b8c6', '#fbe3ea', '#1a1210', None), ('#151515', '#2a2a2a', '#1a1210', None),
        ('#f1e9d6', '#f0b8c6', '#1a1210', None), ('#d9d9d9', '#222222', '#1a1210', None), ('#141414', '#efe9dc', '#2a1c14', None),
        ('#a9cbe8', '#e8f2fb', '#d6b67a', None), ('#a3121e', '#7a0d16', '#2a1c14', None), ('#e2387a', '#c8c8c8', '#3a2418', 'beret'),
        ('#f4f4f4', '#5f7fa8', '#1a1210', None)]
# 딜러마다 머리 모양 (다른 Rocketbox 모델 머리, None = 기본 Female_Adult_08 긴 생머리)
HAIR = [None, 'F15', None, 'F07', None, 'F15', 'F15', None, 'F14', None]
import numpy as np
def eye_ao(im):
    # 눈알(텍스처 왼쪽 아래 원): 윗눈꺼풀이 드리우는 그림자와 눈 양끝 어둠을 흰자·홍채 위쪽에 칠함 (원래 모델 눈알 UV: 정면 중심 (0.2632, 0.9324), 1cm = 0.0355)
    S = im.shape[0]; yy, xx = np.mgrid[0:S, 0:S] / S
    dx = (xx - 0.2632) / 0.0355; dz = (0.9324 - yy) / 0.0355
    disc = (xx - 0.262) ** 2 + (yy - 0.93) ** 2 < 0.065 ** 2
    ss = lambda a, b, x: np.clip((x - a) / (b - a), 0, 1) ** 2 * (3 - 2 * np.clip((x - a) / (b - a), 0, 1))
    f = (1 - 0.45 * ss(-0.1, 0.45, dz)) * (1 - 0.22 * ss(0.6, 1.25, np.abs(dx))) * (1 - 0.12 * ss(-0.2, -0.6, dz))
    f = np.where(disc, f, 1.0)[..., None]
    out = im.astype(np.float32)
    # 홍채에 구워진 반사점(사진 반사)을 눌러 줌: 반사는 게임 조명이 만듦
    ir = (xx - 0.2632) ** 2 + (yy - 0.9324) ** 2 < 0.0175 ** 2
    lab = cv2.cvtColor(im[..., :3], cv2.COLOR_BGR2LAB).astype(np.float32)
    if ir.sum() > 20:
        med = np.median(lab[..., 0][ir]); L = lab[..., 0]
        lab[..., 0] = np.where(ir, np.minimum(L, med + 6 + 0.25 * np.maximum(L - med - 6, 0)), L)
        out[..., :3] = cv2.cvtColor(np.clip(lab, 0, 255).astype(np.uint8), cv2.COLOR_LAB2BGR)
    out[..., :3] *= f
    return np.clip(out, 0, 255).astype(np.uint8)
# 아래 속눈썹 카드가 머리카락 텍스처에서 차지하는 칸 (u0, u1, v0, v1; v는 이미지 위에서부터). 모델마다 배치가 다름 (bk/og_<모델>.json 에서 눈 아래 카드로 찾음)
LOWER_LASH = {None: [(0.672, 0.723, 0.845, 0.972), (0.808, 0.859, 0.606, 0.733)],
              'F07': [(0.761, 0.872, 0.687, 0.727), (0.905, 1.0, 0.758, 0.798)],
              'F14': [(0.078, 0.131, 0.852, 0.994), (0.205, 0.251, 0.739, 0.882)],
              'F15': [(0.946, 0.986, 0.513, 0.624), (0.957, 0.997, 0.123, 0.234)]}
CUR_HAIR = None
def no_lower_lash(im):
    # 아래 속눈썹 카드는 게임 거리에서 눈 밑 점처럼 흩어져 보여 지움 (위 속눈썹은 그대로)
    if im.shape[2] < 4: return im
    S = im.shape[0]
    for u0, u1, v0, v1 in LOWER_LASH.get(CUR_HAIR, []):
        im[int(v0 * S):int(v1 * S), int(u0 * S):int(u1 * S), 3] = 0
    return im
STY = {}
STY_PY = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'stylize.py')
def stylized(src):
    # 얼굴 텍스처는 게임 그림체로 다시 칠한 것을 씀 (stylize.py: 피부 한 톤, 눈썹·눈매·입술·콧구멍·점만 사진에서)
    if src not in STY:
        STY[src] = f'/tmp/_sty_{len(STY)}.jpg'
        os.system(f'python3 -I {STY_PY} {src} {STY[src]}')
    return STY[src]
BODY_PY = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'bodysty.py')
NECK_PY = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'neckmatch.py')
CUR_N = 0
def body_styled(src, part):
    # 몸·치마·모자도 얼굴과 같은 그림체로 (bodysty.py: 옷감마다 한 톤 + 무늬·레이스·털 결만 사진에서, 피부는 bodysty.json 의 목 색)
    key = (src, part, CUR_N)
    if key not in STY:
        STY[key] = f'/tmp/_sty_{len(STY)}.jpg'
        os.system(f'python3 -I {BODY_PY} {CUR_N} {part} {src} {STY[key]} > /dev/null')
    return STY[key]
def neck_matched(src):
    # 얼굴 아래 목 색을 몸 피부색으로 이어 줌 (neckmatch.py), 대체 얼굴·연예인 얼굴 둘 다
    key = (src, 'neck', CUR_N)
    if key not in STY:
        STY[key] = f'/tmp/_sty_{len(STY)}.jpg'
        os.system(f'python3 -I {NECK_PY} {CUR_N} {src} {STY[key]}')
    return STY[key]
def save(src, dst, size, q=86):
    part = os.path.basename(dst).split('.')[0].split('_')[0]
    if part == 'head': src = neck_matched(stylized(src))
    if part in ('body', 'skirt', 'hat'): src = body_styled(src, part)
    im = cv2.imread(src, cv2.IMREAD_UNCHANGED)
    if '/head' in dst: im = eye_ao(im)
    if '/opacity' in dst: im = no_lower_lash(im)
    im = cv2.resize(im, (size, size), interpolation=cv2.INTER_AREA)
    if dst.endswith('.webp'): cv2.imwrite(dst, im, [cv2.IMWRITE_WEBP_QUALITY, 82])
    else: cv2.imwrite(dst, im, [cv2.IMWRITE_JPEG_QUALITY, q])
for n in range(1, 11):
    o, d, pk = f'/home/user/dz/out/{n}', f'{REPO}/d{n}', f'{PACK}/d{n}'
    CUR_N = n
    os.makedirs(d, exist_ok=True); os.makedirs(pk, exist_ok=True)
    sh = json.load(open(f'/home/user/dz/in/{n}/shape.json'))
    hf = HAIR[n - 1]; CUR_HAIR = hf
    if hf: os.system(f'python3 -I /home/user/dz/tools/hairtex.py {n} {hf} {o}/opacity_donor.webp > /dev/null')
    for name, src, big in [('body', 'body_color.jpg', 1024), ('head', 'head_alt.jpg', 1024), ('opacity', 'opacity_donor.webp' if hf else 'opacity.webp', 1024), ('skirt', 'skirt_color.jpg', 512), ('hat', 'hat_color.jpg', 512)]:
        if name in ('skirt', 'hat') and not sh.get(name): continue
        ext = '.webp' if name == 'opacity' else '.jpg'
        save(f'{o}/{src}', f'{d}/{name}{ext}', big)
        save(f'{o}/{src}', f'{d}/{name}_s{ext}', big * 2 // 3 // 8 * 8) # 화질 낮음: 약 2/3 (1080→720 느낌)
    save(f'{o}/head.jpg', f'{pk}/head_celeb.jpg', 1024); save(f'{o}/head.jpg', f'{pk}/head_celeb_s.jpg', 680)
    # 얼굴 모양: 대체 얼굴 것은 저장소, 연예인 얼굴 것은 얼굴 묶음에 (사진 비율이라 같이 둠)
    # 3D 얼굴형(3DDFA_V2, morph3d.py)을 주로 쓰고, 정면 비율(눈 간격·윤곽, morph.py)을 조금 더함
    for ph, dst in [(f'/home/user/dz/in/{n}/face_alt.png', f'{d}/morph.json'), (f'/home/user/dz/in/{n}/face.png', f'{pk}/morph_celeb.json')]:
        os.system(f'python3 -I /home/user/dz/tools/morph.py {ph} /tmp/_m2d.json 2>/dev/null | tail -1')
        os.system(f'python3 -I /home/user/dz/tools/morph3d.py {ph} {dst} 2.4 0.7 /tmp/_m2d.json 0.35 2>/dev/null | grep -v "^W0000\\|^I0000" | tail -2')
        os.system(f'python3 -I /home/user/dz/tools/eyelid.py {ph} {dst} 2>/dev/null | grep -v "^W0000\\|^I0000" | tail -3')
        if os.path.exists(dst + '.disp.npy'): os.remove(dst + '.disp.npy')
    r = lambda rings: [[round(x, 2) for x in ring] for ring in rings]
    top, acc, hair, hat = LOOK[n - 1]
    meta = {'name': NAMES[n - 1], 'look': {'top': top, 'accent': acc, 'hair': hair, 'hat': hat}}
    if hf: meta['hairFrom'] = hf
    if sh.get('skirt'): meta['skirt'] = r(sh['skirt'])
    if sh.get('hat'): meta['hat'] = r(sh['hat'])
    if hat == 'santa':  # 산타 옷: 흰 털 장식을 도톰한 껍데기로 (두께 지도 trim.png, t = 가장 두꺼운 곳 cm)
        os.system(f'python3 -I /home/user/dz/tools/trim.py {o}/body_color.jpg {d}/trim.png')
        meta['trim'] = {'t': 1.1}
    json.dump(meta, open(f'{d}/dealer.json', 'w'), ensure_ascii=False)
    print(n, sorted(os.listdir(d)))

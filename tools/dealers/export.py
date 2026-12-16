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
def save(src, dst, size, q=86):
    im = cv2.imread(src, cv2.IMREAD_UNCHANGED)
    im = cv2.resize(im, (size, size), interpolation=cv2.INTER_AREA)
    if dst.endswith('.webp'): cv2.imwrite(dst, im, [cv2.IMWRITE_WEBP_QUALITY, 82])
    else: cv2.imwrite(dst, im, [cv2.IMWRITE_JPEG_QUALITY, q])
for n in range(1, 11):
    o, d, pk = f'/home/user/dz/out/{n}', f'{REPO}/d{n}', f'{PACK}/d{n}'
    os.makedirs(d, exist_ok=True); os.makedirs(pk, exist_ok=True)
    sh = json.load(open(f'/home/user/dz/in/{n}/shape.json'))
    hf = HAIR[n - 1]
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
        if os.path.exists(dst + '.disp.npy'): os.remove(dst + '.disp.npy')
    r = lambda rings: [[round(x, 2) for x in ring] for ring in rings]
    top, acc, hair, hat = LOOK[n - 1]
    meta = {'name': NAMES[n - 1], 'look': {'top': top, 'accent': acc, 'hair': hair, 'hat': hat}}
    if hf: meta['hairFrom'] = hf
    if sh.get('skirt'): meta['skirt'] = r(sh['skirt'])
    if sh.get('hat'): meta['hat'] = r(sh['hat'])
    json.dump(meta, open(f'{d}/dealer.json', 'w'), ensure_ascii=False)
    print(n, sorted(os.listdir(d)))

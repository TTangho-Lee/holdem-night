# 굽기 결과(out/<n>)를 게임 폴더로: client/avatars/dealers/d<n>/ (대체 얼굴=head.jpg) + 연예인 얼굴 묶음(따로)
import json, os, sys, cv2
REPO = '/home/claude/holdem-night/client/avatars/dealers'
PACK = '/mnt/project-files/holdem-night/dealers-10/face-pack'
NAMES = ['산타', '핑크 튤', '블랙 벨벳', '한복', '트위드', '블랙 코트', '하늘 튤', '레드 새틴', '핑크 트위드', '화이트 티']
LOOK = [('#b3121c', '#f4f1ea', '#1a1210', 'santa'), ('#f2b8c6', '#fbe3ea', '#1a1210', None), ('#151515', '#2a2a2a', '#1a1210', None),
        ('#f1e9d6', '#f0b8c6', '#1a1210', None), ('#d9d9d9', '#222222', '#1a1210', None), ('#141414', '#efe9dc', '#2a1c14', None),
        ('#a9cbe8', '#e8f2fb', '#d6b67a', None), ('#a3121e', '#7a0d16', '#2a1c14', None), ('#e2387a', '#c8c8c8', '#3a2418', 'beret'),
        ('#f4f4f4', '#5f7fa8', '#1a1210', None)]
def save(src, dst, size, q=86):
    im = cv2.imread(src, cv2.IMREAD_UNCHANGED)
    im = cv2.resize(im, (size, size), interpolation=cv2.INTER_AREA)
    if dst.endswith('.webp'): cv2.imwrite(dst, im, [cv2.IMWRITE_WEBP_QUALITY, 82])
    else: cv2.imwrite(dst, im, [cv2.IMWRITE_JPEG_QUALITY, q])
for n in range(1, 11):
    o, d, pk = f'/home/user/dz/out/{n}', f'{REPO}/d{n}', f'{PACK}/d{n}'
    os.makedirs(d, exist_ok=True); os.makedirs(pk, exist_ok=True)
    sh = json.load(open(f'/home/user/dz/in/{n}/shape.json'))
    for name, src, big in [('body', 'body_color.jpg', 1024), ('head', 'head_alt.jpg', 1024), ('opacity', 'opacity.webp', 1024), ('skirt', 'skirt_color.jpg', 512), ('hat', 'hat_color.jpg', 512)]:
        if name in ('skirt', 'hat') and not sh.get(name): continue
        ext = '.webp' if name == 'opacity' else '.jpg'
        save(f'{o}/{src}', f'{d}/{name}{ext}', big)
        save(f'{o}/{src}', f'{d}/{name}_s{ext}', big * 2 // 3 // 8 * 8) # 화질 낮음: 약 2/3 (1080→720 느낌)
    save(f'{o}/head.jpg', f'{pk}/head_celeb.jpg', 1024); save(f'{o}/head.jpg', f'{pk}/head_celeb_s.jpg', 680)
    r = lambda rings: [[round(x, 2) for x in ring] for ring in rings]
    top, acc, hair, hat = LOOK[n - 1]
    meta = {'name': NAMES[n - 1], 'look': {'top': top, 'accent': acc, 'hair': hair, 'hat': hat}}
    if sh.get('skirt'): meta['skirt'] = r(sh['skirt'])
    if sh.get('hat'): meta['hat'] = r(sh['hat'])
    json.dump(meta, open(f'{d}/dealer.json', 'w'), ensure_ascii=False)
    print(n, sorted(os.listdir(d)))

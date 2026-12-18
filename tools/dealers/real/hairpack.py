# 딜러 머리 모양 바꾸기 (얼굴 묶음 전용): python3 hairpack.py <PACK> <n> <기증 머리 이름, 예 F03>
# - <PACK>/hair/<이름>/ 에 기증 머리 메시(저장소에 없으면 복사), <PACK>/d<n>/dealer.json 의 hairFrom
# - <PACK>/d<n>/opacity.webp, opacity_s.webp: 기증 머리카락 텍스처를 사진 머리색으로 (hairtex.py), 아래 속눈썹 카드는 지움(눈 밑 점처럼 보여서)
import sys, os, json, shutil, numpy as np, cv2
PACK, n, donor = sys.argv[1], int(sys.argv[2]), sys.argv[3]
REPO = '/home/claude/holdem-night/client/avatars/dealers'
D = f'{PACK}/d{n}'; os.makedirs(D, exist_ok=True)
src = f'{REPO}/hair/{donor}'
if not os.path.exists(f'{src}/hair.json'): sys.exit(f'no donor hair {donor}: node tools/hairx.cjs {donor} 먼저')
git_tracked = os.system(f'git -C /home/claude/holdem-night cat-file -e HEAD:client/avatars/dealers/hair/{donor}/hair.json 2>/dev/null') == 0
if not git_tracked:   # 저장소(공개)에 없는 기증 머리는 얼굴 묶음에 같이 넣음 (Rocketbox, MIT)
    os.makedirs(f'{PACK}/hair/{donor}', exist_ok=True)
    for f in ('hair.json', 'hair.bin'): shutil.copy(f'{src}/{f}', f'{PACK}/hair/{donor}/{f}')
dj = f'{D}/dealer.json'
meta = json.load(open(dj)) if os.path.exists(dj) else json.load(open(f'{REPO}/d{n}/dealer.json'))
meta['hairFrom'] = donor; json.dump(meta, open(dj, 'w'), ensure_ascii=False)
tmp = f'/tmp/_op_{n}.webp'
os.system(f'HEADTEX=/home/user/dz/out/{n}/head_photo.jpg python3 -I /home/user/dz/tools/hairtex.py {n} {donor} {tmp}')
op = cv2.imread(tmp, cv2.IMREAD_UNCHANGED)
# 아래 속눈썹: 아랫눈꺼풀 뼈(EyeBlinkBottom)에 묶인 카드의 텍스처 칸
j = json.load(open(f'{src}/hair.json')); buf = open(f'{src}/hair.bin', 'rb').read()
at = lambda k, T, c: np.frombuffer(buf, T, j['layout'][k][1] // np.dtype(T).itemsize, j['layout'][k][0]).reshape(-1, c)
uv, si, sw, ind = at('uv', np.float32, 2), at('si', np.uint16, 4), at('sw', np.float32, 4), at('ind', np.uint32, 3)
pos = at('pos', np.float32, 3); bind = np.array(j['bind']).reshape(4, 4).T; P = (bind[:3, :3] @ pos.T).T + bind[:3, 3]
eyes = np.array([np.linalg.inv(np.array(j['inv'][j['bones'].index(b)]).reshape(4, 4).T)[:3, 3] for b in ('Bip01_LEye', 'Bip01_REye')])
S = op.shape[0]; cut = 0; boxes = []
for t in ind:
    dd = np.linalg.norm(P[t][:, None] - eyes[None], axis=2).min(1)
    if dd.max() < 2.4 and P[t][:, 1].mean() < eyes[:, 1].mean() - 0.25:   # 눈 가까이, 눈 중심보다 아래 = 아래 속눈썹
        u = uv[t]; x0, x1 = int(u[:, 0].min() * S) - 2, int(u[:, 0].max() * S) + 2; y0, y1 = int((1 - u[:, 1].max()) * S) - 2, int((1 - u[:, 1].min()) * S) + 2
        op[max(y0, 0):y1, max(x0, 0):x1, 3] = 0; cut += 1; boxes.append((x0 / S, x1 / S, y0 / S, y1 / S))
cv2.imwrite(f'{D}/opacity.webp', op, [cv2.IMWRITE_WEBP_QUALITY, 85])
sm = cv2.resize(op, (680, 680), interpolation=cv2.INTER_AREA); cv2.imwrite(f'{D}/opacity_s.webp', sm, [cv2.IMWRITE_WEBP_QUALITY, 85])
b_ = np.array(boxes) if boxes else np.zeros((1, 4)); print('lash uv', b_.min(0).round(3), b_.max(0).round(3))
print(f'd{n} hair {donor}', 'pack hair' if not git_tracked else 'repo hair', 'lower lash tris', cut)

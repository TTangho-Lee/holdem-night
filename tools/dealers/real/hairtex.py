# 실사 딜러 머리카락 텍스처(real/hair.webp, 10명 같은 배치 1536²) 다듬기
#  - 헤어라인 카드(왼쪽 두 기둥) 아래 술 끝: 투명도가 끝으로 갈수록 서서히 0 → 이마·관자놀이 경계가 '빗살 검은 선' 대신 부드럽게 풀림
#  - 가닥 묶음: 투명도 가장자리를 살짝 흐리게(반투명 둘레 그리기에서 깃털처럼), 속은 그대로
#  - 뿌리 쪽(위) 어둡게: 두피 가까운 곳이 그늘져 보이게 (ROOT, 금발은 더)
#  원본 ~/.cache/hn-tone/d<n>/hair.webp 에서 늘 다시 만듦. hair_s.webp 도 같이
# python3 hairtex.py <n...>
import sys, os, shutil, json, numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter
HERE = os.path.dirname(os.path.abspath(__file__)); REPO = os.path.abspath(os.path.join(HERE, '../../..'))
ROOT = {'7': 0.3}
HLK = {}  # 헤어라인 술 끝 흐림 세기 (6번은 빗어 넘긴 머리라 이마 가장자리 카드가 사라지면 두피 칠 경계가 톱니처럼 드러나 약하게)
for n in sys.argv[1:]:
    d = f'{REPO}/client/avatars/dealers/d{n}/real'; keep = os.path.expanduser(f'~/.cache/hn-tone/d{n}'); os.makedirs(keep, exist_ok=True)
    for f in ('hair.webp', 'hair_s.webp'):
        if not os.path.exists(f'{keep}/{f}') and os.path.exists(f'{d}/{f}'): shutil.copy(f'{d}/{f}', f'{keep}/{f}')
    im = np.asarray(Image.open(f'{keep}/hair.webp').convert('RGBA')).astype(np.float32)
    H, W = im.shape[:2]; s = W / 1536
    rgb, a = im[..., :3], im[..., 3] / 255
    # 1) 헤어라인 카드 술 끝 (x 0~300, y 975~1170): 아래로 갈수록 투명도 곱 1 → 0 (끝은 아주 가늘게)
    x1, y0, y1 = int(300 * s), int(975 * s), int(1170 * s)
    t = np.clip((np.arange(H) - y0) / (y1 - y0), 0, 1) ** 0.8
    fade = 1 - HLK.get(n, 1.0) * (1 - (1 - t) ** 1.6)
    a[:, :x1] *= fade[:, None]
    # 2) 가닥 묶음 (x 300~, y 0~1170): 가장자리만 흐리게. 속(0.9 이상)은 그대로
    reg = (slice(0, y1), slice(x1, W))
    ab = gaussian_filter(a[reg], 0.9 * s)
    a[reg] = np.where(a[reg] > 0.9, a[reg], np.maximum(ab, a[reg] * 0.85))
    # 2a) 가닥 끝(각 가닥이 끝나는 아래쪽 TF px): 바늘처럼 뾰족하고 또렷한 끝 → 끝으로 갈수록 투명하게 (끝단 페이드)
    TF = float(os.environ.get('TIPFADE', 70)) * s; reg_a = a[:y1, x1:]; on = reg_a > 0.08
    # 세로로 이어진 가닥 조각마다 아래 끝까지 남은 거리
    dist = np.zeros_like(reg_a); run = np.zeros(reg_a.shape[1])
    for yy in range(reg_a.shape[0] - 1, -1, -1):
        run = np.where(on[yy], run + 1, 0); dist[yy] = run
    tf = np.clip(dist / TF, 0, 1); tf = tf * tf * (3 - 2 * tf)
    a[:y1, x1:] = reg_a * (0.25 + 0.75 * tf)
    # 2b) 뿌리 끝(텍스처 맨 위 톱니 모양): 헤어라인·가르마에서 '빗살'로 보임 → 맨 위 RF px 동안 투명도를 0 → 1 로 서서히
    RF = int(float(os.environ.get('ROOTFADE', 56)) * s); rt = np.clip(np.arange(H) / max(RF, 1), 0, 1); rt = rt * rt * (3 - 2 * rt)
    a[:y1, x1:] *= rt[:y1, None]
    # 3) 뿌리 어둡게: 가닥 묶음과 헤어라인 기둥 위쪽 160px
    r = ROOT.get(n, 0.12); g = np.clip(1 - np.arange(H) / (170 * s), 0, 1) ** 1.5
    k = 1 - r * g; rgb[:y1] *= k[:y1, None, None]
    out = np.dstack([np.clip(rgb, 0, 255), np.clip(a * 255, 0, 255)]).astype(np.uint8)
    Image.fromarray(out, 'RGBA').save(f'{d}/hair.webp', quality=92, method=4)
    if os.path.exists(f'{keep}/hair_s.webp'):
        ws = Image.open(f'{keep}/hair_s.webp').size
        Image.fromarray(out, 'RGBA').resize(ws, Image.LANCZOS).save(f'{d}/hair_s.webp', quality=90, method=4)
    print(n, 'ok', W)

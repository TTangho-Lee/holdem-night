# 옷감 지도(real/mat.png: R 거칠기, G 광택 세기, B 옷감) 칸별 손질: 번들거리는 새틴·바지를 덜 번들거리게 등
#   python3 matfix.py <n...>   설정 matfix.json {"8": [{"name": .., "y": [..], "x": [..], "z": [..], "rough": +0.12, "gloss": 0.8}]}
#   rough: 거칠기에 더함(0~1), gloss: 광택 세기 곱. 옷 칸(B ≥ 0.5)만. 원본 ~/.cache/hn-tone/d<n>/mat.png 에서 늘 다시
import sys, os, json, shutil, numpy as np, cv2
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE); import tone
CFG = json.load(open(f'{HERE}/matfix.json'))
for n in sys.argv[1:]:
    d = f'{tone.REPO}/client/avatars/dealers/d{n}/real'; keep = os.path.expanduser(f'~/.cache/hn-tone/d{n}'); os.makedirs(keep, exist_ok=True)
    if not os.path.exists(f'{keep}/mat.png'): shutil.copy(f'{d}/mat.png', f'{keep}/mat.png')
    m = cv2.imread(f'{keep}/mat.png', cv2.IMREAD_UNCHANGED).astype(np.float32); H, W = m.shape[:2]
    j, A = tone.load(d)
    for r in CFG.get(n, []):
        w, k = tone.region_mask(j, A, r, W, H); w = cv2.GaussianBlur(w.astype(np.float32) / 255, (0, 0), 2) * (m[..., 0] >= 127)  # BGR: 0=B 옷감
        m[..., 2] = np.clip(m[..., 2] + 255 * r.get('rough', 0) * w, 0, 255)
        m[..., 1] = np.clip(m[..., 1] * (1 + (r.get('gloss', 1) - 1) * w), 0, 255)
        print(n, r.get('name', ''), '삼각형', k)
    cv2.imwrite(f'{d}/mat.png', m.astype(np.uint8))

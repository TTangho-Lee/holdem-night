# 실사 딜러 머리카락(real/hair.bin) 다듬기: 귀 앞에 늘어진 가닥처럼 지저분한 카드를 지움 (삼각형을 넓이 0 으로, 점·파일 크기는 그대로)
#   python3 hairtrim.py <딜러 번호>      설정: hairtrim.json  {"4": [{"x": [최소 |x|, 최대 |x|], "y": [..], "z": [..], "maxTris": 카드 삼각형 수 상한, "tips": 높이 }]}
#   한 줄 = 카드(이어진 삼각형 묶음) 고르기: 카드 가운데가 x·y·z 칸 안이고 삼각형 수가 maxTris 이하면 통째로 지움.
#   "tips": 숫자면 카드를 지우지 않고 그 높이(cm)보다 아래에만 있는 삼각형(가닥 끝)만 지움
#   원본은 ~/.cache/hn-tone/d<n>/hair.bin 에 처음 한 번 남김 → 여러 번 돌려도 같은 결과. 끝나면 npm run slim 으로 hair.slim 을 다시 만듦
import sys, os, json, shutil, numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
HERE = os.path.dirname(os.path.abspath(__file__)); REPO = os.path.abspath(os.path.join(HERE, '../../..'))
sys.path.insert(0, HERE); from tone import load

def run(n, cfg):
    d = f'{REPO}/client/avatars/dealers/d{n}/real'
    keep = os.path.expanduser(os.environ.get('TONE_ORIG', '~/.cache/hn-tone') + f'/d{n}'); os.makedirs(keep, exist_ok=True)
    if not os.path.exists(f'{keep}/hair.bin'): shutil.copy(f'{d}/hair.bin', f'{keep}/hair.bin')
    shutil.copy(f'{keep}/hair.bin', f'{d}/hair.bin')
    j, A = load(d, 'hair'); P = A['pos']; I = A['ind'].astype(np.int64); nv = len(P)
    r = np.concatenate([I[:, 0], I[:, 1]]); c = np.concatenate([I[:, 1], I[:, 2]])
    _, lab = connected_components(coo_matrix((np.ones(len(r)), (r, c)), shape=(nv, nv)), directed=False)
    tl = lab[I[:, 0]]; kill = np.zeros(len(I), bool)
    for q in cfg:
        if 'x' not in q: continue
        for comp in np.unique(tl):
            t = np.where(tl == comp)[0]; m = P[np.unique(I[t])].mean(0)
            if not (q['x'][0] <= abs(m[0]) <= q['x'][1] and q['y'][0] <= m[1] <= q['y'][1] and q['z'][0] <= m[2] <= q['z'][1] and len(t) <= q.get('maxTris', 1e9)): continue
            if 'tips' in q: kill[t[(P[I[t]][:, :, 1] < q['tips']).all(1)]] = True
            else: kill[t] = True
    L = j['layout']['ind']; o, nb = L[0], L[1]; cc = L[2] if len(L) > 2 else {'t': 'u32', 'k': [1, 1, 1], 'b': [0, 0, 0]}
    assert cc['t'] in ('u16', 'u32') and cc['k'] == [1, 1, 1] and cc['b'] == [0, 0, 0]
    T = np.uint16 if cc['t'] == 'u16' else np.uint32
    buf = bytearray(open(f'{d}/hair.bin', 'rb').read()); ind = np.frombuffer(buf, T, nb // np.dtype(T).itemsize, o).reshape(-1, 3).copy()
    ind[kill] = ind[kill][:, :1]  # 세 점을 같은 점으로 → 그려지지 않음
    buf[o:o + nb] = ind.tobytes()
    for q in cfg:  # "shade": 가닥 안쪽 그늘(strand w)을 밝힘 — 가닥 뿌리가 모이는 정수리 가마가 검은 점으로 보일 때. {"center": [x,y,z], "r": cm, "min": 0~1}
        sh = q.get('shade')
        if not sh: continue
        so, sn, sc = j['layout']['str']; assert sc['t'] == 'i8'
        st = np.frombuffer(buf, np.int8, sn, so).reshape(-1, 4).copy()
        dd = np.linalg.norm(P - np.array(sh['center']), axis=1); k = np.clip(1 - dd / sh['r'], 0, 1) ** 0.7
        w = st[:, 3] * sc['k'][3]; nw = np.maximum(w, w + (sh['min'] - w) * k)
        st[:, 3] = np.clip(np.round(nw / sc['k'][3]), -127, 127).astype(np.int8)
        buf[so:so + sn] = st.tobytes(); print(f'd{n} 가닥 그늘 밝힘: 점 {int((k > 0).sum())}')
    open(f'{d}/hair.bin', 'wb').write(bytes(buf))
    print(f'd{n} 머리카락 삼각형 {int(kill.sum())} / {len(I)} 지움')

if __name__ == '__main__':
    C = json.load(open(f'{HERE}/hairtrim.json'))
    for a in sys.argv[1:]: run(int(a), C[a])

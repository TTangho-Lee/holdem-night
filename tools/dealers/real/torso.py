# 실사풍 몸통 앞 모양 다듬기 (body.bin 후처리): 옷 입은 F08 표면에 붙인 몸통 앞이 가슴~배가 같은 깊이인 판(가슴 밑이 안 들어감,
# 가슴 둘이 한 덩어리)이라 옆에서 상자·원뿔처럼 보임 → 가슴 밑·허리를 뒤로 넣고, 가슴을 좌우 둘로 둥글게, 가슴 사이를 살짝 들이고, 위쪽(쇄골 밑)을 채움.
# 어깨: 내려앉게(바깥쪽일수록 아래로) 해서 팔을 앞으로 든 자세에서 어깨가 각지게 솟아 보이지 않게.
# 점은 앞뒤(z)·위아래(y)로만 옮기고 뼈 가중치·텍스처 좌표는 그대로. 법선은 옮긴 점 둘레만 다시 계산.
# python3 torso.py <real 폴더 in> <real 폴더 out> [dealer.json (치마 윗단 높이: 그 위 3cm 까지만 가슴 밑을 넣음)]
import sys, os, json, shutil, numpy as np
src, dst = sys.argv[1:3]; dj = sys.argv[3] if len(sys.argv) > 3 else None
E = lambda k, v: float(os.environ.get(k, v))
j = json.load(open(src + '/body.json')); buf = bytearray(open(src + '/body.bin', 'rb').read())
def at(k, dt, w):
    o, nb = j['layout'][k]; return np.frombuffer(bytes(buf[o:o + nb]), dt).reshape(-1, w).copy()
P = at('pos', np.float32, 3).astype(float); N = at('nrm', np.float32, 3); I = at('ind', np.uint32, 3); SW = at('sw', np.float32, 4); SI = at('si', np.uint16, 4)
bones = j['bones']
def wsum(pred):
    m = np.array([pred(b) for b in bones]); return (SW * m[SI]).sum(1)
arm = wsum(lambda b: any(k in b for k in ('UpperArm', 'Forearm', 'Hand', 'Finger')))
head = wsum(lambda b: 'Head' in b or 'Neck' in b)
sst = lambda e0, e1, x: np.clip((x - e0) / (e1 - e0), 0, 1) ** 2 * (3 - 2 * np.clip((x - e0) / (e1 - e0), 0, 1))
x, y, z = P[:, 0], P[:, 1], P[:, 2]; ax = np.abs(x)
top = 0.0
if dj and os.path.exists(dj):
    sk = json.load(open(dj)).get('skirt')
    if sk: top = max(r[0] for r in sk)
front = sst(1.0, 4.0, z) * (1 - sst(0.05, 0.3, arm)) * (1 - sst(0.05, 0.3, head))
# 1) 가슴 밑·허리 뒤로 (가운데 넓게, 옆으로 갈수록 0)
ux = 1 - sst(9.0, 15.0, ax)
U = E('UNDER', 2.4) * sst(126.0, 117.5, y) * (1 - sst(100.0, 93.0, y)) * sst(top + 1.0, top + 4.0, y) if top else E('UNDER', 2.4) * sst(126.0, 117.5, y) * (1 - sst(100.0, 93.0, y))
# 2) 가슴 둘 (가운데 ±8.5cm)
lobe = sum(np.exp(-((x - s * E('LOBEX', 8.5)) ** 2 / (2 * E('LOBESX', 4.2) ** 2) + (y - 127.5) ** 2 / (2 * E('LOBESY', 4.6) ** 2))) for s in (1, -1))
# 3) 가슴 사이
cl = np.exp(-x ** 2 / (2 * 1.8 ** 2)) * sst(118.0, 122.0, y) * (1 - sst(133.0, 137.0, y))
# 4) 위쪽(쇄골 밑) 채움
up = sum(np.exp(-((x - s * 8.0) ** 2 / (2 * 4.0 ** 2) + (y - 134.0) ** 2 / (2 * 2.6 ** 2))) for s in (1, -1))
dz = (-U * ux + E('LOBE', 0.7) * lobe - E('CLEAV', 0.9) * cl + E('UPPER', 0.45) * up) * front
# 5) 어깨 내려앉게: 목 옆(|x|=9)부터 바깥으로 갈수록 아래로, 겨드랑이(y<128) 밑은 그대로
sh = sst(9.0, 22.0, ax) * sst(127.0, 135.0, y) * (1 - sst(0.4, 0.8, head))
dy = -E('SHOULDER', 2.2) * sh
# 어깨 폭: 삼각근(어깨 끝) 바깥쪽을 몸 쪽으로 조금
dx = -np.sign(x) * E('NARROW', 1.2) * sst(13.0, 23.0, ax) * sst(120.0, 130.0, y) * (1 - sst(0.4, 0.8, head))
D = np.zeros_like(P); D[:, 2] = dz; D[:, 1] = dy; D[:, 0] = dx
P2 = P + D
moved = np.linalg.norm(D, axis=1) > 1e-4
print('moved', int(moved.sum()), 'max dz', np.abs(dz).max().round(2), 'max dy', np.abs(dy).max().round(2), 'skirt top', top)
# 법선: 같은 자리 점(이음새) 묶어서 면적 가중 평균, 옮긴 점과 그 이웃만 바꿈
key = np.round(P * 100).astype(np.int64); _, inv = np.unique(key, axis=0, return_inverse=True); inv = inv.ravel(); m = inv.max() + 1
fn = np.cross(P2[I[:, 1]] - P2[I[:, 0]], P2[I[:, 2]] - P2[I[:, 0]])
G = np.zeros((m, 3)); [np.add.at(G, inv[I[:, k]], fn) for k in range(3)]; G /= np.maximum(np.linalg.norm(G, axis=1, keepdims=True), 1e-12)
mg = np.zeros(m, bool); mg[inv[moved]] = True
for _ in range(2):  # 이웃까지
    t = mg[inv[I]].any(1); mg[inv[I[t]].ravel()] = True
upd = mg[inv]
# 원래 법선과 새 법선의 차이만 더해서(원래 법선의 고른 정도 유지)
G0 = np.zeros((m, 3)); fn0 = np.cross(P[I[:, 1]] - P[I[:, 0]], P[I[:, 2]] - P[I[:, 0]]); [np.add.at(G0, inv[I[:, k]], fn0) for k in range(3)]
G0 /= np.maximum(np.linalg.norm(G0, axis=1, keepdims=True), 1e-12)
Nn = N.astype(float).copy(); Nn[upd] = Nn[upd] + (G[inv[upd]] - G0[inv[upd]]); Nn /= np.maximum(np.linalg.norm(Nn, axis=1, keepdims=True), 1e-12)
os.makedirs(dst, exist_ok=True)
for k, arr in (('pos', P2.astype(np.float32)), ('nrm', Nn.astype(np.float32))):
    o, nb = j['layout'][k]; buf[o:o + nb] = arr.tobytes()
open(dst + '/body.bin', 'wb').write(buf)
if os.path.abspath(src) != os.path.abspath(dst):
    for f in os.listdir(src):
        if f != 'body.bin': shutil.copy(f'{src}/{f}', f'{dst}/{f}')
print('normals updated', int(upd.sum()))

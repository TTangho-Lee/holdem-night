# 펼친 텍스처 뽑기 (밖에서 손질용): skin.jpg 의 몸·옷 자리와 얼굴 자리를 잘라 PNG 로, 그리고 안내도 2장
#  - <out>/dNN_옷.png        : 몸·옷 자리 (2048 텍스처의 x 0~1344, y 64~1792) 원본 그대로
#  - <out>/dNN_옷_안내.png   : 같은 자리 안내도 — 옷 칸 윤곽(노랑), 앞(빨강 기운)/뒤(파랑 기운), 늘어짐(무늬가 늘어나는 방향과 정도 = 선 길이·색)
#  - <out>/dNN_얼굴.png      : 얼굴 자리 (x 1500~2040, y 560~1360) 시계 방향 90도 — faceimport.py 와 같은 자리
# 사용: texexport.py <n> <real 폴더> <out 폴더>
import sys, os, json, numpy as np, cv2
n, rd, od = sys.argv[1:4]; n = int(n); os.makedirs(od, exist_ok=True)
R = 2048; CY0, CY1, CX0, CX1 = 64, 1792, 0, 1344; FY0, FY1, FX0, FX1 = 560, 1360, 1500, 2040
j = json.load(open(rd + '/body.json')); buf = open(rd + '/body.bin', 'rb').read()
def at(k, dt, w):
    o, nb = j['layout'][k]; return np.frombuffer(buf[o:o + nb], dt).reshape(-1, w).astype(np.float64 if dt == np.float32 else dt)
P = at('pos', np.float32, 3); N = at('nrm', np.float32, 3); U = at('uv', np.float32, 2); I = at('ind', np.uint32, 3)
skin = cv2.imread(rd + '/skin.jpg'); lb = np.load(rd + '/clothlb.npz')['lb']
tag = 'd%02d' % n
cv2.imwrite(f'{od}/{tag}_얼굴.png', cv2.rotate(skin[FY0:FY1, FX0:FX1], cv2.ROTATE_90_CLOCKWISE))
cv2.imwrite(f'{od}/{tag}_옷.png', skin[CY0:CY1, CX0:CX1])
# 삼각형별: 텍스처 1px 당 cm (크기), 가장 늘어나는 방향(UV 상), 늘어남 비(최대/최소), 앞뒤(nz)
uvp = np.stack([U[:, 0] * R, (1 - U[:, 1]) * R], 1)
a, b, c = I[:, 0], I[:, 1], I[:, 2]
du1, du2 = uvp[b] - uvp[a], uvp[c] - uvp[a]; dp1, dp2 = P[b] - P[a], P[c] - P[a]
det = du1[:, 0] * du2[:, 1] - du1[:, 1] * du2[:, 0]; ok = np.abs(det) > 1e-6
inv = np.zeros((len(I), 2, 2)); inv[ok] = np.stack([np.stack([du2[ok, 1], -du1[ok, 1]], 1), np.stack([-du2[ok, 0], du1[ok, 0]], 1)], 1) / det[ok, None, None]
# J: 3x2 (UV px → cm)
Jm = np.einsum('tki,tij->tkj', np.stack([dp1, dp2], 2), inv)
s = np.linalg.svd(Jm, compute_uv=True); Vt = s[2]; sv = s[1]
scale = np.sqrt(sv[:, 0] * sv[:, 1]); aniso = sv[:, 0] / np.maximum(sv[:, 1], 1e-9); dirv = Vt[:, 0]  # UV 방향 (늘어나는 쪽)
nz = (N[a, 2] + N[b, 2] + N[c, 2]) / 3
cen = (uvp[a] + uvp[b] + uvp[c]) / 3
body = ok & (cen[:, 0] < CX1) & (cen[:, 1] > CY0) & (cen[:, 1] < CY1)
med = np.median(scale[body])
# 래스터: 크기 비, 앞뒤
SC = np.zeros((R, R), np.float32); NZ = np.zeros((R, R), np.float32)
for t in np.nonzero(body)[0]:
    pts = np.round(uvp[I[t]] * 4).astype(np.int32)
    cv2.fillConvexPoly(SC, pts, float(scale[t] / med), cv2.LINE_8, 2); cv2.fillConvexPoly(NZ, pts, float(nz[t]), cv2.LINE_8, 2)
sc = SC[CY0:CY1, CX0:CX1]; nzc = NZ[CY0:CY1, CX0:CX1]; L = lb[CY0:CY1, CX0:CX1]
g = cv2.cvtColor(cv2.cvtColor(skin[CY0:CY1, CX0:CX1], cv2.COLOR_BGR2GRAY), cv2.COLOR_GRAY2BGR).astype(np.float32) * 0.55 + 60
v = np.clip(g, 0, 255).astype(np.uint8)
# 옷 칸 윤곽
for k in range(1, int(L.max()) + 1):
    cs, _ = cv2.findContours((L == k).astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    cv2.drawContours(v, cs, -1, (0, 230, 255), 2, cv2.LINE_AA)
# 늘어짐 표시: 텍셀마다 계량 텐서(JᵀJ)를 그려 부드럽게 한 뒤, 40px 격자마다 선 (길이 = 늘어남 비, 색: 빨강 = 크게 늘어남(흐림) / 파랑 = 눌림)
G = np.einsum('tki,tkj->tij', Jm, Jm) / med ** 2
T3 = np.zeros((R, R, 3), np.float32); W1 = np.zeros((R, R), np.float32)
for t in np.nonzero(body)[0]:
    pts = np.round(uvp[I[t]]).astype(np.int32)
    cv2.fillConvexPoly(T3, pts, (float(G[t, 0, 0]), float(G[t, 0, 1]), float(G[t, 1, 1]))); cv2.fillConvexPoly(W1, pts, 1.0)
T3 = cv2.GaussianBlur(T3[CY0:CY1, CX0:CX1], (0, 0), 10); W1 = cv2.GaussianBlur(W1[CY0:CY1, CX0:CX1], (0, 0), 10)
T3 /= np.maximum(W1, 1e-6)[..., None]
heat = np.zeros_like(g); m = (W1 > 0.5) & (L >= 0)
rs = np.sqrt(np.maximum(T3[..., 0] * T3[..., 2] - T3[..., 1] ** 2, 0))  # 넓이 비
hot = np.clip((rs - 1.3) / 1.0, 0, 1) * m; cold = np.clip((0.75 - rs) / 0.4, 0, 1) * m
v = np.clip(v.astype(np.float32) * (1 - 0.45 * (hot + cold))[..., None] + np.stack([0 * hot, 140 * hot, 255 * hot], -1) * 0.45 + np.stack([255 * cold, 220 * cold, 0 * cold], -1) * 0.45, 0, 255).astype(np.uint8)
for y in range(20, CY1 - CY0, 40):
    for x in range(20, CX1 - CX0, 40):
        if W1[y, x] < 0.5: continue
        M = np.array([[T3[y, x, 0], T3[y, x, 1]], [T3[y, x, 1], T3[y, x, 2]]]); ev, ec = np.linalg.eigh(M)
        if ev[0] <= 1e-6: continue
        an = np.sqrt(ev[1] / ev[0])
        if an < 1.6: continue
        d = ec[:, 1] * min(6 + 6 * an, 19); col = (40, 40, 40)
        cv2.line(v, (int(x - d[0]), int(y - d[1])), (int(x + d[0]), int(y + d[1])), (255, 255, 255), 4, cv2.LINE_AA)
        cv2.line(v, (int(x - d[0]), int(y - d[1])), (int(x + d[0]), int(y + d[1])), col, 2, cv2.LINE_AA)
cv2.putText(v, f'{tag}  yellow line = cloth edge', (12, 30), cv2.FONT_HERSHEY_SIMPLEX, 0.8, (255, 255, 255), 2, cv2.LINE_AA)
cv2.putText(v, 'orange = stretched on 3D (blurry), cyan = squeezed. dark line = direction pattern gets stretched (longer = stronger)', (12, 60), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (255, 255, 255), 1, cv2.LINE_AA)
cv2.imwrite(f'{od}/{tag}_옷_안내.png', v)
print(tag, 'ok med cm/px %.3f' % med)

# 몸 점마다 사진에서 무엇으로 덮였는지 (피부/옷/신발·장신구/머리카락): 앞·옆·뒤 사진(자세 잡은 몸)에서 보이는 점의 칸을 정면일수록 크게 세고,
# 아무 사진에도 안 보인 점은 이웃에서 퍼뜨림. python3 coverage.py <n> → d<n>/cover.npz (prob: 점 × [바탕,머리,피부,얼굴,옷,장신구])
import sys, numpy as np, cv2, scipy.sparse as sp
sys.path.insert(0, '/home/user/ly')
import mhbody, photocam, common, gl, bake
n = int(sys.argv[1]); D = f'/home/user/ly/d{n}'; IN = f'/home/user/dz/in/{n}'
t = mhbody.topology(); T = t['T']; bv = t['bv']
V0 = np.load(f'{D}/body.npz')['V']; si, sw, names = mhbody.weights(); si = si.astype(int)
wh = common.head_weight(si, sw, names); k, s = common.neck(n)
Va = common.neck_adjust(V0, wh, k, s)
R = common.rig(); Wp = R.pose(photocam.PhotoCam(n, 'front').rot)
Pp = R.skin(Va, si, sw, Wp, names); N = gl.vnormals(Pp, T)
NV = len(V0); prob = np.zeros((NV, 6)); wsum = np.zeros(NV)
for v in ('front', 'side', 'back'):
    cam = photocam.PhotoCam(n, v); c = cv2.imread(f'{IN}/{v}_cls.png', 0); H, W = c.shape
    view = bake.View(v, cam.proj, cam.vdir, cv2.imread(f'{IN}/{v}.png'))
    Z, (sc, _, _) = bake.depth_buffer(view, Pp, T)
    q, d = cam.proj(Pp)
    zi = bake.sample(Z.astype(np.float32), q[:, 0] - 0.5, q[:, 1] - 0.5, cv2.INTER_NEAREST)
    vis = (d <= zi + 0.8) & (q[:, 0] >= 0) & (q[:, 0] < W) & (q[:, 1] >= 0) & (q[:, 1] < H)
    f = np.clip(N @ cam.vdir, 0, 1) ** 1.5 * vis
    # 경계에서 2px 안쪽 칸 (가장자리 섞임 줄임): 칸마다 살짝 침식한 마스크의 다수
    for cl in range(6):
        m = (c == cl).astype(np.uint8)
        if cl in (2, 3, 4): m = cv2.erode(m, np.ones((3, 3), np.uint8))
        prob[:, cl] += f * bake.sample(m.astype(np.float32), q[:, 0] - 0.5, q[:, 1] - 0.5, cv2.INTER_NEAREST)
    wsum += f
known = wsum > 0.05
prob[known] /= np.maximum(prob[known].sum(1, keepdims=True), 1e-6)
# 안 보인 점: 이웃 평균으로 퍼뜨림
L, A = common.laplacian(T, NV)
deg = np.asarray(A.sum(1)).ravel(); M = sp.diags(1 / np.maximum(deg, 1)) @ A
pr = prob.copy()
for _ in range(200):
    nb = M @ pr
    pr[~known] = nb[~known]
prob = pr
np.savez(f'{D}/cover.npz', prob=prob, known=known)
lab = prob.argmax(1)
print('점 수: 피부', (lab[bv] == 2).sum(), '얼굴', (lab[bv] == 3).sum(), '옷', (lab[bv] == 4).sum(), '장신구', (lab[bv] == 5).sum(), '머리', (lab[bv] == 1).sum(), '안 보임', (~known[bv]).sum())

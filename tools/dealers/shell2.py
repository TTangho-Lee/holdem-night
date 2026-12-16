import json, sys, numpy as np, trimesh
BK = '/home/user/dz/bk/'; OUT = '/home/claude/holdem-night/client/avatars/dealers/hair/'
def load(n):
    r = json.load(open(BK + f'hg_{n}.json')); return np.array(r['P']).reshape(-1, 3)
P = load('F08'); inner = np.load(BK + 'f08_shellkeys.npy'); edge = np.load(BK + 'f08_edgekeys.npy')
print('F08 range', P.min(0).round(1), P.max(0).round(1))
for d in sys.argv[1:]:
    D = load(d); print(d, 'range', D.min(0).round(1), D.max(0).round(1))
    tm = trimesh.Trimesh(vertices=D, faces=np.arange(len(D)).reshape(-1, 3), process=True)
    cp, dist, tid = trimesh.proximity.closest_point(tm, inner)
    nrm = tm.face_normals[tid]
    tgt = cp - nrm * float(0.2)
    disp = tgt - inner
    # 머리 껍데기와 얼굴이 만나는 가장자리 근처는 덜 움직여서 틈이 안 생기게
    de = np.linalg.norm(inner[:, None] - edge[None], axis=2).min(1)
    # 앞머리·이마 쪽(모델 y가 작은 쪽이 얼굴)은 그대로 둬서 이마 위 머리선이 드러나지 않게
    w = (np.clip(de / 2.5, 0, 1) * np.clip((inner[:, 1] - 1.0) / 5.0, 0, 1))[:, None]
    disp *= w
    print(d, 'moved', len(inner), 'mean', np.linalg.norm(disp, axis=1).mean().round(2), 'max', np.linalg.norm(disp, axis=1).max().round(2))
    jp = OUT + d + '/hair.json'; j = json.load(open(jp))
    j['shell'] = {'p': [round(float(x), 2) for x in inner.ravel()], 'd': [round(float(x), 3) for x in disp.ravel()]}
    json.dump(j, open(jp, 'w'))

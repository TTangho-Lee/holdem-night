# 얼굴 사진(face.png)에서 목 길이 재기: 눈 사이 거리 단위로 (턱 → 어깨 윗선 높이), 같은 값을 모델(앞 정사영)에서도 재서 k 를 찾음
import sys, json, numpy as np, cv2
sys.path.insert(0, '/home/user/ly')
import mhbody, gl
from rig import Rig
n = int(sys.argv[1]); D = f'/home/user/ly/d{n}'; IN = f'/home/user/dz/in/{n}'
cam = np.load(f'{D}/ph_cam.npz'); Lm = cam['L']  # 사진 얼굴 점 (x, -y, -z) 픽셀
cls = cv2.imread(f'{IN}/face_cls.png', 0); H, W = cls.shape
person = cls > 0
eyeR = Lm[[33, 133], :2].mean(0); eyeL = Lm[[362, 263], :2].mean(0); ed = np.linalg.norm(eyeL - eyeR)
chin = Lm[152, :2]; cx = (eyeL[0] + eyeR[0]) / 2
def shoulder_top(mask, xs):  # 각 x 열에서 맨 위 사람 픽셀 (머리카락 제외하려면 mask 에서 뺌)
    out = []
    for x in xs:
        col = np.where(mask[:, int(np.clip(x, 0, mask.shape[1] - 1))])[0]
        out.append(col.min() if len(col) else np.nan)
    return np.array(out)
body = (cls == 2) | (cls == 4) | (cls == 5)  # 몸 피부·옷 (머리카락·얼굴 빼고)
offs = np.array([1.6, 1.9, 2.2]) * ed
ys = np.nanmean([shoulder_top(body, [cx - o, cx + o]) for o in offs], 1)
sh_y = np.nanmean(ys)  # 이미지 y(아래+)
photo_val = (sh_y - (-chin[1])) / ed  # chin[1] 은 -y
print('photo: chin→shoulder (eye-dist units) %.2f' % photo_val, 'ys', np.round(ys, 0), 'chin', -chin[1], 'ed', round(ed, 1))
# 모델: 바인드 몸, 목 조정 k 를 바꿔 가며 같은 값
t = mhbody.topology(); V = np.load(f'{D}/head.npz')['V']; si, sw, names = mhbody.weights()
R = Rig(); Jh = R.bind['Bip01_Head'][:3, 3]; Jn = R.bind['Bip01_Neck'][:3, 3]
under = set()
for nm in R.names:
    p = nm
    while p:
        if p == 'Bip01_Head': under.add(nm); break
        p = R.parent[p]
hb = np.array([nm in under for nm in names], float)
wh = (sw * hb[si.astype(int)]).sum(1)
Pf = np.load(f'{D}/fit1w.npz')['LMf']
def model_val(k, s=1.0):
    J2 = Jn + k * (Jh - Jn); P = V + wh[:, None] * ((J2 + s * (V - Jh)) - V)
    ad = lambda p: J2 + s * (p - Jh)
    e1, e2 = ad(Pf[[33, 133]].mean(0)), ad(Pf[[362, 263]].mean(0)); edm = np.linalg.norm(e1 - e2); ch = ad(Pf[152])
    # 앞 정사영 윗선: 몸 점 중 x 가 cx±o 근처(0.4cm)인 것의 최고 높이 (머리 점 제외: 머리 가중치 < 0.5)
    vals = []
    for o in np.array([1.6, 1.9, 2.2]) * edm:
        for sg in (-1, 1):
            m = (np.abs(P[:, 0] - sg * o) < 0.4) & (wh < 0.5) & (P[:, 1] < ch[1])
            vals.append(P[m, 1].max())
    return (ch[1] - np.mean(vals)) / edm
for k in (1.0, 0.9, 0.8, 0.7, 0.6, 0.5):
    print('model k %.1f: %.2f' % (k, model_val(k)))
ks = np.arange(0.3, 1.21, 0.01); vals = np.array([model_val(k) for k in ks]); k = ks[np.argmin(np.abs(vals - photo_val))]
print('=> k %.2f' % k)
json.dump({'k': round(float(k), 3), 's': 1.0, 'photo': round(float(photo_val), 3)}, open(f'{D}/neck.json', 'w'))

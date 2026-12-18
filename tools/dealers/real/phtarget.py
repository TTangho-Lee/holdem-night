# 사진 얼굴 점(MediaPipe 478, 3D) → F08 좌표(cm)로 옮긴 얼굴 점 목표. 눈 위치·크기 기준으로 맞춰서 눈알(F08 뼈)은 그대로 둠
# python3 phtarget.py <얼굴 사진> <out.npy> [깊이 비율 0~1]
import sys, json, numpy as np, cv2, mediapipe as mp
from mediapipe.tasks import python as mpt
from mediapipe.tasks.python import vision
photo, out = sys.argv[1:3]; AZ = float(sys.argv[3]) if len(sys.argv) > 3 else 0.7
det = vision.FaceLandmarker.create_from_options(vision.FaceLandmarkerOptions(base_options=mpt.BaseOptions(model_asset_path='/home/claude/holdem-night/client/vendor/mediapipe/face_landmarker.task'), num_faces=1))
im = cv2.imread(photo); h, w = im.shape[:2]
r = det.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(im, cv2.COLOR_BGR2RGB)))
L = np.array([[q.x * w, -q.y * h, -q.z * w] for q in r.face_landmarks[0]])[:468]
F = np.load('/home/user/rt/fit1w_f08.npz'); Pf = F['LMf'][:468]
ok = ~np.isnan(Pf).any(1)
# 기준점: 눈꼬리·눈머리, 미간·콧등, 이마 가운데 (모양을 바꿀 곳이 아닌 뼈대 쪽 점)
REF = [33, 133, 362, 263, 168, 6, 197, 9, 151]
def umeyama(X, Y):  # Y ≈ s R X + t
    mx, my = X.mean(0), Y.mean(0); Xc, Yc = X - mx, Y - my
    U, S, Vt = np.linalg.svd(Yc.T @ Xc / len(X)); D = np.eye(3); D[2, 2] = np.sign(np.linalg.det(U @ Vt))
    R = U @ D @ Vt; s = np.trace(np.diag(S) @ D) / (Xc ** 2).sum(1).mean(); return s, R, my - s * R @ mx
s, R, t = umeyama(L[REF], Pf[REF])
T = (s * (R @ L.T)).T + t
import os
if os.environ.get('RAWOUT'): np.save(os.environ['RAWOUT'], T)   # 딜러 평균을 내기 위한 맞춘 점 (깊이·둘레 줄이기 전)
if os.environ.get('MEAN'):   # 10명 평균 얼굴에서 이 딜러가 다른 만큼을 EXAG 배로 (원본끼리 차이가 작아서 게임 화면에서 다 비슷해 보임)
    Mn = np.load(os.environ['MEAN']); k = float(os.environ.get('EXAG', '1.8'))
    T = Mn + k * (T - Mn)
T[:, 2] = Pf[:, 2] + AZ * (T[:, 2] - Pf[:, 2])
# 얼굴 둘레 중 코끝보다 위(관자놀이·귀 앞)는 조금만 옮김: 많이 옮기면 귀가 눌리고 머리카락 껍데기와 틈이 생김
OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109]
yN = Pf[1, 1]
for k in OVAL:
    a = float(np.clip((yN + 1.0 - Pf[k, 1]) / 3.0, float(os.environ.get('OVALA', '0.25')), 1.0))  # 코끝 높이 위 OVALA(기본 0.25) → 3cm 아래부터 1
    T[k] = Pf[k] + a * (T[k] - Pf[k])
T[~ok] = np.nan
np.save(out, T)
np.savez(out.replace('.npy', '_cam.npz'), s=s, R=R, t=t, w=w, h=h, L=L)  # 사진 → F08 좌표 (투영 굽기용)
dd = np.linalg.norm(T - Pf, axis=1)
print('ref err', np.linalg.norm(T[REF] - Pf[REF], axis=1).mean().round(2), 'mean move', np.nanmean(dd).round(2), 'max', np.nanmax(dd).round(2))
# 비율 비교 (cm): 얼굴 폭(광대 234-454), 턱 폭(172-397), 눈 사이(133-362), 코 길이(168-2), 코 폭(129-358), 입 폭(61-291), 인중(2-0), 아래 얼굴(2-152), 이마~턱(10-152)
M = {'cheek': (234, 454), 'jaw': (172, 397), 'eyes_in': (133, 362), 'nose_len': (168, 2), 'nose_w': (129, 358), 'mouth_w': (61, 291), 'philtrum': (2, 0), 'lower': (2, 152), 'face_h': (10, 152)}
for k, (a, b) in M.items(): print(f'{k:9s} F08 {np.linalg.norm(Pf[a]-Pf[b]):5.2f}  photo {np.linalg.norm(T[a]-T[b]):5.2f}')

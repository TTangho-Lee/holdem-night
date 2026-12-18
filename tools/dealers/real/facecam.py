# 얼굴 사진(face.png)과 같은 구도로 마네킹을 찍을 카메라 구하기
# python3 facecam.py <real> <face.png> <out views dir>
# 1) 정면을 대충 찍어 지금 텍스처 얼굴의 랜드마크를 찾고  2) 사진 랜드마크로 닮음변환(크기·돌림·이동)을 풀어  3) 그 카메라로 다시 찍음
import sys, os, json, subprocess, numpy as np, cv2, mediapipe as mp
from mediapipe.tasks import python as mpt
from mediapipe.tasks.python import vision
rd, photo, od = sys.argv[1:4]
PB = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'projbake.py')
det = vision.FaceLandmarker.create_from_options(vision.FaceLandmarkerOptions(base_options=mpt.BaseOptions(model_asset_path='/home/claude/holdem-night/client/vendor/mediapipe/face_landmarker.task'), num_faces=1))
def lms(path):
    im = cv2.imread(path); H, W = im.shape[:2]
    r = det.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(im, cv2.COLOR_BGR2RGB)))
    if not r.face_landmarks: return None
    return np.array([[q.x * W, q.y * H] for q in r.face_landmarks[0]])
KEY = [33, 133, 362, 263, 1, 4, 61, 291, 13, 14, 152, 10, 234, 454, 70, 300, 105, 334]  # 눈꼬리·코·입·턱·이마·볼·눈썹
def views(env, out):
    e = dict(os.environ, VIEWS_ONLY='front', W='1024', H='1024', **env)
    subprocess.run(['python3', PB, 'views', rd, out], env=e, check=True, stdout=subprocess.DEVNULL)
P = lms(photo); assert P is not None, 'no face in photo'
tmp = od + '_tmp'; views({'PX': '40', 'TOP': '-4'}, tmp)
c0 = json.load(open(tmp + '/cam.json'))
M = lms(tmp + '/front_지금.png'); assert M is not None, 'no face in render'
# 렌더 좌표 → 몸 좌표(u=x*PX, w=-y*PX 기준): 렌더 x = W/2 + u, y = Y0*PX + w
u = M[KEY, 0] - 512; w = M[KEY, 1] - c0['Y0'] * c0['PX']
A, _ = cv2.estimateAffinePartial2D(np.stack([u, w], 1).astype(np.float32), P[KEY].astype(np.float32), method=cv2.LMEDS)
sc = float(np.hypot(A[0, 0], A[1, 0])); rot = float(np.arctan2(A[1, 0], A[0, 0]))
env = {'PX': str(c0['PX'] * sc), 'ROT': str(rot), 'OX': str(A[0, 2]), 'OY': str(A[1, 2])}
views(env, od)
M2 = lms(od + '/front_지금.png')
err = np.linalg.norm(M2[KEY] - P[KEY], axis=1) if M2 is not None else None
print('scale', round(sc, 4), 'rot(deg)', round(np.degrees(rot), 2), 'PX', round(c0['PX'] * sc, 2), 'landmark err px', None if err is None else (round(float(err.mean()), 1), round(float(err.max()), 1)))

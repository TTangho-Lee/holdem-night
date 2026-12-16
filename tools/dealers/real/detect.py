import sys, json, numpy as np, cv2, mediapipe as mp
from mediapipe.tasks import python as mpt
from mediapipe.tasks.python import vision
det = vision.FaceLandmarker.create_from_options(vision.FaceLandmarkerOptions(base_options=mpt.BaseOptions(model_asset_path='/home/claude/holdem-night/client/vendor/mediapipe/face_landmarker.task'), num_faces=1))
im = cv2.imread(sys.argv[1]); h, w = im.shape[:2]
r = det.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(im, cv2.COLOR_BGR2RGB)))
L = [[q.x * w, q.y * h] for q in r.face_landmarks[0]]
json.dump(L, open(sys.argv[2], 'w')); print(len(L))
for x, y in L: cv2.circle(im, (int(x), int(y)), 2, (0, 0, 255), -1)
cv2.imwrite(sys.argv[2].replace('.json', '_viz.png'), im)

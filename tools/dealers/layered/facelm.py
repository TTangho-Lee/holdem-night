# 얼굴 사진의 MediaPipe 얼굴 점 478개 (픽셀 x, y): python3.11 facelm.py <img> <out.npy>
import sys, numpy as np, cv2, mediapipe as mp
from mediapipe.tasks import python as mpt
from mediapipe.tasks.python import vision
det = vision.FaceLandmarker.create_from_options(vision.FaceLandmarkerOptions(base_options=mpt.BaseOptions(model_asset_path='/home/claude/holdem-night/client/vendor/mediapipe/face_landmarker.task'), num_faces=1))
im = cv2.imread(sys.argv[1]); h, w = im.shape[:2]
r = det.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(im, cv2.COLOR_BGR2RGB)))
np.save(sys.argv[2], np.array([[q.x * w, q.y * h, q.z * w] for q in r.face_landmarks[0]]))

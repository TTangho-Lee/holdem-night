# segm.py 대신: 저장소의 hair_segmenter 로 사진의 머리카락 칸만 찾아 <v>_cls.png (머리=1) 를 만듦 (selfie_multiclass 모델을 못 받을 때)
import sys, numpy as np, cv2, mediapipe as mp
from mediapipe.tasks import python as mpt
from mediapipe.tasks.python import vision
seg = vision.ImageSegmenter.create_from_options(vision.ImageSegmenterOptions(base_options=mpt.BaseOptions(model_asset_path='/home/claude/holdem-night/client/vendor/mediapipe/hair_segmenter.tflite'), output_confidence_masks=True))
d = sys.argv[1]
for v in ('front', 'back', 'side'):
    im = cv2.imread(f'{d}/{v}.png'); r = seg.segment(mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(im, cv2.COLOR_BGR2RGB)))
    m = r.confidence_masks[-1].numpy_view() > 0.6
    m = cv2.erode(m.astype(np.uint8), np.ones((5, 5), np.uint8))  # 가장자리(배경·피부 섞임) 빼기
    cv2.imwrite(f'{d}/{v}_cls.png', m.astype(np.uint8)); print(v, int(m.sum()))

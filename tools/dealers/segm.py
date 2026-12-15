# Per-pixel classes for photos: 0 background, 1 hair, 2 body skin, 3 face skin, 4 clothes, 5 accessories
import sys, numpy as np, cv2, mediapipe as mp
from mediapipe.tasks import python as mpt
from mediapipe.tasks.python import vision
seg = vision.ImageSegmenter.create_from_options(vision.ImageSegmenterOptions(base_options=mpt.BaseOptions(model_asset_path='/home/user/dz/models/selfie_multiclass.tflite'), output_confidence_masks=True))
for f in sys.argv[1:]:
    im = cv2.imread(f)
    r = seg.segment(mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(im, cv2.COLOR_BGR2RGB)))
    C = np.stack([m.numpy_view().reshape(im.shape[:2]) for m in r.confidence_masks], -1)
    cls = C.argmax(-1).astype(np.uint8)
    cv2.imwrite(f[:-4] + '_cls.png', cls)
    pal = np.uint8([[40, 40, 40], [0, 0, 200], [120, 200, 255], [0, 255, 255], [200, 100, 0], [200, 0, 200]])
    cv2.imwrite(f[:-4] + '_clsv.jpg', (im * 0.4 + pal[cls] * 0.6).astype(np.uint8))
    print(f, np.bincount(cls.ravel(), minlength=6))

import sys, json, numpy as np, cv2, mediapipe as mp
from mediapipe.tasks import python as mpt
from mediapipe.tasks.python import vision
det = vision.PoseLandmarker.create_from_options(vision.PoseLandmarkerOptions(base_options=mpt.BaseOptions(model_asset_path='/home/user/dz/models/pose_landmarker_full.task'), output_segmentation_masks=True))
for f in sys.argv[1:]:
    im = cv2.imread(f); h, w = im.shape[:2]
    r = det.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(im, cv2.COLOR_BGR2RGB)))
    if not r.pose_landmarks: print(f, 'none'); continue
    L = [[p.x * w, p.y * h, p.visibility] for p in r.pose_landmarks[0]]
    seg = r.segmentation_masks[0].numpy_view().reshape(h, w)
    cv2.imwrite(f[:-4] + '_seg.png', (seg * 255).astype(np.uint8))
    json.dump(L, open(f[:-4] + '_pose.json', 'w'))
    v = im.copy()
    for i, (x, y, c) in enumerate(L): cv2.circle(v, (int(x), int(y)), 6, (0, 255, 0) if c > 0.5 else (0, 0, 255), -1); cv2.putText(v, str(i), (int(x) + 6, int(y)), 0, 0.5, (255, 0, 0), 1)
    cv2.imwrite(f[:-4] + '_posev.jpg', v)
    print(f, 'ok')

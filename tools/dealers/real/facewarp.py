# 사진(이미 마네킹 실루엣에 맞춘 것)의 얼굴을 마네킹 얼굴 위치로 휘어 맞춤: 양쪽 얼굴 랜드마크 차이를 부드러운 변위장으로 보간 (얼굴 둘레 밖은 그대로)
import numpy as np, cv2, os
_det = None
def _lm(im):
    global _det
    import mediapipe as mp
    from mediapipe.tasks import python as mpt
    from mediapipe.tasks.python import vision
    if _det is None:
        mp_ = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../../client/vendor/mediapipe/face_landmarker.task')
        _det = vision.FaceLandmarker.create_from_options(vision.FaceLandmarkerOptions(base_options=mpt.BaseOptions(model_asset_path=mp_), num_faces=1))
    H, W = im.shape[:2]; r = _det.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(im, cv2.COLOR_BGR2RGB)))
    return None if not r.face_landmarks else np.array([[q.x * W, q.y * H] for q in r.face_landmarks[0]])
def warp_face(img, ref):
    """img·ref 같은 크기. ref(마네킹 렌더)의 얼굴 자리로 img 의 얼굴을 옮긴 그림과 정보 문자열."""
    A, B = _lm(img), _lm(ref)
    if A is None or B is None: return img, 'face: 못 찾음'
    from scipy.interpolate import RBFInterpolator
    H, W = img.shape[:2]; k = 4
    idx = np.arange(0, 468, 3)
    D = A[idx] - B[idx]  # 마네킹 자리 → 사진에서 가져올 자리
    rb = RBFInterpolator(B[idx] / k, D, kernel='thin_plate_spline', smoothing=2.0)
    gy, gx = np.mgrid[0:H // k, 0:W // k]; G = np.stack([gx.ravel(), gy.ravel()], 1).astype(float)
    Dg = rb(G).reshape(H // k, W // k, 2)
    hull = np.zeros((H // k, W // k), np.uint8); cv2.fillConvexPoly(hull, cv2.convexHull((B / k).astype(np.int32)), 1)
    dist = cv2.distanceTransform(1 - hull, cv2.DIST_L2, 5); fw = np.clip(1 - dist / (90 / k), 0, 1); fw = fw * fw * (3 - 2 * fw)
    Dg *= fw[..., None]
    Dg = cv2.resize(Dg.astype(np.float32), (W, H), interpolation=cv2.INTER_LINEAR)
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    out = cv2.remap(img, xx + Dg[..., 0], yy + Dg[..., 1], cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    e0 = np.linalg.norm(A - B, axis=1).mean(); A2 = _lm(out); e1 = np.linalg.norm(A2 - B, axis=1).mean() if A2 is not None else -1
    return out, f'face: 랜드마크 차이 {e0:.1f}px → {e1:.1f}px'

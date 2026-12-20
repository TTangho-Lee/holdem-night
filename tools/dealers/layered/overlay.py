# 자세 잡은 몸 윤곽을 사진 위에 겹쳐 보기: python3 overlay.py <n> [geo npz] → /tmp/ov<n>.jpg
import sys, numpy as np, cv2
sys.path.insert(0, '/home/user/ly')
import mhbody, photocam, bake, gl
n = int(sys.argv[1]); geo = sys.argv[2] if len(sys.argv) > 2 else f'/home/user/ly/d{n}/head.npz'
t = mhbody.topology(); V = np.load(geo)['V']; si, sw, names = mhbody.weights()
Pp = photocam.posed(n, V, si, sw, names)
outs = []
for v in ('front', 'side', 'back'):
    cam = photocam.PhotoCam(n, v); img = cv2.imread(f'/home/user/dz/in/{n}/{v}.png')
    q, d = cam.proj(Pp)
    H, W = img.shape[:2]
    clip = np.stack([q[:, 0] / W * 2 - 1, 1 - q[:, 1] / H * 2, (d - d.min()) / (np.ptp(d) + 1) * 2 - 1, np.ones(len(q))], 1)
    a, tid = gl.raster(clip, t['T'], d[:, None], W, H)
    m = (tid >= 0).astype(np.uint8)
    cnt, _ = cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    o = img.copy(); cv2.drawContours(o, cnt, -1, (0, 255, 0), 2)
    outs.append(o)
cv2.imwrite(f'/tmp/ov{n}.jpg', cv2.resize(np.concatenate(outs, 1), None, fx=0.6, fy=0.6))

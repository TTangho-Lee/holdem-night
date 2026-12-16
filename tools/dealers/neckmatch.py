# 목 밑 경계: 그림체 몸 피부(한 톤, bodysty.json 의 skin)와 머리 텍스처의 목 피부색을 맞춤
# 머리 텍스처에서 F08 피부 자리(f08_skin.png)의 아래쪽 끝(= 머리 메시가 몸과 만나는 목 둘레)부터
# 위로 올라갈수록 원래 색으로 돌아가게(약 70칸/1024) 색 차이를 더함. 얼굴 두 벌(대체 얼굴, 사진 얼굴) 모두 같은 몸에 맞춤.
# 사용: neckmatch.py <n> <head in.jpg> <head out.jpg>
import sys, os, json, numpy as np, cv2
HERE = os.path.dirname(os.path.abspath(__file__))
ss = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))

def neckmatch(n, im):
    S = im.shape[0]; k = S / 1024
    SK = cv2.resize(cv2.imread(f'{HERE}/f08_skin.png', 0), (S, S)) > 127
    sh = max(1, int(6 * k)); dn = np.zeros_like(SK); dn[:-sh] = SK[sh:]
    yy = np.mgrid[0:S, 0:S][0]
    low = SK & ~dn & (yy > 0.49 * S)                       # 피부 자리의 아래쪽 가장자리 = 목 둘레
    band = cv2.dilate(low.astype(np.uint8), np.ones((int(41 * k) | 1,) * 2, np.uint8)).astype(bool) & SK
    lab = cv2.cvtColor(im[..., :3], cv2.COLOR_BGR2LAB).astype(np.float32); lab[..., 1:] -= 128
    body = np.array(json.load(open(f'{HERE}/bodysty.json'))['skin'][str(n)], np.float32)
    delta = body - np.median(lab[band], 0)
    dist = cv2.distanceTransform((~low).astype(np.uint8), cv2.DIST_L2, 5)
    reg = cv2.dilate(SK.astype(np.uint8), np.ones((int(9 * k) | 1,) * 2, np.uint8)).astype(bool) & (yy > 0.4 * S)
    w = np.where(reg, 1 - ss(0, 70 * k, dist), 0)
    w = cv2.GaussianBlur(w.astype(np.float32), (0, 0), 2 * k)
    lab += delta * w[..., None]
    lab[..., 1:] += 128
    out = im.copy(); out[..., :3] = cv2.cvtColor(np.clip(lab, 0, 255).astype(np.uint8), cv2.COLOR_LAB2BGR)
    return out, delta

if __name__ == '__main__':
    n, src, dst = sys.argv[1:4]
    im = cv2.imread(src, cv2.IMREAD_UNCHANGED)
    out, d = neckmatch(n, im)
    cv2.imwrite(dst, out, [cv2.IMWRITE_JPEG_QUALITY, 92])
    print(n, os.path.basename(src), 'delta', np.round(d, 1))

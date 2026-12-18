# 모자(베레모 등 dealer.json 의 hat 고리)를 실사풍 머리 모양에 다시 맞춤 (얼굴 묶음 전용):
# 원래 고리는 F08 머리에 맞춘 것이라 사진 얼굴 머리에서는 테두리가 눈썹 바로 위로 내려와 이마를 가로로 자름(머리가 고리 밖으로 나옴)
# → 테두리를 RIM 높이(이마 위 머리선 쪽)로 올리고, 그 높이 머리 둘레 + 여유로 테두리를 잡은 뒤 원래 고리들의 비율(부풂·기울기)을 그대로 따름
# 사용: hatfit.py <real 폴더> <dealer.json>   (RIM=167, PAD=0.6)
import sys, os, json, numpy as np
rd, dj = sys.argv[1:3]; RIM = float(os.environ.get('RIM', '167')); PAD = float(os.environ.get('PAD', '0.6'))
j = json.load(open(rd + '/body.json')); buf = open(rd + '/body.bin', 'rb').read()
o, nb = j['layout']['pos']; P = np.frombuffer(buf[o:o + nb], np.float32).reshape(-1, 3)
o, nb = j['layout']['si']; SI = np.frombuffer(buf[o:o + nb], np.uint16).reshape(-1, 4)
HI = j['bones'].index('Bip01_Head'); P = P[:14517] if len(P) > 14517 else P   # 덧붙인 장식(귀 등) 빼고 머리
d = json.load(open(dj)); hat = d.get('hat')
if not hat: sys.exit('모자 없음')
def ext(y, w=0.6):
    q = P[(np.abs(P[:, 1] - y) < w) & (np.abs(P[:, 0]) < 14)].astype(float); return float(q[:, 0].min()), float(q[:, 0].max()), float(q[:, 2].min()), float(q[:, 2].max())
x0, x1, z0, z1 = ext(RIM); cx, cz = (x0 + x1) / 2, (z0 + z1) / 2
rx, rf, rb = (x1 - x0) / 2 + PAD, z1 - cz + PAD, cz - z0 + PAD
h0 = hat[0]; out = []
for r in hat:  # 원래 테두리 대비 비율·높이차·중심 이동을 그대로
    dy = r[0] - h0[0]; k = r[1] / h0[1], r[2] / h0[2], r[3] / h0[3]
    out.append([round(RIM + dy, 2), round(rx * k[0], 2), round(rf * k[1], 2), round(rb * k[2], 2), round(cx + (r[4] - h0[4]), 2), round(cz + (r[5] - h0[5]), 2)])
# 위쪽 고리도 그 높이 머리보다 커야 함
for r in out:
    if r[0] < float(P[:, 1].max()):
        a, b_, c_, e = ext(r[0]); r[1] = round(max(r[1], max(-a + r[4], b_ - r[4]) + PAD), 2); r[2] = round(max(r[2], e - r[5] + PAD), 2); r[3] = round(max(r[3], r[5] - c_ + PAD), 2)
d['hat'] = out; json.dump(d, open(dj, 'w'), ensure_ascii=False)
print('모자 고리', out[0], '→ 꼭대기', out[-1][0])

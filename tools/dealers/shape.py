# Per-dealer outfit shapes (cm, Rocketbox bind units, standing with arms down) -> in/<n>/shape.json
import json, sys, numpy as np
P = np.fromfile('bk/b08/uv_body_pos.f32', np.float32).reshape(1024, 1024, 4)
Q = np.fromfile('bk/f08_body_pos.f32', np.float32).reshape(1024, 1024, 4)
pts = P[(P[..., 3] > 0) & (np.abs(Q[..., 0]) < 20) & (Q[..., 1] < 125)][:, :3]
def ext(y, w=1.2):
    s = pts[np.abs(pts[:, 1] - y) < w]
    return np.abs(s[:, 0]).max(), max(s[:, 2].max(), 0), max(-s[:, 2].min(), 0)
# 산타 모자: 눈썹·이마가 보이게 머리선 위에 얹음 (예전엔 163cm에서 시작해 눈썹까지 덮었음)
SANTA = [[166.2, 9.6, 10.8, 11.2, 0, -4.3], [169.7, 9.3, 10.4, 10.9, 0, -4.3], [173.6, 9.2, 10.3, 10.7, 0, -4.4], [175.4, 8.0, 8.8, 9.2, 0.3, -4.6], [179.7, 6.4, 6.8, 7.2, 1.2, -5.0], [184.2, 4.4, 4.5, 4.7, 2.8, -5.4], [188.0, 2.8, 2.8, 2.9, 5.2, -5.8], [189.6, 1.6, 1.6, 1.6, 8.2, -6.0], [188.8, 0.9, 0.9, 0.9, 11, -6.1], [186.6, 0.2, 0.2, 0.2, 12.8, -6.1]]
BERET = [[164.6, 9.6, 10.6, 11.4, 0.5, -4.5], [167, 11.6, 12.6, 13.4, 1, -4.7], [170, 12.6, 13.4, 14.2, 1.5, -5], [172.6, 11.4, 12, 12.8, 2, -5.2],
         [174.4, 8, 8.4, 8.8, 2.2, -5.3], [175.4, 4, 4.2, 4.4, 2.3, -5.3], [175.7, 0.3, 0.3, 0.3, 2.3, -5.3]]
D = {
  1: dict(arms=[9, 14], skirt=dict(top=108, hem=70, H=[23.5, 19.6, 21.5], p=1.3), hat=SANTA),
  2: dict(arms=[13, 20], skirt=dict(top=99, hem=77, H=[26, 22, 24], p=0.6)),
  3: dict(arms=[9, 12], skirt=dict(top=100, hem=1.5, H=[20, 15, 19], p=6, n=16)),
  4: dict(arms=[12, 18], skirt=dict(top=121, hem=1, H=[31, 33, 31], p=0.8, n=16)),
  5: dict(arms=[9, 12], skirt=dict(top=103, hem=73, H=[19.5, 12.5, 15], p=1.2)),
  6: dict(arms=[10, 13], skirt=dict(top=106, hem=57, H=[21, 13, 16.5], p=1.2, n=12)),
  7: dict(arms=[13, 20], skirt=dict(top=99, hem=76, H=[27, 23, 25], p=0.6)),
  8: dict(arms=[9, 12], skirt=dict(top=99, hem=3, H=[19, 14, 17], p=5, n=16)),
  9: dict(arms=[9, 12], skirt=dict(top=103, hem=73, H=[20.5, 14, 16], p=1.2), hat=BERET),
  10: dict(arms=[8, 10]),
}
for n in ([int(a) for a in sys.argv[1:]] or D):
    d = D[n]; out = {'arms': {'upper': d['arms'][0], 'fore': d['arms'][1], 'foreFwd': 0.1}}
    if 'skirt' in d:
        s = d['skirt']; N = s.get('n', 9); rings = []
        e0 = ext(s['top']); top = [e0[0] + 0.7, e0[1] + 0.7, e0[2] + 0.7]
        for i in range(N + 1):
            t = i / N; y = s['top'] + (s['hem'] - s['top']) * t
            r = [top[k] + (s['H'][k] - top[k]) * t ** s['p'] for k in range(3)]
            e = ext(y, abs(s['hem'] - s['top']) / N * 0.75 + 1); cl = 0.7 + 1.5 * min(1, t * 4)
            r = [max(r[k], e[k] + cl) for k in range(3)]
            rings.append([round(y, 2)] + [round(float(v), 2) for v in r] + [0, 0])
        y, rx, rf, rb = rings[-1][:4]
        rings.append([round(float(v), 2) for v in (y + 0.8, rx - 1.6, rf - 1.6, rb - 1.6)] + [0, 0])  # 단 안쪽으로 접힘
        out['skirt'] = rings
    if 'hat' in d: out['hat'] = d['hat']
    json.dump(out, open(f'in/{n}/shape.json', 'w'))
    print(n, json.dumps(out)[:300])

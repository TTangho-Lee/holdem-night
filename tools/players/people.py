# 사람마다 다른 값
import numpy as np
nz = lambda v: v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)
st = lambda x, a, b: np.clip((x - a) / (b - a), 0, 1)
def pole(*b):   # 머리를 한 바퀴 도는 빗질: 반대쪽 극에서 b 쪽 극으로 모임
    b = nz(np.array(b, float)); return lambda p, n, s: b - n * (n @ b)[:, None]
def to(*d): d = np.array(d, float); return lambda p, n, s: np.repeat(d[None], len(p), 0)
def mix(f, g, w):   # w(p) = 0 이면 f, 1 이면 g
    return lambda p, n, s: nz(f(p, n, s)) * (1 - w(p))[:, None] + nz(g(p, n, s)) * w(p)[:, None]
def SCALP(up=5.6, back=6., no=None):   # 얼굴(눈썹·수염)을 뺀 머리카락 자리. 눈 위 up cm 부터, 또는 눈보다 back cm 넘게 뒤. no: 뺄 곳
    return lambda c, u, J: ((c[:, 1] > J['LEye'][1] + up) | (c[:, 2] < J['LEye'][2] - back)) & ~EAR(c, J) & (~no(c, u) if no else True)
def EAR(c, J):   # 귀 (남자 귀가 더 큼): 여기에는 머리카락을 심지 않음
    e = J['LEye']; a, h, w = (-.9, 4.3, 2.9) if e[1] > 165 else (-1.5, 3.6, 2.2)
    return (np.abs(c[:, 0]) > 6.1) & (((c[:, 1] - e[1] - a) / h) ** 2 + ((c[:, 2] - e[2] + 9.) / w) ** 2 < 1)
LASH = lambda c, d: (np.abs(c[:, 1] - d['J']['LEye'][1]) < 1.6) & (c[:, 2] > d['J']['LEye'][2] + .3) & (np.abs(c[:, 0]) < 5.4)
tail = lambda x, y: (lambda c, u: (u[:, 0] > x) & (u[:, 1] < y))   # 묶은 머리·틀어 올린 머리가 있는 그림 칸 (오른쪽 아래)
swirl = lambda c: (lambda p, n, s: np.cross(nz(p - np.array(c)), np.array([0, .75, -.65])) + np.array([0, .15, 0]))
CFG = {
 # 갈색 물결 머리를 뒤로 넘김
 'Male_Adult_02': dict(atlas=dict(lo=(19, 13, 9), hi=(66, 48, 36), wave=.07, wavef=1.6), hair=dict(where=SCALP(), n=520, len=lambda p: 4.4 + 2.2 * st(p[:, 1], 168, 178), w=1.6, lift=.3, flow=mix(pole(0, -.45, -.9), pole(0, -.05, -1), lambda p: st(p[:, 2], 2, 8)), jit=.18, curl=.38, freq=5, seg=6, roll=.3, avoid=EAR)),
 # 금발을 당겨 묶음
 'Female_Adult_01': dict(bare='arm chest', blond=1, keep=LASH, atlas=dict(lo=(112, 77, 48), hi=(204, 164, 117), wave=.02, wavef=1., strands=100, thick=1.3), hair=[
    dict(where=SCALP(4.6, 7, tail(.47, .4)), n=360, len=lambda p: np.clip(np.linalg.norm(p - np.array([0, 165, -15.5]), axis=1) * .8, 3, 9), w=1.7, lift=.16, flow=pole(0, .12, -1), jit=.07, curl=.06, seg=6, roll=.12),
    dict(where=lambda c, u, J: tail(.47, .4)(c, u) & (c[:, 1] > 144), n=120, len=lambda p: 6 + 6 * st(p[:, 1], 145, 160), w=1.8, lift=.35, flow=to(0, -1, -.05), jit=.1, curl=.2, seg=6, roll=.3)]),
 # 아프로 곱슬
 'Male_Adult_04': dict(handa=.82, atlas=dict(lo=(19, 14, 11), hi=(62, 48, 40), wave=.17, wavef=4., strands=70), hair=dict(where=SCALP(6, 6), n=640, len=lambda p: 2.6 + .8 * st(p[:, 1], 170, 182), w=1.7, lift=.6, flow=pole(0, -.4, -.9), jit=1.6, curl=.9, freq=6, stand=1.1, seg=4, roll=.9, avoid=EAR)),
 # 짧은 금발을 위로 틀어 올림, 큰 고리 귀걸이
 'Female_Adult_04': dict(smile=.45, bare='chest', blond=1, keep=lambda c, d: LASH(c, d) | ((np.abs(c[:, 0]) > 6) & (c[:, 1] < 158.2)), atlas=dict(lo=(144, 104, 71), hi=(230, 196, 149), wave=.05, wavef=1.5, strands=96, thick=1.3), hair=[
    dict(where=SCALP(4.6, 7, tail(.64, .38)), n=360, len=lambda p: np.clip(np.linalg.norm(p - np.array([0, 170, -12.]), axis=1) * .75, 2.5, 7), w=1.6, lift=.2, flow=pole(0, .65, -.75), jit=.12, curl=.15, seg=5, roll=.2),
    dict(where=lambda c, u, J: tail(.64, .38)(c, u), n=120, len=lambda p: 4.5, w=1.5, lift=.45, flow=swirl((0, 170.5, -15.5)), jit=.5, curl=.4, seg=5, roll=.4)]),
 # 갈색 곱슬
 'Male_Adult_06': dict(smile=.3, bare='arm', atlas=dict(lo=(42, 27, 17), hi=(106, 75, 53), wave=.1, wavef=2.1, strands=74), hair=dict(where=SCALP(), n=590, len=lambda p: 4.2 + 1.4 * st(p[:, 1], 168, 178) + 1. * st(-p[:, 1], -167, -161), w=1.8, lift=.5, flow=mix(pole(0, -.5, -.85), pole(0, -.05, -1), lambda p: st(p[:, 2], 2, 8)), jit=.32, curl=.75, freq=5, seg=6, roll=.4, grav=.2, free=.3, avoid=EAR)),
 # 앞머리 + 뒤로 묶은 머리
 'Female_Adult_12': dict(smile=.5, brow=.0, bare='leg chest', keep=LASH, atlas=dict(lo=(30, 15, 9), hi=(76, 45, 32), wave=.02, wavef=1., strands=96, thick=1.3), hair=[
    dict(where=lambda c, u, J: SCALP(4, 7.5, tail(.44, .35))(c, u, J) & (c[:, 2] < np.where(np.abs(c[:, 0]) > 5.5, 3.2, -1.5)), n=340, len=lambda p: np.clip(np.linalg.norm(p - np.array([0, 163, -15.]), axis=1) * .8, 3, 9), w=1.7, lift=.2, flow=pole(0, .05, -1), jit=.07, curl=.06, seg=6, roll=.12),
    dict(where=lambda c, u, J: (c[:, 1] > 167.2) & (c[:, 2] > -5) & (np.abs(c[:, 0]) < 7.5), n=150, len=lambda p: np.clip((p[:, 1] - 163.2) * 1.05 + (3 - p[:, 2]) * .5, 3, 11), w=1.5, lift=.35, flow=lambda p, n, s: pole(0, -.75, .65)(p, n, s) * np.array([.5, 1, 1]), jit=.05, curl=.05, seg=6, roll=.1),
    dict(where=lambda c, u, J: tail(.44, .35)(c, u) & (c[:, 1] > 138), n=120, len=lambda p: 6 + 6 * st(p[:, 1], 140, 156), w=1.8, lift=.35, flow=to(0, -1, -.05), jit=.1, curl=.2, seg=6, roll=.3)]),
 # 검은 긴 머리를 낮게 묶음
 'Male_Adult_09': dict(bare='arm', atlas=dict(lo=(11, 9, 9), hi=(50, 44, 41), wave=.02, wavef=1., strands=96, thick=1.3), hair=[
    dict(where=lambda c, u, J: SCALP(6.2, 7)(c, u, J) & ~((c[:, 2] < -8.5) & (c[:, 1] < 160)), n=380, len=lambda p: np.clip(np.linalg.norm(p - np.array([0, 160, -10.]), axis=1) * .8, 3, 10), w=1.7, lift=.15, flow=mix(pole(0, -.4, -.9), pole(0, -.05, -1), lambda p: st(p[:, 2], 2, 8)), jit=.05, curl=.05, seg=6, roll=.12),
    dict(where=lambda c, u, J: (c[:, 2] < -8.5) & (c[:, 1] < 160) & (c[:, 1] > 147), n=110, len=lambda p: 5 + 5 * st(p[:, 1], 147, 158), w=1.7, lift=.3, flow=to(0, -1, -.1), jit=.1, curl=.15, seg=6, roll=.3)]),
 # 적갈색 긴 머리
 'Female_Adult_15': dict(hue=1, smile=.42, bare='chest leg', keep=LASH, atlas=dict(lo=(68, 40, 25), hi=(152, 98, 63), wave=.05, wavef=1.3, strands=92, thick=1.3), hair=[
    dict(where=lambda c, u, J: SCALP(4.8, 7)(c, u, J) & (c[:, 1] > 158), n=300, len=lambda p: 11., w=2.0, lift=.3, flow=lambda p, n, s: mix(pole(0, -.05, -1), to(0, -1, -.25), lambda q: st(-q[:, 2], 2, 10))(p, n, s), jit=.07, curl=.1, seg=6, roll=.15),
    dict(where=lambda c, u, J: SCALP(4.8, 7)(c, u, J) & (c[:, 1] <= 160) & (c[:, 1] > 134), n=260, len=lambda p: 8 + 6 * st(p[:, 1], 134, 155), w=2.1, lift=.45, flow=to(0, -1, -.12), jit=.1, curl=.25, seg=5, roll=.25)]),
 # 아주 짧은 머리
 'Male_Adult_12': dict(smile=.55, brow=.06, atlas=dict(lo=(11, 9, 8), hi=(44, 35, 31), wave=.14, wavef=3., strands=34, thick=2.4), hair=dict(where=SCALP(6.2, 7.5), n=900, lo=.4, len=lambda p: .75, w=.95, lift=.2, flow=pole(0, -.3, -1), jit=1.2, curl=.3, stand=.9, seg=2, roll=.8)),
 # 짧은 금발 스포츠머리
 'Male_Adult_16': dict(bare='arm', blond=1, atlas=dict(lo=(128, 98, 62), hi=(206, 170, 122), wave=.03, wavef=1., strands=26, thick=2.2, spread=.15, tipk=.1), hair=[
    dict(where=lambda c, u, J: SCALP(8.6, 7.5)(c, u, J) & (c[:, 1] > 172), n=1000, lo=.4, len=lambda p: .7 + 1.3 * st(p[:, 1], 173, 179), w=.8, lift=.2, flow=mix(pole(0, -.8, -.5), pole(.12, .3, 1), lambda p: st(p[:, 1], 172, 177)), jit=.3, curl=.1, stand=.55, seg=2, roll=.4)]),
}

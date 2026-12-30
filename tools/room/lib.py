"""Blender(pip bpy)로 방을 만들 때 쓰는 재질과 모양. 좌표는 벽 기준: u 오른쪽(보는 사람에게), v 위, d 벽에서 방 안쪽으로 (m)"""
import bpy, bmesh, math, random, os
import numpy as np
from mathutils import Matrix, Vector
ART = os.environ.get('ROOM_ART', 'bake/art')
R = 5.5; HC = 3.45   # 벽까지 거리, 천장 높이
WALLS = {'front': 0, 'left': math.pi / 2, 'back': math.pi, 'right': -math.pi / 2}
class Ctx: M = Matrix.Identity(4); col = None; tag = ''
C = Ctx()
def wall(name):
    a = WALLS[name]; C.M = Matrix.Rotation(a, 4, 'Z') @ Matrix.Translation((0, R, 0)); return C
def world(): C.M = Matrix.Identity(4)
def P(u, v, d): return (u, -d, v)   # 벽 좌표 → 벽 안에서의 xyz
def put(o, mat=None, smooth=False, tag=None):
    bpy.context.scene.collection.objects.link(o) if o.name not in bpy.context.scene.collection.objects else None
    o.matrix_world = C.M @ o.matrix_world
    if mat is not None: o.data.materials.clear(); o.data.materials.append(mat)
    if smooth and o.type == 'MESH': o.data.polygons.foreach_set('use_smooth', [True] * len(o.data.polygons))
    t = tag or C.tag
    if t: o['tag'] = t
    return o
def mesh(name, V, F, uv=None):
    m = bpy.data.meshes.new(name); m.from_pydata([tuple(v) for v in V], [], [tuple(f) for f in F]); m.update()
    if uv is not None: l = m.uv_layers.new(name='UVMap'); l.data.foreach_set('uv', np.asarray([uv[i] for f in F for i in f], np.float32).ravel())
    return bpy.data.objects.new(name, m)
def bevel(o, w, seg=2):
    if w > 0: m = o.modifiers.new('b', 'BEVEL'); m.width = w; m.segments = seg; m.limit_method = 'ANGLE'; m.angle_limit = .6; o.data.polygons.foreach_set('use_smooth', [True] * len(o.data.polygons)); n = o.modifiers.new('n', 'WEIGHTED_NORMAL'); n.keep_sharp = True
    return o
def box(u0, u1, v0, v1, d0, d1, mat, bev=.004, seg=2, name='box'):
    V = [P(u, v, d) for d in (d0, d1) for v in (v0, v1) for u in (u0, u1)]
    F = [(0, 2, 3, 1), (4, 5, 7, 6), (0, 1, 5, 4), (2, 6, 7, 3), (0, 4, 6, 2), (1, 3, 7, 5)]
    F = [f[::-1] for f in F]
    return put(bevel(mesh(name, V, F), min(bev, abs(u1 - u0) / 2.2, abs(v1 - v0) / 2.2, abs(d1 - d0) / 2.2), seg), mat)
def quad(u0, u1, v0, v1, d, mat, name='quad'):
    return put(mesh(name, [P(u0, v0, d), P(u1, v0, d), P(u1, v1, d), P(u0, v1, d)], [(0, 1, 2, 3)], [(0, 0), (1, 0), (1, 1), (0, 1)]), mat)
def lathe(prof, u, v, d, mat, n=40, sq=0, name='lathe', rot=0, flat=1.0, close=False):
    """prof: [(반지름, 높이)]. sq: 0 둥근 병 ~ 1 네모 병, flat: 앞뒤 두께 비율"""
    V, F = [], []; m = len(prof)
    for r, h in prof:
        for i in range(n):
            a = i / n * math.tau; c, s = math.cos(a), math.sin(a); k = 1 + sq * ((abs(c) ** 6 + abs(s) ** 6) ** (-1 / 6) - 1) if r > .02 or sq > .9 else 1
            x, y = r * k * c, r * k * s * flat; V.append((x * math.cos(rot) - y * math.sin(rot) + u, x * math.sin(rot) + y * math.cos(rot) - d, h + v))
    for j in range(m - 1):
        for i in range(n): a, b = j * n + i, j * n + (i + 1) % n; F.append((a, b, b + n, a + n))
    if prof[0][0] > 1e-5: F.append(tuple(range(n - 1, -1, -1)))
    if close or prof[-1][0] > 1e-5: F.append(tuple(range((m - 1) * n, m * n)))
    return put(mesh(name, V, F), mat, True)
def tube(pts, r, mat, cyc=False, name='tube', res=3):
    c = bpy.data.curves.new(name, 'CURVE'); c.dimensions = '3D'; c.bevel_depth = r; c.bevel_resolution = res; c.use_fill_caps = True
    for L in (pts if isinstance(pts[0][0], (list, tuple)) else [pts]):
        s = c.splines.new('POLY'); s.points.add(len(L) - 1)
        for q, p in zip(s.points, L): q.co = (*P(*p), 1)
        s.use_cyclic_u = cyc
    o = bpy.data.objects.new(name, c); return put(o, mat)
def light(kind, u, v, d, watt, col, size=.05, to=None, spot=None, sy=None, blend=.5):
    l = bpy.data.lights.new('L', kind); l.energy = watt; l.color = col
    if kind == 'AREA': l.size = size; l.shape = 'RECTANGLE' if sy else 'SQUARE'; l.size_y = sy or size
    else: l.shadow_soft_size = size
    if spot: l.spot_size = spot; l.spot_blend = blend
    o = bpy.data.objects.new('L', l); o.location = P(u, v, d)
    if to: o.rotation_euler = (Vector(P(*to)) - o.location).to_track_quat('-Z', 'Y').to_euler()
    o.matrix_world = Matrix.LocRotScale(o.location, o.rotation_euler, None); put(o); o.visible_camera = False; return o

# ---------- 재질 ----------
class Mat:
    def __init__(s, name): s.m = bpy.data.materials.new(name); s.m.use_nodes = True; s.t = s.m.node_tree; s.p = s.t.nodes['Principled BSDF']; s.out = s.t.nodes['Material Output']
    def n(s, kind, _v=None, **kw):
        x = s.t.nodes.new('ShaderNode' + kind)
        for k, v in (_v or {}).items(): setattr(x, k, v)
        for k, v in kw.items():
            i = x.inputs[int(k[1:])] if k[0] == '_' and k[1:].isdigit() else x.inputs[k.replace('_', ' ')]; s.set(i, v)
        return x
    def set(s, i, v):
        if hasattr(v, 'links') or hasattr(v, 'is_output'): s.t.links.new(v, i)
        else:
            if isinstance(v, (tuple, list)) and len(v) == 3 and i.type == 'RGBA': v = (*v, 1)
            i.default_value = v
    def __call__(s, **kw):
        for k, v in kw.items(): s.set(s.p.inputs[k.replace('_', ' ')], v)
        return s
    def ramp(s, fac, stops, mode='LINEAR'):
        r = s.t.nodes.new('ShaderNodeValToRGB'); e = r.color_ramp.elements; r.color_ramp.interpolation = mode
        while len(e) < len(stops): e.new(.5)
        for q, (p, c) in zip(e, stops): q.position = p; q.color = (*c, 1) if len(c) == 3 else c
        s.set(r.inputs[0], fac); return r.outputs[0]
    def math(s, op, a, b=0, c=0): x = s.t.nodes.new('ShaderNodeMath'); x.operation = op; [s.set(x.inputs[i], v) for i, v in enumerate((a, b, c))]; return x.outputs[0]
    def mix(s, f, a, b, mode='MIX'):
        x = s.t.nodes.new('ShaderNodeMix'); x.data_type = 'RGBA'; x.blend_type = mode; s.set(x.inputs[0], f); s.set(x.inputs[6], a); s.set(x.inputs[7], b); return x.outputs[2]
    def bump(s, h, dist=.002, st=1, nrm=None): x = s.n('Bump', Height=h, Distance=dist, Strength=st); nrm and s.set(x.inputs['Normal'], nrm); return x.outputs[0]
    def noise(s, vec, scale, detail=4, rough=.55, dist=0): return s.n('TexNoise', Vector=vec, Scale=scale, Detail=detail, Roughness=rough, Distortion=dist).outputs[0]
    def isl(s): return s.n('NewGeometry').outputs['Random Per Island']
def srgb(h): c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]; return tuple(x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in c)
_cache = {}
def memo(f):
    def g(*a, **k):
        q = (f.__name__, a, tuple(k.items()))
        if q not in _cache: _cache[q] = f(*a, **k).m
        return _cache[q]
    return g
@memo
def wood(axis='u', dark='#1d0f08', mid='#4a2814', lite='#7a4823', rough=.42, gloss=.25, wear=.25, scale=1.):
    """축(axis) 방향으로 결이 흐르는 칠한 나무. 물건마다(떨어진 조각마다) 다른 판에서 잘라 낸 것처럼"""
    m = Mat('wood'); tc = m.n('TexCoord').outputs['Object']; r = m.isl(); ob = m.n('ObjectInfo').outputs['Random']
    q = m.math('ADD', m.math('MULTIPLY', r, 37.), m.math('MULTIPLY', ob, 91.)); off = m.n('CombineXYZ', X=q, Y=m.math('MULTIPLY', q, 1.7), Z=m.math('MULTIPLY', q, .6)).outputs[0]
    v = m.n('VectorMath', _1=off, _0=tc).outputs[0]
    s = {'u': (1, 9, 9), 'v': (9, 9, 1), 'd': (9, 1, 9)}[axis]; v1 = m.n('Mapping', Vector=v, Scale=tuple(x * scale for x in s)).outputs[0]
    warp = m.noise(v1, .55, 2, .5); rings = m.math('ADD', m.math('MULTIPLY', warp, 9.), m.math('MULTIPLY', m.noise(v1, 2.2, 3, .55), 1.2))
    ring = m.math('PINGPONG', rings, 1.); ring = m.math('POWER', ring, 1.5)
    fine = m.noise(m.n('Mapping', Vector=v, Scale=tuple((22 if x > 1 else 1.3) * scale for x in s)).outputs[0], 6, 5, .65)
    pore = m.noise(m.n('Mapping', Vector=v, Scale=tuple((60 if x > 1 else 3) * scale for x in s)).outputs[0], 9, 3, .6)
    f = m.math('ADD', m.math('MULTIPLY', ring, .5), m.math('MULTIPLY', fine, .62)); f = m.math('SUBTRACT', f, .08)
    col = m.ramp(f, [(.12, srgb(dark)), (.45, srgb(mid)), (.85, srgb(lite))]); col = m.mix(m.ramp(pore, [(.36, (1, 1, 1)), (.47, (0, 0, 0))]), col, srgb(dark))
    col = m.mix(1., col, m.ramp(r, [(0, (.72, .72, .72)), (1, (1.18, 1.12, 1.05))]), 'MULTIPLY')
    wr = m.noise(tc, 3.1, 6, .68); wm = m.ramp(wr, [(.56, (0, 0, 0)), (.75, (1, 1, 1))]); col = m.mix(m.math('MULTIPLY', wm, wear), col, srgb(lite))
    ro = m.math('ADD', rough, m.math('MULTIPLY', m.math('SUBTRACT', wr, .5), .45)); return m(Base_Color=col, Roughness=ro, Normal=m.bump(m.math('ADD', fine, m.math('MULTIPLY', pore, .6)), .0011, .6), Coat_Weight=gloss, Coat_Roughness=.22)
@memo
def paint(hexc, rough=.5, coat=0., bump=.0006, chip=.0):
    m = Mat('paint'); tc = m.n('TexCoord').outputs['Object']; n = m.noise(tc, 9, 6, .62); c = srgb(hexc); d = tuple(x * .55 for x in c)
    col = m.mix(m.ramp(n, [(.35, (1, 1, 1)), (.62, (0, 0, 0))]), c, d); return m(Base_Color=col, Roughness=m.math('ADD', rough - .1, m.math('MULTIPLY', n, .25)), Normal=m.bump(m.noise(tc, 60, 3), bump), Coat_Weight=coat, Coat_Roughness=.15)
@memo
def metal(hexc='#b08a4a', rough=.28):
    m = Mat('metal'); tc = m.n('TexCoord').outputs['Object']; n = m.noise(tc, 14, 6, .65); c = srgb(hexc)
    return m(Base_Color=m.mix(m.ramp(n, [(.42, (0, 0, 0)), (.72, (1, 1, 1))]), c, tuple(x * .35 for x in c)), Metallic=1., Roughness=m.math('ADD', rough - .12, m.math('MULTIPLY', n, .3)))
@memo
def glass(tint=(1, 1, 1), rough=.0, ior=1.5):
    m = Mat('glass'); return m(Base_Color=tint, Transmission_Weight=1., Roughness=rough, IOR=ior)
@memo
def liquid(tint): m = Mat('liquid'); return m(Base_Color=tint, Transmission_Weight=1., Roughness=0., IOR=1.36)
@memo
def image(name, rough=.6, coat=0., gain=1., emit=0.):
    m = Mat('img'); t = m.n('TexImage', {'image': bpy.data.images.load(os.path.abspath(f'{ART}/{name}.png'), check_existing=True)}, Vector=m.n('UVMap').outputs[0]).outputs[0]
    if gain != 1: t = m.mix(1., t, (gain, gain, gain), 'MULTIPLY')
    m(Base_Color=t, Roughness=rough, Coat_Weight=coat, Coat_Roughness=.05); return m(Emission_Color=t, Emission_Strength=emit) if emit else m
@memo
def emit(col, k): m = Mat('emit'); e = m.n('Emission', Color=col, Strength=k); m.t.links.new(e.outputs[0], m.out.inputs[0]); return m
@memo
def mirror():
    m = Mat('mirror'); tc = m.n('TexCoord').outputs['Object']; n = m.noise(tc, 2.4, 8, .7); s = m.noise(tc, 38, 4, .7); age = m.ramp(m.math('ADD', m.math('MULTIPLY', n, .75), m.math('MULTIPLY', s, .3)), [(.5, (0, 0, 0)), (.68, (1, 1, 1))])
    return m(Base_Color=m.mix(age, (.30, .24, .175), (.030, .021, .014)), Metallic=1., Roughness=m.math('ADD', .05, m.math('MULTIPLY', age, .3)))
@memo
def cloth(hexc, sheen=.8, rough=.9):
    m = Mat('cloth'); tc = m.n('TexCoord').outputs['Object']; n = m.noise(tc, 5, 5, .6); c = srgb(hexc)
    return m(Base_Color=m.mix(n, tuple(x * .55 for x in c), tuple(x * 1.35 for x in c)), Roughness=rough, Sheen_Weight=sheen, Sheen_Roughness=.35, Sheen_Tint=tuple(min(1, x * 5 + .08) for x in c), Normal=m.bump(m.noise(tc, 420, 2), .0008))
@memo
def brickmat():
    m = Mat('brick'); tc = m.n('TexCoord').outputs['Object']; r = m.isl(); a = m.noise(tc, 11, 8, .68); b = m.noise(tc, 70, 5, .7); big = m.noise(tc, .75, 3, .5)
    col = m.ramp(r, [(0, srgb('#4b2318')), (.18, srgb('#7a3a26')), (.38, srgb('#8c4a31')), (.56, srgb('#69301f')), (.74, srgb('#9a5b41')), (.88, srgb('#54312a')), (1, srgb('#3a2620'))], 'CONSTANT')
    col = m.mix(m.ramp(a, [(.3, (0, 0, 0)), (.7, (1, 1, 1))]), m.mix(1., col, (.62, .6, .6), 'MULTIPLY'), m.mix(1., col, (1.18, 1.12, 1.08), 'MULTIPLY'))
    col = m.mix(m.math('MULTIPLY', m.ramp(b, [(.58, (0, 0, 0)), (.72, (1, 1, 1))]), .45), col, srgb('#b59a84')); col = m.mix(m.ramp(big, [(.38, (.45, .45, .45)), (.62, (0, 0, 0))]), col, srgb('#2a1a15'))
    h = m.math('ADD', m.math('MULTIPLY', a, 1.), m.math('MULTIPLY', b, .5)); return m(Base_Color=col, Roughness=.88, Normal=m.bump(h, .006, .9))
@memo
def mortar():
    m = Mat('mortar'); tc = m.n('TexCoord').outputs['Object']; a = m.noise(tc, 40, 6, .7); return m(Base_Color=m.mix(a, srgb('#4a4039'), srgb('#8d8073')), Roughness=.95, Normal=m.bump(a, .006))

def bricks(u0, u1, v0, v1, holes=(), seed=1, w=.215, h=.066, g=.011, name='bricks'):
    """진짜 벽돌을 한 장씩 쌓음 (모서리가 깨지고 조금씩 튀어나오게). holes: 문·거울 뒤처럼 안 보이는 곳은 뺌"""
    rnd = np.random.RandomState(seed); V, F = [], []; row = 0; v = v0
    prof = [(-.5, -.012), (-.5, 0), (-.485, .006), (-.32, .0075), (0, .008), (.32, .0075), (.485, .006), (.5, 0), (.5, -.012)]
    pv = [(-.5, -.012), (-.5, 0), (-.46, .006), (0, .008), (.46, .006), (.5, 0), (.5, -.012)]
    while v < v1:
        u = u0 - (w + g) * (.5 if row % 2 else 0) - rnd.rand() * .01
        while u < u1:
            a, b = max(u, u0), min(u + w, u1); c, d = v, min(v + h, v1)
            if b - a > .02 and d - c > .02 and not any(a > H[0] and b < H[1] and c > H[2] and d < H[3] for H in holes):
                cu, cv = (a + b) / 2, (c + d) / 2; W, H_ = b - a, d - c; base = len(V); out = rnd.normal(0, .0028) + (.006 if rnd.rand() < .06 else 0); tu, tv = rnd.normal(0, .012, 2); rz = rnd.normal(0, .006)
                chip = rnd.rand(4) ** 3 * .012
                for j, (y, dy) in enumerate(pv):
                    for i, (x, dx) in enumerate(prof):
                        e = min(dx, dy); uu, vv = x * W, y * H_; k = chip[(x > 0) * 2 + (y > 0)] * max(0, abs(x) * 2 - .82) * max(0, abs(y) * 2 - .5) * 10
                        dd = e + out + uu * tu + vv * tv + rnd.normal(0, .0007) - k; uu += rnd.normal(0, .0012) - math.copysign(k * .8, x); vv += rnd.normal(0, .0009) - math.copysign(k * .5, y)
                        V.append(P(cu + uu - vv * rz, cv + vv + uu * rz, dd))
                n = len(prof)
                for j in range(len(pv) - 1):
                    for i in range(n - 1): q = base + j * n + i; F.append((q, q + 1, q + 1 + n, q + n))
            u += w + g
        v += h + g; row += 1
    quad(u0, u1, v0, v1, -.004, mortar(), 'mortar'); return put(mesh(name, V, F), brickmat(), True)
def panels(u0, u1, v0=0., v1=1.02, n=None, mat=None, seed=0):
    """나무 판자 아래벽(징두리): 걸레받이, 세로대, 들어간 판, 윗대"""
    W = dict(dark='#120a06', mid='#33190c', lite='#552e16', rough=.4, gloss=.3); mu, mv = mat or wood('u', **W), wood('v', **W)
    n = n or max(1, round((u1 - u0) / .62)); s = (u1 - u0) / n; k = .05
    box(u0, u1, v0, v0 + .15, 0, .032, mu, .008, 3); box(u0, u1, v0 + .15, v0 + .165, 0, .024, mu, .006); box(u0, u1, v0 + .165, v0 + .25, 0, .02, mu, .003); box(u0, u1, v1 - .13, v1 - .035, 0, .02, mu, .003)
    box(u0, u1, v1 - .035, v1, 0, .058, mu, .012, 3); box(u0, u1, v1 - .055, v1 - .035, 0, .036, mu, .008, 3)
    for i in range(n + 1): c = u0 + i * s; box(max(u0, c - k), min(u1, c + k), v0 + .25, v1 - .13, 0, .02, mv, .003)
    for i in range(n):
        a, b = u0 + i * s + k, u0 + (i + 1) * s - k; box(a, b, v0 + .25, v1 - .13, -.004, .004, mv, 0)
        box(a + .035, b - .035, v0 + .285, v1 - .165, 0, .016, mv, .011, 3)
def frame(u, v, w, h, img, fr=.045, d=.032, mat=None, glass_=True, mount=0, tilt=0):
    mat = mat or wood('u', dark='#0d0806', mid='#24140c', lite='#3d2415', rough=.35, gloss=.5); mv = wood('v', dark='#0d0806', mid='#24140c', lite='#3d2415', rough=.35, gloss=.5) if mat.name.startswith('wood') else mat
    a, b, c, e = u - w / 2, u + w / 2, v - h / 2, v + h / 2
    box(a - fr, b + fr, e, e + fr, 0, d, mat, .008, 3); box(a - fr, b + fr, c - fr, c, 0, d, mat, .008, 3); box(a - fr, a, c, e, 0, d, mv, .008, 3); box(b, b + fr, c, e, 0, d, mv, .008, 3)
    if mount: quad(a, b, c, e, .0175, paint('#cfc3a8', .9)); a += mount; b -= mount; c += mount; e -= mount
    quad(a, b, c, e, .019, image(img, .25 if glass_ else .7, .6 if glass_ else 0.))
def sconce(u, v, watt=9):
    """놋쇠 벽등 + 우윳빛 유리 갓"""
    br = metal('#a27a3c', .3); lathe([(.0, 0), (.055, 0), (.055, .012), (.045, .02), (.0, .02)], 0, 0, 0, br).matrix_world = C.M @ Matrix.Translation(P(u, v, 0)) @ Matrix.Rotation(math.pi / 2, 4, 'X')
    tube([(u, v, .02), (u, v - .015, .07), (u, v - .005, .115), (u, v + .03, .13)], .008, br); lathe([(.018, 0), (.03, .012), (.03, .03), (.02, .035)], u, v + .03, .13, br)
    m = Mat('shade'); m(Base_Color=(1, .93, .82), Transmission_Weight=.35, Roughness=.55, Emission_Color=(1, .58, .25), Emission_Strength=2.2, IOR=1.2)
    lathe([(.028, .0), (.05, .02), (.066, .06), (.07, .1), (.074, .13), (.071, .13), (.066, .1), (.06, .06), (.045, .025), (.02, .006)], u, v + .055, .13, m.m, close=False)
    light('POINT', u, v + .14, .13, watt, (1, .62, .32), .04); light('POINT', u, v + .30, .15, watt * .35, (1, .62, .32), .05)
def piclight(u, v, w, watt=4):
    br = metal('#8d6b38', .32); tube([(u, v, 0), (u, v + .05, .05), (u, v + .045, .13)], .006, br); lathe([(.0, -w / 2), (.018, -w / 2), (.018, w / 2), (.0, w / 2)], 0, 0, 0, br, 16).matrix_world = C.M @ Matrix.Translation(P(u, v + .04, .14)) @ Matrix.Rotation(math.pi / 2, 4, 'Y')
    light('AREA', u, v + .018, .14, watt, (1, .7, .42), w * .9, (u, v - .6, 0), sy=.03)

"""방 그림 굽기:  <bpy 파이썬> tools/room/make.py <나갈 폴더> <front|left|right|back|ceil|front_b|right_b|geo> [가로 화소] [표본 수] [자를 곳 0~1: x0 x1 y0 y1]
  geo 는 그리지 않고 단순한 입체(room.bin 재료)만 씀"""
import sys, os, json, time; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from scene import *
OUT, WHAT = sys.argv[1], sys.argv[2]; W = int(sys.argv[3]) if len(sys.argv) > 3 else 1024; SPP = int(sys.argv[4]) if len(sys.argv) > 4 else 64; CROP = [float(x) for x in sys.argv[5:9]] if len(sys.argv) > 8 else None
os.makedirs(OUT, exist_ok=True); bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; t0 = time.time()
wd = bpy.data.worlds.new('w'); sc.world = wd; wd.use_nodes = True; wd.node_tree.nodes['Background'].inputs[0].default_value = (0, 0, 0, 1)
lights_all(); fill(); front(); left(); right(); back(); print('만들기 %.1f초' % (time.time() - t0))
S = px.S
if WHAT == 'geo': json.dump(dict(V=S['V'], I=S['I'], T=S['T'], G=S['G'], eye=px.EYE, plane=px.PLANE, beams=BEAMS, HC=HC, props=px.PROPS), open(f'{OUT}/geo.json', 'w')); print('점', len(S['V']), '삼각형', len(S['I'])); sys.exit()
sc.render.engine = 'CYCLES'; y = sc.cycles; y.device = 'CPU'; y.samples = SPP; y.use_adaptive_sampling = True; y.adaptive_threshold = .015; y.use_denoising = True; y.denoiser = 'OPENIMAGEDENOISE'; y.max_bounces = 14; y.transmission_bounces = 12; y.glossy_bounces = 5; y.diffuse_bounces = 4; y.transparent_max_bounces = 8; y.caustics_reflective = False; y.caustics_refractive = False; y.sample_clamp_indirect = 6; y.blur_glossy = .5; y.use_light_tree = True
v = sc.view_settings; v.view_transform = 'AgX'; v.look = 'AgX - Medium High Contrast' if 'AgX - Medium High Contrast' in [l.name for l in v.bl_rna.properties['look'].enum_items] else 'None'; v.exposure = float(os.environ.get('EXPO', '0')); r = sc.render; r.image_settings.file_format = 'PNG'; r.image_settings.color_depth = '16'; r.image_settings.color_mode = 'RGB'
w = WHAT.split('_')[0]; B = WHAT.endswith('_b'); cam = bpy.data.cameras.new('c'); co = bpy.data.objects.new('c', cam); sc.collection.objects.link(co); sc.camera = co; cam.sensor_width = 36; cam.sensor_fit = 'HORIZONTAL'; cam.clip_start = .05
if WHAT == 'ceil': world(); C.tag = 'x'; light('AREA', 0, 1.6, 0, 60, (1, .74, .5), 5, (0, 4, 0)); PW = 12.0; D = HC - 1.3; cam.lens = 36 * D / PW; co.matrix_world = Matrix.Translation((0, 0, 1.3)) @ Matrix.Rotation(math.pi, 4, 'X'); r.resolution_x = r.resolution_y = W
else:
    (eu, ev, ed), (u0, u1, v0, v1) = px.EYE[w], px.PLANE; PW = u1 - u0; cam.lens = 36 * ed / PW; cam.shift_x = ((u0 + u1) / 2 - eu) / PW; cam.shift_y = ((v0 + v1) / 2 - ev) / PW; wall(w); co.matrix_world = C.M @ Matrix.Translation(P(eu, ev, ed)) @ Matrix.Rotation(math.pi / 2, 4, 'X'); r.resolution_x = W; r.resolution_y = round(W * (v1 - v0) / PW)
if B and not CROP: # 병·우승컵만 따로 찍는 넓이 (벽 면 위에서)
    b0, b1, b2, b3 = px.PROPS[w]; CROP = [(b0 - u0) / PW, (b1 - u0) / PW, (b2 - v0) / (v1 - v0), (b3 - v0) / (v1 - v0)]
if CROP: r.use_border = True; r.use_crop_to_border = True; r.border_min_x, r.border_max_x, r.border_min_y, r.border_max_y = CROP
for o in sc.objects:
    t = o.get('tag') or ''; b = t.split('_')[0]
    if b in ('table', 'lamp') or (b in ('front', 'left', 'right', 'back', 'floor', 'ceil') and b != w): o.visible_camera = False
    if t.endswith('_b') and not B: o.visible_camera = False   # 병이 없는 벽 (그림자와 비친 빛은 그대로)
r.filepath = f'{OUT}/{WHAT}.png'; bpy.ops.render.render(write_still=True); print('끝 %.1f초' % (time.time() - t0))

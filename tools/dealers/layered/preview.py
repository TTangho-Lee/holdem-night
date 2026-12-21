# 빠른 미리보기 (게임 아님): 부위 메시들을 텍스처·간단한 조명으로 그림. 카메라는 원근, 바인드/자세 좌표 cm
import numpy as np, moderngl
from PIL import Image
import gl
VS = '''#version 330
uniform mat4 mvp; in vec3 in_pos; in vec3 in_nrm; in vec2 in_uv; in vec4 in_col;
out vec3 v_n; out vec2 v_uv; out vec4 v_col; out vec3 v_p;
void main(){ gl_Position = mvp * vec4(in_pos, 1.0); v_n = in_nrm; v_uv = in_uv; v_col = in_col; v_p = in_pos; }'''
FS = '''#version 330
uniform sampler2D tex; uniform int use_tex; uniform float alpha_cut; uniform vec3 eye; uniform float spec;
in vec3 v_n; in vec2 v_uv; in vec4 v_col; in vec3 v_p; out vec4 o;
void main(){
  vec4 c = v_col; if (use_tex == 1) c *= texture(tex, v_uv);
  if (c.a < alpha_cut) discard;
  vec3 n = normalize(v_n); vec3 v = normalize(eye - v_p); if (dot(n, v) < 0.0) n = -n;
  vec3 L1 = normalize(vec3(0.4, 0.8, 0.9)), L2 = normalize(vec3(-0.6, 0.3, 0.4)), L3 = normalize(vec3(0.0, 0.5, -1.0));
  float d = 0.62 * max(dot(n, L1), 0.0) + 0.25 * max(dot(n, L2), 0.0) + 0.25 * max(dot(n, L3), 0.0) + 0.30;
  vec3 h = normalize(L1 + v); float s = pow(max(dot(n, h), 0.0), 40.0) * spec;
  o = vec4(pow(c.rgb * d + s, vec3(1.0)), 1.0);
}'''
_prog = None
def look(eye, at, up=(0, 1, 0)):
    eye, at, up = map(lambda x: np.array(x, float), (eye, at, up)); f = at - eye; f /= np.linalg.norm(f)
    s = np.cross(f, up); s /= np.linalg.norm(s); u = np.cross(s, f)
    M = np.eye(4); M[0, :3], M[1, :3], M[2, :3] = s, u, -f; M[:3, 3] = -M[:3, :3] @ eye; return M
def persp(fov, aspect, n=5, f=2000):
    t = 1 / np.tan(np.radians(fov) / 2); M = np.zeros((4, 4)); M[0, 0] = t / aspect; M[1, 1] = t; M[2, 2] = (f + n) / (n - f); M[2, 3] = 2 * f * n / (n - f); M[3, 2] = -1; return M
def render(parts, eye, at, fov=20, W=512, H=768, bg=(0.55, 0.55, 0.57)):
    """parts: [{'P','I','UV'(opt),'tex'(HxWx3/4 uint8, opt),'col'(N,4 or (4,)),'cut'(alpha), 'spec'}]"""
    global _prog
    c = gl.ctx()
    if _prog is None: _prog = c.program(vertex_shader=VS, fragment_shader=FS)
    mvp = (persp(fov, W / H) @ look(eye, at)).astype(np.float32)
    col_t = c.texture((W, H), 4); db = c.depth_renderbuffer((W, H)); fbo = c.framebuffer([col_t], db); fbo.use()
    fbo.clear(*bg, 1.0, depth=1.0); c.enable(moderngl.DEPTH_TEST); c.disable(moderngl.CULL_FACE)
    _prog['mvp'].write(mvp.T.tobytes()); _prog['eye'].value = tuple(map(float, eye))
    keep = []
    for p in parts:
        P = p['P'].astype(np.float32); I = p['I'].astype(np.uint32).ravel(); N = p.get('N'); N = gl.vnormals(p['P'], p['I']) if N is None else N
        UV = p.get('UV'); UV = np.zeros((len(P), 2)) if UV is None else UV
        col = np.asarray(p.get('col', (1, 1, 1, 1)), np.float32); col = np.broadcast_to(col, (len(P), 4)) if col.ndim == 1 else col
        data = np.concatenate([P, N.astype(np.float32), UV.astype(np.float32), col.astype(np.float32)], 1).astype(np.float32)
        vbo = c.buffer(data.tobytes()); ibo = c.buffer(I.tobytes())
        vao = c.vertex_array(_prog, [(vbo, '3f 3f 2f 4f', 'in_pos', 'in_nrm', 'in_uv', 'in_col')], ibo)
        tex = None
        if p.get('tex') is not None:
            im = np.asarray(p['tex']); im = im if im.shape[2] == 4 else np.concatenate([im, np.full(im.shape[:2] + (1,), 255, np.uint8)], 2)
            tex = c.texture((im.shape[1], im.shape[0]), 4, np.ascontiguousarray(im[::-1]).tobytes()); tex.build_mipmaps(); tex.use(0)
            _prog['use_tex'].value = 1
        else: _prog['use_tex'].value = 0
        _prog['alpha_cut'].value = float(p.get('cut', 0.0)); _prog['spec'].value = float(p.get('spec', 0.1))
        vao.render(moderngl.TRIANGLES); keep += [vbo, ibo, vao] + ([tex] if tex else [])
    img = np.frombuffer(col_t.read(), np.uint8).reshape(H, W, 4)[::-1, :, :3].copy()
    for o in keep + [col_t, db, fbo]: o.release()
    return img
VIEWS = {'front': (0, 0), 'q3': (35, 0), 'side': (90, 0), 'back': (180, 0), 'q3b': (-140, 0)}
def views(parts, at=(0, 100, 0), dist=420, fov=26, W=420, H=720, names=('front', 'q3', 'side', 'back')):
    out = []
    for k in names:
        a, e = VIEWS[k]; a = np.radians(a)
        eye = np.array(at) + dist * np.array([np.sin(a), 0, np.cos(a)]) + [0, e, 0]
        out.append(render(parts, eye, at, fov, W, H))
    return np.concatenate(out, 1)
def save(img, path): Image.fromarray(img).save(path, quality=88)

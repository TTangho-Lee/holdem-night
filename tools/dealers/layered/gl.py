# moderngl(EGL, llvmpipe)로 빠르게 래스터: 화면/텍스처 공간에 점 속성(위치·법선 등)을 보간해 float 이미지로 받음
import numpy as np, moderngl
_ctx = None
def ctx():
    global _ctx
    if _ctx is None: _ctx = moderngl.create_standalone_context(backend='egl')
    return _ctx
VS = '''#version 330
in vec4 in_clip; in vec4 in_attr; out vec4 v_attr; flat out int v_id;
void main(){ gl_Position = in_clip; v_attr = in_attr; }'''
FS = '''#version 330
in vec4 v_attr; out vec4 o_attr; out vec4 o_tri;
void main(){ o_attr = v_attr; o_tri = vec4(float(gl_PrimitiveID) + 1.0, 0.0, 0.0, 1.0); }'''
_prog = None
def raster(clip, I, attr, W, H, cull=False):
    """clip: (N,4) 클립 좌표, I: (M,3), attr: (N,k<=4) → (attr 이미지 (H,W,k), 삼각형 번호 (H,W) -1=없음). 깊이 시험(가까운 것)"""
    global _prog
    c = ctx()
    if _prog is None: _prog = c.program(vertex_shader=VS.replace('flat out int v_id;', ''), fragment_shader=FS)
    k = attr.shape[1]; A = np.zeros((len(attr), 4), np.float32); A[:, :k] = attr
    # 삼각형마다 점을 따로 (gl_PrimitiveID 로 번호)
    idx = I.reshape(-1)
    data = np.concatenate([clip[idx].astype(np.float32), A[idx]], 1).astype(np.float32)
    vbo = c.buffer(data.tobytes())
    vao = c.vertex_array(_prog, [(vbo, '4f 4f', 'in_clip', 'in_attr')])
    t0 = c.texture((W, H), 4, dtype='f4'); t1 = c.texture((W, H), 4, dtype='f4'); db = c.depth_renderbuffer((W, H))
    fbo = c.framebuffer([t0, t1], db); fbo.use(); fbo.clear(0, 0, 0, 0, depth=1.0)
    c.enable(moderngl.DEPTH_TEST)
    if cull: c.enable(moderngl.CULL_FACE)
    else: c.disable(moderngl.CULL_FACE)
    vao.render(moderngl.TRIANGLES)
    a = np.frombuffer(t0.read(), np.float32).reshape(H, W, 4)[::-1]
    t = np.frombuffer(t1.read(), np.float32).reshape(H, W, 4)[::-1, :, 0]
    for o in (vao, vbo, t0, t1, db, fbo): o.release()
    return a[..., :k].copy(), t.astype(np.int64) - 1

def ortho_clip(P, view_u, view_w, view_f, u0, u1, w0, w1):
    """정사영: u=P·view_u 가 [u0,u1], w=P·view_w 가 [w0,w1] 로, 깊이 = P·view_f (클수록 멂)"""
    u = P @ view_u; w = P @ view_w; d = P @ view_f
    dmin, dmax = d.min() - 1, d.max() + 1
    return np.stack([(u - u0) / (u1 - u0) * 2 - 1, (w - w0) / (w1 - w0) * 2 - 1, (d - dmin) / (dmax - dmin) * 2 - 1, np.ones_like(u)], 1)

def uv_clip(UV):
    """텍스처 공간: uv(0~1, v 위+) → 화면 전체 (이미지 위쪽 = v 1)"""
    return np.stack([UV[:, 0] * 2 - 1, UV[:, 1] * 2 - 1, np.zeros(len(UV)), np.ones(len(UV))], 1)

def vnormals(P, I):
    fn = np.cross(P[I[:, 1]] - P[I[:, 0]], P[I[:, 2]] - P[I[:, 0]]); N = np.zeros_like(P)
    for k in range(3): np.add.at(N, I[:, k], fn)
    return N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-12)

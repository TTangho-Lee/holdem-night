# 얼굴 도면(위가 이마, 아래가 턱) + 안내선: guide.py  → /tmp/uvr/{base,guide}.png, 안내선을 입힌 팩 텍스처 /tmp/uvr/skin_guide.jpg
import json, numpy as np, cv2
D='/tmp/z3s/real'; S=cv2.imread(D+'/skin.jpg'); R=2048
X0,Y0,N=1344,704,704; K=2048/N   # 도면으로 자르는 정사각형(텍셀)과 확대율
cc=np.load('/home/claude/work/tx/cc.npy')
j=json.load(open(D+'/body.json')); b=open(D+'/body.bin','rb').read()
at=lambda k,t,w: np.frombuffer(b[j['layout'][k][0]:sum(j['layout'][k])],t).reshape(-1,w)
P=at('pos',np.float32,3).astype(float); U=at('uv',np.float32,2).astype(float); I=at('ind',np.uint32,3).astype(np.int64)
I=I[(I<14517).all(1)]
px=np.c_[U[:,0]*R,(1-U[:,1])*R]; vc=cc[np.clip(px[:,1].astype(int),0,R-1),np.clip(px[:,0].astype(int),0,R-1)]
T=I[(vc[I]==2).sum(1)>=2]; _a,_b=px[T[:,1]]-px[T[:,0]],px[T[:,2]]-px[T[:,0]]; T=T[np.abs(_a[:,0]*_b[:,1]-_a[:,1]*_b[:,0])>1e-6]
Fn=np.cross(P[T[:,1]]-P[T[:,0]],P[T[:,2]]-P[T[:,0]]); Fn/=np.linalg.norm(Fn,axis=1,keepdims=True)+1e-12
# 똑바로 세운 도면 좌표: 시계방향 90도 → (x',y') = (N-1-(v-Y0), u-X0)
def up(p): return np.stack([(N-(p[...,1]-Y0))*K,(p[...,0]-X0)*K],-1)
G=2048; q=up(px)
pos=np.full((G,G,3),np.nan,np.float32); nz=np.full((G,G),-1,np.float32)
for t,n in zip(T,Fn):
    a=q[t]; lo=np.maximum(np.floor(a.min(0)).astype(int),0); hi=np.minimum(np.ceil(a.max(0)).astype(int)+1,G)
    if (hi<=lo).any(): continue
    gx,gy=np.meshgrid(np.arange(lo[0],hi[0])+.5,np.arange(lo[1],hi[1])+.5)
    d=(a[1,1]-a[2,1])*(a[0,0]-a[2,0])+(a[2,0]-a[1,0])*(a[0,1]-a[2,1])
    l0=((a[1,1]-a[2,1])*(gx-a[2,0])+(a[2,0]-a[1,0])*(gy-a[2,1]))/d; l1=((a[2,1]-a[0,1])*(gx-a[2,0])+(a[0,0]-a[2,0])*(gy-a[2,1]))/d; l2=1-l0-l1
    m=(l0>=-1e-3)&(l1>=-1e-3)&(l2>=-1e-3)
    if not m.any(): continue
    yy,xx=gy[m].astype(int),gx[m].astype(int); pos[yy,xx]=l0[m,None]*P[t[0]]+l1[m,None]*P[t[1]]+l2[m,None]*P[t[2]]; nz[yy,xx]=n[2]
cov=~np.isnan(pos[...,0])
np.savez_compressed('/tmp/uvr/pos.npz',pos=pos,nz=nz,cov=cov)
base=cv2.resize(cv2.rotate(S[Y0:Y0+N,X0:X0+N],cv2.ROTATE_90_CLOCKWISE),(G,G),interpolation=cv2.INTER_CUBIC)
cv2.imwrite('/tmp/uvr/raw.png',base)
v=np.dstack([np.clip(nz*127+127,0,255)]*3).astype(np.uint8); v[~cov]=(80,0,0)
z=np.nan_to_num(pos[...,2],nan=0); zz=np.clip((z+2)/12*255,0,255).astype(np.uint8)
cv2.imwrite('/tmp/uvr/chk.jpg',cv2.resize(np.hstack([base,v,cv2.applyColorMap(zz,cv2.COLORMAP_JET)]),(2100,700)))
print('tris',len(T),'cov',cov.mean().round(3))

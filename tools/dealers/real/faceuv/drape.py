# 머리카락이 어깨·옷에 파묻히지 않게 몸 바깥으로 밀어냄 (게임의 목 길이로 줄인 자세에서 계산하고 원래 자세로 되돌림): drape.py <real 폴더> NECKK HEADS
import sys, json, numpy as np
from scipy.spatial import cKDTree
from scipy.sparse import coo_matrix
d=sys.argv[1]; NK=float(sys.argv[2]); HS=float(sys.argv[3]); T='/home/claude/holdem-night/tools/dealers/real'
def load(jn,bn):
    j=json.load(open(f'{d}/{jn}')); b=bytearray(open(f'{d}/{bn}','rb').read())
    v=lambda k,t,w: np.frombuffer(b,t,j['layout'][k][1]//np.dtype(t).itemsize,j['layout'][k][0]).reshape(-1,w)
    return j,b,v
jb,bb,vb=load('body.json','body.bin'); jh,bh,vh=load('hair.json','hair.bin')
f=json.load(open(T+'/f08_bones.json')); under={x for x in f['parent'] if any(y=='Bip01_Head' for y in f['chain'][x])}|{'Bip01_Head'}
J=np.array(f['head']); J2=J-(1-NK)*np.array(f['neck_to_head'])
def hw(j,v): h=np.array([x in under for x in j['bones']],float); return (v('sw',np.float32,4)*h[v('si',np.uint16,4).astype(int)]).sum(1)
pose=lambda P,w: P+w[:,None]*((J2+HS*(P-J))-P)
print('neck drop cm',((1-NK)*np.array(f['neck_to_head'])).round(2))
# 머리카락 뼈: 팔·쇄골 가중치는 가슴 뼈로 (팔을 움직여도 머리카락이 끌려가지 않게)
SW=vh('sw',np.float32,4); SI=vh('si',np.uint16,4); bn=jh['bones']; sp=[i for i,x in enumerate(bn) if x=='Bip01_Spine2'] or [i for i,x in enumerate(bn) if 'Spine' in x][-1:]
arm=np.array([any(k in x for k in ('Clavicle','UpperArm','Forearm','Hand','Finger')) for x in bn]); SI[arm[SI.astype(int)]&(SW>0)]=sp[0]; print('spine bone',bn[sp[0]])
Pb=vb('pos',np.float32,3).astype(float); Ib=vb('ind',np.uint32,3).astype(int); wb=hw(jb,vb); Qb=pose(Pb,wb)
Tm=Ib[(Qb[Ib][:,:,1].mean(1)<163)&(Qb[Ib][:,:,1].mean(1)>85)]; A,B,C=Qb[Tm[:,0]],Qb[Tm[:,1]],Qb[Tm[:,2]]; n=np.cross(B-A,C-A); ar=np.linalg.norm(n,axis=1); ok=ar>1e-8; A,B,C,n,ar=A[ok],B[ok],C[ok],n[ok]/ar[ok,None],ar[ok]
rng=np.random.default_rng(0); k=rng.choice(len(A),260000,p=ar/ar.sum()); u=rng.random((len(k),2)); s=np.sqrt(u[:,:1]); pts=A[k]*(1-s)+B[k]*s*(1-u[:,1:])+C[k]*s*u[:,1:]; nn=n[k]
# 팔 표면은 뺌 (자세가 달라서)
keep=np.abs(pts[:,0])<19; pts,nn=pts[keep],nn[keep]; tr=cKDTree(pts)
Ph=vh('pos',np.float32,3); Nh=vh('nrm',np.float32,3); Ih=vh('ind',np.uint32,3).astype(int); w=hw(jh,vh); Q=J2+HS*(Ph.astype(float)-J); Q0=Q.copy()  # 모양 그대로 머리와 같이 내림 (목 자리에서 눌려 구겨지지 않게)
key=np.round(Ph.astype(float)*200).astype(int); _,wid=np.unique(key,axis=0,return_inverse=True); wid=wid.ravel(); m=wid.max()+1
cnt=np.bincount(wid,minlength=m); W=lambda X: np.stack([np.bincount(wid,X[:,i],m) for i in range(3)],1)/cnt[:,None]; q=W(Q); q0=q.copy()
e=np.concatenate([wid[Ih][:,[0,1]],wid[Ih][:,[1,2]],wid[Ih][:,[2,0]]]); e=e[e[:,0]!=e[:,1]]; Ad=coo_matrix((np.ones(2*len(e)),(np.r_[e[:,0],e[:,1]],np.r_[e[:,1],e[:,0]])),shape=(m,m)).tocsr(); Ad.data[:]=1; dg=np.maximum(np.asarray(Ad.sum(1)).ravel(),1)
# 겹마다 띄우는 거리를 조금씩 다르게
def comp():
    from scipy.sparse.csgraph import connected_components
    return connected_components(Ad,directed=False)[1]
cp=comp(); r0=np.array([np.linalg.norm(q0[cp==c][:,[0,2]],axis=1).mean() for c in range(cp.max()+1)]); rk=np.argsort(np.argsort(r0)); mg=.7+.22*rk[cp]
def sd(x):
    dd,i=tr.query(x,k=6); v=x[:,None]-pts[i]; return np.einsum('nki,nki->nk',v,nn[i]).mean(1), nn[i].mean(1), dd[:,0]
low=q0[:,1]<156; s0,_,_=sd(q0); print('inside before',int(((s0<.1)&low).sum()),'/',int(low.sum()),'max depth',round(-s0[low].min(),2))
ed=np.unique(np.sort(e,1),axis=0); L0=np.linalg.norm(q0[ed[:,0]]-q0[ed[:,1]],axis=1); fr=np.clip((158-q0[:,1])/8,0,1); dc=np.bincount(ed.ravel(),minlength=m)
nmS=None
for it in range(160):
    # 길이 유지
    v=q[ed[:,1]]-q[ed[:,0]]; l=np.linalg.norm(v,axis=1)+1e-9; c=(.5*(l-L0)/l)[:,None]*v; dq=np.zeros_like(q); np.add.at(dq,ed[:,0],c); np.add.at(dq,ed[:,1],-c); q+=.8*dq/np.maximum(dc,1)[:,None]*2*fr[:,None]
    # 이동량을 이웃과 고르게 (구김 방지)
    D=q-q0
    for _ in range(3): D=D*(1-.6*fr[:,None])+((Ad@D)/dg[:,None])*(.6*fr[:,None])
    q=q0+D
    s_,nm,dd=sd(q); nm/=np.linalg.norm(nm,axis=1,keepdims=True)+1e-9
    pen=np.where((fr>0)&((dd<8)|(s_>0))&(s_<mg),mg-s_,0); P_=nm*np.minimum(pen,.8)[:,None]
    q+=P_
s1,_,_=sd(q); print('inside after',int(((s1<.1)&low).sum()),'max move',np.linalg.norm(q-q0,axis=1).max().round(2))
Q=Q0+(q-q0)[wid]; Pn=(Q-w[:,None]*(J2-HS*J))/((1-w)+w*HS)[:,None]; Ph[:]=Pn.astype(np.float32)
fn=np.cross(Pn[Ih[:,1]]-Pn[Ih[:,0]],Pn[Ih[:,2]]-Pn[Ih[:,0]]); ac=np.zeros((m,3)); [np.add.at(ac,wid[Ih[:,c]],fn) for c in range(3)]; N=ac[wid]; l=np.linalg.norm(N,axis=1); g=l>1e-9; old=Nh.copy(); Nh[g]=(N[g]/l[g,None]).astype(np.float32); Nh[~low[wid]]=old[~low[wid]]
open(d+'/hair.bin','wb').write(bh)

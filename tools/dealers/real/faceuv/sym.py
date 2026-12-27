# 머리 좌우 대칭으로: 기본 메시의 좌우 짝점끼리 평균 (목 아래로 갈수록 원래대로). sym.py <real>
import json, sys, numpy as np
from scipy.spatial import cKDTree
d=sys.argv[1]; j=json.load(open(d+'/body.json')); b=bytearray(open(d+'/body.bin','rb').read())
def view(k,t,w): o,n=j['layout'][k]; return np.frombuffer(b,t,n//np.dtype(t).itemsize,o).reshape(-1,w)
P=view('pos',np.float32,3); N=view('nrm',np.float32,3); I=view('ind',np.uint32,3).astype(np.int64)
Vb=np.array([l.split()[1:4] for l in open('/home/claude/ext/mh/makehuman/makehuman/data/3dobjs/base.obj') if l.startswith('v ')],float)
z=np.load('/home/user/rt/mhbody.npz'); tm=np.unique(z['T']*100000+z['TT'])//100000; nb=len(tm)
dd,mir=cKDTree(Vb).query(Vb*[-1,1,1]); print('pairs err',dd[np.unique(tm)].max().round(4),'nb',nb)
rep={}; [rep.setdefault(int(t),k) for k,t in enumerate(tm)]
ok=np.array([int(mir[t]) in rep for t in tm]); pr=np.array([rep.get(int(mir[t]),k) for k,t in enumerate(tm)])
A=P[:nb].astype(float); B=A[pr]*[-1,1,1]; diff=np.linalg.norm(A-B,axis=1)
w=np.clip((A[:,1]-146)/6,0,1)*ok; hd=A[:,1]>150
for y0,y1 in ((150,154),(154,158),(158,162),(162,166),(166,176)):
    m=(A[:,1]>y0)&(A[:,1]<=y1)&(A[:,2]>0); print(y0,y1,'front asym mean/max cm',diff[m].mean().round(2),diff[m].max().round(2))
P[:nb]=(A+(0.5*(B-A))*w[:,None]).astype(np.float32)
Nm=N[:nb].astype(float); Nm=Nm+(0.5*(Nm[pr]*[-1,1,1]-Nm))*w[:,None]
# 법선은 새 모양에서 다시
key=tm; T=I[(I<nb).all(1)]; Pn=P[:nb].astype(float); fn=np.cross(Pn[T[:,1]]-Pn[T[:,0]],Pn[T[:,2]]-Pn[T[:,0]]); acc=np.zeros((key.max()+1,3))
for k in range(3): np.add.at(acc,key[T[:,k]],fn)
nn=acc[key]; l=np.linalg.norm(nn,axis=1); g=(l>1e-9)&(w>0); N[:nb][g]=(nn[g]/l[g,None]).astype(np.float32)
open(d+'/body.bin','wb').write(b)

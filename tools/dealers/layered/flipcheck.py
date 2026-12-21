# 목 근처 보이는 몸 삼각형 중 뒤집힌 것 세기 (옷 밀어넣기 점검): python3 flipcheck.py <n>
import sys, numpy as np
sys.path.insert(0,'/home/user/ly'); import mhbody, parts, gl
n=int(sys.argv[1]); D=f'/home/user/ly/d{n}'
t=mhbody.topology(); T=t['T']
V0=np.load(f'{D}/body.npz')['V']; nf=np.load(f'{D}/nipfix.npy'); V=V0+nf
hide=set(np.load(f'{D}/hide_tris.npy').tolist())
head,body,remap=parts.split()
def fn(V): a=V[T]; n=np.cross(a[:,1]-a[:,0],a[:,2]-a[:,0]); return n/np.maximum(np.linalg.norm(n,axis=1,keepdims=True),1e-9)
N0=fn(V0); N1=fn(V)
C=V[T].mean(1)
d=(N0*N1).sum(1)
vis=np.array([i not in hide for i in range(len(T))])
m=vis&(d<0.5)&(np.abs(C[:,0])<8)&(C[:,1]>130)&(C[:,1]<150)
print('flipped visible near neck:',m.sum())
for i in np.where(m)[0][:30]: print(i, C[i].round(1), round(d[i],2), np.abs(nf[T[i]]).max().round(2))
# also big displacements
big=np.linalg.norm(nf,axis=1); mm=(np.abs(V[:,0])<8)&(V[:,1]>135)&(V[:,1]<150)
print('max nipfix disp near neck', big[mm].max().round(2))

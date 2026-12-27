# 옷 칸 경계를 좌우 대칭·매끈하게: symlb.py <in npz> <out npz>
import sys, numpy as np, cv2
z=np.load(sys.argv[1]); lb=z['lb']; cc=np.load('/home/claude/work/tx/cc.npy'); R=2048; out=lb.copy(); body=cc==1
xs=np.nonzero(body)[1]; ax=xs.min()+xs.max(); mir=lambda m: np.roll(m[:,::-1],ax-R+1,1)
# 칸 밖은 가장 가까운 칸 값으로 이어 붙여 가장자리에서 안 휘게
from scipy.ndimage import distance_transform_edt as edt
ix=edt(~(body&(lb>=0)),return_distances=False,return_indices=True); L=lb[tuple(ix)].astype(int)
def sdf(m): return edt(m)-edt(~m)
cloth=L>0; s=sdf(cloth); s=(s+mir(s))/2; s=cv2.GaussianBlur(s.astype(np.float32),(0,0),22); cl=s>0
fur=sdf(L==2); fur=(fur+mir(fur))/2
# 털 폭: 피부 경계에서 잰 거리로 고르게 (목선·소매·치마단)
dskin=edt(cl); red=sdf((L==1)|(L==3)); red=cv2.GaussianBlur(((red+mir(red))/2).astype(np.float32),(0,0),20); f=cl&(red<0)
new=np.where(cl,1,0); new[f]=2
# 벨트: 가운데 높이를 곡선으로, 폭 일정
by,bx=np.nonzero((L==3)&body); m=(bx>380)&(bx<ax-380); c=np.polyfit(np.abs(bx[m]-ax/2),by[m],2); yy,xx=np.mgrid[0:R,0:R]; u=np.abs(xx-ax/2); cy=np.polyval(c,np.minimum(u,400))
hw=17+4*np.exp(-(u/40.)**4)*1.8; new[(np.abs(yy-cy)<hw)&(yy>800)&(yy<1000)]=3
out[body]=new[body]
# 소매 끝은 모두 털 (작은 살색 조각 없앰)
n,l,st,_=cv2.connectedComponentsWithStats(((out==0)&body).astype(np.uint8))
for k in range(1,n):
    if st[k,4]<9000: q=(l==k); rg=cv2.dilate(q.astype(np.uint8),np.ones((7,7)))>0; v=out[rg&~q&body]; out[q]=np.bincount(v[v>=0]).argmax(); print('fill',st[k])
np.savez_compressed(sys.argv[2],lb=out.astype(np.int8),names=z['names']); print({k:int(((out==k)&body).sum()) for k in range(4)})

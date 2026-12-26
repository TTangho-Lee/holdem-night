# Gemini 옷 도면을 몸 칸에 넣기: apply_body.py <결과.png> <flat skin.jpg> <lb.npz> <out skin.jpg> <det 높이용 out.png>
import sys, numpy as np, cv2
res,flat,lbp,out,hout=sys.argv[1:6]; N=1560; R=2048
A=cv2.imread(res); print(A.shape); W0=A.shape[0]; Bs=cv2.resize(cv2.imread('/tmp/uvb/base.png'),(W0,W0),interpolation=cv2.INTER_AREA)
m=lambda x: cv2.GaussianBlur((np.abs(x.astype(int)-128).max(-1)<14).astype(np.float32),(0,0),3)
W=np.eye(2,3,dtype=np.float32); c,W=cv2.findTransformECC(m(Bs),m(A),W,cv2.MOTION_AFFINE,(3,300,1e-7),None,5); print('ecc',round(c,4),W.round(4).tolist())
A=cv2.warpAffine(A,W,(W0,W0),flags=cv2.INTER_CUBIC|cv2.WARP_INVERSE_MAP,borderMode=cv2.BORDER_REPLICATE); A=cv2.resize(A,(N,N),interpolation=cv2.INTER_CUBIC)
S=cv2.imread(flat); lb=np.load(lbp)['lb'][:N,:N]; cc=np.load('/home/claude/work/tx/cc.npy'); body=(cc==1); b=body[:N,:N]
hsv=cv2.cvtColor(A,cv2.COLOR_BGR2HSV); fur=(hsv[...,1]<60)&(hsv[...,2]>150)&(np.abs(A.astype(int)-128).max(-1)>30)
belt=(hsv[...,2]<70)
for nm,a,q in (('fur',cv2.medianBlur(fur.astype(np.uint8),9)>0,lb==2),('belt',belt,lb==3)): print(nm,'IoU',round(((a&q&b).sum())/((a|(q))&b).sum(),3))
# 피부 칸: 결과 피부에는 무릎 붉은기·얼룩이 남아 색 얼룩을 고르게 (CC0 피부 톤에 맞춤)
A=A.astype(np.float32); lab=cv2.cvtColor(np.clip(A,0,255).astype(np.uint8),cv2.COLOR_BGR2LAB).astype(np.float32); sk=(lb==0)&b&~fur&(hsv[...,1]<130); ok=cv2.erode(sk.astype(np.uint8),np.ones((9,9)))>0; okf=ok.astype(np.float32)
q=lambda x: cv2.resize(x,(N//4,N//4),interpolation=cv2.INTER_AREA)
def nb(ch,s): o=cv2.GaussianBlur(q(ch*okf),(0,0),s/4)/np.maximum(cv2.GaussianBlur(q(okf),(0,0),s/4),1e-3); return cv2.resize(o,(N,N),interpolation=cv2.INTER_CUBIC)
F=cv2.cvtColor(S[:N,:N],cv2.COLOR_BGR2LAB).astype(np.float32); wt=cv2.GaussianBlur(okf,(0,0),5)*sk
up=(np.arange(N)[:,None]<700)
for k in range(3):
    ref=F[...,k][ok&up].mean(); src=nb(lab[...,k],90); lab[...,k]+=wt*((.85 if k else .6)*(ref-src))
A=cv2.cvtColor(np.clip(lab,0,255).astype(np.uint8),cv2.COLOR_LAB2BGR).astype(np.float32)
# 목 쪽 가장자리는 얼굴 칸 피부와 이어지게 바탕(CC0) 쪽으로 서서히
yy=np.arange(N)[:,None]; nk=np.clip((190-yy)/110,0,1)*np.ones((1,N)); nk=(nk*sk)[...,None].astype(np.float32); A=A*(1-nk)+S[:N,:N]*nk
# 도면 가장자리: 회색이 섞인 2px 는 버리고 안쪽 색을 바깥 여백까지 번지게
inn=cv2.erode(b.astype(np.uint8),np.ones((7,7),np.uint8))>0
gray=np.abs(A-128).max(-1)<26; inn&=~gray
from scipy.ndimage import distance_transform_edt as edt
d,ix=edt(~inn,return_indices=True); E=A[tuple(ix)]; T=np.where(inn[...,None],A,E)
use=(b|((cc[:N,:N]==0)&(d<16))); r=S[:N,:N]; r[use]=np.clip(T,0,255)[use]
# 도면 아래(1560 밑) 허벅지·부츠: 바탕 그대로, 경계 40px 섞기
S0=cv2.imread(flat); f=np.clip((N-yy)/40,0,1)[...,None]; r[:]=np.where(b[...,None],r*f+S0[:N,:N]*(1-f),r).astype(np.uint8); S[:80,:80]=S0[:80,:80]
cv2.imwrite(out,S,[cv2.IMWRITE_JPEG_QUALITY,96])
g=cv2.cvtColor(S,cv2.COLOR_BGR2GRAY).astype(np.float32); hp=cv2.GaussianBlur(g,(0,0),.8)-cv2.GaussianBlur(g,(0,0),7); md=cv2.GaussianBlur(g,(0,0),3)-cv2.GaussianBlur(g,(0,0),28); np.savez_compressed(hout,hp=hp,md=md)

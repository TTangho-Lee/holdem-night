# Gemini 도면을 얼굴 칸에 넣기: apply.py <pack>   (align.py 의 /tmp/uvr/res_aligned.png 사용)
import sys, numpy as np, cv2
d=sys.argv[1]; G=2048; X0,Y0,N=1344,704,704; CX=1016
z=np.load('/tmp/uvr/pos.npz'); pos,nz,cov=z['pos'],z['nz'],z['cov']; X,Y,Z=[np.nan_to_num(pos[...,i],nan=-99.) for i in range(3)]
A=cv2.resize(cv2.imread('/tmp/uvr/res_aligned.png'),(G,G),interpolation=cv2.INTER_CUBIC)
yy,xx=np.mgrid[0:G,0:G].astype(np.float32)
# 1) 눈 바깥 끝을 3D 눈 구멍 쪽으로 당김 (그림의 구멍 36.3→37.35%, 63.2→62.0%)
mx,my=xx.copy(),yy.copy()
for s,c_in,o_p,o_t in ((-1,.4215,.363,.3725),(1,.5745,.632,.6215)):   # 안쪽 눈꼬리, 그림 바깥 끝, 목표 바깥 끝
    ci,op,ot=c_in*G,o_p*G,o_t*G; t=np.clip((xx-ci)/(ot-ci),0,None)            # 0=안쪽 1=바깥 끝
    f=np.where(t<=1,t,np.maximum(0,1-(t-1)/1.6)); f=f*f*(3-2*f); w=np.exp(-((yy-.530*G)/70.)**4)
    mx+=(op-ot)*f*w*(np.sign(xx-ci)==np.sign(ot-ci))
A=cv2.remap(A,mx,my,cv2.INTER_CUBIC,borderMode=cv2.BORDER_REPLICATE)
# 2) 피부 색 얼룩: 색(a,b)은 넓게 고르게, 밝기는 중간 크기 얼룩만 줄임 (눈·눈썹·입술·콧구멍·귀 빼고)
lab=cv2.cvtColor(A,cv2.COLOR_BGR2LAB).astype(np.float32); L=lab[...,0]
q=lambda x: cv2.resize(x,(G//4,G//4),interpolation=cv2.INTER_AREA)
keep=np.zeros((G,G),np.uint8)
def box(x0,x1,y0,y1): keep[int(y0*G):int(y1*G),int(x0*G):int(x1*G)]=1

def ell(cx,cy,rx,ry): cv2.ellipse(keep,(int(cx*G),int(cy*G)),(int(rx*G),int(ry*G)),0,0,360,1,-1)
ell(.392,.527,.052,.024); ell(.600,.527,.052,.024); box(.295,.465,.462,.502); box(.53,.70,.462,.502); box(.42,.57,.685,.785); box(.455,.535,.632,.665); box(0,.13,.45,.68); box(.86,1,.45,.68)
hairy=(cv2.GaussianBlur(L,(0,0),8)<165)
bad=(keep>0)|~cov|hairy; ok=(~bad).astype(np.float32)
def nb(ch,s): a=q(ch*ok); b=q(ok); o=cv2.GaussianBlur(a,(0,0),s/4)/np.maximum(cv2.GaussianBlur(b,(0,0),s/4),1e-3); return cv2.resize(o,(G,G),interpolation=cv2.INTER_CUBIC)
w=cv2.GaussianBlur(ok,(0,0),7)*ok; mir=lambda c: np.roll(c[:,::-1],2*CX-G+1,1)
for k in (1,2):
    t=nb(lab[...,k],110); t=(t+mir(t))/2; lab[...,k]+= .88*w*(t-cv2.GaussianBlur(lab[...,k],(0,0),4))
t=nb(L,85); t=(t+mir(t))/2; mid=cv2.GaussianBlur(L,(0,0),9); dl=t-mid; lab[...,0]+= w*np.where(dl>0,.65,.25)*dl       # 어두운 얼룩을 더 많이
ew=np.zeros((G,G),np.float32)
for c in (.392,.600): cv2.ellipse(ew,(int(c*G),int(.527*G)),(int(.056*G),int(.030*G)),0,0,360,1.,-1)
ew=cv2.GaussianBlur(ew,(0,0),14); ta,tb=[nb(lab[...,k],60) for k in (1,2)]; br=np.clip((lab[...,0]-120)/50,0,1)*ew*.75
lab[...,1]+=br*(ta+1.5-lab[...,1]); lab[...,2]+=br*(tb-lab[...,2])
# 점·잡티: 작은 어두운 점 지움
sm=cv2.medianBlur(np.clip(lab,0,255).astype(np.uint8),41).astype(np.float32); spot=cv2.GaussianBlur(((sm[...,0]-cv2.GaussianBlur(lab[...,0],(0,0),2)>7)&(w>.8)).astype(np.float32),(0,0),4)
spot=np.clip(spot*2,0,1)[...,None]; lab=lab*(1-spot)+sm*spot
A=cv2.cvtColor(np.clip(lab,0,255).astype(np.uint8),cv2.COLOR_LAB2BGR).astype(np.float32)
# 3) 머리카락에 가려지는 두피는 짙은 색 (귀 빼고), 이마 머리선은 잔머리처럼
hid=np.load('/tmp/uvr/hid.npy'); hid=np.maximum(hid,np.roll(hid[:,::-1],2*CX-G+1,1))          # 좌우 합침
ear=np.zeros((G,G),bool); ear[int(.455*G):, :]=True
sc=((hid>0)&~ear).astype(np.uint8); dist=cv2.distanceTransform(sc,cv2.DIST_L2,5); a=np.clip((dist-6)/70,0,1)
fade=np.clip((.455*G-yy)/90,0,1); a=a*fade
# 구레나룻 자리: 귀 앞은 살짝만
rng=np.random.default_rng(3); st=cv2.GaussianBlur(rng.normal(0,1,(G,G)).astype(np.float32),(0,0),sigmaX=1.2,sigmaY=11); st/=st.std()
hc=np.array([24,29,40],np.float32)*(1+.16*st[...,None]); A=A*(1-.95*a[...,None])+hc*.95*a[...,None]
out=cv2.distanceTransform((1-sc),cv2.DIST_L2,5); e=np.clip(1-out/60,0,1)*(sc==0)*(yy<.42*G)*cov; e=np.maximum(e,((sc>0)&(a<.5)&(yy<.42*G))*1.0)
aa=cv2.GaussianBlur((.42*e**1.6*(1+.12*st)).astype(np.float32)*(1-a),(0,0),5)[...,None]
A=A*(1-aa)+np.array([34,42,60],np.float32)*aa
A=np.clip(A,0,255).astype(np.uint8); cv2.imwrite('/tmp/uvr/final_uv.png',A)
c=cv2.rotate(cv2.resize(A,(N,N),interpolation=cv2.INTER_AREA),cv2.ROTATE_90_COUNTERCLOCKWISE)
S=cv2.imread(d+'/real/skin.jpg'); cc=np.load('/home/claude/work/tx/cc.npy'); cv=cv2.rotate(cv2.resize(cov.astype(np.uint8)*255,(N,N),interpolation=cv2.INTER_AREA),cv2.ROTATE_90_COUNTERCLOCKWISE)
r=S[Y0:Y0+N,X0:X0+N]; m=((cv>250)&(cc[Y0:Y0+N,X0:X0+N]==2)); m=cv2.erode(m.astype(np.uint8),np.ones((3,3),np.uint8)); m[:, :3]=0
al=np.minimum(cv2.GaussianBlur(m.astype(np.float32),(0,0),2),m)[...,None]; r[:]=(r*(1-al)+c*al).astype(np.uint8)
cv2.imwrite(d+'/real/skin.jpg',S,[cv2.IMWRITE_JPEG_QUALITY,96]); cv2.imwrite(d+'/real/skin_s.jpg',cv2.resize(S,(1024,1024),interpolation=cv2.INTER_AREA),[cv2.IMWRITE_JPEG_QUALITY,90])
cv2.imwrite('/tmp/uvr/fv.jpg',cv2.resize(A,(1000,1000)))

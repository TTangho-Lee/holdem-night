import json, numpy as np, cv2
from PIL import Image, ImageDraw, ImageFont
z=np.load('/tmp/uvr/pos.npz'); pos,nz,cov=z['pos'],z['nz'],z['cov']; G=2048
base=cv2.imread('/tmp/uvr/raw.png')
n,lab,st,_=cv2.connectedComponentsWithStats((~cov).astype(np.uint8))
outer=np.zeros((G,G),bool); holes=[]
for k in range(1,n):
    x,y,w,h,a=st[k]
    if x==0 or y==0 or x+w==G or y+h==G: outer|=lab==k
    elif a>150: holes.append((x+w/2,y+h/2,a,k))
print('holes',[(round(a),round(b),c) for a,b,c,_ in holes])
eyes=np.zeros((G,G),np.uint8); mouth=np.zeros((G,G),np.uint8)
for cx,cy,a,k in holes:
    if 980<cy<1180 and (650<cx<1000 or 1050<cx<1400): eyes[lab==k]=255
    if 1440<cy<1600 and 850<cx<1200: mouth[lab==k]=255
X,Y,Z=[np.nan_to_num(pos[...,i],nan=-99.) for i in range(3)]; AX=np.abs(X); front=cov&(Z>0)
near=front&(np.abs(AX-3.15)<1.7)&(np.abs(Y-161.6)<1.1)
print('eye tex',[(round(np.where(near&(nz<t))[1].size)) for t in (-.2,0,.1,.2)])
eyes=np.where((eyes>0)|(near&(nz<0.02)),255,0).astype(np.uint8); eyes=cv2.morphologyEx(eyes,cv2.MORPH_CLOSE,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(25,25))); eyes=cv2.morphologyEx(eyes,cv2.MORPH_OPEN,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(9,9)))
# 도면 원본: 바깥은 회색 한 색, 입 사이 검은 줄 지움
b2=base.copy(); g=cv2.cvtColor(b2,cv2.COLOR_BGR2GRAY)
dash=np.zeros((G,G),np.uint8); dash[1470:1560,930:1080]=(g[1470:1560,930:1080]<70)*255
b2=cv2.inpaint(b2,cv2.dilate(dash,np.ones((9,9),np.uint8)),7,cv2.INPAINT_TELEA)
om=cv2.dilate(outer.astype(np.uint8),np.ones((3,3),np.uint8))>0; b2[om]=(128,128,128)
cv2.imwrite('/tmp/uvr/01.png',b2)
# 눈썹 자리
cx=np.array([1.25,2.2,3.3,4.4,5.4]); cy=np.array([162.95,163.15,163.38,163.38,162.85]); th=np.array([.62,.68,.62,.46,.2])
pf=np.polyfit(cx,cy,3); brow=(front&(AX>1.25)&(AX<5.1)&(np.abs(Y-np.polyval(pf,AX))<np.interp(AX,cx,th)/2)).astype(np.uint8)*255
brow=cv2.morphologyEx(brow,cv2.MORPH_CLOSE,np.ones((15,15),np.uint8))
# 입술: 붉은 정도
la=cv2.GaussianBlur(cv2.cvtColor(b2,cv2.COLOR_BGR2LAB)[...,1],(0,0),6).astype(float); ref=np.median(la[1700:1780,900:1150])
lip=np.zeros((G,G),np.uint8); lip[1400:1640,800:1240]=(la[1400:1640,800:1240]>ref+7)*255
nn,l2,s2,_=cv2.connectedComponentsWithStats(lip); lip=(l2==1+s2[1:,4].argmax()).astype(np.uint8)*255; lip=cv2.morphologyEx(lip,cv2.MORPH_CLOSE,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(41,41)))
# 콧구멍: 도면의 어두운 점
no=np.zeros((G,G),np.uint8); gs=cv2.GaussianBlur(cv2.cvtColor(b2,cv2.COLOR_BGR2GRAY),(0,0),3); no[1290:1380,900:1130]=(gs[1290:1380,900:1130]<np.percentile(gs[1290:1380,900:1130],7))*255
tip=np.unravel_index(np.where(front,Z,-99).argmax(),Z.shape); print('tip',tip)
# 정면에서 보이는 범위
sc=12; M=480; zg=np.full((M,M),-99.,np.float32); yy,xx=np.nonzero(cov); iy=np.clip(((172-Y[yy,xx])*sc).astype(int),0,M-1); ix=np.clip((X[yy,xx]*sc+M/2).astype(int),0,M-1); np.maximum.at(zg,(iy,ix),Z[yy,xx])
zv=cv2.remap(zg,(X*sc+M/2-.5).astype(np.float32),((172-Y)*sc-.5).astype(np.float32),cv2.INTER_NEAREST,borderValue=99)
vis=(cov&(Z>zv-.7)&(cv2.GaussianBlur(np.where(cov,nz,0).astype(np.float32),(0,0),14)>.12)).astype(np.uint8)*255
vis=cv2.morphologyEx(vis,cv2.MORPH_OPEN,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(41,41))); vis=cv2.morphologyEx(vis,cv2.MORPH_CLOSE,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(81,81)))
nn,l3,s3,_=cv2.connectedComponentsWithStats(vis); vis=(l3==l3[int(tip[0])+60,int(tip[1])]).astype(np.uint8)*255
vis=np.maximum(vis,np.roll(vis[:,::-1],2*int(tip[1])-G+1,1)); vis=(cv2.GaussianBlur(vis,(0,0),22)>127).astype(np.uint8)*255
lip=(cv2.GaussianBlur(np.maximum(lip,np.roll(lip[:,::-1],2*int(tip[1])-G+1,1)),(0,0),11)>127).astype(np.uint8)*255
# 앞에서 머리카락에 가려지는 곳
HD='/tmp/z3/real/'; j=json.load(open(HD+'hair.json')); b=open(HD+'hair.bin','rb').read(); at=lambda k,t,w: np.frombuffer(b[j['layout'][k][0]:sum(j['layout'][k])],t).reshape(-1,w)
HP,HU,HI=at('pos',np.float32,3),at('uv',np.float32,2),at('ind',np.uint32,3); al=cv2.imread(HD+'hair.png',cv2.IMREAD_UNCHANGED)[...,3]; A=al.shape[0]
s=30; W=600; zb=np.full((W,W),-1e9)
for t in HI:
    p=HP[t]; 
    if p[:,1].max()<148 or p[:,2].max()<-2: continue
    a=np.c_[p[:,0]*s+W/2,(172-p[:,1])*s]; lo=np.maximum(np.floor(a.min(0)).astype(int),0); hi=np.minimum(np.ceil(a.max(0)).astype(int)+1,W)
    if (hi<=lo).any(): continue
    gx,gy=np.meshgrid(np.arange(lo[0],hi[0])+.5,np.arange(lo[1],hi[1])+.5); d=(a[1,1]-a[2,1])*(a[0,0]-a[2,0])+(a[2,0]-a[1,0])*(a[0,1]-a[2,1])
    if abs(d)<1e-6: continue
    l0=((a[1,1]-a[2,1])*(gx-a[2,0])+(a[2,0]-a[1,0])*(gy-a[2,1]))/d; l1=((a[2,1]-a[0,1])*(gx-a[2,0])+(a[0,0]-a[2,0])*(gy-a[2,1]))/d; l=np.stack([l0,l1,1-l0-l1]); m=(l>=0).all(0)
    if not m.any(): continue
    uv=np.tensordot(HU[t].T,l,1); zz=np.tensordot(p[:,2],l,1); aa=al[np.clip(((1-uv[1])*A).astype(int),0,A-1),np.clip((uv[0]*A).astype(int),0,A-1)]; m&=aa>115
    yy,xx=gy[m].astype(int),gx[m].astype(int); np.maximum.at(zb,(yy,xx),zz[m])
hz=cv2.remap(np.maximum(zb,-50).astype(np.float32),(X*s+W/2).astype(np.float32),((172-Y)*s).astype(np.float32),cv2.INTER_NEAREST,borderValue=-50)
hid=(cov&((hz>Z)|(Y>170.5)|(Z<-1.5))).astype(np.uint8)*255; hid=cv2.medianBlur(cv2.morphologyEx(hid,cv2.MORPH_CLOSE,np.ones((41,41),np.uint8)),31)
gd=b2.copy()
ov=gd.copy(); hatch=np.zeros((G,G),np.uint8); [cv2.line(hatch,(i,0),(i-G,G),255,5) for i in range(0,2*G,46)]; ov[(hatch>0)&(hid>0)]=(210,90,170); gd=cv2.addWeighted(ov,.75,gd,.25,0)
def cont(m,c,w,fill=0):
    global gd
    if fill: o=gd.copy(); o[m>0]=c; gd=cv2.addWeighted(o,fill,gd,1-fill,0)
    cs,_=cv2.findContours(m,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_NONE); cv2.drawContours(gd,[k for k in cs if cv2.contourArea(k)>60],-1,c,w,cv2.LINE_AA)
cont(brow,(0,215,255),5,.35); cont(eyes,(255,255,0),6,.3); cont(lip,(200,0,230),6); cont(mouth,(255,255,255),4,.6); cont(no,(0,200,0),5,.4)
cv2.drawMarker(gd,(int(tip[1]),int(tip[0])),(0,200,0),cv2.MARKER_CROSS,50,7)
cv2.line(gd,(int(tip[1]),330),(int(tip[1]),2000),(255,255,255),2,cv2.LINE_AA)
cv2.imwrite('/tmp/uvr/guide_noleg.png',gd)
im=Image.fromarray(cv2.cvtColor(gd,cv2.COLOR_BGR2RGB)); dr=ImageDraw.Draw(im); ft=ImageFont.truetype('/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc',36)
L=[((255,215,0),'눈썹 자리 BROW'),((0,255,255),'눈 구멍 EYE HOLE'),((0,200,0),'콧구멍·코끝 NOSE'),((230,0,200),'입술 LIPS')]; R_=[((255,255,255),'입 틈 MOUTH GAP'),((170,90,210),'머리카락에 가림 HAIR'),((128,128,128),'도면 바깥 (회색)')]
for (x,arr) in ((40,L),(1530,R_)):
    for i,(c,t) in enumerate(arr): y=1810+i*56; dr.rectangle((x,y,x+44,y+40),fill=c,outline=(0,0,0),width=3); dr.text((x+58,y-6),t,fill=(255,255,255),font=ft,stroke_width=3,stroke_fill=(0,0,0))
im.save('/tmp/uvr/02.png')
cv2.imwrite('/tmp/uvr/v.jpg',cv2.resize(np.hstack([b2,cv2.imread('/tmp/uvr/02.png')]),(2000,1000)))

def bb(m,nm):
    n,l,st,_=cv2.connectedComponentsWithStats((m>0).astype(np.uint8))
    for k in range(1,n):
        x,y,w,h,a=st[k]
        if a>200: print(nm,'x %.1f~%.1f%%  y %.1f~%.1f%%'%(x/G*100,(x+w)/G*100,y/G*100,(y+h)/G*100))
for m,nm in ((brow,'brow'),(eyes,'eye'),(lip,'lip'),(mouth,'mouth'),(no,'nostril')): bb(m,nm)
for side in (0,1):
    xs=np.nonzero(brow[:, :1016] if side==0 else brow[:,1016:])[1]+(0 if side==0 else 1016)
    for q in (xs.min()+15,(xs.min()+xs.max())//2,xs.max()-15): c=np.nonzero(brow[:,q])[0]; print('brow at x%.1f y%.1f~%.1f'%(q/G*100,c.min()/G*100,c.max()/G*100))
print('tip',tip[1]/G*100,tip[0]/G*100)
np.save('/tmp/uvr/hid.npy',hid)

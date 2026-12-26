import cv2, numpy as np
A=cv2.imread('/mnt/user-data/uploads/f0a2cd0f-image.png'); print(A.shape); B=cv2.resize(cv2.imread('/tmp/uvr/01.png'),(1024,1024),interpolation=cv2.INTER_AREA)
g=lambda x: cv2.cvtColor(x,cv2.COLOR_BGR2GRAY).astype(np.float32)
# 바깥 경계로 전체 맞춤
m=lambda x: cv2.GaussianBlur((np.abs(x.astype(int)-128).max(-1)<10).astype(np.float32),(0,0),3)
W=np.eye(2,3,dtype=np.float32); cc,W=cv2.findTransformECC(m(B),m(A),W,cv2.MOTION_AFFINE,(3,200,1e-7),None,5); print('ecc',round(cc,4)); print(W.round(4))
# 부위별 어긋남 (px/1024)
Aw=cv2.warpAffine(A,W,(1024,1024),flags=cv2.INTER_CUBIC|cv2.WARP_INVERSE_MAP,borderMode=cv2.BORDER_REPLICATE)
for nm,(x,y,w,h) in dict(nostril=(460,630,100,60),earL=(40,490,100,180),earR=(880,490,100,180),notch=(420,60,180,160),lip=(430,690,160,120),eyeL=(330,500,130,80),eyeR=(560,500,130,80)).items():
    t=g(B)[y:y+h,x:x+w]; s=g(Aw)[y-15:y+h+15,x-15:x+w+15]; r=cv2.matchTemplate(s,t,cv2.TM_CCOEFF_NORMED); _,v,_,p=cv2.minMaxLoc(r); print(nm,'shift',p[0]-15,p[1]-15,'score',round(v,2))
cv2.imwrite('/tmp/uvr/res_aligned.png',Aw)
z=np.load('/tmp/uvr/pos.npz'); G=2048
# 결과의 눈 구멍(어두운 갈색)과 3D 구멍 비교
E=(g(cv2.resize(Aw,(G,G)))<52).astype(np.uint8); E[:, :600]=0; E[:,1430:]=0; E[:1000]=0; E[1160:]=0; E=cv2.morphologyEx(E,cv2.MORPH_OPEN,np.ones((9,9),np.uint8))
n,l,st,_=cv2.connectedComponentsWithStats(E); print('painted eye',[ (st[k,:4]/G*100).round(1).tolist() for k in range(1,n) if st[k,4]>800])
d=cv2.resize(Aw,(G,G)); gd=cv2.imread('/tmp/uvr/guide_noleg.png'); 
ln=(np.abs(gd.astype(int)-cv2.imread('/tmp/uvr/01.png').astype(int)).max(-1)>70)
o=d.copy(); o[ln]=gd[ln]; cv2.imwrite('/tmp/uvr/ov.jpg',np.hstack([o[900:1200,560:1480],o[1260:1640,560:1480][:300]]) if 0 else np.vstack([o[900:1200,560:1480],o[1260:1640,560:1480]]))

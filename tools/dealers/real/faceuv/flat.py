# 깨끗한 바탕 텍스처: CC0 피부 + 옷 칸 단색 + 새 얼굴: flat.py <얼굴 pack> <lb.npz> <out skin.jpg>
import sys, numpy as np, cv2
F=cv2.imread(sys.argv[1]+'/real/skin.jpg'); lb=np.load(sys.argv[2])['lb']; cc=np.load('/home/claude/work/tx/cc.npy'); S=cv2.imread('/tmp/uvb/cc0_full.png'); R=2048
rng=np.random.default_rng(1); n=cv2.GaussianBlur(rng.normal(0,1,(R,R)).astype(np.float32),(0,0),2.2); n/=n.std(); S=S.astype(np.float32)
def put(m,c,a):
    # 여백까지 번지게 (칸 바깥 12px)
    S[m]=(np.array(c,np.float32)+n[...,None]*a)[m]
gut=lambda m: cv2.dilate(m.astype(np.uint8),np.ones((25,25),np.uint8))>0
body=cc==1; feet=np.isin(cc,[7,8]); cl=body&(lb>0)
out=gut(cl)&(cc==0)
near=cv2.dilate(np.where(cl,lb,0).astype(np.uint8),np.ones((25,25),np.uint8)); L=np.where(cl,lb,np.where(out,near,0))
put(L==1,(34,18,150),3); put(L==2,(228,234,238),4); put(L==3,(26,26,30),2); put(gut(feet)&np.isin(cc,[0,7,8]),(30,16,120),3)
S=cv2.GaussianBlur(S,(0,0),.6); h=cc==2; hg=(cv2.dilate(h.astype(np.uint8),np.ones((9,9),np.uint8))>0)&(cc==0)|h; S[hg]=F[hg]; S[:80,:80]=F[:80,:80]
cv2.imwrite(sys.argv[3],np.clip(S,0,255).astype(np.uint8),[cv2.IMWRITE_JPEG_QUALITY,96])

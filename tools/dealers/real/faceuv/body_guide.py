# 몸·옷 도면(깨끗한 바탕) + 안내선: body_guide.py <pack> → /tmp/uvb/{base,guide,guide_noleg}.png
import sys, numpy as np, cv2
from PIL import Image, ImageDraw, ImageFont
d=sys.argv[1]; S=cv2.imread(d+'/real/skin.jpg'); lb=np.load(d+'/real/clothlb.npz')['lb']; cc=np.load('/home/claude/work/tx/cc.npy'); N=1560; G=2048
body=(cc==1)[:N,:N]; lb=lb[:N,:N].copy(); s=S[:N,:N].copy()
ys,xs=np.nonzero(cc==1); print('body chart',xs.min(),xs.max(),ys.min(),ys.max()); print({k:int(((lb==k)&body).sum()) for k in range(4)})
up=lambda m: (cv2.GaussianBlur(cv2.resize(m.astype(np.float32),(G,G),interpolation=cv2.INTER_LINEAR),(0,0),2.2)>.5)
B=up(body); Z={k:up((lb==k)&body)&B for k in range(4)}
b=cv2.resize(s,(G,G),interpolation=cv2.INTER_CUBIC).astype(np.float32)
rng=np.random.default_rng(1); n=cv2.GaussianBlur(rng.normal(0,1,(G,G)).astype(np.float32),(0,0),3); n/=n.std()
b[Z[1]]=(np.array([34,18,150],np.float32)+n[...,None]*3)[Z[1]]; b[Z[2]]=(np.array([228,234,238],np.float32)+n[...,None]*4)[Z[2]]; b[Z[3]]=(np.array([26,26,30],np.float32)+n[...,None]*2)[Z[3]]
b=cv2.GaussianBlur(b,(0,0),1.2); b[~B]=128; b=np.clip(b,0,255).astype(np.uint8); cv2.imwrite('/tmp/uvb/base.png',b)
g=b.copy().astype(np.float32); col={1:(235,150,40),2:(0,215,255),3:(70,200,40)}
for k,c in col.items(): g[Z[k]]=g[Z[k]]*.42+np.array(c,np.float32)*.58
g=np.clip(g,0,255).astype(np.uint8)
for k,c in ((1,(140,60,0)),(2,(0,110,170)),(3,(10,90,0)),(0,(200,0,230))):
    cs,_=cv2.findContours(Z[k].astype(np.uint8),cv2.RETR_LIST,cv2.CHAIN_APPROX_NONE); cv2.drawContours(g,[q for q in cs if cv2.contourArea(q)>300],-1,c,5,cv2.LINE_AA)
cx=int(round((xs.min()+xs.max())/2/N*G)); cv2.line(g,(cx,60),(cx,1500),(255,255,255),2,cv2.LINE_AA); print('center %',cx/G*100)
cv2.imwrite('/tmp/uvb/guide_noleg.png',g); np.savez_compressed('/tmp/uvb/zones.npz',B=B,**{f'z{k}':v for k,v in Z.items()})
n_,l_,st,_=cv2.connectedComponentsWithStats(Z[2].astype(np.uint8)); print('fur',[(st[k,:4]/G*100).round(1).tolist() for k in range(1,n_) if st[k,4]>3000])
n_,l_,st,_=cv2.connectedComponentsWithStats(Z[3].astype(np.uint8)); print('belt',[(st[k,:4]/G*100).round(1).tolist() for k in range(1,n_) if st[k,4]>2000])
cv2.imwrite('/tmp/uvb/v.jpg',cv2.resize(np.hstack([b,g]),(1800,900)))

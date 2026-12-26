# 높이·재질 지도를 새 옷 그림에서: maps.py <real> <h.npz>
import sys, numpy as np, cv2
d=sys.argv[1]; z=np.load(sys.argv[2]); hp,md=z['hp'],z['md']; lb=np.load(d+'/clothlb.npz')['lb']; cc=np.load('/home/claude/work/tx/cc.npy'); body=cc==1
soft=lambda m,s: cv2.GaussianBlur((m&body).astype(np.float32),(0,0),s); f=soft(lb==2,4); r=soft(lb==1,4); b=soft(lb==3,2)
print('hp std fur',hp[(lb==2)&body].std().round(2),'red md',md[(lb==1)&body].std().round(2))
rng=np.random.default_rng(5); vn=cv2.GaussianBlur(rng.normal(0,1,lb.shape).astype(np.float32),(0,0),1.1); vn/=vn.std()
H=f*np.clip(hp,-16,16)*1.5+r*(np.clip(cv2.GaussianBlur(md,(0,0),2),-9,9)*.55+vn*.9)+b*np.clip(hp,-14,14)*1.0
cv2.imwrite(d+'/det.png',np.clip(128+H,0,255).astype(np.uint8))
m=cv2.imread(d+'/mat.png').astype(np.float32); S=m.shape[0]; F=cv2.resize(f,(S,S),interpolation=cv2.INTER_AREA); L=cv2.resize(lb,(S,S),interpolation=cv2.INTER_NEAREST)
q=(L==2); m[...,0][q]=128; m[...,1][q]=120; m[...,2][q]=250   # 털: 격자 결 없음, 광택 줄임
cv2.imwrite(d+'/mat.png',np.clip(m,0,255).astype(np.uint8))
# 털 밝기: 게임 조명에서 하얗게 날아가지 않게 조금 낮추고 털 결 대비를 올림
for n,q_ in (('skin.jpg',96),):
    s=cv2.imread(d+'/'+n).astype(np.float32); g=cv2.GaussianBlur(((lb==2)&body).astype(np.float32),(0,0),2)[...,None]; w=np.clip((cv2.cvtColor(s.astype(np.uint8),cv2.COLOR_BGR2HSV)[...,1:2].astype(np.float32)*-1+80)/40,0,1); lo=cv2.GaussianBlur(s,(0,0),6)
    t=(lo*.83+(s-lo)*1.75); a=g*w; s=s*(1-a)+t*a; cv2.imwrite(d+'/'+n,np.clip(s,0,255).astype(np.uint8),[cv2.IMWRITE_JPEG_QUALITY,q_])
    cv2.imwrite(d+'/skin_s.jpg',cv2.resize(np.clip(s,0,255).astype(np.uint8),(1024,1024),interpolation=cv2.INTER_AREA),[cv2.IMWRITE_JPEG_QUALITY,90])

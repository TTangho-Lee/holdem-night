import numpy as np, json
from PIL import Image
import sys; sys.path.insert(0,'/home/user/dz/tools')
from f08 import load
F=load(); uv=np.array(F['uv']); keep=np.load('f08_hairtris.npy')
im=np.asarray(Image.open('/home/claude/holdem-night/client/avatars/dealers/d8/head.jpg').convert('RGB'))/255.
H,W=im.shape[:2]
bs=[(1/3,1/3,1/3),(.7,.15,.15),(.15,.7,.15),(.15,.15,.7)]
out=[];drop=0
for t in keep:
  u=uv[3*t:3*t+3]
  c=[im[int(np.clip((b@u)[1]*H,0,H-1)),int(np.clip((b@u)[0]*W,0,W-1))] for b in map(np.array,bs)]
  lum=np.array([x.mean() for x in c]); 
  if (lum>0.35).sum()>=2: drop+=1
  else: out.append(int(t))
print(len(keep),drop)
import os
if os.environ.get('KEEP') == 'mask':  # 텍스처 밝기 대신 F08 머리카락 칸(bk/f08_hairmask.png)으로
  hm=np.asarray(Image.open('/home/user/dz/bk/f08_hairmask.png').convert('L'))/255.; H2,W2=hm.shape; out=[]
  for t in keep:
    u=uv[3*t:3*t+3]
    v=[hm[int(np.clip((1-(b@u)[1])*H2,0,H2-1)),int(np.clip((b@u)[0]*W2,0,W2-1))] for b in map(np.array,bs)]
    if (np.array(v)>0.5).sum()>=2: out.append(int(t))
  print('mask keep',len(out))
np.save('f08_hairtris2.npy',np.array(out))

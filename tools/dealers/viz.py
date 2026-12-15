import numpy as np, json, sys
from PIL import Image
pre, texp, out = sys.argv[1], sys.argv[2], sys.argv[3]
J=json.load(open(pre+'.json')); S=J['size']
P=np.fromfile(pre+'_pos.f32',np.float32).reshape(S,S,4)[::-1]
T=np.asarray(Image.open(texp).convert('RGB').resize((S,S)),np.float32)/255
m=P[...,3]>0; y=P[...,1]
img=T*0.6
# y contours every 5 cm
c=(np.abs((y%5)-2.5)>2.25)&m
img[c]=[1,1,0]
c10=(np.abs((y%10)-5)>4.6)&m
img[c10]=[0,1,1]
Image.fromarray((img*255).astype(np.uint8)).save(out)

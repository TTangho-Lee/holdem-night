import numpy as np, cv2, sys
sys.path.insert(0,'/home/user/ly')
import preview, f08parts, mhbody, common
n=int(sys.argv[1]); out=sys.argv[2]; at=eval(sys.argv[3]) if len(sys.argv)>3 else (0,145,0); dist=float(sys.argv[4]) if len(sys.argv)>4 else 110
D=f'd{n}'; d=np.load(f'{D}/parts.npz'); V0=np.load(f'{D}/body.npz')['V']; V0=V0+np.load(f'{D}/nipfix.npy') if __import__('os').path.exists(f'{D}/nipfix.npy') else V0; si,sw,names=mhbody.weights(); wh=common.head_weight(si,sw,names); k,s=common.neck(n)
Va=common.neck_adjust(V0,wh,k,s)
F=f08parts.F8(); ft=cv2.imread('/home/user/dz/src/Female_Adult_08/head_color.png')[:,:,::-1]
te=f08parts.tris('eye'); P8=F['P'].astype(float); uv8=F['uv'].astype(float)
import json as _js, os as _os
_P8=P8.copy()
if _os.path.exists(f'{D}/eye.json') and _os.environ.get('EYEOFF','1')=='1':
    _eo=_js.load(open(f'{D}/eye.json'))
    for _S,_sg in (('L',1),('R',-1)):
        _m=(_P8[:,0]>0)==(_sg>0); _ev=np.unique(te); _sel=np.zeros(len(_P8),bool); _sel[_ev]=True; _sel&=_m; _P8[_sel]+=np.array(_eo[_S])
Pe=common.neck_adjust(_P8[te.ravel()], np.ones(te.size), k, s)
import parts as _PT
_tl=_PT.islands()
parts=[{'P':Va[d['head_vi']],'I':d['head_I'],'UV':d['head_UV'],'tex':cv2.imread(f'{D}/tex_head.png')[:,:,::-1]},
 {'P':Va[d['body_vi']],'I':d['body_I'],'UV':d['body_UV'],'tex':cv2.imread(f'{D}/tex_body.png')[:,:,::-1]},
 {'P':Pe,'I':np.arange(te.size).reshape(-1,3),'UV':uv8[te.ravel()],'tex':ft,'spec':0.6}]
preview.save(preview.views(parts, at=at, dist=dist, H=420, W=420),out)
import os
if os.path.exists(f'{D}/hairshell.npz'):
    h=np.load(f'{D}/hairshell.npz'); tx=cv2.imread(f'{D}/tex_hair.png',cv2.IMREAD_UNCHANGED); tx=tx[:,:,[2,1,0,3]]
    col=np.ones((len(h['P']),4)); col[h['layer']==1,:3]=0.45
    parts.append({'P':h['P'],'I':h['I'],'UV':h['UV'],'tex':tx,'col':col,'cut':0.5,'spec':0.15})
    preview.save(preview.views(parts, at=at, dist=dist, H=420, W=420),out)
if os.path.exists(f'{D}/hair.npz') and os.environ.get('HAIR','0')=='1':
    h=np.load(f'{D}/hair.npz'); L=h['layer']
    col=np.ones((len(h['P']),4)); base=np.array([0.10,0.08,0.07]) if 'HCOL' not in os.environ else np.array(eval(os.environ['HCOL']))
    col[:,:3]=base*(0.6+0.4*(1-L/ max(L.max(),1)))[:,None]
    parts.append({'P':h['P'],'I':h['I'],'col':col,'spec':0.3})
    preview.save(preview.views(parts, at=at, dist=dist, H=420, W=420),out)
import glob
for fa in sorted(glob.glob(f'{D}/acc_*.npz')):
    a_=np.load(fa); parts.append({'P':a_['P'],'I':a_['I'],'UV':a_['UV'],'tex':cv2.imread(f'{D}/tex_'+os.path.basename(fa)[:-4]+'.png')[:,:,::-1],'spec':0.15})
    preview.save(preview.views(parts, at=at, dist=dist, H=420, W=420),out)
if os.path.exists(f'{D}/cloth_top.npz') and os.environ.get('CLOTH','1')=='1':
    hide=np.concatenate([np.load(f'{D}/hide_tris.npy'), np.where(np.isin(_tl,[3,6]))[0]]); tset=set(hide.tolist())
    # 몸 부위에서 숨길 삼각형 빼기: parts.npz 의 body_I 는 split_uv 된 순서 → 원래 삼각형 번호가 필요
    import parts as PT
    tt=mhbody.topology(); head,body,_=PT.split(); bodyidx=np.where(body)[0]; headidx=np.where(head)[0]
    keepb=~np.isin(bodyidx, hide); keeph=~np.isin(headidx, hide)
    parts[0]['I']=parts[0]['I'][keeph]; parts[1]['I']=parts[1]['I'][keepb]
    ct=np.load(f'{D}/cloth_top.npz'); parts.append({'P':ct['P'],'I':ct['I'],'UV':ct['UV'],'tex':cv2.imread(f'{D}/tex_top.png')[:,:,::-1],'spec':0.2})
    if os.path.exists(f'{D}/cloth_skirt.npz'):
        cs_=np.load(f'{D}/cloth_skirt.npz'); parts.append({'P':cs_['P'],'I':cs_['I'],'UV':cs_['UV'],'tex':cv2.imread(f'{D}/tex_skirt.png')[:,:,::-1],'spec':0.2})
    if os.environ.get('NOBODY'): parts.pop(1)
    preview.save(preview.views(parts, at=at, dist=dist, H=int(os.environ.get('PH','420')), W=420),out)

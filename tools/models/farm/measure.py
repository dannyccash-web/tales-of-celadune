import os, numpy as np, cv2, json
from PIL import Image, ImageDraw
HERE = os.path.dirname(os.path.abspath(__file__)) + '/'
D = os.environ.get('D3_ASSETS', HERE + 'src/')
V=json.load(open(HERE + 'views.json'))
V['D3_Stable_Turnaround']=[[4,98,610,465],[610,98,931,465]]+V['D3_Stable_Turnaround'][1:]
json.dump(V,open(HERE + 'views.json','w'))
res={}
for f,views in V.items():
    if 'Silo' in f or 'Well' in f: continue
    im=np.array(Image.open(D+f+'.png').convert('RGBA'))
    rgb=cv2.GaussianBlur(im[...,:3],(0,0),4); hsv=cv2.cvtColor(rgb,cv2.COLOR_RGB2HSV).astype(int)
    a=im[...,3]>60
    th=(hsv[...,2]>150)&(hsv[...,1]>95)&a
    out=[]
    vis=Image.fromarray(im).convert('RGBA'); bg=Image.new('RGBA',vis.size,(255,0,255,255)); bg.alpha_composite(vis); d=ImageDraw.Draw(bg)
    for k,(x0,y0,x1,y1) in enumerate(views[:4]):
        m=a[y0:y1,x0:x1]; t=th[y0:y1,x0:x1]
        H=y1-y0
        ground=y1
        # wall extents: mask extents on a row a little above ground, ignoring steps (use 8% of height up)
        r=int(H*0.08); xs=np.where(m[H-r])[0]
        wl,wr=x0+xs[0],x0+xs[-1]
        # roof extents: widest mask row in upper 75%
        widths=[(np.where(m[y])[0][[0,-1]] if m[y].any() else (0,0)) for y in range(H)]
        rl=x0+min(w[0] for w in widths[:int(H*0.8)] if True); rr=x0+max(w[1] for w in widths[:int(H*0.8)])
        # eave: lowest row where thatch present just inside the wall edges (outer 6% of wall width)
        band=max(4,int((wr-wl)*0.06))
        def lowest(cx0,cx1):
            col=t[:, cx0-x0:cx1-x0].mean(1); ys=np.where(col>0.5)[0]; return y0+ys[-1] if len(ys) else None
        eL=lowest(wl+2,wl+2+band); eR=lowest(wr-2-band,wr-2)
        eave=int(np.median([e for e in (eL,eR) if e is not None]))
        ridge=y0
        out.append(dict(box=[x0,y0,x1,y1],wl=int(wl),wr=int(wr),rl=int(rl),rr=int(rr),eave=eave,ground=int(ground),ridge=int(ridge)))
        d.line([(wl,ground),(wl,eave)],fill=(0,255,0),width=3); d.line([(wr,ground),(wr,eave)],fill=(0,255,0),width=3)
        d.line([(rl,eave),(rr,eave)],fill=(255,0,0),width=3); d.line([(rl,ridge),(rr,ridge)],fill=(0,255,255),width=2)
    res[f]=out; print(f,[ (o['wr']-o['wl'], o['ground']-o['eave'], o['ground']-o['ridge'], o['rr']-o['rl']) for o in out])
    
json.dump(res,open(HERE + 'meas.json','w'),indent=0)

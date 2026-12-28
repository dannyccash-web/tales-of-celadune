# Usage: python3 tools/models/sprites/cut_sheet.py <3x3 sheet.png> <out_walk_sheet.png> [body]   (body = anchor on the whole body, for animals)
# Cut a 3x3 character sheet (rows: toward camera, away, right; columns:
# step A, step B, standing) into one row of 9 cells: front A,B,stand, back..., right...
# Every frame keeps the sheet's scale; each is moved so its lowest pixel sits on a
# shared baseline, and each direction's frames share one horizontal anchor (the
# middle of the upper body), so the body doesn't jitter between frames.
import sys, json, numpy as np
from PIL import Image
src, out = sys.argv[1], sys.argv[2]
BODY = len(sys.argv) > 3 and sys.argv[3] == 'body'   # animals: anchor on the whole body
im = np.array(Image.open(src).convert('RGBA'))
a = im[..., 3]
def splits(occ):
    runs=[];s=None
    for i,v in enumerate(occ):
        if v and s is None: s=i
        if not v and s is not None: runs.append((s,i)); s=None
    if s is not None: runs.append((s,len(occ)))
    assert len(runs)==3, runs
    return [0,(runs[0][1]+runs[1][0])//2,(runs[1][1]+runs[2][0])//2,len(occ)]
cs=splits((a>24).any(0)); rs=splits((a>24).any(1))
frames=[]
for r in range(3):
    row=[]
    for c in range(3):
        cell=im[rs[r]:rs[r+1], cs[c]:cs[c+1]].copy()
        m=cell[...,3]>24
        # keep only the biggest blob (drop specks from a neighbour)
        from scipy import ndimage
        lab,n=ndimage.label(m); 
        if n>1:
            sizes=ndimage.sum(m,lab,range(1,n+1)); keep=lab==(1+int(np.argmax(sizes)))
            keep=ndimage.binary_dilation(keep,iterations=3); cell[~keep]=0; m=cell[...,3]>24
        ys,xs=np.where(m); top,bot=ys.min(),ys.max()
        band=m[int(top+0.3*(bot-top)):int(top+0.8*(bot-top))] if BODY else m[int(top+0.15*(bot-top)):int(top+0.55*(bot-top))]
        ax=np.where(band)[1].mean()
        row.append(dict(cell=cell,top=top,bot=bot,ax=ax,x0=xs.min(),x1=xs.max()))
    # one anchor per direction: average of the three
    A=np.mean([f['ax'] for f in row])
    for f in row: f['A']=A
    frames+=row
left=max(f['A']-f['x0'] for f in frames)+6; right=max(f['x1']-f['A'] for f in frames)+6
half=int(np.ceil(max(left,right))); CW=2*half
CH=int(max(f['bot']-f['top'] for f in frames))+10; BASE=CH-3
sheet=np.zeros((CH,CW*9,4),np.uint8)
for k,f in enumerate(frames):
    dx=int(round(half-f['A'])); dy=int(BASE-f['bot'])
    c=f['cell']; h,w=c.shape[:2]
    canvas=np.zeros((CH,CW,4),np.uint8)
    ys0,ys1=max(0,-dy),min(h,CH-dy); xs0,xs1=max(0,-dx),min(w,CW-dx)
    canvas[ys0+dy:ys1+dy, xs0+dx:xs1+dx]=c[ys0:ys1,xs0:xs1]
    lost=(c[...,3]>24).sum()-(canvas[...,3]>24).sum()
    assert lost<50, (k,lost)
    sheet[:,k*CW:(k+1)*CW]=canvas
Image.fromarray(sheet).save(out)
stand=frames[2]
print(json.dumps({'cols':9,'cell':[CW,CH],'content':round((stand['bot']-stand['top'])/CH,3)}))

# Cut a 3x3 character sheet (rows: toward camera, away, right; columns:
# step A, step B, standing) into one row of 9 cells: front A,B,stand, back..., right...
# Every frame keeps the sheet's scale. Heads line up (2026-12-28, Danny): each
# frame's head sits on the cell's centre line and its top at the same height as
# the standing frame's, whose feet stand on the baseline.
import sys, json, numpy as np
from PIL import Image
src, out = sys.argv[1], sys.argv[2]
im = np.array(Image.open(src).convert('RGBA'))
a = im[..., 3]
def splits(occ):
    runs=[];s=None
    for i,v in enumerate(occ):
        if v and s is None: s=i
        if not v and s is not None: runs.append((s,i)); s=None
    if s is not None: runs.append((s,len(occ)))
    runs=[r for r in runs if r[1]-r[0]>=12]   # drop stray specks between rows (Elowen's sheet, 2026-12-31)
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
        ys,xs=np.where(m); top,bot=ys.min(),ys.max(); H=bot-top
        # head position: centre of the widest run in each row near the top of
        # the figure (a staff or pitchfork beside the head is a separate,
        # narrower run, so it doesn't pull the centre off)
        cs_=[]
        for y in range(int(top+0.04*H), int(top+0.13*H)+1):
            lab1,n1=ndimage.label(m[y])
            if n1==0: continue
            best=max(range(1,n1+1), key=lambda i:(lab1==i).sum())
            idx=np.where(lab1==best)[0]; cs_.append((idx[0]+idx[-1])/2)
        ax=float(np.median(cs_))
        bs_=[]                               # body centre, same trick lower down
        for y in range(int(top+0.3*H), int(top+0.6*H)+1, 3):
            lab1,n1=ndimage.label(m[y])
            if n1==0: continue
            best=max(range(1,n1+1), key=lambda i:(lab1==i).sum())
            idx=np.where(lab1==best)[0]; bs_.append((idx[0]+idx[-1])/2)
        bx=float(np.median(bs_))
        row.append(dict(cell=cell,top=top,bot=bot,ax=ax,bx=bx,x0=xs.min(),x1=xs.max()))
    # line every frame's head up with the standing frame's head (column 3)
    st=row[2]
    off=st['ax']-st['bx']                   # standing frame: head relative to body
    for f in row:
        # the standing frame's body sits on the centre line (so turning round
        # doesn't make the figure jump); every frame's head lines up with it
        f['A']=f['ax']-off
        f['dyh']=st['bot']-st['top']        # head top -> standing feet distance
    frames+=row
left=max(f['A']-f['x0'] for f in frames)+6; right=max(f['x1']-f['A'] for f in frames)+6
half=int(np.ceil(max(left,right))); CW=2*half
CH=int(max(max(f['bot']-f['top'], f['dyh']) for f in frames))+14; BASE=CH-6
sheet=np.zeros((CH,CW*9,4),np.uint8)
for k,f in enumerate(frames):
    dx=int(round(half-f['A'])); dy=int(BASE-f['dyh']-f['top'])   # head top at the same height in every frame
    c=f['cell']; h,w=c.shape[:2]
    canvas=np.zeros((CH,CW,4),np.uint8)
    ys0,ys1=max(0,-dy),min(h,CH-dy); xs0,xs1=max(0,-dx),min(w,CW-dx)
    canvas[ys0+dy:ys1+dy, xs0+dx:xs1+dx]=c[ys0:ys1,xs0:xs1]
    lost=(c[...,3]>24).sum()-(canvas[...,3]>24).sum()
    assert lost<400, (k,lost)
    sheet[:,k*CW:(k+1)*CW]=canvas
Image.fromarray(sheet).save(out)
stand=frames[2]
print(json.dumps({'cols':9,'cell':[CW,CH],'content':round(stand['dyh']/CH,3)}))

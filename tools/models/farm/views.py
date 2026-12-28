import os, numpy as np, json
from PIL import Image
from scipy import ndimage
HERE = os.path.dirname(os.path.abspath(__file__)) + '/'
D = os.environ.get('D3_ASSETS', HERE + 'src/')
FILES=['D3_Farmhouse_Turnaround','D3_Farmhouse_Turnaround_v2','D3_Small_Cottage_Turnaround','D3_Small_Cottage_Turnaround_v2','D3_Farm_Barn_Turnaround','D3_Farm_Barn_Turnaround_v2','D3_Stable_Turnaround','D3_Silo_Turnaround','D3_Well_Turnaround']
out={}
for f in FILES:
    a=np.array(Image.open(D+f+'.png'))[...,3]>40
    # split top/bottom row of views by an empty horizontal band
    rows=a.any(1); 
    # find gaps
    lab,n=ndimage.label(rows); bands=ndimage.find_objects(lab)
    views=[]
    for b in bands:
        y0,y1=b[0].start,b[0].stop
        if y1-y0<40: continue
        cols=a[y0:y1].any(0); lc,nc=ndimage.label(ndimage.binary_closing(cols,iterations=3)); 
        for c in ndimage.find_objects(lc):
            x0,x1=c[0].start,c[0].stop
            if x1-x0<40: continue
            sub=a[y0:y1,x0:x1]; ys=np.where(sub.any(1))[0]
            views.append([int(x0),int(y0+ys[0]),int(x1),int(y0+ys[-1]+1)])
    out[f]=views; print(f,len(views),views)
json.dump(out,open(HERE + 'views.json','w'))

# Finds the player's joints in each frame of player_walk_sheet.png with
# MediaPipe Pose (pip install mediapipe; model: pose_landmarker_heavy.task from
# storage.googleapis.com/mediapipe-models/pose_landmarker/...). Run once:
#   python3 pose.py <pose_landmarker_heavy.task>   -> player_pose.json
# (build_armor_layers.py fixes the joints it got wrong, in POSE_FIX.)
import mediapipe as mp, numpy as np, json, sys
from PIL import Image
from mediapipe.tasks import python as mpp
from mediapipe.tasks.python import vision
opts = vision.PoseLandmarkerOptions(base_options=mpp.BaseOptions(model_asset_path=sys.argv[1]), running_mode=vision.RunningMode.IMAGE, num_poses=1)
det = vision.PoseLandmarker.create_from_options(opts)
im = Image.open(__file__.rsplit('/', 1)[0] + '/../../../assets/images/player_walk_sheet.png')
W=302; out={}
NAMES={11:'lsh',12:'rsh',13:'lel',14:'rel',15:'lwr',16:'rwr',23:'lhip',24:'rhip',25:'lkn',26:'rkn',27:'lan',28:'ran',0:'nose',19:'lidx',20:'ridx'}
for f in range(9):
    fr = im.crop((f*W,0,f*W+W,508))
    pad = Image.new('RGB',(W+200,708),(128,128,128)); pad.paste(fr,(100,100),fr)
    arr = np.asarray(pad)
    r = det.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=arr))
    if not r.pose_landmarks: print(f,'none'); continue
    lm = r.pose_landmarks[0]
    out[f] = {n:[round(lm[i].x*(W+200)-100,1), round(lm[i].y*708-100,1), round(lm[i].visibility,2)] for i,n in NAMES.items()}
    print(f, {k:v[:2] for k,v in out[f].items()})
json.dump(out, open(__file__.rsplit('/', 1)[0] + '/player_pose.json', 'w'))

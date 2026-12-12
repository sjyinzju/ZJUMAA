"""Layer the photographed campus garden and the entrance's afternoon clouds."""
from pathlib import Path
import numpy as np
from PIL import Image, ImageOps

root = Path(__file__).resolve().parents[1]
photos = root / "photo/by GH"
out = root / "public/models/campus-horizon.jpg"
w, h = 2048, 1024
y, x = np.indices((h, w))
lat = (h/2 - y) / h * np.pi
height = np.power(np.clip(np.sin(lat) / .94, 0, 1), .67)[..., None]
sky = np.array([200, 218, 222]) * (1-height) + np.array([32, 89, 133]) * height

# Only the open sky above the parapet. Fade the top and bottom into the dome.
source = ImageOps.exif_transpose(Image.open(photos / "IMG_5008.jpg")).convert("RGB")
strip = source.crop((0,0,source.width,round(source.height*.246))).resize((w//4,141))
clouds = np.array(strip,dtype=float)
cover = np.clip((clouds[:,:,0]-127)/118,0,1)**1.2
cover *= np.sin(np.linspace(0,np.pi,len(cover)))[:,None]**.54
cover = np.tile(np.concatenate([cover,cover[:,::-1]],axis=1),(1,2))
layer = sky[h//2-153:h//2-12]
layer += (np.array([252,245,232])-layer)*cover[:,:,None]*.68

view = ImageOps.exif_transpose(Image.open(photos / "IMG_5291.jpg")).convert("RGB")
# Three unobstructed panes above the horizontal safety band.
panes = [(1580,1430,2330,3090),(100,1430,1210,3090),(2700,1430,3130,3090)]
for i in range(14):
    start, end = round(i*w/14), round((i+1)*w/14)
    crown = view.crop(panes[i%3])
    if i%2: crown = ImageOps.mirror(crown)
    depth = round(29 + 5 * np.sin(i*2.7))
    pixels = np.asarray(crown.resize((end-start,depth)), dtype=float)
    alpha = np.clip((246 - pixels.min(axis=2))/46,0,1)[...,None]
    row, col = np.indices((depth,end-start))
    fade = np.clip(np.minimum(col,end-start-1-col)/8,0,1)*np.clip(row/5,0,1)
    alpha *= fade[...,None]
    canopy = pixels*.68 + np.array([130,157,153])*.32
    patch = sky[h//2-depth:h//2,start:end]
    patch[:] = patch*(1-alpha) + canopy*alpha
sky[h//2:] = np.array([141,151,123])
out.parent.mkdir(parents=True, exist_ok=True)
Image.fromarray(np.uint8(np.clip(sky,0,255))).save(out,quality=89,optimize=True)

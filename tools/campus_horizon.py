"""Prepare a distant garden and sky from two project field photographs."""
from pathlib import Path
import numpy as np
from PIL import Image, ImageOps

root = Path(__file__).resolve().parents[1]
photos = root / "photo/by GH"
out = root / "public/models/campus-horizon.jpg"
w, h = 2048, 1024
y, x = np.indices((h, w))
lat = (h/2 - y) / h * np.pi
height = np.clip(np.sin(lat) / .8, 0, 1)[..., None]
sky = np.array([213, 219, 215]) * (1-height) + np.array([111, 151, 186]) * height

day = ImageOps.exif_transpose(Image.open(photos / "IMG_5008.jpg")).convert("RGB")
day = day.crop((0, 0, day.width, int(day.height * .248))).resize((1024, 210))
cloud = np.asarray(day, dtype=float)
cloud_u = ((x / w * 2 + .07) % 1) * 2 - 1
cloud_v = np.clip(1 - lat / .28, 0, 1)
color = cloud[(cloud_v * 209).astype(int), (abs(cloud_u) * 1023).astype(int)]
weight = (.31 * np.clip(lat/.09, 0, 1) * np.clip((.36-lat)/.14, 0, 1))[..., None]
sky = sky*(1-weight) + color*weight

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
    canopy = pixels*.63 + np.array([150,163,153])*.37
    patch = sky[h//2-depth:h//2,start:end]
    patch[:] = patch*(1-alpha) + canopy*alpha
sky[h//2:] = np.array([141,151,123])
out.parent.mkdir(parents=True, exist_ok=True)
Image.fromarray(np.uint8(np.clip(sky,0,255))).save(out,quality=89,optimize=True)

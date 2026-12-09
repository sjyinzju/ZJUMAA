"""Build small portable maps from the exhibition photographs in photo/by GH/JPG."""
from pathlib import Path
import math
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageOps

ROOT = Path(__file__).resolve().parents[1]
PHOTO = ROOT / "photo" / "by GH" / "JPG"
OUT = Path(sys.argv[1])


def photo(number, width):
    im = ImageOps.exif_transpose(Image.open(PHOTO / f"IMG_{number}.JPG")).convert("RGB")
    return im.resize((width, round(im.height * width / im.width)), Image.Resampling.LANCZOS)


def stonegrain(size):
    # One plain flank, away from the bright floor reflection and the carved wing.
    original = photo("5924", 2300).crop((895, 780, 1335, 996))
    # Remove broad directional light before repeating. Mirror borders to hide tiling seams.
    avg = np.asarray(original.filter(ImageFilter.GaussianBlur(26)), dtype=float)
    arr = (np.asarray(original, dtype=float) - avg)*.60 + [87, 81, 63]
    tile = Image.fromarray(np.uint8(np.clip(arr, 0, 255)))
    sheet = Image.new("RGB", size)
    for j, y in enumerate(range(0, size[1], tile.height)):
        for i, x in enumerate(range(0, size[0], tile.width)):
            patch = ImageOps.mirror(tile) if i % 2 else tile
            sheet.paste(ImageOps.flip(patch) if j % 2 else patch, (x, y))
    return sheet


def normals(height, strength):
    arr = np.asarray(height, dtype=float) / 255
    dy, dx = np.gradient(arr)
    vec = np.stack((-dx * strength, dy * strength, np.ones_like(dx)), -1)
    vec /= np.linalg.norm(vec, axis=-1, keepdims=True)
    return Image.fromarray(np.uint8((vec + 1) * 127.5))


def body_maps():
    # u follows breast to tail; v is the angle around the body. The two chased wings
    # curve along its back as in IMG_5924 and IMG_5925.
    w, h = 2048, 1280
    relief = Image.new("L", (w, h), 122)
    d = ImageDraw.Draw(relief)
    def line(points, value, width=2):
        d.line([(round(u*w), round(v*h)) for u,v in points], fill=value, width=width)
    def scallop(u,v,sx,sy,side):
        p = [(u+sx*(t-.5)*2,v+side*sy*math.sin(math.pi*t)) for t in np.linspace(0,1,10)]
        line(p, 64, 2)
        line([(a, b-side*.0014) for a,b in p], 162, 2)
    for side in (-1,1):
        # Chest plumage and bands of spatulate tail coverts.
        for row in range(22):
            v=row*.013
            for col in range(46):
                u=col*.025+(row%2)*.0125
                if u<.52-.30*(v/.27)**2 and v < .267-.065*u:
                    scallop(u, .5+side*v, .0124,.011,side)
                if .76<u<.982 and .10 < v < .188-(u-.8)*.18:
                    scallop(u,.5+side*v,.013,.012,side)
        for k in range(5):
            start=.135+.021*k
            end=.99-.037*k
            def feather(t):
                curve=math.sin(math.pi*t)**.68
                return start+(end-start)*t, .036+.086*t+(.032+.023*k)*curve
            outer=[]; inner=[]
            for t in np.linspace(.001,.999,200):
                x,v=feather(t)
                width=.0125*math.sin(math.pi*t)**.45
                outer.append((x,.5+side*(v+width)))
                inner.append((x,.5+side*(v-width)))
            d.polygon([(round(u*w),round(v*h)) for u,v in outer+inner[::-1]],fill=149)
            line(outer,61,3);line(inner,80,2)
            for t in np.linspace(.04,.966,160):
                x,v=feather(t)
                width=.0115*math.sin(math.pi*t)**.45
                line([(x-.001,.5+side*(v-width)),(x+.003,.5+side*(v+width))],85,1)
    grain=stonegrain((w,h))
    height=np.asarray(relief,dtype=float)
    arr=np.asarray(grain,dtype=float)
    u,v=np.meshgrid(np.linspace(0,1,w),np.linspace(0,1,h))
    dorsal=np.exp(-((v-.5)/.23)**4)
    cast=(height-122)*.78
    arr+=np.stack((dorsal*19+cast,dorsal*14+cast,dorsal*4+cast),-1)
    # Use the actual chased wing and terminal scale frieze from the near-rear
    # photograph. Each control pair follows the two borders of that band.
    wing=np.asarray(photo("5925",2300),dtype=float)
    marks=[0,.12,.29,.5,.68,.82,1]
    inner=[(473,169),(467,217),(503,268),(591,303),(738,331),(870,354),(1028,351)]
    outer=[(421,194),(373,258),(377,333),(470,397),(628,439),(769,465),(1028,391)]
    m=np.clip((u-.115)/.875,0,1)
    spread=np.sin(np.pi*m)**.60
    inner_v=.048+.054*m+.024*spread
    outer_v=inner_v+.023+.119*spread
    across=(np.abs(v-.5)-inner_v)/(outer_v-inner_v)
    s=np.clip(across,0,1)
    axes=list(zip(*inner));far=list(zip(*outer))
    xx=np.uint16(2*((1-s)*np.interp(m,marks,axes[0])+s*np.interp(m,marks,far[0])))
    yy=np.uint16(2*((1-s)*np.interp(m,marks,axes[1])+s*np.interp(m,marks,far[1])))
    band=wing[yy,xx]*[.89,.90,.84]
    alpha=np.clip(20*np.minimum(across,1-across),0,1)*np.clip(34*np.minimum(m,1-m),0,1)
    arr=arr*(1-alpha[:,:,None])+band*alpha[:,:,None]
    color=Image.fromarray(np.uint8(np.clip(arr,0,255)))
    color.save(OUT/"body.jpg",quality=91)
    rough=np.asarray(ImageOps.grayscale(grain),dtype=float)-80
    etched=np.asarray(ImageOps.grayscale(color),dtype=float)-np.asarray(ImageOps.grayscale(color).filter(ImageFilter.GaussianBlur(2.5)),float)
    height=(1-alpha)*height+alpha*(122+etched*.9)
    grain_height=np.uint8(np.clip(height+rough*.65,0,255))
    normals(Image.fromarray(grain_height).filter(ImageFilter.GaussianBlur(.55)),3.8).save(OUT/"body-normal.jpg",quality=91)
    grain.resize((720,512)).save(OUT/"bronze.jpg",quality=90)
    neck=Image.new("L",(768,512),123)
    draw=ImageDraw.Draw(neck)
    for j in range(-2,21):
        for i in range(-2,23):
            x=i*38+(j%2)*19; y=j*28
            draw.arc((x,y-6,x+38,y+32),0,180,fill=72,width=3)
            draw.arc((x+1,y-8,x+37,y+29),0,180,fill=158,width=2)
    n=np.asarray(neck,dtype=float)
    # The neck and hatch retain the small scalloped upper edges visible on IMG_5919.
    real=photo("5919",2300).crop((1188,505,1432,648))
    high=np.asarray(real,dtype=float)-np.asarray(real.filter(ImageFilter.GaussianBlur(7)),float)
    detail=np.tile(high,(4,4,1))[:512,:768]
    img=np.asarray(stonegrain(neck.size),dtype=float)+(n-123)[:,:,None]*.53+detail*.48
    Image.fromarray(np.uint8(np.clip(img+[18,13,3],0,255))).save(OUT/"neck.jpg",quality=90)
    relief=Image.fromarray(np.uint8(np.clip(n+detail.mean(axis=2)*.7,0,255)))
    normals(relief.filter(ImageFilter.GaussianBlur(.6)),4.5).save(OUT/"neck-normal.jpg",quality=92)


def sword_map():
    # Rectify the three front detail photographs into a single UV strip. Sample
    # only the museum object; the gap at the acrylic mount uses plain corrosion.
    top=photo("5914",1266)
    mid=photo("5913_",1266)
    base=photo("5912",1266)
    w,h=320,2048
    data=np.zeros((h,w,3))
    def scan(img, y, left, right):
        return np.asarray(img.crop((left*2,y*2,right*2,y*2+2)).resize((w,1)),float)[0]
    for row in range(h):
        t=row/(h-1)
        if t<.37:
            f=t/.37
            y=100+f*805
            # Follows the narrowing photographed outline toward the tip.
            r=np.interp(y,[100,170,300,530,905],[2,18,43,68,78])
            c=np.interp(y,[100,905],[331,328])
            data[row]=scan(top,int(y),int(c-r*.92),int(c+r*.92))
        elif t<.75:
            f=(t-.37)/.38
            y=360+f*584
            data[row]=scan(mid,int(y),238,411)
        else:
            f=(t-.75)/.25
            data[row]=scan(base,int(4+f*473),225,388)
    # Preserve the actual dark strokes and uneven patina; ease changes between photos.
    for edge in (round(.37*h),round(.75*h)):
        for k in range(36):
            mix=(36-k)/72
            data[edge+k]=(1-mix)*data[edge+k]+mix*data[edge-1-k]
    rgb=Image.fromarray(np.uint8(np.clip(data,0,255))).filter(ImageFilter.UnsharpMask(1.8,85,3))
    rgb.save(OUT/"sword-face.jpg",quality=93)
    grey=ImageOps.grayscale(rgb)
    hi=np.asarray(grey,dtype=float)-np.asarray(grey.filter(ImageFilter.GaussianBlur(4)),float)+128
    normals(Image.fromarray(np.uint8(np.clip(hi,0,255))).filter(ImageFilter.GaussianBlur(.6)),1.8).save(OUT/"sword-normal.jpg",quality=90)
    # Reverse is quiet patina, retaining visible writing only on the photographed face.
    back=ImageOps.mirror(rgb.crop((20,30,278,660))).resize((w,720))
    sheet=Image.new("RGB",(w,h))
    for j in range(3):
        sheet.paste(ImageOps.flip(back) if j%2 else back,(0,j*720))
    sheet.save(OUT/"sword-reverse.jpg",quality=89)
    fittings=base.crop((502,1204,684,1300))
    fittings.resize((256,128)).save(OUT/"sword-collar.jpg",quality=92)


def surface_detail(im,name,contrast=.65):
    gray=ImageOps.grayscale(im)
    grain=np.asarray(gray,float)-np.asarray(gray.filter(ImageFilter.GaussianBlur(6)),float)
    height=Image.fromarray(np.uint8(np.clip(128+grain*contrast,0,255)))
    normals(height.filter(ImageFilter.GaussianBlur(.65)),2.6).save(OUT/(name+"-normal.jpg"),quality=91)
    im.save(OUT/(name+".jpg"),quality=94)


def vessel_maps():
    # This is the straight-walled jue. The swelling vessel in 5932/5935 has a
    # different lip, boss and pillar cap. Its decoration is kept off this object.
    source=photo("5938",2080)
    original=source.crop((1230,1750,1590,2010)).resize((320,230))
    arr=np.asarray(original,float)
    broad=np.asarray(original.filter(ImageFilter.GaussianBlur(17)),float)
    plain=Image.fromarray(np.uint8(np.clip((arr-broad)*.74+(broad-broad.mean(axis=(0,1)))*.29+[86,78,62],0,255)))
    tile=Image.new("RGB",(640,460))
    for x in range(2):
        for y in range(2):
            p=ImageOps.mirror(plain) if x else plain
            tile.paste(ImageOps.flip(p) if y else p,(320*x,230*y))
    surface_detail(tile,"jue-cast",.83)
    band=source.crop((1232,1388,1576,1722)).resize((440,386))
    belt=Image.new("RGB",(1760,386))
    for k in range(4): belt.paste(ImageOps.mirror(band) if k%2 else band,(440*k,0))
    surface_detail(belt.filter(ImageFilter.UnsharpMask(3,145,3)),"jue-band",.98)

    ref=Image.open(ROOT/"source/chunyu-reference.jpg").convert("RGB")
    # Work from the lower wall, beyond the shoulder highlight and the display plinth.
    patch=ref.crop((525,967,826,1195)).resize((480,384))
    c=np.asarray(patch,float)
    broad=np.asarray(patch.filter(ImageFilter.GaussianBlur(20)),float)
    c=(c-broad)*.88+(broad-broad.mean(axis=(0,1)))*.27+[64,60,52]
    shoulder=ref.crop((487,800,798,872)).resize(patch.size)
    fine=np.asarray(shoulder,float)-np.asarray(shoulder.filter(ImageFilter.GaussianBlur(2.3)),float)
    c+=fine*.60
    grain=Image.fromarray(np.uint8(np.clip(c,0,255)))
    tile=Image.new("RGB",(960,768))
    for x in range(2):
        for y in range(2):
            p=ImageOps.mirror(grain) if x else grain
            tile.paste(ImageOps.flip(p) if y else p,(480*x,384*y))
    surface_detail(tile,"chunyu-cast",.95)
    tiger=np.asarray(tile,float)*[.64,.62,.595]
    Image.fromarray(np.uint8(np.clip(tiger,0,255))).save(OUT/"tiger-bronze.jpg",quality=92)

    # The published face is an image-derived relief. The clear museum arm in
    # front of the bronze is replaced with undecorated colour from its neighbour.
    ge=photo("5948",1900)
    original=np.asarray(ge,dtype=float)
    restored=original.copy()
    # Match each scan to neighbouring metal at the same relative height on the
    # face. The separate lower zone carries only unmarked bronze from the drop.
    ys=np.arange(original.shape[0])*.5
    for ix in range(1140,1508):
        x=ix*.5
        alpha=min(1,max(0,(x-570)/25),max(0,(754-x)/25))
        f=min(1,max(0,(x-575)/168))
        top=np.interp(x,[570,620,690,754],[217,226,238,243])
        bottom=np.interp(x,[570,610,690,754],[311,326,348,353])
        depth=np.clip((ys-top)/(bottom-top),0,1)
        dx=5*np.sin((x-580)*.13)+2*np.sin((x-580)*.47)
        left=original[np.uint16(2*(184+depth*105)),int((420+dx)*2)]
        right=original[np.uint16(2*(246+depth*96)),int((776+dx)*2)]
        face=(1-f)*left+f*right
        foot=original[np.uint16(np.clip(ys*2,632,1127)),int((565+dx)*2)]
        weight=np.clip((ys-bottom+4)/26,0,1)[:,None]
        patch=face*(1-weight)+foot*weight
        restored[:,ix]=original[:,ix]*(1-alpha)+patch*alpha
    ge=Image.fromarray(np.uint8(np.clip(restored,0,255)))
    ge=ge.crop((176,300,1756,1152))
    # Pull back glare on the wide facet but retain the photographed dark strokes.
    c=np.asarray(ge,float)
    lum=np.asarray(ImageOps.grayscale(ge),float)
    weight=np.clip((lum-88)/112,0,.84)
    ge=Image.fromarray(np.uint8(np.clip(c*(1-.37*weight[:,:,None]),0,255)))
    surface_detail(ge,"ge-face",.7)


if __name__=="__main__":
    OUT.mkdir(parents=True,exist_ok=True)
    body_maps()
    sword_map()
    vessel_maps()

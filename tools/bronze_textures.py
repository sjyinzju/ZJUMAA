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
    broad = np.asarray(original.filter(ImageFilter.GaussianBlur(89)),dtype=float)
    arr = (np.asarray(original, dtype=float)-avg)*.70+(avg-broad)*.72+[88,81,62]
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
    cast=(height-122)*.92
    # The angular UV meridians converge at the breast. Fade out the stamped
    # pattern before the pole so the scallops keep their scale.
    tip=np.clip((u-.012)/.098,0,1)
    cast*=tip
    height=122+(height-122)*tip
    arr+=np.stack((dorsal*19+cast,dorsal*14+cast,dorsal*4+cast),-1)
    # The lateral view keeps the fine hatching and the tail scales in one
    # focus plane. Keep their spacing and remove the broad gallery reflection.
    wing=photo("5924",3000).crop((900,420,2790,1020))
    pixels=np.asarray(wing,dtype=np.float32)
    broad=np.asarray(wing.filter(ImageFilter.GaussianBlur(20)),dtype=np.float32)
    wing=np.clip(103+(pixels-broad)*1.08+(broad-125)*.16+[12,5,-12],0,255)
    marks=[0,.12,.29,.5,.68,.82,1]
    inner=[(374,172),(388,190),(455,209),(536,225),(635,251),(737,270),(904,279)]
    outer=[(334,213),(356,240),(446,265),(544,286),(625,318),(733,294),(904,285)]
    m=np.clip((u-.115)/.875,0,1)
    spread=np.sin(np.pi*m)**.60
    inner_v=.055+.040*m+.017*spread
    outer_v=inner_v+.024+.119*spread
    across=(np.abs(v-.5)-inner_v)/(outer_v-inner_v)
    s=np.clip(across,0,1)
    axes=list(zip(*inner));far=list(zip(*outer))
    xx=np.uint16(3*((1-s)*np.interp(m,marks,axes[0])+s*np.interp(m,marks,far[0]))-900)
    yy=np.uint16(3*((1-s)*np.interp(m,marks,axes[1])+s*np.interp(m,marks,far[1]))-420)
    band=wing[yy,xx]*[.94,.91,.86]
    alpha=np.clip(20*np.minimum(across,1-across),0,1)*np.clip(34*np.minimum(m,1-m),0,1)
    alpha*=.46+.54*np.clip(m/.36,0,1)
    arr=arr*(1-alpha[:,:,None])+band*alpha[:,:,None]
    # Dark oxidation along the blunt return of the tail, below the worn lip.
    arr*=1-(.44*np.clip((u-.901)*19,0,1)*np.exp(-((abs(v-.5)-.245)/.105)**4))[:,:,None]
    color=Image.fromarray(np.uint8(np.clip(arr,0,255)))
    color.save(OUT/"body.jpg",quality=91)
    rough=np.asarray(ImageOps.grayscale(grain),dtype=float)-80
    etched=np.asarray(ImageOps.grayscale(color),dtype=float)-np.asarray(ImageOps.grayscale(color).filter(ImageFilter.GaussianBlur(2.5)),float)
    height=(1-alpha)*height+alpha*(122+etched*1.32)
    # Chased lines follow the curvature of the chest, wearing out towards the belly.
    chest=np.clip((.46-u)*8,0,1)*np.clip((.288-np.abs(v-.5))*19,0,1)*(1-alpha)
    height+=chest*tip*(np.asarray(relief,dtype=float)-122)*.92
    grain_height=np.uint8(np.clip(height+rough*.48*tip,0,255))
    normals(Image.fromarray(grain_height).filter(ImageFilter.GaussianBlur(.55)),3.8).save(OUT/"body-normal.jpg",quality=91)
    # Worn bronze reflects more than the dark oxides caught in the incisions.
    wear=np.clip((rough*.74+cast*.66+etched*.41+12*dorsal)/45,-1,1)
    orm=np.stack((np.full_like(wear,255),127-42*wear,149+53*wear),axis=-1)
    Image.fromarray(orm.astype("uint8")).resize((1024,640),Image.Resampling.LANCZOS).save(OUT/"body-finish.jpg",quality=91)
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
    img=np.asarray(stonegrain(neck.size),dtype=float)+(n-123)[:,:,None]*.81+detail*.32
    Image.fromarray(np.uint8(np.clip(img+[18,13,3],0,255))).save(OUT/"neck.jpg",quality=90)
    relief=Image.fromarray(np.uint8(np.clip(n+detail.mean(axis=2)*.7,0,255)))
    normals(relief.filter(ImageFilter.GaussianBlur(.6)),4.5).save(OUT/"neck-normal.jpg",quality=92)


def sword_map():
    # Rectify the three front detail photographs into a single UV strip. Sample
    # only the museum object; the gap at the acrylic mount uses plain corrosion.
    top=photo("5914",1266)
    mid=photo("5913_",1266)
    base=photo("5912",1266)
    w,h=448,2304
    # The same green island and long dark stroke appear at the bottom of 5914
    # and top of 5913. Register them in their common image coordinate.
    t=np.linspace(0,1,h)
    y_tip=96+t*2080
    y_mid=(y_tip-724)/.95+15
    y_base=(t-.718)*1645
    def rectify(image,y,outline):
        refs=np.asarray(outline)
        left,right=[np.interp(y,refs[:,0],refs[:,i]) for i in (1,2)]
        pos=left[:,None]+(right-left)[:,None]*np.linspace(.025,.975,w)
        sy=np.clip(2*y,0,image.height-2)
        xy=np.uint16(pos*2)
        pixels=np.asarray(image,float)
        v=sy.astype(int)
        f=(sy-v)[:,None,None]
        return (1-f)*pixels[v[:,None],xy]+f*pixels[v[:,None]+1,xy]
    first=rectify(top,y_tip,[(96,330,333),(169,305,356),(302,278,384),
                            (527,257,405),(714,250,410),(948,245,410)])
    middle=rectify(mid,y_mid,[(0,244,410),(350,230,418),(600,226,422),(949,222,424)])
    # Only the two acrylic tips touch the obverse. Restore their two narrow
    # edge patches from the neighbouring unlettered surface of the same face.
    under=rectify(mid,y_mid-83,[(0,244,410),(350,230,418),(949,222,424)])
    u=np.linspace(0,1,w)[None,:]
    mount_y=np.clip((y_mid-293)/16,0,1)*np.clip((389-y_mid)/23,0,1)
    mount=mount_y[:,None]*np.maximum(np.clip((.16-u)/.05,0,1),np.clip((u-.70)/.10,0,1))
    middle=middle*(1-mount[:,:,None])+under*mount[:,:,None]
    base_face=rectify(base,y_base,[(0,219,408),(245,214,398),(483,208,392)])
    blend=np.clip((y_mid-10)/166,0,1)[:,None,None]
    data=first*(1-blend)+middle*blend
    blend=np.clip((y_base-2)/103,0,1)[:,None,None]
    data=data*(1-blend)+base_face*blend
    rgb=Image.fromarray(np.uint8(np.clip(data,0,255))).filter(ImageFilter.UnsharpMask(1.8,85,3))
    rgb.save(OUT/"sword-face.jpg",quality=93)
    grey=ImageOps.grayscale(rgb)
    hi=np.asarray(grey,dtype=float)-np.asarray(grey.filter(ImageFilter.GaussianBlur(4)),float)+128
    normals(Image.fromarray(np.uint8(np.clip(hi,0,255))).filter(ImageFilter.GaussianBlur(.6)),1.8).save(OUT/"sword-normal.jpg",quality=90)
    # Separate mineral deposits from rubbed bronze, keeping the broad colour
    # variation on the undocumented reverse without repeating obverse marks.
    green=np.clip((data[:,:,1]-data[:,:,0]+12)/39,0,1)
    iron=np.clip((data[:,:,0]-data[:,:,1]-12)/40,0,1)
    deposit=np.maximum(green,iron)
    pack=np.stack((np.full_like(deposit,255),116+80*deposit,133-106*deposit),axis=-1)
    Image.fromarray(np.uint8(pack)).save(OUT/"sword-surface.jpg",quality=88)
    field=rgb.resize((25,74),Image.Resampling.BOX).filter(ImageFilter.GaussianBlur(1.8))
    field=np.asarray(field.resize((w,h),Image.Resampling.BICUBIC),float)
    pigment=base.crop((473,361,760,677))
    raw=np.asarray(pigment,float)
    detail=(raw-np.asarray(pigment.filter(ImageFilter.GaussianBlur(36)),float))*.8
    detail+=(raw-raw.mean(axis=(0,1)))*.23
    tile=np.concatenate((detail,detail[:,::-1]),axis=1)
    tile=np.concatenate((tile,tile[::-1]),axis=0)
    yy,xx=np.mgrid[:h,:w]
    fine=tile[(yy+(70*np.sin(xx/239)).astype(int))%tile.shape[0],
              (xx+(51*np.sin(yy/281)).astype(int))%tile.shape[1]]
    Image.fromarray(np.uint8(np.clip(field*.87+fine+[8,6,1],0,255))).save(OUT/"sword-reverse.jpg",quality=90)
    # The three hilt materials use only copper, outside the clear case fittings.
    for filename,bounds in [("sword-collar",(528,1261,654,1289)),
                            ("sword-grip",(547,1096,633,1206)),
                            ("sword-disc",(465,1753,693,1797))]:
        swatch=base.crop(bounds)
        bands=Image.new("RGB",(swatch.width*2,swatch.height))
        bands.paste(swatch);bands.paste(ImageOps.mirror(swatch),(swatch.width,0))
        bands.resize((320,128),Image.Resampling.LANCZOS).save(OUT/(filename+".jpg"),quality=92)


def surface_normal(im,name,contrast):
    gray=ImageOps.grayscale(im)
    grain=np.asarray(gray,float)-np.asarray(gray.filter(ImageFilter.GaussianBlur(6)),float)
    height=Image.fromarray(np.uint8(np.clip(128+grain*contrast,0,255)))
    normals(height.filter(ImageFilter.GaussianBlur(.65)),2.6).save(OUT/(name+"-normal.jpg"),quality=91)


def surface_detail(im,name,contrast=.65):
    surface_normal(im,name,contrast)
    im.save(OUT/(name+".jpg"),quality=94)


def bronze_finish(image, name, roughness, metal):
    """Pack the burnished and oxidised areas into glTF's green and blue channels."""
    rgb=np.asarray(image,dtype=np.float32)
    worn=(rgb.mean(axis=2)-rgb.mean())/78
    oxide=(rgb[:,:,1]-.5*(rgb[:,:,0]+rgb[:,:,2]))/24
    wear=np.clip(worn-oxide,-1,1)
    packed=np.empty_like(rgb,dtype=np.uint8)
    packed[:,:,0]=255
    packed[:,:,1]=np.round(255*(roughness-.13*wear))
    packed[:,:,2]=np.round(255*(metal+.22*wear))
    Image.fromarray(packed).save(OUT/(name+"-finish.jpg"),quality=90,subsampling=0)


def gallery_maps():
    # Flatten the broad lighting, retaining local mineral colour and incisions.
    def patina(patch,tone,name):
        diffuse=np.asarray(patch,float)
        ambient=np.asarray(patch.filter(ImageFilter.GaussianBlur(21)),float)
        softened=tone+(diffuse-ambient)*.88+(ambient-ambient.mean(axis=(0,1)))*.28
        image=Image.fromarray(np.uint8(np.clip(softened,8,220)))
        surface_detail(image,name,.98)
        bronze_finish(image,name,.52,.50)

    # IMG_5935 gives one clear eye and the adjoining scrolls. Mirror the
    # half-mask around the centre ridge. Keep the dark underside undecorated.
    flank=photo("5935",2188)
    half=flank.crop((75,1212,1293,2688)).resize((512,640),Image.Resampling.LANCZOS)
    mask=Image.new("RGB",(1024,640))
    mask.paste(half);mask.paste(ImageOps.mirror(half),(512,0))
    patina(mask,[105,88,70],"jia-mask")
    post=photo("5934",2188).crop((1107,1080,1375,1680))
    patina(post,[117,103,77],"jia-post")
    patina(flank.crop((612,2412,1164,2784)),[81,76,61],"jia-metal")

    # The Met, 61053, open access. Front and back are rectified separately.
    # Exclude the catalogue number at the bottom and suppress the shadows of
    # the projecting bosses, which are modelled on the casting.
    folder=ROOT/"source/halls"
    faces=Image.new("RGB",(1536,960))
    for i,(file,cx,top,base) in enumerate([("DP154556",388,470,870),("DP154557",375,478,881)]):
        image=Image.open(folder/(file+".jpg")).convert("RGB")
        y,x=np.indices((960,768),dtype=np.float32)
        t=y/959
        u=(x/767-.5)*2
        px=cx+u*(145+t*22)
        py=top+(base-top-29)*t+u*u*(52*t-11)
        # Bronze between the raised rows supplies the metal under each boss.
        rgb=np.asarray(image)[np.int32(py*image.height/1000),np.int32(px*image.width/750)]
        # Tile a strip of the undecorated centre field at native resolution.
        center=int(cx*image.width/750)
        strip=np.asarray(image.crop((center-43,1068,center+43,1848)))
        bronze=np.tile(np.concatenate((strip,strip[:,::-1]),axis=1),(2,5,1))[:960,:768]
        for row in [.156,.407,.651]:
            alpha=np.clip(5-abs(t-row)*73,0,1)*np.clip((abs(u)-.24)*18,0,1)
            rgb=np.uint8(rgb*(1-alpha[:,:,None])+bronze*alpha[:,:,None])
        faces.paste(Image.fromarray(rgb),(768*i,0))
    patina(faces,[77,72,65],"bell")
    patina(image.crop((779,250,882,731)),[82,76,68],"bell-shaft")


def jue_maps():
    # This is the straight-walled jue. The swelling vessel in 5932/5935 has a
    # different lip, boss and pillar cap. Its decoration is kept off this object.
    # Working landmark coordinates refer to a 910 x 991 frontal crop; sample the
    # original 4000 x 6000 photograph, including the sharp leg and strap details.
    raw=ImageOps.exif_transpose(Image.open(PHOTO/"IMG_5938.JPG")).convert("RGB")
    def sample_patch(rect):
        k=raw.width/1040
        x0,y0,x1,y1=rect
        return raw.crop(tuple(round(a*k) for a in (120+x0,459+y0,120+x1,459+y1)))
    original=sample_patch((521,461,676,543)).resize((512,310))
    arr=np.asarray(original,float)
    broad=np.asarray(original.filter(ImageFilter.GaussianBlur(17)),float)
    # The narrow strap is the sharpest region of the photograph. Carry only
    # its fine mineral texture over the out-of-focus areas of the same metal.
    strap=sample_patch((425,177,449,235))
    flecks=np.asarray(strap,float)-np.asarray(strap.filter(ImageFilter.GaussianBlur(2)),float)
    flecks=np.concatenate((flecks,flecks[:,::-1]),axis=1)
    flecks=np.concatenate((flecks,flecks[::-1]),axis=0)
    def mineral_grain(width,height):
        y,x=np.mgrid[:height,:width]
        return flecks[(.92*y+.39*x+21*np.sin(x/47)).astype(int)%flecks.shape[0],
                      (.92*x-.39*y+19*np.cos(y/35)).astype(int)%flecks.shape[1]]
    detail=mineral_grain(*original.size)
    plain=Image.fromarray(np.uint8(np.clip((arr-broad)*.82+(broad-broad.mean(axis=(0,1)))*.32+
                                          detail*.62+[76,72,59],0,255)))
    tile=Image.new("RGB",(plain.width*2,plain.height*2))
    for x in range(2):
        for y in range(2):
            p=ImageOps.mirror(plain) if x else plain
            tile.paste(ImageOps.flip(p) if y else p,(plain.width*x,plain.height*y))
    surface_detail(tile,"jue-cast",.83)
    bronze_finish(tile,"jue-cast",.57,.45)
    # Cavity occlusion increases gradually toward the narrow floor. The map
    # runs around each inner ring and remains independent of the gallery light.
    lining=tile.resize((1280,512),Image.Resampling.LANCZOS)
    occlusion=np.interp(np.linspace(0,1,512),[0,.20,.48,.75,.94,1],[.94,.87,.74,.55,.44,.41])
    a=np.asarray(lining,float)*occlusion[:,None,None]
    Image.fromarray(np.uint8(np.clip(a,0,255))).save(OUT/"jue-lining.jpg",quality=91)
    band=sample_patch((500,234,675,390))
    # Trace only the surviving brow, lower turn and eye on the near right side.
    # These low cast ridges are especially visible as grazing light crosses the belt.
    raised=Image.new("L",band.size,128);pen=ImageDraw.Draw(raised)
    def trace(points,thick,value):
        xy=[((x-500)*band.width/175,(y-234)*band.height/156) for x,y in points]
        pen.line(xy,fill=value,width=max(1,round(thick*band.width/175)),joint="curve")
    trace([(537,269),(557,263),(573,260),(583,256),(610,256),(648,257),(669,256)],3.0,167)
    trace([(587,296),(610,296),(640,297),(658,296),(661,303),(661,317)],2.6,166)
    trace([(619,316),(627,309),(639,307),(648,312),(649,321),(644,333),
           (638,339),(628,336),(619,327)],2.1,154)
    trace([(539,350),(541,370),(546,380),(560,384),(585,384),(624,383),(670,383)],3.1,172)
    # Register the three front fields separately. The two-dimensional photograph
    # has different apparent horizontal scales at the tail, waist and skirt.
    face=sample_patch((0,0,910,991)).resize((1820,1982),Image.Resampling.LANCZOS)
    source=np.asarray(face,float)
    neutral=np.asarray(face.filter(ImageFilter.GaussianBlur(32)),float)
    cast_detail=(source-neutral)*.82+(neutral-[96,86,68])*.33+[78,72,55]
    # Preserve green and blue deposits under the rim and at the foot roots.
    chroma=source-source.mean(axis=2,keepdims=True)
    cast_detail+=.22*(chroma-[7,2,-9])
    pen=Image.new("L",face.size,128)
    pen.paste(raised.resize((350,312),Image.Resampling.LANCZOS),(1000,468))
    mask_height=np.asarray(pen.filter(ImageFilter.GaussianBlur(1.2)),float)
    def registered(name,left,right,upper,lower):
        w=2304; ht=480
        phi=np.linspace(0,2*np.pi,w,endpoint=False)[None,:]
        depth=np.linspace(0,1,ht)[:,None]
        u=.5+.49*np.cos(phi)
        x0=left[0]+u*(right[0]-left[0])
        x1=left[1]+u*(right[1]-left[1])
        x=x0*(1-depth)+x1*depth
        y0=np.interp(x0,*zip(*upper));y1=np.interp(x1,*zip(*lower))
        y=y0*(1-depth)+y1*depth
        # The projecting handle hides a strip of the wall. Continue its neighbouring
        # bronze only through that strip, feathering at its two edges.
        rows=(127,174,223,270,342,400,450,484,535,560)
        lo=np.interp(y,rows,(390,394,385,383,386,394,409,424,426,427))
        hi=np.interp(y,rows,(509,503,473,454,451,469,490,513,500,472))
        cover=np.clip(np.minimum(x-lo,hi-x)/12,0,1)*np.clip((y-126)/9,0,1)*np.clip((558-y)/8,0,1)
        px=np.clip((2*x).astype(int),0,1819);py=np.clip((2*y).astype(int),0,1981)
        alt=np.clip((2*(x+113)).astype(int),0,1819)
        observed=cast_detail[py,px]*(1-cover[:,:,None])+cast_detail[py,alt]*cover[:,:,None]
        visibility=np.clip(.45-1.55*np.sin(phi),0,1)[...,None]
        fallback=np.asarray(tile.resize((w,ht),Image.Resampling.LANCZOS),float)
        # Local occlusion at the two cast joints of the ribbon handle.
        if name!="jue-band":
            joint=.30 if name=="jue-neck" else .63
            distance=((u-.46)/.11)**2+((depth-joint)/.245)**2
            observed*=1-.48*np.exp(-distance)[:,:,None]
        data=np.clip((observed+.64*mineral_grain(w,ht))*visibility+fallback*(1-visibility),0,255)
        photo_map=Image.fromarray(np.uint8(data))
        g=ImageOps.grayscale(photo_map)
        grain=np.asarray(g,float)-np.asarray(g.filter(ImageFilter.GaussianBlur(3)),float)
        relief=(mask_height[py,px]-128)*visibility[:,:,0]*(1-cover)
        if name=="jue-band":
            # Match the physical relief to the very same photograph projection as the pigment.
            ridges=Image.fromarray(np.uint8(np.clip(5*relief,0,255)))
            np.save(OUT/"jue-relief.npy",np.asarray(ridges.filter(ImageFilter.GaussianBlur(3))))
        d=128+grain*1.34+relief*.76
        normals(Image.fromarray(np.uint8(np.clip(d,0,255))).filter(ImageFilter.GaussianBlur(.8)),2.8).save(OUT/(name+"-normal.jpg"),quality=92)
        bronze_finish(photo_map,name,.56,.48)
        photo_map.save(OUT/(name+".jpg"),quality=93)
    registered("jue-neck",(40,316),(877,686),
               [(40,77),(67,51),(108,40),(151,43),(212,61),(278,94),(342,137),
                (392,135),(475,125),(570,109),(686,87),(793,66),(877,41)],
               [(316,240),(410,249),(501,253),(612,250),(686,241)])
    registered("jue-band",(316,309),(685,690),
               [(316,244),(404,252),(506,255),(618,251),(685,245)],
               [(309,389),(408,397),(511,400),(614,400),(690,393)])
    registered("jue-skirt",(309,275),(692,715),
               [(309,397),(416,406),(524,407),(634,407),(692,400)],
               [(275,543),(360,551),(470,554),(595,560),(715,561)])
    def rectify(name,guide):
        # Each (image row, left side, right side) lies inside the visible metal.
        strip=np.empty((896,192,3),dtype=np.uint8)
        rows,left,right=zip(*guide)
        k=raw.width/1040
        for i,v in enumerate(np.linspace(rows[0],rows[-1],len(strip))):
            l=(120+np.interp(v,rows,left))*k
            r=(120+np.interp(v,rows,right))*k
            y=(v+459)*k
            strip[i]=raw.transform((192,1),Image.Transform.EXTENT,(l,y,r,y+1),Image.Resampling.BILINEAR)
        image=Image.fromarray(strip)
        c=np.asarray(image,float)
        b=np.asarray(image.filter(ImageFilter.GaussianBlur(24)),float)
        tone=np.tensordot(b,[.26,.56,.18],axes=1)[:,:,None]
        c=(c-b)*.81+(b-b.mean(axis=(0,1)))*.16+[72,68,56]+.22*(b-tone-[7,2,-9])
        c+=.4*mineral_grain(*image.size)
        surface_detail(Image.fromarray(np.uint8(np.clip(c,0,255))),name,1.2)
    rectify("jue-strap",[(162,435,482),(206,408,456),(265,401,435),
            (337,402,429),(380,410,438),(420,426,449),(471,461,487)])
    rectify("jue-leg",[(636,437,468),(686,431,462),(755,426,451),
            (813,422,446),(871,416,434),(922,412,426),(965,408,415)])
    rectify("jue-foot-root",[(557,435,482),(574,435,488),(587,435,485),
            (607,438,477),(626,440,468),(638,440,467)])


def chunyu_maps():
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
    # The rounded shoulder retains olive oxidation. The narrow groove beneath
    # the outward lip is deeply shadowed even under diffuse illumination.
    wall=tile.resize((2048,896),Image.Resampling.LANCZOS)
    h=np.linspace(.80,0,wall.height)
    value=np.interp(h,[0,.035,.28,.46,.55,.62,.694,.727,.747,.763,.784,.8],
                      [.75,.92,.99,.91,.89,1.04,1.02,.82,.54,.60,.90,.95])
    green=np.exp(-((h-.625)/.072)**2)
    # Register olive, red and charcoal deposits on the front shoulder. Subtract
    # the broad gallery reflection before sampling along the circular section.
    source=np.asarray(ref,float)
    broad=np.asarray(ref.filter(ImageFilter.GaussianBlur(17)),float)
    detail=source-broad
    tint=broad-broad.mean(axis=2,keepdims=True)
    phi=np.linspace(0,2*np.pi,wall.width,endpoint=False)[None,:]
    heights=[0,.16,.35,.456,.511,.578,.61,.665,.69,.73,.794]
    r=np.interp(h,heights,[161,174,199,227,278,309,312,304,292,248,242])[:,None]
    y=np.interp(h,heights,[1286,1166,1018,947,899,863,837,806,794,758,729])[:,None]
    px=(667+r*np.cos(phi)).astype(int)
    py=(y-43*(1+np.sin(phi))).astype(int)
    frontal=np.clip(-np.sin(phi)*1.7-.28,0,1)
    weight=frontal*np.interp(h,[0,.06,.4,.54,.63,.704,.735],[0,.5,.78,.93,1,.8,0])[:,None]
    deposit=detail[py,px]*.83+(tint[py,px]-[6,1,-7])*.58
    rgb=np.asarray(wall,float)*value[:,None,None]
    rgb+=green[:,None,None]*np.array([1.1,4.1,-1.9])+deposit*weight[:,:,None]
    patina=Image.fromarray(np.uint8(np.clip(rgb,0,255)))
    surface_detail(patina,"chunyu-wall",1.34)
    bronze_finish(patina,"chunyu-wall",.49,.56)
    tiger=np.asarray(tile,float)*[.65,.64,.62]
    Image.fromarray(np.uint8(np.clip(tiger,0,255))).save(OUT/"tiger-bronze.jpg",quality=92)
    head=ref.crop((387,465,934,740)).resize((984,495),Image.Resampling.LANCZOS)
    mask=Image.new("L",head.size,0)
    ImageDraw.Draw(mask).polygon([(278,227),(293,197),(321,173),(348,168),(397,178),
      (466,207),(535,220),(573,211),(599,186),(610,156),(640,115),(670,85),
      (699,58),(734,52),(780,54),(801,61),(815,85),(822,108),(814,130),
      (796,137),(782,151),(770,167),(742,182),(716,185),(701,207),(691,286),
      (662,321),(616,344),(550,333),(470,326),(398,313),(375,314),(359,323),
      (332,340),(310,337),(284,322)],fill=255)
    mask=mask.filter(ImageFilter.MinFilter(11)).filter(ImageFilter.GaussianBlur(3))
    c=np.asarray(head,float)
    b=np.asarray(head.filter(ImageFilter.GaussianBlur(9)),float)
    weight=np.asarray(mask,float)[:,:,None]/255
    # The physical scrolls carry broad light and shadow. The photo contributes
    # local tool marks, dark recesses and worn facets without a locked highlight.
    detail=(c-b)*.45+(b-[51,44,35])*.12
    flank=Image.fromarray(np.uint8(np.clip([44,39,32]+weight*detail,0,255)))
    surface_detail(flank,"tiger-flank",1.14)


def ge_maps():
    # Restore only the part concealed by perspex and cord. The dark engraved
    # figures on the left and the framed cartouche on the right stay photographic.
    ge=photo("5948",1900)
    original=np.asarray(ge.crop((176,300,1756,1152)),np.float32)
    y,x=np.mgrid[0:original.shape[0],0:original.shape[1]].astype(np.float32)/2
    x+=88;y+=150
    # An undecorated bronze sample supplies gentle colour variation and pitting,
    # without extending letters or decorative lines into the missing area.
    patch=ge.crop((504,428,593,475))
    pigment=np.asarray(patch,np.float32)-np.asarray(patch.filter(ImageFilter.GaussianBlur(8)),np.float32)
    pigment=np.clip(pigment,-22,22)
    tile=np.concatenate((pigment,pigment[:,::-1]),axis=1)
    tile=np.concatenate((tile,tile[::-1]),axis=0)
    dx=(2*x+3*np.sin(y*.052)).astype(int)%tile.shape[1]
    dy=(2*y+5*np.sin(x*.032)).astype(int)%tile.shape[0]
    grain=tile[dy,dx]
    rng=np.random.default_rng(5948)
    variation=Image.fromarray(rng.integers(42,215,(57,103),dtype=np.uint8))
    variation=variation.resize((original.shape[1],original.shape[0]),Image.Resampling.BICUBIC)
    grain=grain+((np.asarray(variation,dtype=np.float32)-128)*.126)[:,:,None]
    # Match both bordering copper faces row by row in relative image space.
    # Use their diffuse colours, keeping the hidden section free of invented marks.
    smooth=np.asarray(ge.filter(ImageFilter.GaussianBlur(10)),np.float32)
    mix=np.clip((x-586)/164,0,1)
    rail_top=214+(243-214)*mix
    depth=np.clip((y-rail_top)/(130-20*mix),0,1)
    left=smooth[np.uint16(2*(214+depth*130)),1156]
    right=smooth[np.uint16(2*(244+depth*106)),1514]
    cross=left*(1-mix[:,:,None])+right*mix[:,:,None]
    foot=smooth[np.uint16(2*np.clip(y,331,559)),1164]
    descend=np.clip((y-329)/27,0,1)[:,:,None]
    replacement=(1-descend)*cross+descend*foot+grain*.86
    width=np.where(y>348,16,23)
    start=np.where(y>348,596,581)
    alpha=np.clip((x-start)/width,0,1)*np.clip((751-x)/24,0,1)
    restored=original*(1-alpha[:,:,None])+replacement*alpha[:,:,None]
    # The lower edge of the attachment and its two cords leave small visible
    # interruptions. Use image cutouts common to both sides of the exhibition skin.
    opening=Image.new("L",(original.shape[1],original.shape[0]),255)
    draw=ImageDraw.Draw(opening)
    for points in [[(601,237),(608,235),(613,239),(614,252),(608,254),(602,250)],
                   [(602,356),(608,352),(614,356),(614,377),(609,381),(602,376)],
                   [(607,460),(612,457),(616,462),(616,481),(611,484),(606,477)]]:
        draw.polygon([(round(2*(px-88)),round(2*(py-150))) for px,py in points],fill=0)
    alpha8=np.asarray(opening,np.float32)/255
    patina_rim=alpha8-np.asarray(opening.filter(ImageFilter.GaussianBlur(3)),np.float32)/255
    restored-=patina_rim[:,:,None]*28
    # Ease the case lighting, retaining tool marks and the real upper ridge.
    lum=restored.mean(axis=2)
    highlight=np.clip((lum-96)/108,0,.76)
    restored=restored*(1-.30*highlight[:,:,None])
    obverse=Image.fromarray(np.uint8(np.clip(restored,0,255)))
    surface_normal(obverse,"ge-face",.86)
    broad=(9*np.sin(x*.013)*np.cos(y*.015))[:,:,None]
    reverse=Image.fromarray(np.uint8(np.clip([76,69,50]+grain*.82+broad,0,255)))
    # Packed RGBA lets Blender keep each WebP as-is and use EXT_texture_webp.
    for image,name in [(obverse,"ge-face"),(reverse,"ge-back")]:
        image.putalpha(opening)
        image.save(OUT/(name+".webp"),quality=93,method=6)


if __name__=="__main__":
    OUT.mkdir(parents=True,exist_ok=True)
    body_maps()
    gallery_maps()
    sword_map()
    jue_maps()
    chunyu_maps()
    ge_maps()

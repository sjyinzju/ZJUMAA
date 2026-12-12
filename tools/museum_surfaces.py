"""Bake web-size stone, daylight and foliage maps, using our site photographs."""
from pathlib import Path
from io import BytesIO
from math import cos, sin
import random

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / ".cache/architecture"
PHOTOS = ROOT / "photo/by GH"


def noise(shape, seed):
    rng = np.random.default_rng(seed)
    return rng.normal(size=shape).astype(np.float32)


def aggregate(size):
    # The lower left of the sheltered, unpainted concrete close-up excludes louvers.
    source = ImageOps.exif_transpose(Image.open(PHOTOS / "IMG_5135.jpg")).convert("L")
    w, h = source.size
    crop = source.crop((w*.08, h*.47, w*.44, h*.92)).resize(size)
    a = np.asarray(crop, dtype=float)
    return (a - np.asarray(crop.filter(ImageFilter.GaussianBlur(18)))) * .40


def save_rgb(name, data):
    Image.fromarray(np.clip(data, 0, 255).astype("uint8")).save(OUT / name, quality=89)


def masonry():
    w, h = 1152, 512
    img = Image.new("RGB", (w,h))
    draw = ImageDraw.Draw(img)
    rng = random.Random(141)
    for row in range(16):
        y = row * 32
        phase = [-138,-22,-79,0][row % 4]
        x = phase
        while x < w:
            length = rng.choice([144,216,288,360])
            k = rng.choice([-8,-4,-2,0,3,6,10])
            rgb = (149+k,149+k,144+k)
            draw.rectangle((x,y,x+length-1,y+31), fill=rgb)
            draw.line((x,y,x+length-1,y),fill=(103+k,102+k,95+k), width=2)
            draw.line((x,y+2,x+length-1,y+2),fill=(167+k,164+k,155+k))
            draw.line((x,y+1,x,y+31),fill=(126+k,123+k,116+k))
            x += length
    grain=aggregate((w,h))+noise((h,w),4)*2.6
    texture = np.asarray(img,dtype=float)+grain[:,:,None]
    save_rgb("masonry.jpg",texture)
    # Recess the bed and head joints; the trowelled aggregate catches grazing light.
    height=np.asarray(img.convert("L"),dtype=float)+grain*.35
    dy,dx=np.gradient(height)
    normals=np.stack((-dx,dy,np.full_like(dx,38)),axis=-1)
    normals/=np.linalg.norm(normals,axis=-1,keepdims=True)
    normal=(normals+1)*127.5
    save_rgb("masonry-normal.jpg",normal)
    # Interior indirect light: cooler in the reveals and under the roof.
    w,h=1152,768
    base=np.tile(texture,(2,2,1))[:h,:w,:]
    save_rgb("hall-normal.jpg",np.tile(normal,(2,1,1))[:h])
    yy,xx=np.indices((h,w))
    u=xx/96
    height=(h-yy)/96
    shadow=1-.33*np.exp(-height*1.65)-.30*np.exp(-np.abs(height-6.05)*1.1)
    inside=base*shadow[:,:,None]*[.79,.77,.74]
    # Elliptic pools of light below the recessed wall washers.
    wash=np.exp(-((u%3-1.5)/(1.75-.19*height))**2-((height-3.3)/1.8)**2)
    inside+=wash[:,:,None]*[29,22,13]
    save_rgb("inner-wall.jpg",inside)


def oak():
    # Long quarter-cut grain, with a slight change in tone between veneers.
    y,x=np.indices((1024,512),dtype=np.float32)
    split=x//64
    phase=x*1.44+2.4*np.sin(y*.004+split*1.4)+.54*np.sin(y*.018+x*.08)
    grain=noise((1,512),21)*6+noise(x.shape,36)*3+4*np.cos(phase)
    grain+=9*np.sin(phase*.1)+8*np.sin(split*2.6)-12*(x%64==0)
    save_rgb("oak.jpg",np.array([107,80,56])+grain[:,:,None]*[1,.84,.71])


def parquet():
    # Staggered oak boards. Long grain follows the gallery and the seams do
    # not form continuous lines across the width of the room.
    y,x=np.indices((1024,768),dtype=np.float32)
    board=x//32
    joint=(y+board*379)%512
    phase=x*.9+1.9*np.sin(y*.016+board*.9)+.54*np.sin(y*.045+x*.29)
    wave=2.7*np.sin(phase)+2.2*np.cos(phase*.47)
    grain=noise((1,768),6)*3+noise(x.shape,26)*3+wave
    grain+=6*np.sin(board*17.7)+4*np.sin((y+board*379)//512*7.4)
    grain-=23*((x%32==0)|(joint==0))
    save_rgb("parquet.jpg",np.array([131,96,69])+grain[:,:,None]*[1,.84,.71])


def floor():
    # Shared world-space texture covers x [-16,48], z [+2,-62].
    n=2048
    yp,xp=np.indices((n,n),dtype=np.float32)
    x=xp/32-16
    z=2-yp/32
    rng=np.random.default_rng(98)
    tile=rng.normal(0,2.8,(110,110))
    local=tile[(yp//32).astype(int),(xp//48).astype(int)]
    joint=(np.minimum(xp%48,48-xp%48)<.75)|(np.minimum(yp%32,32-yp%32)<.75)
    base=local+noise((n,n),21)*2.0-joint*12
    rgb=np.stack([80+base,80+base,77+base],axis=-1)
    def edge(v):
        t=np.clip(v,0,1)
        return t*t*(3-2*t)
    # A single afternoon sun from the southwest, clipped by each glazed opening.
    def apertures(along,depth,bays):
        s=along-depth*.46
        a=edge(np.minimum(s%bays,bays-s%bays)*3.4-.28)
        b=edge((depth+.3)*1.5)*edge((6.7-depth)*.8)
        return a*b*edge((np.abs((depth-1.2)%3.5-1.75)-.06)*4)
    south=apertures(x, -z-1.5, 3.0)*edge((x+9)*1.6)
    court=apertures(z+2, x+5.1, 2.9)*edge((-z-27)*2)*edge((36+z)*2)
    north=apertures(x, -z-35.5, 3.1)*edge((x+12)*1.3)*edge((3-x)*1.3)
    sun=np.maximum(np.maximum(south,court),north)
    rgb+=sun[:,:,None]*np.array([78,53,25])
    # Faint, broad reflections under the main windows.
    glow=np.exp(-np.abs(z+3.4)*.32)*13 + np.exp(-np.abs(z+31)*.35)*9
    # Polished stone at the windows and the edges of the two inner passages.
    glow+=np.exp(-np.abs(z+5)*.43)*(1+np.cos((x-1)*2*np.pi/3))*10
    for center,half,near,far in [(0,4.15,-11.45,-28.45),(-4.73,7,-35.15,-57.7)]:
        edge_distance=np.abs(x-center)-half
        strip=edge((near-z)*2)*edge((z-far)*2)
        glow+=strip*(16*np.exp(-((edge_distance+1.3)/.72)**2)*(1+.45*np.cos(2*np.pi*z/3))
                     -31*np.exp(-np.abs(edge_distance)*3.7))
    glow-=27*np.exp(-np.abs(z+11.45)*4)*edge(np.abs(x)-4.15)
    rgb+=glow[:,:,None]*np.array([1,.89,.69])
    # A soft reflection of the south clerestory on honed stone. Project from
    # the first viewing position, diffusing the image away from that point.
    scale=7.08/np.maximum(.1,z+9.4)
    pane=(x+.65)*scale-.65
    height=(scale-1)*1.5
    opening=edge((pane-4)*.5)*edge((47.5-pane)*.3)*edge((height-.05)*2)*edge((6.4-height)*.7)
    pane=(pane-2)%3
    frame=edge((np.minimum(pane,3-pane)-.07)*3)
    shine=opening*(frame*edge(np.abs(height-3.7)*3)-.25)
    rgb+=shine[:,:,None]*[33,40,46]
    # Footings and benches occlude the skylight.
    def contact(x0,x1,z0,z1,radius):
        dx=np.maximum(np.maximum(x0-x,x-x1),0)
        dz=np.maximum(np.maximum(z0-z,z-z1),0)
        return np.exp(-(dx*dx+dz*dz)/(radius*radius))
    shade=contact(4,48,-2.28,-1.7,.38)*.4
    for a in [14.3,31.1]:
        shade+=.34*contact(a,a+3.6,-10.69,-10.22,.32)
        for i in [.36,3.0]:
            shade+=.42*contact(a+i,a+i+.17,-10.71,-10.23,.085)
    post=np.minimum((x-2)%3,3-(x-2)%3)
    shade+=.36*np.exp(-(post**2+(z+2.29)**2)/.094)*edge(x-3)
    rgb*=1-shade[:,:,None]
    save_rgb("floor.jpg",rgb)


def leaf_spray():
    # Loose, backlit maple twigs against the sky in our own autumn foliage photo.
    src=ImageOps.exif_transpose(Image.open(PHOTOS/"IMG_5381.jpg")).convert("RGB")
    w,h=src.size
    patch=src.crop((w*.034,h*.095,w*.46,h*.265)).resize((384,256))
    c=np.asarray(patch,dtype=float)
    r,g,b=c.transpose(2,0,1)
    alpha=np.clip((r-b-4)/17,0,1)*np.clip((r-g+6)/14,0,1)
    yy,xx=np.indices((256,384))
    fade=np.clip((1-((xx-192)/190)**2-((yy-128)/126)**2)*6,0,1)
    alpha*=fade
    intensity=np.clip((r*.63+g*.37)/126,.47,1.65)
    green=intensity[:,:,None]*[91,106,64]
    pixels=np.dstack([green,alpha*255]).clip(0,255).astype("uint8")
    Image.fromarray(pixels).save(OUT/"foliage.png", optimize=True)


def planting():
    # The planted strip outside the brick-and-glass corner, from our own survey.
    src=ImageOps.exif_transpose(Image.open(PHOTOS/"IMG_5051.jpg")).convert("RGB")
    w,h=src.size
    patch=np.asarray(src.crop((w*.43,h*.54,w*.97,h*.82)).resize((384,240)),dtype=float)
    r,g,b=patch.transpose(2,0,1)
    yy,xx=np.indices(r.shape)
    edge=np.clip((1-((xx-192)/194)**2-((yy-195)/198)**2)*8,0,1)
    alpha=np.clip((g-b-3)/18,0,1)*np.clip((g-r+9)/15,0,1)*edge
    rgba=np.dstack([patch*[.81,.83,.77],255*alpha])
    Image.fromarray(rgba.clip(0,255).astype("uint8")).save(OUT/"garden.png",optimize=True)


def pine_spray():
    # Render actual individual needle clusters into a single transparent card.
    rng=random.Random(31)
    im=Image.new("RGBA",(384,224))
    draw=ImageDraw.Draw(im)
    for j in range(42):
        start=(171+rng.uniform(-40,43),142+rng.uniform(-17,37))
        angle=rng.uniform(-2.94,-.19)
        reach=rng.uniform(39,137)
        dx,dy=cos(angle)*reach,sin(angle)*reach
        draw.line([start,(start[0]+dx,start[1]+dy)],fill=(76,75,52,255),width=2)
        for k in range(32):
            t=k/32
            pos=(start[0]+dx*t,start[1]+dy*t)
            for side in [-1,1]:
                phi=angle+side*rng.uniform(.48,1.18)
                length=rng.uniform(7,20)*(1.3-.6*t)
                green=rng.randint(71,116)
                draw.line([pos,(pos[0]+cos(phi)*length,pos[1]+sin(phi)*length)],
                          fill=(green-19,green,green-41,250),width=rng.choice([1,2]))
    im.save(OUT/"needles.png",optimize=True)


def paving():
    n=512
    y,x=np.indices((n,n))
    cell=noise((4,4),15)[y//128,((x+(y//128)*64)%512)//128]
    seam=((y%128)==0)|(((x+(y//128)*64)%128)==0)
    base=aggregate((n,n))+noise((n,n),11)*3.5+cell*4-seam*25
    stone=np.stack([131+base,135+base,136+base],axis=-1)
    save_rgb("paving.jpg",stone)
    # Contact at the entrance and the shadow of the projecting canopy.
    tile=Image.fromarray(np.clip(stone,0,255).astype('uint8')).resize((256,256))
    paving=np.tile(np.asarray(tile),(4,6,1))
    y,x=np.indices(paving.shape[:2],dtype=np.float32)
    x=x/64-7
    z=y/64-2
    shade=.34*np.exp(-np.maximum(z,0)*.38)
    shade+=.27*np.exp(-np.maximum(0,z-.2)*3)*np.clip(5.5-np.abs(x),0,1)
    shade+=.26*np.exp(-((np.maximum(z-2.7,0)/1.3)**2+
                        (np.maximum(np.abs(x-3)-7.7,0)/1.05)**2))
    save_rgb("portico.jpg",paving*(1-shade[:,:,None]*[1,.96,.87]))


def reflected_garden():
    # An outdoor reflection across several window bays. A leafy horizon modulates
    # the sky; alpha retains the continuous view into the hall.
    w,h=1024,384
    y,x=np.indices((h,w))
    horizon=235+12*np.sin(x*2*np.pi/w*3)+9*np.sin(x*2*np.pi/w*9)+4*np.sin(x*2*np.pi/w*28)
    sky=np.clip((horizon-y)*.16,0,1)
    u=(y/h)[:,:,None]
    rgb=np.array([99,127,141])*(1-u)+np.array([175,191,191])*u
    rgb=np.tile(rgb,(1,1,1))*sky[:,:,None]+(1-sky[:,:,None])*np.array([65,80,67])
    alpha=(50+np.clip((y-145)*.31,0,36))[:,:,None]
    Image.fromarray(np.concatenate([rgb,alpha],axis=-1).astype("uint8")).save(OUT/"glazing.png")


def signage():
    img=Image.new("RGBA",(1600,160))
    draw=ImageDraw.Draw(img)
    # Baked glyphs for the lettering physically mounted on the photographed portal.
    family=TTFont(ROOT/"src/fonts/museum-regular.woff2")
    family.flavor=None
    buffer=BytesIO()
    family.save(buffer)
    buffer.seek(0)
    font=ImageFont.truetype(buffer,77)
    latin=font.font_variant(size=98)
    for offset,ink in [(3,(48,38,27,115)),(0,(47,56,55,255))]:
        draw.text((428+offset,80+offset),"ZJUMAA",fill=ink,font=latin,anchor="rm")
        draw.text((491+offset,80+offset),"浙江大学艺术与考古博物馆",fill=ink,font=font,anchor="lm")
    draw.rectangle((458,39,460,122),fill=(80,83,76,255))
    img.save(OUT/"portal.png")

    # Gold lettering, one row per gallery or painter. The atlas is shared by
    # the door reveals, freestanding screens and the four painting bays.
    labels=["制器尚象", "吴门四家", "沈周", "文徵明", "唐寅", "仇英"]
    atlas=Image.new("RGBA",(1024,216*len(labels)))
    draw=ImageDraw.Draw(atlas)
    for i,name in enumerate(labels):
        y=i*216+105
        ink=(224,194,136,255)
        if i<2:
            draw.text((160,y),"展厅一" if i==0 else "展厅四",font=font.font_variant(size=69),fill=ink,anchor="mm")
            draw.line((305,y-63,305,y+63),fill=ink,width=3)
        draw.text((658 if i<2 else 512,y)," ".join(name),font=font.font_variant(size=143),fill=ink,anchor="mm")
    atlas.save(OUT/"inscriptions.png")


if __name__=="__main__":
    OUT.mkdir(parents=True,exist_ok=True)
    masonry()
    oak()
    parquet()
    paving()
    floor()
    leaf_spray()
    planting()
    pine_spray()
    reflected_garden()
    signage()

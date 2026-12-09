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
            rgb = (165+k,158+k,147+k)
            draw.rectangle((x,y,x+length-1,y+31), fill=rgb)
            draw.line((x,y,x+length-1,y),fill=(103+k,102+k,95+k), width=2)
            draw.line((x,y+2,x+length-1,y+2),fill=(167+k,164+k,155+k))
            draw.line((x,y+1,x,y+31),fill=(126+k,123+k,116+k))
            x += length
    texture = np.asarray(img,dtype=float)+(aggregate((w,h))+noise((h,w),4)*2.6)[:,:,None]
    save_rgb("masonry.jpg",texture)
    # Interior indirect light: cooler in the reveals and under the roof.
    w,h=1152,768
    base=np.tile(texture,(2,2,1))[:h,:w,:]
    yy,xx=np.indices((h,w))
    u=xx/96
    height=(h-yy)/96
    shadow=1-.18*np.exp(-height*.96)-.17*np.exp(-np.abs(height-6.15)*1.3)
    inside=base*shadow[:,:,None]*[.88,.87,.84]
    save_rgb("inner-wall.jpg",inside)
    def edge(t):
        a=np.clip(t,0,1)
        return a*a*(3-2*a)
    aperture=(u+.44*height)%3
    beam=edge((aperture-.32)*4)*edge((2.33-aperture)*4)
    for level in [3.65,4.8]:
        beam*=.32+.68*edge(np.abs(height-level)*8)
    beam*=edge((height-1.5)*1.9)*edge((6.1-height)*2.1)
    save_rgb("sunlit-wall.jpg",inside+beam[:,:,None]*[61,43,15])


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
    rgb=np.stack([111+base,109+base,102+base],axis=-1)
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
    rgb+=sun[:,:,None]*np.array([64,48,24])
    # Faint, broad reflections under the main windows.
    glow=np.exp(-np.abs(z+3.4)*.32)*5 + np.exp(-np.abs(z+31)*.35)*4
    rgb+=glow[:,:,None]*np.array([1,.85,.59])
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
    save_rgb("paving.jpg",np.stack([157+base,159+base,155+base],axis=-1))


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
    family=TTFont(ROOT/"public/fonts/museum-regular.woff2")
    family.flavor=None
    buffer=BytesIO()
    family.save(buffer)
    buffer.seek(0)
    font=ImageFont.truetype(buffer,92)
    draw.text((800,78),"浙江大学艺术与考古博物馆",fill=(61,65,63,255),font=font,
              anchor="mm",stroke_width=0)
    img.save(OUT/"portal.png")


if __name__=="__main__":
    OUT.mkdir(parents=True,exist_ok=True)
    masonry()
    paving()
    floor()
    leaf_spray()
    planting()
    pine_spray()
    reflected_garden()
    signage()

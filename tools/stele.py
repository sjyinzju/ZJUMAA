"""Bake the photographic atlas with Python, then run this file through run_blender_mcp.py.

python tools/stele.py --textures
python tools/run_blender_mcp.py tools/stele.py
The .blend packs both final maps. Source photographs are cached only during production.
"""
from pathlib import Path
from math import sin, cos, hypot, ceil
import sys

ROOT = Path(__file__).resolve().parents[1]
WORK = ROOT / ".cache/stele"
PUBLIC = ROOT / "public" / "models"
SOURCE = ROOT / "source"
TITLE = "大曆十二年（777）顏真卿《修梁吳興太守柳文暢西亭記》碑"
FILES = {
    "05": "Western Pavilion Chronicle Stele, 2019-09-21 05.jpg",
    "06": "Western Pavilion Chronicle Stele, 2019-09-21 06.jpg",
    "03": "Western Pavilion Chronicle Stele, 2019-09-21 03.jpg",
    "front": TITLE + "陽面.jpg", "left": TITLE + "左側面.jpg", "right": TITLE + "右側面.jpg",
}
LICENSE = "https://creativecommons.org/licenses/by-sa/4.0/"
ATTR = ("Western Pavilion Chronicle Stele. Photographs by Siyuwj (2019, 03, 05, 06) "
        "and 松照庵 (2025, 陽面, 左側面, 右側面), Wikimedia Commons. "
        "Cropped, de-lit, colour-matched, resampled and adapted into a 3D model. "
        "This model and its textures: CC BY-SA 4.0, " + LICENSE)

# Corresponding break lines traced on the 950 px wide orthogonal photographs.
# Each segment runs between the same physical landmarks on both faces.
MAIN = [
 ("top", [(419,16),(434,20),(454,15),(483,20),(494,28),(507,14),(542,15),(600,17),(642,23),(676,38),(701,58),(721,82),(735,117),(739,133)],
         [(474,42),(455,42),(412,43),(373,44),(343,44),(315,50),(293,54),(277,63),(256,77),(243,90),(235,104)]),
 ("right",[(739,133),(740,175),(733,208),(724,228),(720,250),(728,275),(726,302),(737,338),(738,380),(735,434),(738,487),(735,538),(734,592),(732,607)],
          [(235,104),(234,125),(229,154),(225,171),(225,226),(228,267),(229,295),(227,349),(229,383),(228,424),(226,466),(226,511),(226,549),(228,576),(235,591)]),
 ("base",[(732,607),(714,609),(692,603),(668,594),(643,583),(626,573),(603,566),(574,559),(563,560),(550,554),(530,553),(513,551),(483,545),(474,526),(445,523),(434,515),(416,517),(397,523),(380,521),(354,515),(349,504),(341,485)],
         [(235,591),(248,592),(257,590),(274,590),(290,586),(311,584),(329,579),(335,568),(350,564),(370,555),(389,549),(423,549),(444,547),(454,549),(467,543),(481,542),(499,536),(524,528),(538,519)]),
 ("fracture",[(341,485),(337,465),(338,441),(355,434),(364,425),(360,414),(361,393),(357,377),(358,361),(355,343),(366,327),(374,322),(364,311),(354,301),(355,289),(363,273),(375,267),(380,252),(372,248),(368,229),(368,211),(373,194),(399,182),(416,172),(427,158),(436,158),(432,143),(454,140),(461,147),(467,138),(457,132),(443,103),(425,91),(408,79),(412,71),(428,62),(440,51),(447,41),(441,29),(431,23),(419,16)],
             [(538,519),(534,500),(536,488),(533,476),(533,456),(537,446),(537,425),(538,409),(538,387),(534,375),(527,373),(535,368),(539,355),(540,330),(541,306),(539,286),(536,271),(535,244),(533,218),(528,210),(512,203),(505,196),(502,180),(499,169),(497,149),(495,122),(492,111),(494,86),(487,81),(486,68),(478,64),(474,42)]),
]
STRIP = [
 ("top",[(223,83),(226,64),(240,47),(251,36),(272,26),(284,25)],[(692,101),(687,83),(671,67),(653,53),(629,45),(614,43),(580,44)]),
 ("fracture",[(284,25),(293,46),(301,61),(309,86),(318,98),(322,116),(326,155),(329,199),(332,233),(335,257),(337,279),(342,320),(344,350),(335,356),(333,384),(333,411),(331,434),(331,456),(327,477),(329,505)],
             [(580,44),(574,50),(573,72),(568,83),(566,99),(565,121),(564,151),(560,171),(560,189),(555,201),(558,220),(558,246),(556,272),(560,275),(553,281),(549,295),(545,308),(545,334),(544,355),(543,376),(544,391),(541,413),(540,430),(551,435),(577,434),(579,449),(578,471),(584,488),(591,497)]),
 ("base",[(329,505),(312,504),(288,499),(273,495),(254,490),(232,481)],[(591,497),(615,494),(637,491),(661,486),(677,480),(690,474)]),
 ("left",[(232,481),(230,457),(229,407),(227,359),(226,300),(224,245),(223,198),(223,150),(223,111),(223,83)],
         [(690,474),(691,454),(691,401),(692,367),(692,319),(693,276),(692,243),(692,201),(694,165),(694,131),(692,101)]),
]
CHIP = [
 ("top",[(62,581),(68,579),(88,583),(108,588),(114,594)],[(246,564),(239,563),(226,558),(219,557)]),
 ("fracture",[(114,594),(116,611),(114,628),(116,649),(111,660),(100,672)],[(219,557),(214,567),(210,579),(214,590),(218,600),(213,603),(213,614),(209,621),(212,638)]),
 ("base",[(100,672),(90,674),(74,671),(58,663)],[(212,638),(220,641),(230,645),(239,647),(245,644)]),
 ("fracture",[(58,663),(59,641),(60,627),(59,609),(62,581)],[(245,644),(246,625),(246,615),(246,597),(245,585),(246,564)]),
]

# Source rectangles use preview coordinates; atlas rectangles use full pixels.
TILES = {
 "05": ((219,10,745,615), (8,8,1576,1812),950),
 "06": ((220,36,698,597), (1590,8,3126,1812),950),
 "left": ((146,65,390,730),(3140,8,3612,1312),500),
 "right": ((177,111,359,737),(3624,8,4008,1330),500),
 "front": ((54,577,121,679),(3150,1350,3440,1788),500),
 "03": ((207,553,251,652),(3450,1350,3636,1770),500),
 "grain": ((520,37,607,116),(3656,1350,4080,1774),950),
}
ATLAS = (4096, 1824)

def uv(tile, xy):
    (l,t,r,b),(x,y,u,v),_=TILES[tile]
    return ((x+(xy[0]-l)/(r-l)*(u-x))/ATLAS[0],1-(y+(xy[1]-t)/(b-t)*(v-y))/ATLAS[1])

def bake():
    import hashlib
    from urllib.parse import quote
    import urllib.request
    import numpy as np
    from PIL import Image, ImageOps, ImageDraw, ImageFilter
    from scipy import ndimage
    WORK.mkdir(parents=True, exist_ok=True)
    for key, filename in FILES.items():
        path=WORK/(key+".jpg")
        if not path.exists():
            native=filename.replace(" ","_")
            digest=hashlib.md5(native.encode()).hexdigest()
            url=f"https://upload.wikimedia.org/wikipedia/commons/{digest[0]}/{digest[:2]}/{quote(native)}"
            request=urllib.request.Request(url,headers={"User-Agent":"ZJUMAA-museum-models/1.0"})
            with urllib.request.urlopen(request,timeout=90) as response:
                path.write_bytes(response.read())
    atlas=Image.new("RGB",ATLAS,(142,137,125))
    normals=Image.new("RGB",ATLAS,(128,128,255))
    for key,(crop,rect,preview_width) in TILES.items():
        name="05" if key=="grain" else key
        with Image.open(WORK/(name+".jpg")) as im:
            im=ImageOps.exif_transpose(im)
            scale=im.width/preview_width
            w,h=rect[2]-rect[0],rect[3]-rect[1]
            tile=im.crop(tuple(round(p*scale) for p in crop)).resize((w,h),Image.Resampling.LANCZOS)
        rgb=np.asarray(tile,dtype=np.float32)
        if key in ("05","06","front","03"):
            mask=Image.new("L",(w,h))
            f=1 if key in ("05","front") else 2
            for piece in ([MAIN,STRIP] if name in ("05","06") else [CHIP]):
                polygon=[((x-crop[0])*w/(crop[2]-crop[0]),(y-crop[1])*h/(crop[3]-crop[1])) for segment in piece for x,y in segment[f]]
                ImageDraw.Draw(mask).polygon(polygon,fill=255)
            inside=np.asarray(mask.filter(ImageFilter.MinFilter(7)))>0
            nearest=ndimage.distance_transform_edt(~inside,return_distances=False,return_indices=True)
            rgb=rgb[tuple(nearest)]
        gray=rgb@np.array([.26,.62,.12],dtype=np.float32)
        # Remove the strong colour cast of the exhibition lights while retaining the carved strokes.
        sample=gray[h//5:3*h//4,w//4:3*w//4]
        median=max(np.median(sample),30)
        small=Image.fromarray(gray.clip(0,255).astype('uint8')).resize((max(8,w//40),max(8,h//40))).filter(ImageFilter.GaussianBlur(2))
        broad=np.asarray(small.resize((w,h),Image.Resampling.BICUBIC),dtype=np.float32)
        # The small obverse shard was in deep exhibit shadow. Recover the visible
        # strokes from its own exposure before bringing all faces into the same light.
        if key=="front":
            gain=np.clip(122/max(16,np.median(sample)),1,4.2)
        elif key in ("left","right"):
            gain=np.clip(122/max(16,np.median(sample)),1,1.6)
        else:
            gain=1
        tone=143+gain*((gray-broad)*.94+(broad-median)*.36)
        if key in ("left","right"):
            # The showcase spotlight struck the top lip almost head-on. The
            # real-time light supplies that highlight as the viewer turns the stone.
            f=np.clip((np.arange(h)/h-.009)/.115,0,1)[:,None]
            tone=143+(.22+.78*f*f*(3-2*f))*(tone-143)
        colour=tone[:,:,None]*np.array([1.035,1,.94])+.15*(rgb-gray[:,:,None])
        atlas.paste(Image.fromarray(colour.clip(0,255).astype('uint8')),rect[:2])
        detail=ndimage.gaussian_filter(gray,1.05)*gain
        dy,dx=np.gradient(detail/255)
        v=np.stack((-.94*dx,.94*dy,np.ones_like(dx)),axis=-1)
        v/=np.linalg.norm(v,axis=-1,keepdims=True)
        normals.paste(Image.fromarray(((v*.5+.5)*255).astype('uint8')),rect[:2])
    atlas.save(WORK/"stele-color.jpg",quality=91,subsampling=0,optimize=True)
    normals.save(WORK/"stele-normal.jpg",quality=86,subsampling=0,optimize=True)

def resample(points,n):
    import numpy as np
    pts=np.array(points,dtype=float)
    lengths=np.r_[0,np.cumsum(np.linalg.norm(np.diff(pts,axis=0),axis=1))]
    steps=np.linspace(0,lengths[-1],n,endpoint=False)
    return np.stack([np.interp(steps,lengths,pts[:,i]) for i in (0,1)],axis=1)

def to_world(point,back,chip):
    x,y=point
    if chip:
        # The oblique reverse photo foreshortens the width and shears the base.
        return ((-.198-(x-212)*.00411, (644-y)*.00258+.00082*(x-211)) if back
                else (-.475+(x-62)*.00259, (674-y)*.00243))
    return (((459.5-x)*1.16/470, (593-y)*1.33/554) if back
            else ((x-481)*1.16/520,(609-y)*1.33/595))

def build_piece(piece,name,scene,material,exposed=None):
    import bpy
    import numpy as np
    from mathutils import Vector, geometry, noise
    chip=piece is CHIP
    loops=[[],[]]; edges=[]
    for side,front,back in piece:
        length=max(sum(hypot(x2-x,y2-y) for (x,y),(x2,y2) in zip(ps,ps[1:])) for ps in (front,back))
        n=max(3,ceil(length/(2 if chip else 4)))
        for i,pts in enumerate((front,back)):
            loops[i].extend(resample(pts,n))
        edges.extend([side]*n)
    world=[np.array([to_world(p,b,chip) for p in loop]) for b,loop in enumerate(loops)]
    if chip:
        # Photos 02 and 04 show separate protruding inscribed surfaces on opposite
        # sides of the black exhibit support. Only model the shallow visible shards.
        edge=world[exposed]
        world[1-exposed]=edge.mean(axis=0)+(edge-edge.mean(axis=0))*.85
    verts=[]; faces=[]; uvs=[]
    def addface(idx,uvs_):
        faces.append(idx);uvs.append(uvs_)
    def depth(x,z,b):
        contour=.0032*sin(x*16+z*7)+.002*cos(z*18-x*9)+.0015*sin(x*53+z*13)
        if chip:
            sign=1 if exposed else -1
            return sign*(.18 if b==exposed else .148)+contour
        if not b and not chip:
            # The small deep spall and ridged break on the obverse.
            contour+=.013*np.exp(-((x-.012)/.030)**2-((z-.928)/.040)**2)
        return (.18 if b else -.18)+contour
    rims=[]
    for b in (0,1):
        coords=world[b]; count=len(coords)
        # Constrained tessellation retains each chipped contour and samples the broad slab faceting.
        pts=[Vector(p) for p in coords]
        spacing=.026 if not chip else .014
        xmin,zmin=coords.min(axis=0); xmax,zmax=coords.max(axis=0)
        for row,z in enumerate(np.arange(zmin+spacing/2,zmax,spacing)):
            for x in np.arange(xmin+spacing/2+(row%2)*spacing*.5,xmax,spacing):
                pts.append(Vector((x,z)))
        ps,_,fs,ids,_,_=geometry.delaunay_2d_cdt(pts,[(i,(i+1)%count) for i in range(count)],[tuple(range(count))],1,.000001)
        idx0=len(verts); rim=[None]*count; vertex_uv=[]
        img=(("front","03") if chip else ("05","06"))[b]
        # Convert planar coordinates back to their registered photo UVs.
        base=np.array(to_world((0,0),b,chip))
        inverse=np.linalg.inv(np.column_stack((to_world((1,0),b,chip)-base,to_world((0,1),b,chip)-base)))
        for j,(x,z) in enumerate(ps):
            verts.append((x,depth(x,z,b),z))
            if chip and b!=exposed:
                vertex_uv.append(uv("grain",(523+81*abs((x/.18)%2-1),40+72*abs((z/.16)%2-1))))
            else:
                vertex_uv.append(uv(img,inverse@(np.array((x,z))-base)))
            for old in ids[j]:
                if old<count: rim[old]=idx0+j
        for f in fs:
            order=f[::-1] if b else f
            addface(tuple(idx0+j for j in order),[vertex_uv[j] for j in order])
        rims.append(rim)
    count=len(edges);rings=[rims[0]]
    arc=np.r_[0,np.cumsum(np.linalg.norm(np.diff((world[0]+world[1])*.5,axis=0),axis=1))]
    s_values=[0,.028,*np.linspace(.075,.925,15),.972,1]
    for s in s_values[1:-1]:
        ring=[]
        for j,side in enumerate(edges):
            x,z=world[0][j]*(1-s)+world[1][j]*s
            tangent=world[0][(j+1)%count]-world[0][(j-1)%count]
            # Broad roughness depth follows the rupture edges and decays towards the inscription beds.
            normal=np.array([-tangent[1],tangent[0]])/max(.00001,np.linalg.norm(tangent))
            # Broken stone has irregular steps; the original two outer edges are dressed.
            p=Vector((x*15,z*17,s*5))
            coarse=noise.noise_vector(p)[0]
            fine=noise.noise_vector(2.8*p)[1]
            amplitude=.010 if chip else .018
            amount=(amplitude if side in ("base","fracture") else .0025)*sin(np.pi*s)*(.78*coarse+.22*fine)
            bevel=.0045 if side in ("left","right","top") and not chip else .0015
            amount+=bevel*min(1,s/.028,(1-s)/.028)
            x,z=np.array([x,z])+normal*amount
            ring.append(len(verts)); verts.append((x,depth(x,z,0)*(1-s)+depth(x,z,1)*s,z))
        rings.append(ring)
    rings.append(rims[1])
    outer="left" if piece is STRIP else "right"
    side_vertices=[j for j,tag in enumerate(edges) if tag==outer]
    if side_vertices:
        side_foot=[min(coords[side_vertices,1]) for coords in world]
        cap=[max(coords[:,1]) for coords in world]
    # Recorded inner silhouette on each side photograph. Its edges run obliquely
    # across the image. Map by physical elevation through the entire rounded shoulder.
    border=([(72,178,362),(94,168,376),(153,164,382),(300,161,381),(463,159,379),
             (598,155,377),(693,154,372),(722,155,363)] if outer=="left" else
            [(120,193,320),(149,191,328),(196,189,337),(265,188,340),(318,187,341),
             (408,185,337),(464,185,341),(513,185,343),(601,183,344),(682,183,342),
             (706,183,331),(730,185,308)])
    rows,left_bound,right_bound=np.array(border).T
    def edge_uv(side,s,idx,j):
        x,_,z=verts[idx]
        if side in ("right","left"):
            t=s if side=="right" else 1-s
            foot=side_foot[0]*(1-s)+side_foot[1]*s
            height=cap[0]*(1-s)+cap[1]*s
            v=np.clip((z-foot)/(height-foot),0,1)
            bottom=(719-22*t if side=="left" else 719+12*sin(np.pi*t)-14*t)
            py=bottom+(rows[0]-bottom)*v
            left=np.interp(py,rows,left_bound);right=np.interp(py,rows,right_bound)
            return uv(side,(left+(right-left)*t,py))
        # Sample a quiet patch of the actual limestone for the unlettered break surfaces.
        # Arc length and through-thickness are independent coordinates. A mirrored patch
        # keeps a similar grain scale on horizontal, vertical and recessed break faces.
        px=523+81*abs((arc[j]/.19+.11)%2-1)
        py=40+72*abs((s*1.9+.17)%2-1)
        return uv("grain",(px,py))
    for i,(row,nxt) in enumerate(zip(rings,rings[1:])):
        for j,side in enumerate(edges):
            k=(j+1)%count; inds=(row[j],row[k],nxt[k],nxt[j])
            # The sloping segment between the cap and the leg is also visible from
            # the side. A hard change of image here used to cut across the shoulder.
            shoulder_x=(world[0][j,0]+world[0][k,0])*.5
            if side=="top" and ((piece is MAIN and shoulder_x>.34) or (piece is STRIP and shoulder_x<-.49)):
                side=outer
            addface(inds,[edge_uv(side,s,ind,col) for s,ind,col in zip((s_values[i],s_values[i],s_values[i+1],s_values[i+1]),inds,(j,k,k,j))])
    mesh=bpy.data.meshes.new(name);mesh.from_pydata(verts,[],faces);mesh.update()
    mesh.materials.append(material);layer=mesh.uv_layers.new(name="Photographic registration")
    for poly,coords in zip(mesh.polygons,uvs):
        for idx,p in zip(poly.loop_indices,coords):layer.data[idx].uv=p
    # Winding differs across the hand-traced fragment boundaries. Orient the final closed manifold.
    import bmesh
    bm=bmesh.new();bm.from_mesh(mesh);bmesh.ops.recalc_face_normals(bm,faces=bm.faces[:]);bm.to_mesh(mesh);bm.free()
    obj=bpy.data.objects.new(name,mesh);scene.collection.objects.link(obj)
    for poly in mesh.polygons:poly.use_smooth=True
    mesh.set_sharp_from_angle(angle=.85)
    return obj

def build():
    import bpy
    PUBLIC.mkdir(parents=True,exist_ok=True); SOURCE.mkdir(exist_ok=True)
    groups=(bpy.data.objects,bpy.data.meshes,bpy.data.materials,bpy.data.images)
    initial=[set(group) for group in groups]
    window=bpy.context.window; previous=window.scene
    scene=bpy.data.scenes.new("Western Pavilion Chronicle Stele");scene["attribution"]=ATTR
    try:
        window.scene=scene
        mat=bpy.data.materials.new("Weathered limestone · 西亭记");mat.use_nodes=True
        nodes=mat.node_tree.nodes;links=mat.node_tree.links
        shader=next(node for node in nodes if node.type=="BSDF_PRINCIPLED")
        shader.inputs["Roughness"].default_value=.91
        for channel in ("color","normal"):
            img=bpy.data.images.load(str(WORK/("stele-"+channel+".jpg")),check_existing=False)
            if channel=="normal": img.colorspace_settings.name="Non-Color"
            img.pack();node=nodes.new("ShaderNodeTexImage");node.image=img
            if channel=="color": links.new(node.outputs["Color"],shader.inputs["Base Color"])
            else:
                bump=nodes.new("ShaderNodeNormalMap");bump.inputs["Strength"].default_value=.65
                links.new(node.outputs["Color"],bump.inputs["Color"]);links.new(bump.outputs["Normal"],shader.inputs["Normal"])
        for piece,name,exposed in [(MAIN,"西亭记 · 主残石",None),(STRIP,"西亭记 · 侧残石",None),
                                   (CHIP,"西亭记 · 碑阳下残片",0),(CHIP,"西亭记 · 碑阴下残片",1)]:
            obj=build_piece(piece,name,scene,mat,exposed);obj["credits"]=ATTR
            obj["source_files"]=["https://commons.wikimedia.org/wiki/File:"+s.replace(" ","_") for s in FILES.values()]
            if exposed is not None:
                obj["mount_reference"]="https://commons.wikimedia.org/wiki/File:Western_Pavilion_Chronicle_Stele,_2019-09-21_"+("04" if exposed==0 else "02")+".jpg"
        bpy.data.libraries.write(str(SOURCE/"stele.blend"),{scene},compress=True)
        bpy.ops.export_scene.gltf(filepath=str(PUBLIC/"stele.glb"),export_format="GLB",use_active_scene=True,
            export_animations=False,export_extras=True,export_cameras=False,export_lights=False,export_copyright=ATTR)
        print("Stele",len(scene.objects),"fragments",sum(len(o.data.polygons) for o in scene.objects),"faces")
    finally:
        window.scene=previous;bpy.data.scenes.remove(scene)
        for group,before in zip(groups,initial):
            for item in set(group)-before:
                if item.users==0:group.remove(item)

if __name__=="__main__":
    if "--textures" in sys.argv:bake()
    else:build()

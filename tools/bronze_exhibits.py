"""Rebuild both bronze exhibits in an isolated scene of the open Blender.

python tools/bronze_textures.py .cache/bronze/maps
python tools/run_blender_mcp.py tools/bronze_exhibits.py
"""
from pathlib import Path
from math import cos, sin, pi, sqrt, radians
import bpy
import numpy as np
from mathutils import Matrix, Vector

ROOT = Path(__file__).resolve().parents[1]
MAPS = ROOT / ".cache/bronze/maps"
SOURCE = ROOT / "source"
PUBLIC = ROOT / "public" / "models"


def surface(name, rings, mat, reverse=False, smooth=True, caps=True):
    """Connect equal-count rings with a UV seam along their hidden meridian."""
    n=len(rings[0]); m=len(rings)
    verts=[v for row in rings for v in row]
    faces=[]; coords=[]
    for i in range(m-1):
        for j in range(n):
            k=(j+1)%n
            face=(i*n+j,i*n+k,(i+1)*n+k,(i+1)*n+j)
            uv=((i/(m-1),j/n),(i/(m-1),(j+1)/n),((i+1)/(m-1),(j+1)/n),((i+1)/(m-1),j/n))
            faces.append(face[::-1] if reverse else face);coords.append(uv[::-1] if reverse else uv)
    if caps:
        for i,order in [(0,range(n-1,-1,-1)),(m-1,range(n))]:
            indices=list(order)
            if reverse: indices.reverse()
            faces.append(tuple(i*n+j for j in indices))
            coords.append(tuple((.5+.49*cos(2*pi*j/n),.5+.49*sin(2*pi*j/n)) for j in indices))
    return mesh(name,verts,faces,coords,mat,smooth)


def mesh(name,verts,faces,uvs,material,smooth):
    data=bpy.data.meshes.new(name)
    data.from_pydata(verts,[],faces);data.materials.append(material);data.update()
    uv=data.uv_layers.new(name="Exhibit UV")
    for poly,coords in zip(data.polygons,uvs):
        poly.use_smooth=smooth
        for j,coord in zip(poly.loop_indices,coords):
            uv.data[j].uv=coord
    obj=bpy.data.objects.new(name,data)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def material(name, color, metal, rough, texture=None, normal=None):
    mat=bpy.data.materials.new(name);mat.use_nodes=True
    nt=mat.node_tree;shader=next(n for n in nt.nodes if n.type=="BSDF_PRINCIPLED")
    shader.inputs["Base Color"].default_value=(*color,1)
    shader.inputs["Metallic"].default_value=metal;shader.inputs["Roughness"].default_value=rough
    def tex(filename,color_space):
        path=MAPS/filename
        img=next((i for i in bpy.data.images if i.filepath==str(path)),None)
        if img is None:
            img=bpy.data.images.load(str(path),check_existing=False)
            img.colorspace_settings.name=color_space
            img.pack()
        node=nt.nodes.new("ShaderNodeTexImage");node.image=img
        return node.outputs["Color"]
    if texture: nt.links.new(tex(texture,"sRGB"),shader.inputs["Base Color"])
    if normal:
        n=nt.nodes.new("ShaderNodeNormalMap")
        nt.links.new(tex(normal,"Non-Color"),n.inputs["Color"])
        nt.links.new(n.outputs["Normal"],shader.inputs["Normal"])
    return mat


def profile(rows, samples):
    """Shape-preserving cubic interpolation of measured silhouette landmarks."""
    p=np.asarray(rows,dtype=float)
    x=p[:,0];y=p[:,1:];slopes=np.diff(y,axis=0)/np.diff(x)[:,None]
    derivatives=np.zeros_like(y)
    derivatives[0]=slopes[0];derivatives[-1]=slopes[-1]
    for i in range(1,len(p)-1):
        same=slopes[i-1]*slopes[i]>0
        derivatives[i,same]=2/(1/slopes[i-1,same]+1/slopes[i,same])
    result=[]
    for point in samples:
        i=min(max(0,np.searchsorted(x,point)-1),len(x)-2)
        step=x[i+1]-x[i]; t=(point-x[i])/step
        result.append((2*t**3-3*t*t+1)*y[i]+(t**3-2*t*t+t)*step*derivatives[i]
                     +(-2*t**3+3*t*t)*y[i+1]+(t**3-t*t)*step*derivatives[i+1])
    return result


def ring_path(name,points,radius,mat):
    # Local Frenet frames follow oval eyes, fittings and chased margins.
    pts=[Vector(p) for p in points]
    rings=[]
    for i,pt in enumerate(pts):
        tangent=(pts[min(i+1,len(pts)-1)]-pts[max(i-1,0)]).normalized()
        guide=Vector((0,1,0)) if abs(tangent.y)<.85 else Vector((1,0,0))
        a=tangent.cross(guide).normalized();b=tangent.cross(a).normalized()
        rings.append([pt+radius*(a*cos(j*pi/4)+b*sin(j*pi/4)) for j in range(8)])
    return surface(name,rings,mat)


def xloft(name,rows,mat,number=40,sides=40):
    xs=np.linspace(rows[0][0],rows[-1][0],number)
    rings=[]
    for x,(w,low,high) in zip(xs,profile(rows,xs)):
        rings.append([(x,w*sin(a),(high+low)/2+(high-low)/2*cos(a))
                      for a in np.linspace(-pi,pi,sides,endpoint=False)])
    return surface(name,rings,mat,reverse=True)


def foot(name, side, mat):
    levels=[(0,.00,.202,.122),(.016,-.008,.211,.13),(.035,-.012,.194,.128),
            (.056,.016,.143,.102),(.083,.048,.088,.074),(.12,.064,.05,.054),
            (.19,.071,.044,.045),(.27,.072,.048,.049),(.34,.065,.074,.071),(.4,.065,.094,.079)]
    rings=[]
    for z,x,rad,width in levels:
        row=[]
        for a in np.linspace(0,2*pi,48,endpoint=False):
            scallop=1+.115*cos(6*a)*max(0,-cos(a)) if z < .06 else 1
            row.append((.10+x+rad*cos(a)*scallop,side*.25+width*sin(a)*scallop,z))
        rings.append(row)
    return surface(name,rings,mat)


def goose():
    flank=material("Goose · chased feathers and casting",(.27,.21,.12),.57,.48,"body.jpg","body-normal.jpg")
    neckmat=material("Goose · scale feathers",(.27,.21,.12),.59,.47,"neck.jpg","neck-normal.jpg")
    cast=material("Goose · aged bronze",(.2,.17,.11),.63,.49,"bronze.jpg")
    edge=material("Goose · polished relief",(.18,.124,.055),.64,.45)
    dark=material("Goose · recessed casting",(.046,.036,.023),.48,.53)
    # x, half-width, belly underside, back crest. The tail keeps a blunt, wide lip.
    rows=[(-.82,.025,.67,.77),(-.795,.16,.54,.94),(-.71,.32,.43,1.085),
          (-.55,.445,.355,1.175),(-.32,.522,.304,1.214),(-.02,.542,.282,1.203),
          (.27,.515,.292,1.16),(.54,.465,.335,1.09),(.75,.39,.416,1.00),
          (.94,.302,.535,.94),(1.075,.226,.675,.929),(1.14,.175,.793,.951),
          (1.155,.156,.841,.954)]
    xloft("Goose · hollow ovoid vessel and upturned tail",rows,flank,100,96)
    def back(x,y):
        w,low,high=profile(rows,[x])[0]
        return (low+high)/2+(high-low)/2*sqrt(max(0,1-(y/w)**2))
    # Close-fitting hatch crown and its incised margin, following the actual back.
    lid_rings=[];boundary=[]
    ang=np.linspace(0,2*pi,80,endpoint=False)
    for fraction in np.linspace(.005,1,14):
        ring=[]
        for a in ang:
            x=.12+.51*fraction*cos(a);y=.192*fraction*sin(a)*(1-.13*cos(a))
            ring.append((x,y,back(x,y)+.008+.006*(1-fraction**2)))
        lid_rings.append(ring)
    lid=surface("Goose · removable dorsal lid",lid_rings,neckmat,reverse=True,caps=False)
    # Planar lid UV preserves the scale feathers across its face.
    lid_uv=lid.data.uv_layers.active.data
    for loop in lid.data.loops:
        v=lid.data.vertices[loop.vertex_index].co
        lid_uv[loop.index].uv=((v.x+.40)*1.2,v.y*2+.5)
    boundary=lid_rings[-1]
    ring_path("Goose · dark lid joint",boundary+[boundary[0]],.006,dark)
    # Supple low neck, crested skull and separate upper/lower mandibles.
    xloft("Goose · bent neck and head",
          [(-1.37,.054,.822,.946),(-1.31,.110,.817,1.057),(-1.22,.132,.864,1.133),
           (-1.10,.119,.911,1.136),(-.94,.117,.977,1.194),(-.76,.132,1.007,1.234),
           (-.627,.142,.962,1.181),(-.544,.151,.851,1.123),(-.51,.115,.835,1.029)],neckmat,54)
    xloft("Goose · upper flat bill",
          [(-1.721,.025,.646,.666),(-1.69,.071,.635,.682),(-1.596,.085,.671,.749),
           (-1.436,.084,.754,.855),(-1.32,.077,.822,.942),(-1.267,.059,.84,.958)],cast,38)
    xloft("Goose · lower mandible",
          [(-1.709,.022,.627,.636),(-1.671,.062,.62,.644),(-1.565,.075,.665,.691),
           (-1.423,.071,.746,.779),(-1.289,.065,.824,.866)],cast,32)
    for side in (-1,1):
        a=np.linspace(0,2*pi,41)
        p=[(-1.255+.041*cos(t),side*(.098+.009*cos(t)),1.004+.033*sin(t)) for t in a]
        ring_path("Goose · cast eye rim",p,.008,edge)
        rings=[]
        for f in np.linspace(.025,1,8):
            rings.append([(-1.255+f*.033*cos(t),side*(.105+.020*(1-f*f)),1.005+f*.026*sin(t)) for t in a[:-1]])
        surface("Goose · bronze eye",rings,dark,reverse=side<0,caps=False)
        foot("Goose · webbed foot",side,cast)
    # Two solid lug arches with daylight through them, one bearing a loose ring.
    for x in (-.25,.34):
        z=back(x,0)-.003
        ring_path("Goose · lid loop",[(x+.071*cos(a),0,z+.086*sin(a)) for a in np.linspace(0,pi,35)],.021,cast)
    z=back(-.25,0)+.07
    loose=[(-.274+.077*cos(a),.058*sin(a)-.040,z+.022*cos(a)) for a in np.linspace(0,2*pi,49)]
    ring_path("Goose · articulated ring",loose,.013,edge)
    return Matrix.Scale(.13,4) @ Matrix.Rotation(radians(32),4,"Z")


def sword():
    front=material("Sword · photographed patina and marks",(.10,.17,.12),.39,.54,"sword-face.jpg","sword-normal.jpg")
    rear=material("Sword · quiet reverse patina",(.10,.14,.09),.44,.57,"sword-reverse.jpg")
    copper=material("Sword · rubbed rim",(.12,.087,.045),.56,.52,"bronze.jpg")
    grip=material("Sword · oxidised grip",(.053,.061,.040),.47,.62)
    # A light display skin: faceted obverse and reverse, with a blunt rounded rim.
    rows=[(0,.046),(.12,.0465),(.33,.044),(.53,.0415),(.66,.039),(.75,.034),(.80,.029),
          (.837,.023),(.87,.014),(.896,.005),(.903,.0015)]
    for sign,mat in [(-1,front),(1,rear)]:
        vertices=[];faces=[];uvs=[]
        xs=[-1,-.90,-.10,.025,.86,1]
        for z,width in rows:
            fade=max(.22,min(1,(.908-z)*18))
            for x,depth in zip(xs,[.0018,.0036,.008,.0092,.004,.0018]):
                vertices.append((width*x,sign*depth*fade,z))
        for i in range(len(rows)-1):
            for j in range(len(xs)-1):
                n=len(xs);idx=i*n+j
                f=(idx,idx+1,idx+n+1,idx+n)
                uv=tuple(((xs[k%n]+1)/2,rows[k//n][0]/.903) for k in f)
                if sign>0: f,uv=f[::-1],uv[::-1]
                faces.append(f);uvs.append(uv)
        mesh("Sword · obverse" if sign<0 else "Sword · reverse",vertices,faces,uvs,mat,False)
    for side in (-1,1):
        verts=[];faces=[];uvs=[]
        for z,w in rows:
            thick=max(.22,min(1,(.908-z)*18))*.0018
            verts.extend([(w*side,-thick,z),(w*side,thick,z)])
        for i in range(0,len(verts)-2,2):
            f=(i,i+1,i+3,i+2);faces.append(f if side>0 else f[::-1]);uvs.append([(0,0),(1,0),(1,1),(0,1)])
        mesh("Sword · softened edge",verts,faces,uvs,copper,True)
    def lathe(name,levels,mat):
        rings=[[(rx*cos(a),ry*sin(a),z) for a in np.linspace(0,2*pi,56,endpoint=False)] for z,rx,ry in levels]
        return surface(name,rings,mat)
    lathe("Sword · small guard",[(-.013,.025,.011),(-.009,.046,.013),(-.005,.05,.014),
          (.0005,.05,.013),(.003,.046,.012)],copper)
    lathe("Sword · grip",[(-.187,.012,.011),(-.176,.014,.013),(-.045,.015,.014),
          (-.019,.0154,.014),(-.008,.017,.015)],grip)
    for z in (-.096,-.057):
        lathe("Sword · collar",[(z-.006,.015,.014),(z-.004,.021,.020),(z-.002,.022,.020),
              (z,.020,.019),(z+.002,.022,.020),(z+.005,.019,.018),(z+.006,.015,.014)],copper)
    lathe("Sword · disc pommel",[(-.199,.032,.028),(-.198,.038,.032),(-.194,.039,.034),
          (-.19,.038,.033),(-.184,.029,.025),(-.181,.018,.016)],copper)
    return Matrix.Scale(.67,4) @ Matrix.Rotation(radians(-38),4,"Y")


def build(key,builder):
    window=bpy.context.window_manager.windows[0]
    original=window.scene
    datablocks=(bpy.data.objects,bpy.data.meshes,bpy.data.materials,bpy.data.images)
    existing=[set(items) for items in datablocks]
    scene=bpy.data.scenes.new("Exhibit · "+key)
    try:
        window.scene=scene
        with bpy.context.temp_override(window=window,scene=scene,view_layer=scene.view_layers[0]):
            transform=builder()
            for obj in scene.objects:
                obj.data.transform(transform)
            low=min(v.co.z for obj in scene.objects for v in obj.data.vertices)
            for obj in scene.objects:
                obj.data.transform(Matrix.Translation((0,0,-low)))
            bpy.data.libraries.write(str(SOURCE/(key+".blend")),{scene},fake_user=True,compress=True)
            result=bpy.ops.export_scene.gltf(filepath=str(PUBLIC/(key+".glb")),
                export_format="GLB",use_active_scene=True,export_cameras=False,export_lights=False,export_animations=False)
            print(key,len(scene.objects),"mesh parts",result)
    finally:
        window.scene=original
        bpy.data.scenes.remove(scene)
        for items,before in zip(datablocks,existing):
            for item in set(items)-before:
                if item.users==0: items.remove(item)


if __name__=="__main__":
    SOURCE.mkdir(exist_ok=True);PUBLIC.mkdir(parents=True,exist_ok=True)
    build("goose",goose)
    build("sword",sword)

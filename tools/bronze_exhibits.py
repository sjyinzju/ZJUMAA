"""Rebuild each bronze exhibit in an isolated scene of the open Blender.

python tools/bronze_textures.py .cache/bronze/maps
python tools/run_blender_mcp.py tools/bronze_exhibits.py
"""
from pathlib import Path
from math import cos, sin, pi, sqrt, radians
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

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


def material(name, color, metal, rough, texture=None, normal=None, repeat_scale=None):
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
    if repeat_scale is not None:
        mat["patina_uv_scale"]=repeat_scale
    return mat


def cast_patina_uv(obj,scale):
    # Map undecorated copper at the same grain density on a leg, a broad
    # shoulder or a rim. The photographed friezes keep their registered UVs.
    uv=obj.data.uv_layers.active.data
    for face in obj.data.polygons:
        axis=max(range(3),key=lambda j:abs(face.normal[j]))
        axes=[(1,2),(0,2),(0,1)][axis]
        for loop in face.loop_indices:
            vertex=obj.data.vertices[obj.data.loops[loop].vertex_index].co
            uv[loop].uv=(vertex[axes[0]]*scale,vertex[axes[1]]*scale)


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
    levels=[(0,.00,.184,.119),(.011,-.008,.19,.13),(.025,-.008,.187,.128),
            (.039,.015,.143,.094),(.06,.047,.083,.063),(.092,.072,.047,.045),
            (.17,.081,.036,.04),(.25,.094,.044,.047),(.315,.097,.061,.059),
            (.38,.089,.102,.074),(.46,.081,.105,.075)]
    rings=[]
    zs=np.linspace(0,.46,48)
    for z,(x,rad,width) in zip(zs,profile(levels,zs)):
        row=[]
        for a in np.linspace(0,2*pi,64,endpoint=False):
            tow=max(0,-cos(a))
            web=tow*max(0,1-z/.076)**2
            scallop=1+.11*cos(8*a)*web
            toe=rad*cos(a)*scallop*(1+.29*web)
            row.append((.1+x+toe,side*(.252-.10*toe)+width*sin(a)*(1+.44*web),
                        z*(1-.19*web+.13*web*cos(8*a))))
        rings.append(row)
    return surface(name,rings,mat)


def patinated_finish(mat,filename):
    # The two channels are stored together so glTF can reuse the source image.
    tree=mat.node_tree
    shader=next(n for n in tree.nodes if n.type=="BSDF_PRINCIPLED")
    texture=tree.nodes.new("ShaderNodeTexImage")
    texture.image=bpy.data.images.load(str(MAPS/filename))
    texture.image.colorspace_settings.name="Non-Color"
    texture.image.pack()
    channels=tree.nodes.new("ShaderNodeSeparateColor")
    tree.links.new(texture.outputs["Color"],channels.inputs[0])
    tree.links.new(channels.outputs[1],shader.inputs["Roughness"])
    tree.links.new(channels.outputs[2],shader.inputs["Metallic"])


def goose():
    flank=material("Goose · chased feathers and casting",(.27,.21,.12),.57,.48,"body.jpg","body-normal.jpg")
    patinated_finish(flank,"body-finish.jpg")
    neckmat=material("Goose · scale feathers",(.27,.21,.12),.59,.47,"neck.jpg","neck-normal.jpg")
    cast=material("Goose · aged bronze",(.2,.17,.11),.60,.52,"bronze.jpg",repeat_scale=1.72)
    edge=material("Goose · polished relief",(.18,.124,.055),.64,.45)
    dark=material("Goose · recessed casting",(.046,.036,.023),.48,.53)
    # x, half-width, belly underside, back crest. The tail keeps a blunt, wide lip.
    rows=[(-.82,.025,.67,.77),(-.795,.16,.54,.94),(-.71,.32,.43,1.085),
          (-.55,.445,.355,1.175),(-.32,.522,.304,1.214),(-.02,.542,.282,1.203),
          (.27,.515,.292,1.16),(.54,.465,.335,1.09),(.75,.39,.416,1.00),
          (.94,.32,.546,.937),(1.05,.28,.67,.916),(1.114,.255,.783,.924),
          (1.141,.231,.836,.929),(1.155,.206,.84,.93)]
    # Raise the two folded wings from the casting itself, along the registered
    # boundaries of the photographed band. Keep the finer barbs in the normal map.
    rings=[]
    xs=np.linspace(rows[0][0],rows[-1][0],184)
    for x,(w,low,high) in zip(xs,profile(rows,xs)):
        t=np.clip(((x-xs[0])/(xs[-1]-xs[0])-.115)/.875,0,1)
        spread=sin(pi*t)**.6
        inner=.055+.04*t+.017*spread
        width=.024+.119*spread
        ring=[]
        tail=np.clip((x-.94)/.20,0,1)
        tail=tail*tail*(3-2*tail)
        for angle in np.linspace(-pi,pi,224,endpoint=False):
            s=(abs(angle)/(2*pi)-inner)/width
            offset=0
            if 0<s<1:
                arch=sin(pi*s)**.45
                fan=sin(pi*min(1,t/.68))**.6
                rib=sin(pi*(3.8*s+.18*t))
                offset=spread*arch*(.011+fan*(.012*abs(rib)**.65-.005*(1-rib**2)**5)+.009*s**5)
            # The photographed tip has a broad, slightly scooped top and nearly
            # vertical edge. Round its corners as the elliptical sections flatten.
            sy,cz=sin(angle),cos(angle)
            power=1-.54*tail
            y=(w+offset)*np.sign(sy)*abs(sy)**power
            z=(high+low)/2+((high-low)/2+offset)*np.sign(cz)*abs(cz)**power
            ring.append((x-tail*.047*sy**2,y,z+tail*.021*sy**2))
        rings.append(ring)
    body=surface("Goose · ovoid vessel with raised folded wings",rings,flank,reverse=True)
    # The thick oxidised return is dull even in the strongly lit rear view.
    body.data.materials.append(material("Goose · tail return",(.061,.048,.03),.38,.79))
    body.data.polygons[-1].material_index=1
    # Map the two end faces onto undecorated bronze instead of stretching the entire wing.
    uv=body.data.uv_layers.active.data
    for cap in body.data.polygons[-2:]:
        cap.use_smooth=False
        for loop in cap.loop_indices:
            v=body.data.vertices[body.data.loops[loop].vertex_index].co
            uv[loop].uv=(.54+v.y*.46,.09+(v.z-.8)*.43)
    # The small projection under the upturned tail appears in both rear views.
    xloft("Goose · underside boss",[(1.051,.008,.70,.712),(1.067,.022,.671,.721),
          (1.088,.02,.666,.702),(1.1,.01,.671,.685)],cast,12,18)
    def back(x,y):
        w,low,high=profile(rows,[x])[0]
        return (low+high)/2+(high-low)/2*sqrt(max(0,1-(y/w)**2))
    # Close-fitting hatch crown and its incised margin, following the actual back.
    lid_rings=[]
    ang=np.linspace(0,2*pi,96,endpoint=False)
    for fraction in [*np.linspace(.001,.94,18),.967,.98,.99,1]:
        ring=[]
        for a in ang:
            x=.12+.51*fraction*np.sign(cos(a))*abs(cos(a))**.85
            y=.205*fraction*np.sign(sin(a))*abs(sin(a))**.78*(1-.13*cos(a))
            ring.append((x,y,back(x,y)+.014+.008*(1-fraction**2)-.012*fraction**62))
        lid_rings.append(ring)
    lid=surface("Goose · removable dorsal lid",lid_rings,neckmat,reverse=True,caps=False)
    # Planar lid UV preserves the scale feathers across its face.
    lid_uv=lid.data.uv_layers.active.data
    for loop in lid.data.loops:
        v=lid.data.vertices[loop.vertex_index].co
        lid_uv[loop.index].uv=((v.x+.40)*1.2,v.y*2+.5)
    boundary=lid_rings[-1]
    ring_path("Goose · dark lid joint",boundary+[boundary[0]],.0045,dark)
    lip=lid_rings[-2]
    ring_path("Goose · worn lid margin",lip+[lip[0]],.0026,edge)
    # Supple low neck, crested skull and separate upper/lower mandibles.
    xloft("Goose · bent neck and head",
          [(-1.37,.054,.822,.946),(-1.31,.110,.817,1.057),(-1.22,.132,.864,1.133),
           (-1.10,.119,.911,1.136),(-.94,.117,.977,1.194),(-.76,.132,1.007,1.234),
           (-.627,.148,.948,1.205),(-.544,.163,.851,1.129),(-.51,.115,.835,1.029)],neckmat,74,64)
    xloft("Goose · upper flat bill",
          [(-1.721,.025,.646,.666),(-1.69,.071,.635,.682),(-1.596,.085,.671,.749),
           (-1.436,.084,.754,.855),(-1.32,.077,.822,.942),(-1.267,.059,.84,.958)],cast,38)
    xloft("Goose · lower mandible",
          [(-1.709,.022,.627,.636),(-1.671,.062,.62,.644),(-1.565,.075,.665,.691),
           (-1.423,.071,.746,.779),(-1.289,.065,.824,.866)],cast,32)
    for side in (-1,1):
        a=np.linspace(0,2*pi,41)
        def eye_point(t,f):
            x=-1.266+f*.041*cos(t)
            z=1.005+f*.025*sin(t)*(1+.2*cos(t))
            width,low,high=profile([(-1.31,.110,.817,1.057),(-1.22,.132,.864,1.133)],[x])[0]
            y=width*sqrt(max(0,1-((2*z-low-high)/(high-low))**2))
            return (x,side*(y+.006+.009*(1-f*f)),z)
        p=[eye_point(t,1) for t in a]
        ring_path("Goose · cast eye rim",p,.0045,edge)
        rings=[]
        for f in np.linspace(.025,1,8):
            rings.append([eye_point(t,f) for t in a[:-1]])
        surface("Goose · bronze eye",rings,dark,reverse=side<0,caps=False)
        foot("Goose · webbed foot",side,cast)
    # Both fittings have broad cast cheeks rather than round wire sections.
    for x in (-.25,.34):
        z=back(x,0)+.006
        arch=[]
        for a in np.linspace(0,pi,35):
            arch.append([(x+(.063+.021*cos(t))*cos(a),.031*sin(t),
                          z+(.071+.021*cos(t))*sin(a)-.013*cos(a)) for t in np.linspace(0,2*pi,28,endpoint=False)])
        surface("Goose · cast lid loop",arch,cast)
    z=back(-.25,0)+.048
    loose=[(-.25+.062*cos(a),.075*sin(a)-.069,z+.017*sin(a)) for a in np.linspace(0,2*pi,65)]
    ring_path("Goose · articulated ring",loose,.013,edge)
    return Matrix.Scale(.13,4) @ Matrix.Rotation(radians(32),4,"Z")


def sword():
    front=material("Sword · photographed patina and marks",(.10,.17,.12),.39,.54,"sword-face.jpg","sword-normal.jpg")
    rear=material("Sword · quiet reverse patina",(.10,.14,.09),.44,.57,"sword-reverse.jpg")
    copper=material("Sword · rubbed rim",(.12,.087,.045),.56,.52,"bronze.jpg")
    grip=material("Sword · oxidised grip",(.053,.061,.040),.34,.65,"sword-grip.jpg")
    packed=front.node_tree.nodes.new("ShaderNodeTexImage")
    packed.image=bpy.data.images.load(str(MAPS/"sword-surface.jpg"))
    packed.image.colorspace_settings.name="Non-Color"
    packed.image.pack()
    separate=front.node_tree.nodes.new("ShaderNodeSeparateColor")
    front.node_tree.links.new(packed.outputs["Color"],separate.inputs["Color"])
    shader=next(n for n in front.node_tree.nodes if n.type=="BSDF_PRINCIPLED")
    for channel,socket in [("Green","Roughness"),("Blue","Metallic")]:
        front.node_tree.links.new(separate.outputs[channel],shader.inputs[socket])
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
        obj=surface(name,rings,mat)
        for face in obj.data.polygons:
            if len(face.vertices)!=4:continue
            for idx in face.loop_indices:
                uv=obj.data.uv_layers.active.data[idx].uv
                uv.x,uv.y=uv.y,uv.x
        return obj
    lathe("Sword · small guard",[(-.013,.025,.011),(-.009,.046,.013),(-.005,.05,.014),
          (.0005,.05,.013),(.003,.046,.012)],copper)
    lathe("Sword · grip",[(-.187,.012,.011),(-.176,.014,.013),(-.045,.015,.014),
          (-.019,.0154,.014),(-.008,.017,.015)],grip)
    collar=material("Sword · photographed collar surface",(.18,.12,.07),.48,.55,"sword-collar.jpg")
    for z in (-.096,-.057):
        lathe("Sword · collar",[(z-.006,.015,.014),(z-.004,.021,.020),(z-.002,.022,.020),
              (z,.020,.019),(z+.002,.022,.020),(z+.005,.019,.018),(z+.006,.015,.014)],collar)
    disc=material("Sword · mottled disc",(.19,.15,.08),.44,.59,"sword-disc.jpg")
    lathe("Sword · disc pommel",[(-.199,.032,.028),(-.198,.038,.032),(-.194,.039,.034),
          (-.19,.038,.033),(-.184,.029,.025),(-.181,.018,.016)],disc)
    return Matrix.Scale(.67,4) @ Matrix.Rotation(radians(-38),4,"Y")


def upright(name, levels, mat, sides=72, caps=True):
    rings=[]
    for z,rx,ry,cx,cy in levels:
        rings.append([(cx+rx*cos(a),cy+ry*sin(a),z) for a in np.linspace(0,2*pi,sides,endpoint=False)])
    return surface(name,rings,mat,caps=caps)


def curved_path(points,steps=8):
    pts=[Vector(p) for p in points]
    path=[]
    for i in range(len(pts)-1):
        a,b,c,d=pts[max(0,i-1)],pts[i],pts[i+1],pts[min(len(pts)-1,i+2)]
        for t in np.linspace(0,1,steps,endpoint=False):
            path.append(.5*((2*b)+(-a+c)*t+(2*a-5*b+4*c-d)*(t*t)+(-a+3*b-3*c+d)*(t*t*t)))
    return path+[pts[-1]]


def gallery_metal(name,scale=None):
    mat=material(name,(.13,.095,.06),.5,.52,name+".jpg",name+"-normal.jpg",scale)
    patinated_finish(mat,name+"-finish.jpg")
    return mat


def jia():
    """Lobed tripod. Shoulder, eye bosses and trumpet posts from IMG_5932–5935."""
    metal=gallery_metal("jia-metal",4.5)
    mask=gallery_metal("jia-mask")
    post=gallery_metal("jia-post")
    cavity=material("Jia · interior",(.059,.045,.034),.37,.65)
    angles=np.linspace(0,2*pi,192,endpoint=False)
    level=[(.21,.108,.025),(.245,.188,.052),(.31,.245,.047),(.393,.278,.036),
           (.464,.276,.028),(.521,.251,.021),(.56,.207,.006),(.57,.198,.002)]
    zs=np.linspace(.21,.57,73)
    rings=[]
    for z,(r,amplitude) in zip(zs,profile(level,zs)):
        row=[]
        for a in angles:
            lobe=3*(a+pi/2)
            delta=abs((lobe+pi)%(2*pi)-pi)
            # Low central flange and two rounded oblong eyes on each lobe.
            rim=.008*np.exp(-(delta/.092)**2-((z-.414)/.114)**4)
            eye=((delta-1.06)/.5)**4+((z-.334)/.037)**4
            radius=r+amplitude*cos(lobe)+rim+.016*np.exp(-eye)-.005*np.exp(-eye*27)
            row.append((radius*cos(a),radius*sin(a),z))
        rings.append(row)
    body=surface("Jia · three masks",rings,mask,caps=False)
    layer=body.data.uv_layers.active.data
    for v in layer:
        h,u=v.uv
        v.uv=(3*u-.75,h)
    surface("Jia · underside",[[(.006*cos(a),.006*sin(a),.228) for a in angles],rings[0]],metal,caps=False)
    for i in range(3):
        a=-pi/2+i*2*pi/3
        foot=[(0,.021,.24),(.006,.025,.24),(.10,.031,.219),(.18,.05,.203),
              (.224,.069,.187),(.261,.088,.162),(.301,.092,.155)]
        levels=[]
        for z,(r,d) in zip(np.linspace(0,.34,31),profile(foot,np.linspace(0,.34,31))):
            levels.append((z,r,r,d*cos(a),d*sin(a)))
        upright("Jia · tapered foot",levels,metal,40)
    # Turn the neck back inside the rim to give the mouth a true open edge.
    upright("Jia · flaring neck",[(z,r,r,0,0) for z,r in [
        (.567,.2),(.57,.204),(.578,.204),(.58,.199),(.588,.201),(.62,.205),(.65,.218),(.67,.231),
        (.69,.256),(.695,.26),(.701,.26),(.705,.255),(.705,.241),(.697,.234)]],metal,144,False)
    upright("Jia · inner wall",[(z,r,r,0,0) for z,r in [
        (.697,.234),(.673,.214),(.634,.192),(.60,.185),(.565,.183),
        (.52,.211),(.44,.224),(.345,.2),(.282,.115),(.265,.004)]],cavity,96,False)
    for x in (-.239,.239):
        upright("Jia · pillar",[(z,r,r,x,0) for z,r in [(.694,.021),(.708,.02),(.777,.016),(.794,.021)]],metal,36)
        cap=upright("Jia · decorated post",[(z,r,r,x,0) for z,r in [
            (.783,.037),(.786,.045),(.791,.046),(.796,.042),(.82,.033),(.846,.028),
            (.872,.025),(.888,.026),(.893,.032),(.897,.032),(.9,.029)]],post,72)
        uv=cap.data.uv_layers.active.data
        for poly in cap.data.polygons[:-2]:
            for j in poly.loop_indices:
                z=cap.data.vertices[cap.data.loops[j].vertex_index].co.z
                uv[j].uv=(uv[j].uv.y*6,(z-.783)/.117)
    # Broad handle with a radiused rectangular section.
    path=curved_path([(0,.189,.649),(0,.315,.632),(0,.385,.573),
                      (0,.384,.469),(0,.319,.395),(0,.227,.368)],10)
    strap=[]
    for i,c in enumerate(path):
        tangent=(path[min(i+1,len(path)-1)]-path[max(0,i-1)]).normalized()
        normal=Vector((1,0,0)).cross(tangent)
        strap.append([c+Vector((x,0,0))+normal*y for x,y in [
            (-.034,.013),(.034,.013),(.041,.007),(.041,-.007),(.034,-.013),
            (-.034,-.013),(-.041,-.007),(-.041,.007)]])
    surface("Jia · loop handle",strap,metal)
    return Matrix.Scale(.39,4) @ Matrix.Rotation(radians(38),4,"Z")


def yongzhong():
    """Long bell, based on The Met 61053. Front and reverse have independent UVs."""
    bronze=gallery_metal("bell-shaft",7)
    cast=gallery_metal("bell")
    inside=material("Bell · inner casting",(.051,.045,.037),.39,.72)
    angles=np.linspace(0,2*pi,160,endpoint=False)
    def section(a,t,offset=0):
        rx=.1285-.017*t+offset
        depth=.084-.014*t+offset
        return Vector((rx*cos(a),depth*sin(a)*(1-.34*cos(a)**2),
                       t*.348+.046*sin(a)**2*(1-t)))
    # Rounded lip, lenticular cross section and a continuous arched sound bow.
    levels=sorted(set([*np.linspace(0,1,73),.003,.007,.994,.997]))
    rings=[]
    for t in levels:
        rim=-.0014*max(0,1-min(t,1-t)/.006)
        bead=sum(.0012*np.exp(-((t-c)/.006)**2) for c in [.29,.42,.53,.66,.77,.9])
        rings.append([section(a,t,rim+bead) for a in angles])
    shell=surface("Yongzhong · raised friezes",rings,cast,caps=False)
    layer=shell.data.uv_layers.active.data
    for poly in shell.data.polygons:
        front=poly.center.y<0
        for j in poly.loop_indices:
            h,u=layer[j].uv
            x=cos(u*2*pi)
            layer[j].uv=(.25+.249*x if front else .75-.249*x,h)
    cavity=[rings[0]]+[
        [section(a,t,offset) for a in angles] for t,offset in [
            (0,-.005),(.004,-.007),(.18,-.008),(.55,-.008),(.97,-.009)]]
    cavity.append([(.001*cos(a),.001*sin(a),.339) for a in angles])
    surface("Yongzhong · sound cavity",cavity,inside,reverse=True,caps=False)
    surface("Yongzhong · crown",[rings[-1]]+[
        [(r*p.x,r*p.y,.348+.002*(1-r)) for p in rings[-1]] for r in [.94,.55,.06]],bronze,caps=False)
    bosses=[]
    for sign in [-1,1]:
        for a in [.42,.78,1.13,pi-1.13,pi-.78,pi-.42]:
            for h in [.37,.61,.85]:
                center=section(a*sign,h)
                n=Vector((.58*cos(a),sign*sin(a),.056)).normalized()
                u=Vector((0,0,1)).cross(n).normalized()
                v=n.cross(u)
                rows=[]
                for d,r in [(-.003,.012),(.001,.012),(.002,.010),(.004,.009),
                            (.014,.007),(.016,.0074),(.017,.006),(.0175,.003)]:
                    rows.append([center+n*d+(u*cos(b)+v*sin(b))*r for b in angles[::8]])
                bosses.append(surface("Yongzhong · mei",rows,bronze))
    bpy.ops.object.select_all(action="DESELECT")
    for obj in bosses: obj.select_set(True)
    bpy.context.view_layer.objects.active=bosses[0]
    bpy.ops.object.join()
    upright("Yongzhong · suspension collar",[(z,r,r,0,0) for z,r in [
        (.345,.034),(.352,.034),(.354,.032),(.382,.032),(.388,.039),(.395,.043),
        (.408,.043),(.415,.041),(.421,.034),(.425,.034),(.427,.031)]],bronze)
    stem_finish=bronze.copy()
    del stem_finish["patina_uv_scale"]
    stem=upright("Yongzhong · octagonal stem",[(z,r,r,0,0) for z,r in [
        (.424,.032),(.428,.033),(.43,.032),(.607,.027),(.61,.026)]],stem_finish,8)
    # Each of the eight narrow facets carries a full-length strip of ornament.
    uv=stem.data.uv_layers.active.data
    for face in stem.data.polygons[:-2]:
        face.use_smooth=False
        for j in face.loop_indices:
            z=stem.data.vertices[stem.data.loops[j].vertex_index].co.z
            uv[j].uv=(uv[j].uv.y*8,(z-.424)/.186)
    return Matrix.Rotation(radians(-14),4,"Z")


def jue():
    cast=material("Jue · excavation patina",(.13,.12,.08),.39,.59,"jue-cast.jpg","jue-cast-normal.jpg",2.1)
    motif=material("Jue · surviving mask band",(.13,.12,.08),.49,.56,"jue-band.jpg","jue-band-normal.jpg")
    neck=material("Jue · photographed spout patina",(.11,.10,.07),.39,.60,"jue-neck.jpg","jue-neck-normal.jpg")
    skirt=material("Jue · photographed skirt patina",(.11,.10,.07),.38,.62,"jue-skirt.jpg","jue-skirt-normal.jpg")
    interior=material("Jue · interior",(.066,.058,.043),.37,.67,"jue-lining.jpg")
    strap=material("Jue · strap patina",(.1,.09,.06),.43,.57,"jue-strap.jpg","jue-strap-normal.jpg")
    leg=material("Jue · patinated foot",(.1,.09,.06),.46,.56,"jue-leg.jpg","jue-leg-normal.jpg")
    root_mat=material("Jue · crust on front foot root",(.09,.08,.06),.34,.66,"jue-foot-root.jpg","jue-foot-root-normal.jpg")
    for mat,name in [(cast,"jue-cast"),(motif,"jue-band"),(neck,"jue-neck"),(skirt,"jue-skirt")]:
        patinated_finish(mat,name+"-finish.jpg")
    angles=np.linspace(0,2*pi,192,endpoint=False)
    # Plan sections progress from a rounded pouring channel at negative X to a
    # pinched, rising tail at positive X. The lower body is straighter than the lip.
    lip_guide=[(-.465,0,.904),(-.456,.045,.924),(-.433,.065,.941),
               (-.387,.073,.943),(-.305,.073,.917),(-.218,.105,.877),
               (-.135,.144,.85),(-.047,.159,.834),(.07,.155,.839),
               (.173,.131,.849),(.27,.086,.873),(.368,.050,.904),
               (.431,.022,.927),(.458,.006,.938),(.465,0,.939)]
    lx=.465*np.cos(angles)
    top_profile=profile(lip_guide,lx)
    def perimeter(z,rx,ry,flare=0,inner=0):
        points=[]
        for j,a in enumerate(angles):
            c,s=cos(a),sin(a)
            x=(1-flare)*rx*c+flare*lx[j]
            width,rim_z=top_profile[j]
            y=(1-flare)*ry*s+flare*width*np.sign(s)
            # Small casting wear follows the lip rather than distorting the vessel.
            rough=.0009*(sin(23*a+.6)+.55*sin(41*a))*flare
            points.append((x-inner*c,y-inner*s,z+flare*(rim_z-.834)+rough))
        return points
    lower=[perimeter(.403,.197,.144),perimeter(.410,.232,.163),perimeter(.422,.236,.164),
           perimeter(.457,.232,.16),perimeter(.502,.22,.153),perimeter(.517,.214,.151),
           perimeter(.531,.212,.15),perimeter(.55,.209,.149)]
    def frontal_uv(obj,low,high,neck=False):
        layer=obj.data.uv_layers.active.data
        for loop in obj.data.loops:
            uv=layer[loop.index].uv.copy()
            height=(obj.data.vertices[loop.vertex_index].co.z-low)/(high-low)
            layer[loop.index].uv=(uv.y,uv.x if neck else min(1,max(0,height)))
    apron=surface("Jue · broad apron and flat underside",[perimeter(.403,.002,.002)]+lower,skirt,caps=False)
    frontal_uv(apron,.403,.55)
    # Cast the borders into the vessel and lift only the traced surviving mask.
    relief=np.load(MAPS/"jue-relief.npy")
    profile_rows=[(.548,.209,.149),(.551,.212,.152),(.554,.210,.15),(.558,.209,.149),
          (.567,.205,.147),(.574,.205,.146),(.577,.2074,.1486),(.581,.205,.146),
          (.604,.203,.145),(.654,.203,.145),(.692,.205,.147),(.726,.208,.149),
          (.730,.208,.15),(.733,.211,.153),(.737,.209,.15),(.74,.209,.150)]
    heights=np.unique(np.concatenate((np.linspace(.548,.74,72),np.asarray(profile_rows)[:,0])))
    belt=[]
    for z,(rx,ry) in zip(heights,profile(profile_rows,heights)):
        row=round((.74-z)/.192*(relief.shape[0]-1))
        relief_row=relief[row,::relief.shape[1]//len(angles)]
        belt.append([((rx+.0055*r/255)*cos(a),(ry+.0055*r/255)*sin(a),z)
                     for a,r in zip(angles,relief_row)])
    band=surface("Jue · mask frieze",belt,motif,caps=False)
    frontal_uv(band,.548,.740)
    levels=[(.739,.209,.150,0),(.753,.21,.151,.025),(.769,.212,.153,.11),
            (.788,.219,.156,.28),(.804,.223,.16,.48),(.815,.23,.165,.65),
            (.826,.232,.168,.82),(.834,.232,.17,1)]
    lip=[perimeter(*row) for row in levels]
    outer=surface("Jue · asymmetric spout and tail",lip,neck,caps=False)
    frontal_uv(outer,.739,.834,neck=True)
    inner=[perimeter(z-.0035,rx,ry,f,.0065) for z,rx,ry,f in levels[::-1]]
    inner+= [perimeter(.595,.191,.135),perimeter(.458,.195,.138),
             perimeter(.429,.18,.129),perimeter(.426,.002,.002)]
    lining=surface("Jue · open interior",inner,interior,caps=False)
    frontal_uv(lining,.427,.94)
    rolled_lip=[lip[-1],perimeter(.835,.232,.17,1,.0013),perimeter(.8353,.232,.17,1,.0036),
                perimeter(.8337,.232,.17,1,.0058),inner[0]]
    surface("Jue · rolled lip edge",rolled_lip,cast,caps=False)
    # A broad strap handle stands off the near flank; the hole remains open.
    path=curved_path([(-.012,-.155,.805),(-.023,-.18,.8),(-.047,-.241,.75),
                      (-.061,-.265,.668),(-.061,-.26,.602),(-.052,-.238,.554),
                      (-.031,-.198,.501),(-.016,-.176,.474),(-.012,-.154,.451)])
    rings=[]
    for j,p in enumerate(path):
        tangent=(path[min(len(path)-1,j+1)]-path[max(0,j-1)]).normalized()
        cross=tangent.cross(Vector((1,0,0))).normalized()
        t=j/(len(path)-1)
        # Seat the two joints inside the thin wall without projecting into the cup.
        cross.y*=min(1,8*t,8*(1-t))
        width=.021+.023*abs(2*t-1)**3
        thickness=.012+.008*abs(2*t-1)**4
        section=[(-1,-.4),(-.94,-.74),(-.75,-.91),(-.32,-1),(.32,-1),(.75,-.91),
                 (.94,-.74),(1,-.4),(1,.4),(.94,.74),(.75,.91),(.32,1),(-.32,1),
                 (-.75,.91),(-.94,.74),(-1,.4)]
        rings.append([p+Vector((width*x,0,0))+cross*(thickness*d) for x,d in section])
    handle=surface("Jue · flared ribbon handle",rings,strap)
    def strip_uv(obj, bottom, top, width_axis):
        uv_layer=obj.data.uv_layers.active.data
        for face in obj.data.polygons:
            for i in face.loop_indices:
                uv=uv_layer[i].uv.copy(); v=obj.data.vertices[obj.data.loops[i].vertex_index].co
                uv_layer[i].uv=(width_axis(uv.y),(v.z-bottom)/(top-bottom))
    strip_uv(handle,.435,.828,lambda t:.5-.49*cos(t*2*pi))
    # Blade-shaped feet taper below a thicker triangular shoulder.
    for a,front in [(-pi/2,True),(pi/6,False),(5*pi/6,False)]:
        rings=[]
        foot_profile=[(0,.349,.005,.005),(.005,.349,.007,.006),(.025,.34,.01,.009),(.081,.322,.016,.012),
                        (.18,.291,.019,.016),(.293,.253,.023,.02),(.369,.223,.031,.022),
                        (.401,.211,.038,.026),(.431,.205,.041,.024)]
        heights=np.linspace(0,.431,36)
        for z,(r,w,t) in zip(heights,profile(foot_profile,heights)):
            row=[]
            for theta in np.linspace(0,2*pi,20,endpoint=False):
                attachment=max(0,(z-.25)/(.431-.25))**1.7
                radius=r+t*(cos(theta)+.18*cos(2*theta))-(.075 if front else .022)*attachment
                bend=(-.064*(1-z/.431)-.021*z/.431 if front else .019*cos(a)*(1-z/.431))
                row.append((bend+radius*cos(a)-w*sin(theta)*sin(a),radius*sin(a)+w*sin(theta)*cos(a),z))
            rings.append(row)
        foot=surface("Jue · tapering blade foot",rings,leg)
        strip_uv(foot,0,.431,lambda t:.5+.49*sin(t*2*pi))
        if front:
            # Thick cast fillet visible beneath the skirt on the central leg.
            ferrule=upright("Jue · front foot attachment",
                    [(.342,.021,.014,-.029,-.212),(.355,.028,.02,-.027,-.205),
                     (.374,.035,.024,-.026,-.193),(.389,.040,.026,-.024,-.177),
                     (.401,.046,.031,-.022,-.155),(.419,.043,.028,-.020,-.135)],root_mat,40)
            strip_uv(ferrule,.342,.418,lambda t:.5+.49*cos(t*2*pi))
    for side in [-1,1]:
        upright("Jue · mushroom pillar",[(z,rx,rx*min(.91,.26+22*(z-.805)),-.128+.011*t,side*(.143+.006*t))
                for z,rx,t in [(.805,.010,0),(.814,.019,0),(.827,.024,.05),(.839,.023,.1),(.849,.025,.2),(.865,.021,.4),
                     (.887,.019,.6),(.914,.020,.88),(.921,.023,.92),(.926,.032,.96),
                     (.931,.044,1),(.934,.048,1),(.939,.05,1),(.943,.049,1),
                     (.949,.043,1),(.957,.026,1),(.961,.012,1),(.962,.002,1)]],cast,64)
    return Matrix.Scale(.29,4) @ Matrix.Rotation(radians(-9),4,"Z")


def chunyu():
    bronze=material("Chunyu · shouldered bronze",(.10,.09,.071),.48,.5,"chunyu-cast.jpg","chunyu-cast-normal.jpg",1.5)
    shoulder=material("Chunyu · registered shoulder patina",(.1,.09,.07),.51,.47,"chunyu-wall.jpg","chunyu-wall-normal.jpg")
    inner=material("Chunyu · oxidised hollow",(.037,.035,.029),.35,.76)
    tiger=material("Chunyu · tiger casting",(.06,.052,.04),.60,.40,"tiger-bronze.jpg","chunyu-cast-normal.jpg",3.4)
    chased=material("Chunyu · photographed tiger flank",(.07,.058,.042),.59,.41,"tiger-flank.jpg","tiger-flank-normal.jpg")
    patinated_finish(shoulder,"chunyu-wall-finish.jpg")
    # One radius per elevation. The photograph's apparent ellipse is perspective.
    elevations=[(0,.215),(.005,.219),(.021,.224),(.084,.229),(.166,.236),
        (.263,.249),(.354,.263),(.415,.277),(.456,.297),(.482,.327),
        (.511,.358),(.542,.383),(.578,.399),(.61,.405),(.638,.404),
        (.665,.398),(.69,.386),(.713,.366),(.730,.343),(.743,.317),
        (.754,.309),(.763,.312),(.774,.328),(.789,.35),(.794,.354)]
    def revolved(name,rows,mat):
        angles=np.linspace(0,2*pi,160,endpoint=False)
        rings=[[(r*cos(a),r*sin(a),z) for a in angles] for z,r in rows]
        return surface(name,rings,mat,caps=False)
    zs=np.unique(np.concatenate((np.linspace(0,.794,82),np.array(elevations)[:,0])))
    body=revolved("Chunyu · circular shoulder and resonating wall",
                  [(z,r[0]) for z,r in zip(zs,profile(elevations,zs))],shoulder)
    layer=body.data.uv_layers.active.data
    for polygon in body.data.polygons:
        for i in polygon.loop_indices:
            v=body.data.vertices[body.data.loops[i].vertex_index].co
            layer[i].uv=(layer[i].uv.y,v.z/.8)
    revolved("Chunyu · open lower mouth",[(.720,.0001),(.721,.282),(.68,.361),(.598,.383),
           (.458,.281),(.267,.234),(.077,.213),(.012,.204),(.002,.205),(0,.215)],inner)
    # The crown descends into a dish. A polygon over the first ring would cut
    # through the feet and obscure the depression.
    dish=[(.794,.354),(.795,.3544),(.797,.3537),(.799,.35),(.799,.344),(.797,.341),(.796,.339),(.795,.335),
          (.789,.326),(.779,.313),(.769,.297),(.762,.278),(.759,.257),
          (.758,.235),(.758,.188),(.758,.124),(.758,.043),(.758,.0001)]
    revolved("Chunyu · circular recessed crown",dish,bronze)

    # Side elevation landmarks on the 984 x 495 crop of the user's tiger.
    k=.00070
    def point(u,v,y=0):
        return ((u-470)*k,y,.758+(407-v)*k)
    anatomy=[(275,11,301,232),(282,27,322,208),(300,43,334,185),
        (325,55,340,167),(350,58,334,165),(377,53,315,172),
        (418,45,319,187),(474,43,329,208),(529,45,335,216),
        (571,49,335,208),(596,53,337,190),(616,57,327,155),
        (639,58,294,124),(659,55,250,103),(681,54,206,77),
        (704,54,183,60),(730,58,177,52),(754,59,170,51),
        (780,56,150,53),(799,52,132,57),(813,40,131,76),
        (821,22,140,99),(822,13,135,109)]
    rows=[(point(u,0)[0],w*k,point(u,v0)[2],point(u,v1)[2]) for u,w,v0,v1 in anatomy]
    vessel=set(bpy.context.scene.objects)
    torso=xloft("Tiger · arched haunch, neck and muzzle",rows,chased,106,64)

    def relief(name,curve,side,thickness):
        pts=[]
        for u,v in curve:
            x,_,z=point(u,v)
            w,lower,upper=profile(rows,[x])[0]
            fraction=2*(z-lower)/(upper-lower)-1
            y=w*sqrt(max(.015,1-fraction*fraction))
            # The casting scroll rolls over a raised knee on each flank.
            for levels in limbs:
                if levels[0][0]<=z<=levels[-1][0]:
                    rx,ry,cx,cy=profile(levels,[z])[0]
                    if abs(x-cx)<rx:
                        y=max(y,abs(cy)+ry*sqrt(1-((x-cx)/rx)**2))
            pts.append((x,side*(y-.0008),z))
        ring_path(name,curved_path(pts,5),thickness,tiger)
    for side in (-1,1):
        limbs=[]
        for which,guides in [
            ("rear",[(411,354,46,26,48),(398,351,42,23,48),(380,347,28,20,45),
                (360,333,20,21,43),(340,311,24,25,40),(321,309,32,29,37),
                (291,330,45,29,36),(268,341,42,24,33),(242,342,26,22,29),(218,342,15,13,22)]),
            ("front",[(411,693,47,27,47),(398,691,44,24,46),(383,677,31,23,45),
                (365,666,25,22,43),(342,652,29,25,42),(308,644,36,28,39),
                (274,642,37,27,35),(245,640,29,24,32),(210,633,17,14,19)])]:
            levels=[]
            for v,u,rx,ry,cy in guides:
                x,_,z=point(u,v)
                levels.append((z,rx*k,ry*k,x,side*cy*k))
            limbs.append(levels)
            zs=np.linspace(levels[0][0],levels[-1][0],35)
            upright("Tiger · "+which+" ankle and paw",[(z,*p) for z,p in zip(zs,profile(levels,zs))],tiger,32)
        relief("Tiger · haunch crest",[(302,208),(317,196),(337,192),(353,196),(368,205)],side,.005)
        relief("Tiger · haunch scroll",[(305,234),(316,224),(335,219),(349,227),(357,241),
                      (353,257),(343,266),(332,268),(328,278),(338,288),(357,291),(374,285)],side,.0042)
        relief("Tiger · shoulder scroll",[(618,257),(631,244),(645,241),(655,246),(661,256),
               (660,268),(652,276),(644,278),(641,286),(649,293),(663,295)],side,.0046)
        relief("Tiger · cast ear",[(675,124),(682,104),(694,88),(711,79),(727,80),
                    (737,89),(740,98),(736,102)],side,.0059)
        x,_,z=point(778,90)
        upright("Tiger · oval eye",[(z+dz,r,r*.85,x,side*.036) for dz,r in
                [(-.007,.001),(-.004,.006),(0,.0075),(.004,.006),(.007,.001)]],tiger,24)
    jaw=[(point(u,0)[0],w*k,point(u,b)[2],point(u,t)[2]) for u,w,b,t in [
         (704,18,176,162),(722,35,183,159),(754,46,187,158),(777,38,185,152),
         (795,29,175,158),(804,23,160,140),(810,16,146,124)]]
    xloft("Tiger · undercut lower jaw",jaw,tiger,32,32)
    marks=[(323,192,14),(308,178,14),(286,164,15),(255,159,16),(220,170,14),(197,194,13),
        (170,240,11),(145,289,10),(124,319,10),(103,328,11),(81,319,12),
        (72,304,12),(76,282,13),(89,268,14),(102,272,12),(109,284,10),
        (103,293,8),(95,293,5)]
    path=curved_path([point(u,v) for u,v,r in marks],7)
    rings=[]
    for j,p in enumerate(path):
        tangent=(path[min(j+1,len(path)-1)]-path[max(0,j-1)]).normalized()
        edge=tangent.cross(Vector((0,1,0))).normalized()
        radius=float(np.interp(j/7,np.arange(len(marks)),[m[2] for m in marks]))*k
        rings.append([p+radius*(edge*cos(a)+Vector((0,.78*sin(a),0)))
                      for a in np.linspace(0,2*pi,16,endpoint=False)])
    surface("Tiger · tapering scroll tail",rings,tiger)
    # Fuse only the animal at its own scale, retaining the open mouth, tail and
    # space under the belly. Register the photographed flank after this pass.
    bpy.ops.object.select_all(action="DESELECT")
    for obj in set(bpy.context.scene.objects)-vessel:
        obj.select_set(True)
    bpy.context.view_layer.objects.active=torso
    bpy.ops.object.join()
    remesh=torso.modifiers.new("Unify casting","REMESH")
    remesh.mode="VOXEL"
    remesh.voxel_size=.00163
    smooth=torso.modifiers.new("Soften joints","SMOOTH")
    smooth.factor=.57
    smooth.iterations=3
    simplify=torso.modifiers.new("Retain the scrolls and thin the broad surfaces","DECIMATE")
    simplify.ratio=.35
    for mod in [remesh,smooth,simplify]:
        bpy.ops.object.modifier_apply(modifier=mod.name)
    torso.data.materials.clear()
    torso.data.materials.append(chased)
    torso.data.materials.append(tiger)
    uv=torso.data.uv_layers.new(name="Exhibit UV").data
    cast_patina_uv(torso,3.4)
    for face in torso.data.polygons:
        face.use_smooth=True
        if face.normal.y>=-.28:
            face.material_index=1
            continue
        for i in face.loop_indices:
            v=torso.data.vertices[torso.data.loops[i].vertex_index].co
            uv[i].uv=((v.x/k+470)/984,1-((.758-v.z)/k+407)/495)
    return Matrix.Scale(.49,4)


def ge():
    obverse=material("Ge · photographed obverse",(.112,.101,.065),.34,.59,"ge-face.webp","ge-face-normal.jpg")
    reverse=material("Ge · unstamped reverse",(.125,.117,.089),.32,.65,"ge-back.webp")
    rim=material("Ge · worn perimeter",(.074,.059,.034),.34,.64)
    for mat in (obverse,reverse):
        nt=mat.node_tree
        shader=next(n for n in nt.nodes if n.type=="BSDF_PRINCIPLED")
        image=shader.inputs["Base Color"].links[0].from_node
        cutoff=nt.nodes.new("ShaderNodeMath")
        cutoff.operation="GREATER_THAN"
        cutoff.inputs[1].default_value=.5
        nt.links.new(image.outputs["Alpha"],cutoff.inputs[0])
        nt.links.new(cutoff.outputs["Value"],shader.inputs["Alpha"])
    # A low-relief exhibition image from IMG_5948, with free edges and an
    # undecorated reverse. The modern perspex arm is cropped out of the colour map.
    rows=[(93,199,201),(110,187,215),(132,174,232),(160,166,246),(191,160,254),
        (231,159,263),(280,162,269),(338,171,278),(386,180,285),(433,190,298),
        (467,198,316),(492,203,335),(514,207,362),(526,210,398),(536,211,449),
        (545,213,513),(553,215,566),(570,217,568),(588,220,566),(611,222,565),
        (624,226,561),(629,227,353),(655,232,351),(720,243,353),(812,240,352),
        (848,240,350),(862,246,345),(870,261,333)]
    margins=[]
    for side,mat in [(-1,obverse),(1,reverse)]:
        verts=[];faces=[];uvs=[]
        fractions=[0,.09,.35,.48,.61,.91,1]
        for x,top,bottom in rows:
            for f in fractions:
                py=top+(bottom-top)*f
                # The raised line follows the photographed upper curve, ending
                # before the cartouche; its height stays independent of the drop.
                stripe=np.interp(x,[93,200,405,580,750,870],[1,36,38,50,51,45])
                relief=np.exp(-((py-top-stripe)/19)**2)*np.clip((765-x)/170,0,1)
                y=.003+.0015*sin(pi*f)+.0024*relief
                verts.append(((x-480)/1820,side*y,(570-py)/1820))
        k=len(fractions)
        for row in range(len(rows)-1):
            for j in range(k-1):
                i=row*k+j
                face=(i,i+1,i+k+1,i+k)
                if side==1:face=face[::-1]
                uv=[((verts[idx][0]*1820+480-88)/790,1-(570-verts[idx][2]*1820-150)/426) for idx in face]
                faces.append(face);uvs.append(uv)
        mesh("Ge · obverse relief" if side<0 else "Ge · reverse relief",verts,faces,uvs,mat,True)
        margins.append(verts[::k]+list(reversed(verts[k-1::k])))
    # The narrow silhouette remains visible edge-on between the two display skins.
    count=len(margins[0])
    faces=[(j,(j+1)%count,(j+1)%count+count,j+count) for j in range(count)]
    mesh("Ge · weathered perimeter",margins[0]+margins[1],faces,
         [[(0,0),(1,0),(1,1),(0,1)]]*count,rim,True)
    return Matrix.Rotation(radians(-7),4,"Y")


def casting_occlusion(objects):
    """Short-range visibility at the feet, handle, lid and other cast joints."""
    verts=[]; faces=[]
    for obj in objects:
        base=len(verts)
        verts.extend(v.co.copy() for v in obj.data.vertices)
        faces.extend(tuple(base+i for i in f.vertices) for f in obj.data.polygons)
    tree=BVHTree.FromPolygons(verts,faces)
    # A cosine-weighted hemisphere in the tangent space of each vertex.
    samples=[]
    for j in range(20):
        u=(j+.5)/20
        samples.append(Vector((sqrt(u)*cos(2.4*j),sqrt(u)*sin(2.4*j),sqrt(1-u))))
    for obj in objects:
        data=obj.data
        data.update()
        ao=data.color_attributes.new(name="Casting occlusion",type="BYTE_COLOR",domain="POINT")
        for v in data.vertices:
            origin=v.co+v.normal*.00009
            rotation=v.normal.to_track_quat("Z","Y")
            shadow=0
            for ray in samples:
                d=tree.ray_cast(origin,rotation@ray,.023)[3]
                if d is not None: shadow+=(1-d/.023)**2
            value=1-.78*shadow/len(samples)
            ao.data[v.index].color=(value,value,value,1)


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
                scale=obj.data.materials[0].get("patina_uv_scale")
                if scale: cast_patina_uv(obj,scale)
                obj.data.transform(transform)
            low=min(v.co.z for obj in scene.objects for v in obj.data.vertices)
            for obj in scene.objects:
                obj.data.transform(Matrix.Translation((0,0,-low)))
            if key in ("goose","jue","chunyu","jia","yongzhong"):
                casting_occlusion(scene.objects)
            folder=SOURCE/"halls" if key in ("jia","yongzhong") else SOURCE
            bpy.data.libraries.write(str(folder/(key+".blend")),{scene},fake_user=True,compress=True)
            result=bpy.ops.export_scene.gltf(filepath=str(PUBLIC/(key+".glb")),
                export_format="GLB",use_active_scene=True,export_vertex_color="ACTIVE",
                export_cameras=False,export_lights=False,export_animations=False)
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
    build("jia",jia)
    build("yongzhong",yongzhong)
    build("sword",sword)
    build("jue",jue)
    build("chunyu",chunyu)
    build("ge",ge)

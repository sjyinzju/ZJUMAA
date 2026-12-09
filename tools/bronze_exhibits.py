"""Rebuild each bronze exhibit in an isolated scene of the open Blender.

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
    collar=material("Sword · photographed collar surface",(.18,.12,.07),.48,.55,"sword-collar.jpg")
    for z in (-.096,-.057):
        lathe("Sword · collar",[(z-.006,.015,.014),(z-.004,.021,.020),(z-.002,.022,.020),
              (z,.020,.019),(z+.002,.022,.020),(z+.005,.019,.018),(z+.006,.015,.014)],collar)
    lathe("Sword · disc pommel",[(-.199,.032,.028),(-.198,.038,.032),(-.194,.039,.034),
          (-.19,.038,.033),(-.184,.029,.025),(-.181,.018,.016)],copper)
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


def jue():
    cast=material("Jue · excavation patina",(.13,.12,.08),.34,.68,"jue-cast.jpg","jue-cast-normal.jpg",3.8)
    motif=material("Jue · surviving mask band",(.13,.12,.08),.49,.56,"jue-band.jpg","jue-band-normal.jpg")
    interior=material("Jue · interior",(.055,.048,.036),.32,.72,"jue-cast.jpg",repeat_scale=3.8)
    wear=material("Jue · rim highlights",(.17,.135,.077),.48,.54)
    angles=np.linspace(0,2*pi,128,endpoint=False)
    # The pouring lip is U-shaped; the opposite extension closes into a high narrow tail.
    def perimeter(z,rx,ry,flare=0,inner=0):
        points=[]
        for a in angles:
            c,s=cos(a),sin(a)
            forward=max(0,c)**4;tail=max(0,-c)**2
            x=c*(rx-inner)+flare*(.236*forward-.177*tail)
            y=s*(ry-inner)*(1+.28*flare*forward+.32*flare*tail)
            top=z+flare*(.081*forward+.094*tail+.022*abs(c)**2)
            points.append((x,y,top))
        return points
    lower=[perimeter(.418,.156,.116),perimeter(.428,.199,.144),perimeter(.447,.218,.153),
           perimeter(.482,.218,.15),perimeter(.505,.210,.146)]
    surface("Jue · vessel base",lower,cast)
    belt=[perimeter(z,rx,ry) for z,rx,ry in [(.501,.211,.147),(.513,.214,.148),
          (.522,.205,.146),(.558,.198,.144),(.605,.197,.144),(.643,.200,.145),
          (.666,.207,.149),(.677,.21,.151)]]
    band=surface("Jue · mask frieze",belt,motif,caps=False)
    for poly in band.data.polygons:
        for i in poly.loop_indices:
            uv=band.data.uv_layers.active.data[i].uv.copy()
            band.data.uv_layers.active.data[i].uv=(uv.y,uv.x)
    levels=[(.675,.208,.150,.0),(.686,.210,.151,.02),(.715,.211,.154,.09),
            (.753,.218,.158,.22),(.782,.227,.168,.46),(.797,.239,.172,.74),(.805,.246,.173,1)]
    lip=[perimeter(*row) for row in levels]
    surface("Jue · asymmetric spout and tail",lip,cast,caps=False)
    inner=[perimeter(z-.004,rx,ry,f,.008) for z,rx,ry,f in levels[::-1]]
    inner+= [perimeter(.57,.188,.134,0),perimeter(.463,.157,.108,0),perimeter(.451,.003,.002,0)]
    surface("Jue · open interior",inner,interior,caps=False)
    surface("Jue · lip thickness",[lip[-1],inner[0]],wear,caps=False)
    for h,rx,ry in [(.516,.212,.149),(.675,.21,.151)]:
        rim=perimeter(h,rx,ry)
        ring_path("Jue · cast string band",rim+[rim[0]],.0035,cast)
    # A broad strap handle stands off the near flank; the hole remains open.
    path=curved_path([(-.024,-.141,.774),(-.028,-.216,.745),(-.031,-.248,.663),
                      (-.03,-.254,.605),(-.024,-.224,.54),(-.018,-.145,.49)])
    rings=[]
    for j,p in enumerate(path):
        tangent=(path[min(len(path)-1,j+1)]-path[max(0,j-1)]).normalized()
        cross=tangent.cross(Vector((1,0,0))).normalized()
        rings.append([p+Vector((.028*cos(a),0,0))+cross*(.011*sin(a)) for a in np.linspace(0,2*pi,24,endpoint=False)])
    surface("Jue · curved strap handle",rings,cast)
    # Blade-shaped feet taper below a thicker triangular shoulder.
    for a in [-pi/2,pi/6,5*pi/6]:
        rings=[]
        for z,r,w,t in [(0,.310,.006,.004),(.033,.301,.014,.009),(.17,.259,.028,.015),
                        (.31,.216,.034,.02),(.412,.193,.048,.031),(.46,.183,.045,.028)]:
            row=[]
            for theta in np.linspace(0,2*pi,12,endpoint=False):
                radius=r+t*cos(theta)
                row.append((radius*cos(a)-w*sin(theta)*sin(a),radius*sin(a)+w*sin(theta)*cos(a),z))
            rings.append(row)
        surface("Jue · splayed foot",rings,cast)
    for side in [-1,1]:
        upright("Jue · mushroom pillar",[(z,rx,rx*.95,.095,side*.157)
                for z,rx in [(.786,.019),(.818,.023),(.88,.018),(.902,.022),
                             (.909,.047),(.919,.053),(.928,.047),(.939,.031),(.943,.008)]],cast,48)
    return Matrix.Scale(.29,4) @ Matrix.Rotation(radians(-13),4,"Z")


def chunyu():
    bronze=material("Chunyu · brown-green bronze",(.10,.09,.071),.46,.55,"chunyu-cast.jpg","chunyu-cast-normal.jpg",1.5)
    inner=material("Chunyu · internal bronze",(.048,.042,.031),.39,.74)
    tiger=material("Chunyu · polished tiger",(.082,.065,.045),.57,.47,"tiger-bronze.jpg","chunyu-cast-normal.jpg",3.0)
    lines=material("Chunyu · cast scroll margins",(.069,.055,.042),.58,.47)
    dark=material("Chunyu · eye and mouth recess",(.028,.021,.016),.4,.54)
    levels=[(0,.215,.177),(.011,.221,.181),(.04,.224,.183),(.15,.231,.19),
            (.28,.25,.203),(.42,.276,.226),(.46,.301,.246),(.497,.35,.276),
            (.537,.386,.305),(.582,.404,.319),(.62,.405,.319),(.661,.398,.315),
            (.695,.376,.30),(.722,.344,.268),(.737,.318,.254),(.748,.314,.25),
            (.764,.339,.274),(.779,.353,.286),(.79,.351,.285)]
    def vessel(rows,mat,name,caps):
        return upright(name,[(z,rx,ry,0,0) for z,rx,ry in rows],mat,112,caps)
    zs=np.linspace(0,.79,95)
    vessel([(z,rx,ry) for z,(rx,ry) in zip(zs,profile(levels,zs))],bronze,"Chunyu · shouldered resonance chamber",False)
    vessel([(.697,.31,.233),(.64,.36,.278),(.5,.283,.219),(.08,.203,.164),
            (.006,.202,.164),(0,.215,.177)],inner,"Chunyu · open base and hollow interior",False)
    vessel([(.79,.351,.285),(.794,.345,.280),(.79,.327,.267),(.781,.318,.256),
            (.765,.301,.24),(.757,.273,.219),(.755,.235,.193),(.755,.008,.006)],
            bronze,"Chunyu · shallow concave crown",True)
    # The reference's tiger faces right, with a low concave spine, raised head
    # and pronounced haunches straddling a clear opening over the metal disk.
    xloft("Tiger · arched torso and face",[
        (-.162,.018,.849,.887),(-.144,.043,.824,.918),(-.115,.061,.827,.936),
        (-.073,.055,.824,.925),(-.028,.050,.822,.905),(.03,.050,.82,.897),
        (.08,.055,.827,.910),(.109,.061,.845,.943),(.130,.063,.880,.979),
        (.153,.065,.912,1.009),(.182,.065,.932,1.015),(.205,.059,.947,1.012),
        (.226,.048,.949,1.004),(.237,.034,.952,.983)],tiger,65,40)
    for side in [-1,1]:
        for x,hind in [(-.103,True),(.101,False)]:
            shift=-.012 if hind else .016
            upright("Tiger · squat paw and leg",[(z,rx,ry,x+dx,side*cy)
                for z,rx,ry,dx,cy in [(.756,.039,.020,shift,.041),(.765,.042,.022,shift,.04),
                (.782,.026,.018,0,.038),(.798,.022,.018,.006,.035),(.815,.03,.021,.002,.037),
                (.838,.039,.027,-.009 if hind else 0,.038),(.867,.046,.03,-.009 if hind else .008,.035),
                (.89,.029,.021,0,.029)]],tiger,32)
        y=side*.054
        for x,z,sx,sz in [(-.112,.878,.031,.030),(.112,.892,.026,.034),(.17,.977,.022,.019)]:
            path=[(x+sx*cos(a),y-.002*side*sin(a),z+sz*sin(a)) for a in np.linspace(-.22*pi,1.49*pi,30)]
            ring_path("Tiger · cast scroll",path,.0045,lines)
        upright("Tiger · ear",[(z,r,r*.68,.155,side*.04) for z,r in
                [(.985,.019),(1.003,.018),(1.015,.011),(1.018,.004)]],tiger,24)
        upright("Tiger · eye",[(z,r,r*.63,.203,side*.052) for z,r in
                [(.981,.006),(.985,.008),(.989,.004)]],lines,20)
        ring_path("Tiger · mouth line",curved_path([(.203,side*.041,.957),(.214,side*.041,.966),
            (.229,side*.03,.965),(.236,side*.015,.954)]),.003,dark)
        ring_path("Tiger · lower jaw",curved_path([(.175,side*.042,.947),(.191,side*.044,.93),
            (.209,side*.041,.926),(.224,side*.031,.936)]),.008,tiger)
        ring_path("Tiger · half-round brow",curved_path([(.187,side*.052,.985),(.197,side*.061,.994),
            (.21,side*.053,.988)]),.0045,lines)
    tail=curved_path([(-.142,.004,.906),(-.17,.003,.928),(-.194,0,.93),
        (-.217,0,.915),(-.24,0,.877),(-.262,0,.831),(-.287,0,.812),
        (-.309,0,.821),(-.314,0,.843),(-.30,0,.855),(-.291,0,.847),(-.295,0,.838)],9)
    ring_path("Tiger · upcurled tail",tail,.010,tiger)
    return Matrix.Scale(.49,4) @ Matrix.Rotation(radians(-8),4,"Z")


def ge():
    obverse=material("Ge · photographed obverse",(.112,.101,.065),.34,.59,"ge-face.jpg","ge-face-normal.jpg")
    reverse=material("Ge · neutral reverse",(.125,.117,.089),.32,.65,"bronze.jpg",repeat_scale=7.0)
    # A low-relief exhibition image from IMG_5948, with free edges and an
    # undecorated reverse. The modern perspex arm is cropped out of the colour map.
    rows=[(93,199,201),(110,187,215),(132,174,232),(160,166,246),(191,160,254),
        (231,159,263),(280,162,269),(338,171,278),(386,180,285),(433,190,298),
        (467,198,316),(492,203,335),(514,207,362),(526,210,398),(536,211,449),
        (545,213,513),(553,215,566),(570,217,568),(588,220,566),(611,222,565),
        (624,226,561),(629,239,353),(655,242,351),(720,243,353),(812,242,352),
        (848,240,350),(862,246,345),(870,261,333)]
    for side,mat in [(-1,obverse),(1,reverse)]:
        verts=[];faces=[];uvs=[]
        fractions=[0,.09,.35,.48,.61,.91,1]
        for x,top,bottom in rows:
            for f in fractions:
                py=top+(bottom-top)*f
                y=.003+.006*(1-abs(f-.47)*1.85)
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
    return Matrix.Rotation(radians(-7),4,"Y")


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
    build("jue",jue)
    build("chunyu",chunyu)
    build("ge",ge)

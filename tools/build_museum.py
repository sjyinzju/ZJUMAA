"""Rebuild the museum in Blender via run_blender_mcp.py after museum_surfaces.py.

Model coordinates below are metres in the web viewer (east, height, south).
Dimensions follow the GTA L1 graphical scale and the south entrance photographs.
"""
from collections import defaultdict
from math import cos, sin, pi, sqrt
from pathlib import Path
import random

import bpy
from mathutils import Vector
from mathutils.geometry import tessellate_polygon

ROOT = Path(__file__).resolve().parents[1]
SURFACES = ROOT / ".cache/architecture"
RAND = random.Random(2109)


def linear(c):
    s = c / 255
    return ((s + .055)/1.055)**2.4 if s > .04045 else s/12.92


class Museum:
    def __init__(self, scene):
        self.scene = scene
        self.materials = {}
        self.faces = defaultdict(list)
        self.section = "South entrance"
        self.pivots = {}

    def mat(self, key, rgb, rough=.72, metal=0, alpha=1, tex=None, cut=False, normal=None):
        m=bpy.data.materials.new("Museum | "+key)
        m.use_nodes=True
        bs=next(n for n in m.node_tree.nodes if n.type=="BSDF_PRINCIPLED")
        rgba=(*map(linear,rgb),1)
        bs.inputs["Base Color"].default_value=rgba
        bs.inputs["Metallic"].default_value=metal
        bs.inputs["Roughness"].default_value=rough
        bs.inputs["Alpha"].default_value=alpha
        m.diffuse_color=(*rgba[:3],alpha)
        if tex:
            node=m.node_tree.nodes.new("ShaderNodeTexImage")
            node.image=bpy.data.images.load(str(SURFACES/tex))
            node.image.pack()
            m.node_tree.links.new(node.outputs["Color"],bs.inputs["Base Color"])
            if cut:
                m.node_tree.links.new(node.outputs["Alpha"],bs.inputs["Alpha"])
                m.surface_render_method='DITHERED'
                m.alpha_threshold=.52
        if normal:
            node=m.node_tree.nodes.new("ShaderNodeTexImage")
            node.image=bpy.data.images.load(str(SURFACES/normal),check_existing=True)
            node.image.colorspace_settings.name='Non-Color'
            if not node.image.packed_file:
                node.image.pack()
            bump=m.node_tree.nodes.new("ShaderNodeNormalMap")
            bump.inputs["Strength"].default_value=.72
            m.node_tree.links.new(node.outputs["Color"],bump.inputs["Color"])
            m.node_tree.links.new(bump.outputs["Normal"],bs.inputs["Normal"])
        m.use_backface_culling=not (cut or alpha<1)
        if alpha<1 or key=="Reflected courtyard":
            m.surface_render_method='BLENDED'
        self.materials[key]=m

    def face(self, mat, pts, uv=None):
        if uv is None:
            a,b,c=map(Vector,pts[:3])
            n=(b-a).cross(c-a)
            if abs(n.y)>max(abs(n.x),abs(n.z)):
                uv=[(x/4,z/4) for x,y,z in pts]
                if mat=="Gallery parquet":
                    uv=[(z/3.84,x/5.12) for x,y,z in pts]
                if mat=="Interior stone":
                    uv=[((x+16)/64,(z+62)/64) for x,y,z in pts]
                if mat=="Portico stone":
                    uv=[((x+7)/24,(14-z)/16) for x,y,z in pts]
            else:
                width,height=(12,8) if mat in {"Warm gallery stone","Hall masonry"} else (9,4)
                if mat=="Oiled oak": width,height=1.65,3.6
                uv=[((z if abs(n.x)>abs(n.z) else x)/width,y/height) for x,y,z in pts]
        self.faces[self.section,mat].append((pts,uv))

    def box(self,mat,x0,x1,y0,y1,z0,z1):
        p=[(x0,y0,z0),(x1,y0,z0),(x1,y1,z0),(x0,y1,z0),
           (x0,y0,z1),(x1,y0,z1),(x1,y1,z1),(x0,y1,z1)]
        for inds in [(3,2,1,0),(4,5,6,7),(0,1,5,4),(7,6,2,3),
                     (4,7,3,0),(1,2,6,5)]:
            self.face(mat,[p[i] for i in inds])

    def rod(self,mat,start,end,r,tr=None,sides=7):
        a=Vector(start)
        b=Vector(end)
        axis=(b-a).normalized()
        u=axis.cross(Vector((1,0,0)) if abs(axis.x)<.9 else Vector((0,0,1))).normalized()
        v=axis.cross(u)
        circles=[]
        for center,rad in [(a,r),(b,r if tr is None else tr)]:
            circles.append([center+rad*(u*cos(i*2*pi/sides)+v*sin(i*2*pi/sides)) for i in range(sides)])
        for i in range(sides):
            j=(i+1)%sides
            self.face(mat,[circles[0][i],circles[0][j],circles[1][j],circles[1][i]])

    def finalize(self):
        # The two door assemblies export with real hinge axes in metres.
        for name,x in self.pivots.items():
            pivot=bpy.data.objects.new(name,None)
            pivot.location.x=x
            self.scene.collection.objects.link(pivot)
        for (section,mat),items in self.faces.items():
            verts=[]
            polys=[]
            coords=[]
            for points,uv in items:
                polys.append(tuple(range(len(verts),len(verts)+len(points))))
                verts.extend((x,-z,y) for x,y,z in points)
                coords.extend(uv)
            mesh=bpy.data.meshes.new(section+" · "+mat)
            mesh.from_pydata(verts,[],polys)
            mesh.update()
            channel=mesh.uv_layers.new()
            channel.data.foreach_set("uv",[v for pair in coords for v in pair])
            mesh.materials.append(self.materials[mat])
            obj=bpy.data.objects.new(mesh.name,mesh)
            self.scene.collection.objects.link(obj)
            if section in self.pivots:
                obj.parent=self.scene.objects[section]
                obj.location.x=-self.pivots[section]


def pool_sculpture(m):
    # Silhouettes traced in the front view of 63fddc7f…png, including the two
    # open A's. Coordinates share the same baseline, cap height and spacing.
    def bend(start,control1,control2,end):
        points=[]
        for i in range(1,13):
            t=i/12
            s=1-t
            points.append(tuple(s**3*a+3*s*s*t*b+3*s*t*t*c+t**3*d
                                for a,b,c,d in zip(start,control1,control2,end)))
        return points
    contours=[
        [(30,32),(129,32),(130,45),(51,354),(132,354),(132,370),(29,370),
         (29,352),(110,47),(30,47)],
        [(194,32),(217,32),(217,316)]
        +bend((217,316),(217,357),(191,371),(145,371))
        +[(145,351)]
        +bend((145,351),(179,351),(194,342),(194,317)),
        [(262,32),(288,32),(288,316)]
        +bend((288,316),(288,336),(295,345),(315,345))
        +bend((315,345),(331,345),(339,335),(339,316))
        +[(339,32),(367,32),(367,316)]
        +bend((367,316),(367,352),(346,371),(315,371))
        +bend((315,371),(283,371),(262,352),(262,316)),
        [(425,370),(425,32),(456,32),(488,175),(518,32),(551,32),
         (551,370),(522,370),(522,151),(503,230),(474,230),(455,147),(455,370)],
        [(580,370),(619,32),(671,32),(714,370),(672,370),(647,166),(623,370)],
        [(733,370),(775,32),(832,32),(877,370),(831,370),(804,176),(779,370)],
    ]
    m.section="ZJUMAA sculpture"
    for outline,depth in zip(contours,[.09,.115,.135,.18,.24,.28]):
        xy=[(-13.24+(px-453)*.00785,.05+(371-py)*.00785) for px,py in outline]
        area=sum(a[0]*b[1]-b[0]*a[1] for a,b in zip(xy,xy[1:]+xy[:1]))
        if area<0: xy.reverse()
        front=[(x,y,-.58) for x,y in xy]
        back=[(x,y,-.58-depth) for x,y in xy]
        for tri in tessellate_polygon([[Vector((x,y,0)) for x,y in xy]]):
            m.face("Sculpture enamel",[front[i] for i in tri])
            m.face("Sculpture edges",[back[i] for i in reversed(tri)])
        for i in range(len(xy)):
            j=(i+1)%len(xy)
            m.face("Sculpture edges",[front[j],front[i],back[i],back[j]])
    m.section="South entrance"


def palette(m):
    for args in [
        ("Precast masonry",(190,184,169),.86,0,1,"masonry.jpg",False,"masonry-normal.jpg"),
        ("Warm gallery stone",(170,165,158),.82,0,1,"inner-wall.jpg",False,"hall-normal.jpg"),
        ("Hall masonry",(154,150,143),.82,0,1,"inner-wall.jpg",False,"hall-normal.jpg"),
        ("Interior stone",(130,127,119),.46,.06,1,"floor.jpg"),
        ("Granite paving",(180,181,174),.79,0,1,"paving.jpg"),
        ("Portico stone",(180,181,174),.79,0,1,"portico.jpg"),
        ("Maple leaves",(94,106,63),.92,0,1,"foliage.png",True),
        ("Garden planting",(72,88,52),.94,0,1,"garden.png",True),
        ("Pine needles",(82,99,53),.91,0,1,"needles.png",True),
        ("Portal lettering",(64,68,65),.8,0,1,"portal.png",True),
        ("Frit glass",(137,184,184),.21,.16,.12),
        ("Door glass",(121,158,164),.16,.08,.22),
        ("Etched glass",(208,218,209),.46,0,.48),
        ("Reflected courtyard",(135,153,160),.22,.08,1,"glazing.png",True),
        ("Glazing edge",(76,98,94),.34,.38),
        ("Bronze aluminium",(66,68,62),.37,.47),
        ("Shadow metal",(44,48,46),.53,.28),
        ("Brushed alloy",(145,150,146),.32,.52),
        ("Canopy",(160,164,160),.56,.30),
        ("Soffit",(112,114,110),.56,.16),
        ("Pale ceiling",(95,93,88),.84),
        ("Oiled oak",(103,80,52),.51,0,1,"oak.jpg"),
        ("Limestone trim",(211,205,190),.74),
        ("Oxide red",(137,61,46),.73),
        ("Silver tile",(211,211,202),.61,.17),
        ("Sculpture enamel",(223,226,221),.34,.28),
        ("Sculpture edges",(119,131,132),.39,.46),
        ("Pool granite",(84,87,79),.43,.14),
        ("Pool glaze",(49,65,62),.23,.10,.89),
        ("Garden soil",(71,74,51),.94),
        ("Bark",(98,87,68),.9),
        ("Branches",(84,76,57),.9),
        ("Ink plaster",(64,63,59),.93),
        ("Patina silk",(46,77,70),.87),
        ("Indigo silk",(53,68,86),.87),
        ("Cinnabar silk",(103,41,37),.87),
        ("Brass edge",(205,162,99),.38,.47),
        ("Gallery parquet",(140,102,73),.48,0,1,"parquet.jpg"),
        ("Gallery lettering",(231,211,143),.6,.07,1,"inscriptions.png",True),
        ("Lamp",(249,235,197),.45),
    ]:
        m.mat(*args)
    bs=next(n for n in m.materials["Lamp"].node_tree.nodes if n.type=="BSDF_PRINCIPLED")
    bs.inputs["Emission Color"].default_value=(1,.83,.54,1)
    bs.inputs["Emission Strength"].default_value=2.3


def pull(m,x,z):
    # Stainless rails stand proud of the glazing on a pair of short bosses.
    for y in (.79,1.33):
        m.rod("Brushed alloy",(x,y,z),(x,y,z+.088),.018,sides=12)
    m.rod("Brushed alloy",(x,.72,z+.088),(x,1.40,z+.088),.019,sides=12)


def washer(m,x,y,z):
    # Compact track-mounted luminaires with a lip around the lens.
    m.box("Shadow metal",x-.078,x+.078,y-.042,y,z-.063,z+.063)
    m.rod("Shadow metal",(x,y-.04,z),(x,y-.18,z),.078,.088,12)
    m.box("Lamp",x-.054,x+.054,y-.181,y-.17,z-.054,z+.054)


def entrance_leaf(m, x, name):
    # Authored open; rotating the whole assembly preserves the clear passage.
    m.section=name
    m.pivots[name]=x
    b=m.box
    for z in [-1.565,-.08]:
        b("Brushed alloy",x-.034,x+.034,.03,2.642,z-.038,z+.038)
        b("Glazing edge",x-.036,x+.036,.15,2.557,z-.006,z+.006)
    for y,h in [(.03,.122),(2.557,.085)]:
        b("Brushed alloy",x-.034,x+.034,y,y+h,-1.60,-.042)
        b("Shadow metal",x-.035,x+.035,y+.012,y+.019,-1.60,-.042)
    for y in [.16,1.29,2.36]:
        b("Brushed alloy",x-.036,x+.036,y,y+.146,-.095,.01)
        m.rod("Shadow metal",(x,y,0),(x,y+.146,0),.024,sides=12)
        for s in (-1,1):
            for r in [.036,.11]:
                m.rod("Shadow metal",(x,y+r,-.071),(x+.038*s,y+r,-.071),.006,sides=8)
    b("Door glass",x-.006,x+.006,.152,2.557,-1.53,-.113)
    for y,h in [(1.087,.009),(1.108,.032)]:
        b("Etched glass",x-.007,x+.007,y,y+h,-1.53,-.113)
    for y in [.81,1.40]:
        m.rod("Brushed alloy",(x-.087,y,-1.402),(x+.087,y,-1.402),.014,sides=12)
        m.rod("Glazing edge",(x-.016,y,-1.402),(x+.016,y,-1.402),.031,sides=16)
    for side in [-.087,.087]:
        m.rod("Brushed alloy",(x+side,.72,-1.402),(x+side,1.49,-1.402),.019,sides=16)
        for y in [.712,1.488]:
            b("Shadow metal",x+side-.014,x+side+.014,y,y+.01,-1.416,-1.388)
    m.section="South entrance"


def louvers(m):
    # Section of the folded blades visible in IMG_5114. The sun-facing
    # arris, return and underside catch different bands of the sky.
    profile=[(-1.87,.043),(-1.787,.058),(-1.571,.019),(-1.564,.009),
             (-1.615,-.002),(-1.81,.005),(-1.87,.022)]
    for i in range(14):
        y=4.1+i*.191
        for j,((z1,h1),(z2,h2)) in enumerate(zip(profile,profile[1:]+profile[:1])):
            metal="Brushed alloy" if j==2 else "Bronze aluminium"
            m.face(metal,[(-7.2,y+h1,z1),(-7.2,y+h2,z2),(47.8,y+h2,z2),(47.8,y+h1,z1)])
    for x in range(-7,49):
        m.box("Bronze aluminium",x,x+.038,3.93,6.95,-1.66,-1.49)
        m.box("Brushed alloy",x,x+.038,3.93,6.95,-1.49,-1.47)
        for y in [4.04,5.53,6.82]:
            m.box("Shadow metal",x-.035,x+.073,y,y+.085,-1.9,-1.52)


def exterior(m):
    b=m.box
    # South-west reflecting basin is separated from the walk by a granite lip.
    b("Granite paving",-72,85,-.39,-.025,14,64)
    b("Portico stone",-7,17,-.39,-.025,-2,14)
    b("Granite paving",17,85,-.39,-.025,-2,14)
    b("Granite paving",-72,-30,-.39,-.025,-2,14)
    b("Pool granite",-30,-7,-10.04,-10.0,-2,14)
    b("Pool granite",-30,-29.82,-.39,.015,-2,14)
    b("Pool granite",-7.18,-7,-.39,.015,-2,14)
    b("Pool granite",-30,-7,-.39,.015,13.83,14)
    # The viewer applies the cached opening view reflection to this surface.
    m.face("Pool glaze",[(-30,-.075,14),(-7,-.075,14),(-7,-.075,-2),(-30,-.075,-2)])
    # Basin floor permits the reflection chamber to extend beneath the plaza.
    # The contact between the main pier and pool is deliberately recessed.
    b("Granite paving",-31,47,-.3,-.025,-8,-2)
    b("Precast masonry",-34,-12.7,0,7.85,-8.04,-2.4)
    b("Limestone trim",-34.05,-12.65,7.78,7.92,-26.05,-2.32)
    b("Precast masonry",-12.7,-7.5,0,7.70,-19.84,-7.1)
    b("Limestone trim",-12.7,-7.47,7.66,7.78,-26.02,-7.04)
    for x in [-12.3,-11.1,-9.9]:
        b("Bronze aluminium",x,x+1.16,0,3.60,-7.09,-7.065)
        m.face("Reflected courtyard",[(x+.05,.10,-7.045),(x+1.1,.10,-7.045),
                                    (x+1.1,3.53,-7.045),(x+.05,3.53,-7.045)],
               [(x/12,0),((x+1.1)/12,0),((x+1.1)/12,.8),(x/12,.8)])
    for row in range(2,30):
        if row%3: continue
        mat="Oxide red" if row>14 else "Silver tile"
        for col in range(8):
            x=-34+(col*3.93+(row%4)*1.18)%27
            if x+2.7>-12.82: continue
            b(mat,x,x+2.67,row*.25,row*.25+.17,-2.4,-2.34)
    # Gallery and academic bars rise away from the canal.
    for x0,x1,y1,z0,z1 in [(-35,-12.0,10.6,-46,-35.4),(5,47,11,-56,-35.4),
                            (-38,47,16.3,-69,-61)]:
        b("Precast masonry",x0,x1,6.38 if x0==5 else 0,y1,z0,z1)
        b("Limestone trim",x0,x1,y1,y1+.14,z0,z1)
        for j in range(int((x1-x0)/3.5)):
            x=x0+1+j*3.5
            b("Bronze aluminium",x,x+2.4,y1-3.1,y1-.8,z1,z1+.025)
            b("Frit glass",x+.09,x+2.31,y1-3.0,y1-.88,z1+.028,z1+.031)
    # Door portal and folded silver canopy.
    b("Canopy",-5.65,12.4,3.91,4.18,-1.8,4.85)
    b("Soffit",-5.61,12.36,3.84,3.91,-1.76,4.82)
    b("Brushed alloy",-5.65,12.4,4.09,4.14,4.85,4.90)
    b("Shadow metal",-5.62,12.38,3.86,3.92,4.82,4.865)
    for i in range(42):
        z=-1.73+.156*i
        b("Brushed alloy",-5.60,12.35,3.826,3.84,z,z+.024)
    for i in range(10):
        x=-5.5+1.95*i
        b("Shadow metal",x,x+.018,3.81,3.84,-1.7,4.8)
        b("Bronze aluminium",x,x+.014,3.92,4.18,4.85,4.855)
    for x in [-3.9,-1.45,1.0,3.45,5.9,8.35,10.8]:
        for z in [.78,3.15]:
            b("Shadow metal",x-.03,x+.56,3.798,3.841,z-.032,z+.17)
            b("Lamp",x,x+.53,3.79,3.80,z,z+.14)
    for x in [-4.72,4.43]:
        b("Canopy",x,x+.31,0,3.84,-1,.34)
        b("Glazing edge",x+.29,x+.31,.04,2.73,.341,.356)
    b("Canopy",-4.73,4.76,2.75,3.84,-.35,.29)
    for x in [-4.52,-3.04,-1.52,0,1.52,3.04,4.52]:
        b("Soffit",x-.005,x+.005,2.78,3.84,.289,.292)
    # Linear recess and shielded downlight over the entry lettering.
    b("Shadow metal",-4.39,4.39,3.674,3.704,.29,.385)
    b("Lamp",-4.37,4.37,3.668,3.676,.342,.37)
    b("Shadow metal",-4.38,4.38,2.704,2.75,.02,.25)
    b("Brushed alloy",-4.40,4.40,2.74,2.775,.26,.314)
    for x in [-4.41,4.27]:
        b("Brushed alloy",x,x+.14,0,2.75,-.07,.292)
    # Flush entrance mat, threshold and the recessed guide tracks.
    b("Shadow metal",-4.25,4.25,.001,.01,-.19,.165)
    b("Soffit",-2.19,2.19,.001,.012,-1.95,-.20)
    for k in range(24):
        z=-1.93+k*.071
        b("Brushed alloy",-2.19,2.19,.012,.016,z,z+.016)
    for z in [-.12,-.04,.04,.12]:
        b("Brushed alloy",-4.25,4.25,.01,.018,z,z+.024)
    m.face("Portal lettering",[(-3.8,2.86,.296),(3.8,2.86,.296),(3.8,3.56,.296),(-3.8,3.56,.296)],
           [(0,0),(1,0),(1,1),(0,1)])
    # Fixed sidelight and open-leaf glazed door frames.
    for x in [-4.22,-2.94,-1.66,1.66,2.94,4.22]:
        b("Brushed alloy",x-.035,x+.035,.015,2.77,-.07,.056)
    b("Brushed alloy",-4.25,4.25,2.65,2.76,-.07,.056)
    for a,c in [(-4.17,-3),(-2.9,-1.71),(1.71,2.9),(3.0,4.17)]:
        m.face("Reflected courtyard",[(a,.09,0),(c,.09,0),(c,2.63,0),(a,2.63,0)],
               [(a/12,0),(c/12,0),(c/12,.8),(a/12,.8)])
        b("Brushed alloy",a,c,.02,.09,-.045,.04)
        b("Glazing edge",a,c,2.59,2.63,-.04,.033)
        for y,h in [(1.087,.009),(1.108,.032)]:
            b("Etched glass",a,c,y,y+h,.004,.008)
        for x in [a,c]:
            b("Shadow metal",x-.01,x+.01,.09,2.62,-.028,.033)
        pull(m,a+.105 if a>0 else c-.105,.011)
    entrance_leaf(m,-1.606,"WestLeaf")
    entrance_leaf(m,1.606,"EastLeaf")
    # Long glazed south elevation rises behind the low portal. No pane in route.
    for x in range(-7,49,3):
        b("Bronze aluminium",x-.052,x+.052,3.85 if -3<x<4 else .015,6.95,-2.01,-1.83)
        if x<-4 or x>=5:
            b("Glazing edge",x,x+3,.01,.13,-2.04,-1.84)
            b("Brushed alloy",x-.026,x+.026,.025,6.88,-2.055,-2.01)
            for y in [.22,3.65,5.12]:
                b("Shadow metal",x-.079,x+.079,y,y+.115,-2.09,-1.95)
            m.face("Reflected courtyard",[(x+.055,.12,-1.91),(x+2.94,.12,-1.91),
                                (x+2.94,6.86,-1.91),(x+.055,6.86,-1.91)],
                   [(x/24,0),((x+3)/24,0),((x+3)/24,1),(x/24,1)])
        for y in [3.69,5.16]:
            b("Glazing edge",x,x+3,y,y+.048,-1.98,-1.88)
    louvers(m)
    # Exterior canopy end has a folded return fascia; vertical fins protect the
    # westmost glass bay and leave the sign legible from the public approach.
    for k in range(12):
        x=-7.43+k*.20
        b("Bronze aluminium",x,x+.048,.1,6.9,-1.88,-1.38)
    b("Canopy",-7.25,47.85,6.94,7.11,-11.45,-1.53)
    # Environmental marker along the pool, just beyond the left edge of the entry.
    b("Pool granite",-17.4,-9.2,-.14,.02,-1.44,-.56)
    pool_sculpture(m)
    b("Garden soil",-34,-15,-.035,.035,-2.34,-.89)
    b("Garden soil",-12.7,-7.6,-.035,.035,-7.05,-2.02)
    for z,xmin,xmax,maxh in [(-1.85,-34,-15,.35),(-4.15,-12.6,-7.7,1.12),
                              (-5.56,-12.6,-7.7,1.64)]:
        offset=xmin
        while offset<xmax:
            height=maxh*RAND.uniform(.71,1.12)
            reach=height*RAND.uniform(.83,1.13)
            for angle in [-.58,.25,.88]:
                dx,dz=reach*cos(angle),reach*sin(angle)
                m.face("Garden planting",[(offset-dx,0,z-dz),(offset+dx,0,z+dz),
                       (offset+dx,height,z+dz),(offset-dx,height,z-dz)],
                       [(0,0),(1,0),(1,1),(0,1)])
            offset+=reach*.92
    pine(m,-18.8,-1.6,8.2)
    for x,z,h in [(-10.5,-5.35,6.7),(-29,-1.5,5.9),(38,2,6.6),(50,5,7.2),
                  (-34.6,4.2,5.8),(-39,8,8.2),(52,13,9.3)]:
        tree(m,x,z,h)
    # The east garden is seen through several bays at once from the first stop.
    b("Garden soil",9,62,-.08,.03,11.6,18.5)
    b("Pool granite",9,62,.0,.20,11.47,11.63)
    for i in range(9):
        x=10+i*5.9
        tree(m,x,13.4+2.3*(i%2),5.1+(i%3)*1.1)
        for j in range(5):
            a=x+j*1.18
            h=RAND.uniform(.56,1.19)
            m.face("Garden planting",[(a,0,12),(a+1.7,0,12),(a+1.7,h,12),(a,h,12)],
                   [(0,0),(1,0),(1,1),(0,1)])


def tree(m,x,z,h):
    """Open branch structure and irregular overlapping sprays from the actual foliage."""
    r=RAND
    lean=r.uniform(-.32,.32)
    stem=(x+lean, h*.61,z+.1)
    m.rod("Bark",(x,.01,z),stem,h*.021,h*.011,8)
    for k in range(16):
        theta=k*2.399+r.uniform(-.5,.5)
        height=h*(.31+k*.027)
        width=h*(.28+.09*sin(k*.25))
        start=(x+lean*height/(h*.61),height,z+.08)
        mid=(x+width*cos(theta)*.57,height+h*.08,z+width*sin(theta)*.57)
        end=(x+width*cos(theta),height+h*.12,z+width*sin(theta))
        m.rod("Bark",start,mid,h*.009,h*.005,6)
        m.rod("Branches",mid,end,h*.005,h*.002,5)
        for j in range(5):
            phi=theta+r.uniform(-1.6,1.6)
            px=end[0]+r.uniform(-.10,.10)*h
            py=end[1]+r.uniform(-.04,.055)*h
            pz=end[2]+r.uniform(-.10,.10)*h
            size=r.uniform(.115,.185)*h
            dx=cos(phi)*size
            dz=sin(phi)*size
            up=size*(.42+r.random()*.40)
            tilt=r.uniform(-.33,.33)*size
            m.face("Maple leaves",[(px-dx,py-up,pz-dz),(px+dx,py-up,pz+dz),
                                  (px+dx+tilt,py+up,pz+dz),(px-dx+tilt,py+up,pz-dz)],
                   [(0,0),(1,0),(1,1),(0,1)])


def pine(m,x,z,h):
    """Sparse tiered pine beside the basin, including its three timber stakes."""
    def trunk(t):
        return Vector((x+.19*sin(t*2.6),t*h,z+.13*sin(t*3.3)))
    for k in range(8):
        t=k/8
        m.rod("Bark",trunk(t),trunk(t+.125),.135*(1-t)+.012,.135*(.875-t)+.012,9)
    for a in [0,2.1,4.2]:
        m.rod("Oiled oak",(x+cos(a)*.8,0,z+sin(a)*.8),trunk(.28),.033,sides=6)
    for i in range(41):
        t=.29+.70*i/41
        phi=i*2.399+RAND.uniform(-.22,.22)
        radial=Vector((cos(phi),0,sin(phi)))
        length=h*(.10+.34*(1-t))*RAND.uniform(.67,1.18)
        mid=trunk(t)+radial*(length*.50)+Vector((0,-length*.06,0))
        tip=trunk(t)+radial*length+Vector((0,length*.12,0))
        m.rod("Branches",trunk(t),mid,.047*(1-t)+.009,.019,6)
        m.rod("Branches",mid,tip,.019,.006,5)
        for k in range(10):
            offset=Vector((RAND.uniform(-.36,.36),RAND.uniform(-.18,.33),RAND.uniform(-.36,.36)))
            p=mid.lerp(tip,RAND.uniform(.35,1.12))+offset
            a=phi+RAND.uniform(-1.7,1.7)
            radius=RAND.uniform(.41,.70)
            side=Vector((cos(a),0,sin(a)))*radius
            up=Vector((-.2*cos(phi),RAND.uniform(.4,.71),-.2*sin(phi)))*radius
            m.face("Pine needles",[p-side-up,p+side-up,p+side+up,p-side+up],
                   [(0,0),(1,0),(1,1),(0,1)])


def gallery_door(m,x,z,width,height,side=0):
    """Local +Z faces the visitor. The promenade doors face east and west."""
    def panel(mat,a,b,y0,y1,d0,d1):
        if not side:
            m.box(mat,x+a,x+b,y0,y1,z+d0,z+d1)
        else:
            ends=sorted((x+side*d0,x+side*d1))
            m.box(mat,*ends,y0,y1,z+a,z+b)
    w=width*.5
    panel("Bronze aluminium",-w,w,0,height,-.16,0)
    panel("Brushed alloy",-w,w,.004,.02,0,.112)
    for a,b in [(-w+.068,-.012),(.012,w-.068)]:
        panel("Oiled oak",a,b,.036,height-.09,0,.026)
        panel("Shadow metal",a,b,.036,.132,.026,.034)
        panel("Brushed alloy",a,b,.12,.132,.034,.04)
    for s in (-1,1):
        center=s*(w-.029)
        panel("Brushed alloy",center-.012,center+.012,0,height,.002,.018)
        c=s*.144
        panel("Bronze aluminium",c-.046,c+.046,.68,1.58,.026,.034)
        for y in (.75,1.49):
            panel("Brushed alloy",c-.013,c+.013,y,y+.026,.034,.116)
        panel("Brushed alloy",c-.016,c+.016,.707,1.56,.105,.138)
    panel("Shadow metal",-w,w,height-.074,height,.01,.17)
    panel("Lamp",-w+.1,w-.1,height-.082,height-.072,.086,.115)


def walls(m):
    b=m.box
    m.section="Lobby and garden crosswalk"
    # East-west, low glass lobby. South windows on the right when looking east.
    b("Interior stone",-7.4,47.8,-.12,.0,-11.7,-1.7)
    b("Interior stone",-4.65,4.65,-.12,.0,-2.0,.4)
    b("Hall masonry",-7.7,-7.4,-.02,6.96,-11.8,-1.98)
    b("Hall masonry",47.6,47.9,-.02,6.96,-11.8,-1.98)
    for a,c in [(-7.55,-4.05),(4.15,7.0),(10.1,24.5),(27.5,47.8)]:
        b("Warm gallery stone",a,c,0,6.95,-11.78,-11.45)
        b("Shadow metal",a,c,.0,.064,-11.42,-11.39)
    # Recessed exhibition door on the solid side of the lobby; glass gardens are
    # opposite. Its jambs read as depth in the approach to the first plinth.
    b("Warm gallery stone",6.99,10.11,3.6,6.95,-12.36,-11.45)
    for x in [6.99,9.99]:
        b("Soffit",x,x+.12,0,3.62,-12.13,-11.45)
        b("Brushed alloy",x-.003,x+.123,0,3.62,-11.51,-11.44)
    b("Interior stone",7.08,10.02,-.12,0,-12.18,-11.7)
    gallery_door(m,8.55,-12.11,2.9,3.59)
    # Slatted seating with two stone feet repeats the rhythm of the window bays.
    for x in [14.3,31.1]:
        for k in range(6):
            b("Oiled oak",x,x+3.6,.42,.49,-10.69+k*.076,-10.63+k*.076)
        for i in [.36,3.0]:
            b("Soffit",x+i,x+i+.17,.0,.42,-10.71,-10.23)
    b("Warm gallery stone",24.49,27.51,3.17,6.95,-11.78,-11.45)
    gallery_door(m,26,-11.53,3,3.17)
    b("Pale ceiling",-7.47,47.72,6.79,7.01,-11.61,-1.82)
    for z in [-10.66,-7.12,-3.52]:
        b("Bronze aluminium",-7.4,47.62,6.19,6.27,z-.035,z+.035)
    for x in range(-7,48,3):
        b("Soffit",x-.11,x+.11,6.26,6.82,-11.53,-1.93)
        b("Brushed alloy",x-.13,x+.13,6.245,6.28,-11.53,-1.93)
        washer(m,x,6.19,-10.66)
        washer(m,x,6.19,-7.12)
        if x>=5:
            b("Soffit",x-.105,x+.105,.0,6.3,-2.39,-2.13)
            b("Brushed alloy",x-.115,x+.115,.0,.135,-2.41,-2.11)
            b("Bronze aluminium",x-.058,x+.058,.15,6.3,-2.15,-2.01)
            # Inset glazing bead, lower stone sill and slim ventilation grille.
            for y in [.25,3.65,5.12]:
                b("Brushed alloy",x+.118,x+2.88,y,y+.023,-2.16,-2.088)
            b("Limestone trim",x+.11,x+2.89,.01,.093,-2.33,-2.06)
            for k in range(4):
                b("Shadow metal",x+.18,x+2.82,.093,.097,-2.26+k*.041,-2.241+k*.041)
            washer(m,x,6.19,-3.52)
    # Northbound passage between the southwest gallery and service core.
    b("Interior stone",-4.35,4.35,-.12,0,-29.0,-11.44)
    for x in [-4.34,4.15]:
        for a,c in ([(-28.45,-25.56),(-22.54,-11.5)] if x<0 else [(-28.45,-11.5)]):
            b("Hall masonry",x,x+.2,0,5.65,a,c)
            b("Shadow metal",x,x+.25,.0,.064,a,c)
            edge=x+.2 if x<0 else x-.07
            b("Brushed alloy",edge,edge+.07,.064,.084,a,c)
    b("Hall masonry",-4.34,-4.14,3.6,5.65,-25.56,-22.54)
    gallery_threshold(m,-4.14,-24.05,3.02,True,0)
    b("Pale ceiling",-4.35,4.38,5.62,5.91,-28.45,-11.44)
    for x in [-3.12,3.12]:
        b("Shadow metal",x-.04,x+.04,5.19,5.25,-28.44,-11.46)
    for x in [-4.14,4.08]:
        b("Shadow metal",x,x+.07,4.98,5.24,-28.45,-11.5)
        b("Lamp",x-.006,x+.076,4.988,5.018,-28.45,-11.5)
    for z in [-12.0,-15.1,-18.2,-21.3,-24.4,-27.5]:
        b("Soffit",-4.35,4.35,5.24,5.63,z-.095,z+.095)
        for x in [-3.12,3.12]:
            washer(m,x,5.19,z)
        for x in [-4.14,4.10]:
            if x<0 and z==-24.4: continue
            b("Glazing edge",x,x+.045,.08,4.98,z-.024,z+.024)
    # Garden slot and transverse public landing; open planting is visible west.
    b("Interior stone",-14.1,15.6,-.12,0,-35.3,-28.4)
    b("Pale ceiling",-14.1,15.6,5.65,5.95,-35.26,-28.41)
    b("Hall masonry",-14.12,-4.33,0,5.66,-28.62,-28.41)
    b("Hall masonry",4.27,15.64,0,5.66,-28.62,-28.41)
    for a,c,h in [(2.31,3.2,0),(3.2,6.6,3.6),(6.6,15.64,0)]:
        b("Warm gallery stone",a,c,h,6.15,-35.25,-35.03)
    gallery_threshold(m,4.9,-35.03,3.4,False,1)
    b("Warm gallery stone",15.47,15.73,0,5.66,-35.22,-28.44)
    for z in [-35.1,-31.9,-28.5]:
        b("Bronze aluminium",-14.1,-13.94,0,5.68,z-.04,z+.04)
        b("Soffit",-14.1,15.61,5.27,5.68,z-.095,z+.095)
    m.face("Frit glass",[(-14.05,0,-35.1),(-14.05,0,-28.5),
                        (-14.05,5.60,-28.5),(-14.05,5.60,-35.1)])
    b("Garden soil",-32,-14.1,-.2,-.07,-35.45,-25.4)
    for x,z,h in [(-18.2,-32.4,4.8),(-24.3,-30.7,5.3)]:
        tree(m,x,z,h)
    # Deep landing flanked by two gallery bars, shut gallery doors to either side.
    m.section="North gallery promenade"
    b("Interior stone",-11.8,2.46,-.12,0,-57.8,-35.13)
    b("Warm gallery stone",-14.12,-11.73,0,6.56,-35.38,-35.07)
    for x in [-11.96,2.28]:
        for a,c in [(-57.7,-49.4),(-46.9,-35.15)]:
            b("Warm gallery stone" if x>0 else "Hall masonry",x,x+.22,0,6.6,a,c)
        b("Hall masonry",x,x+.22,3.17,6.6,-49.41,-46.88)
        gallery_door(m,x+.11,-48.15,2.5,3.17,-1 if x>0 else 1)
    b("Warm gallery stone",-11.98,2.52,0,6.62,-57.9,-57.64)
    b("Pale ceiling",-11.96,2.5,6.47,6.7,-57.86,-35.04)
    for x in [-10.9,1.38]:
        b("Shadow metal",x-.036,x+.036,6.016,6.09,-57.7,-35.12)
    for x in [-11.74,2.2]:
        b("Shadow metal",x,x+.081,0,.095,-57.7,-35.15)
        b("Brushed alloy",x,x+.081,.095,.11,-57.7,-35.15)
    for z in range(-56,-34,3):
        b("Soffit",-11.91,2.47,6.08,6.49,z-.09,z+.09)
        for x in [-10.9,1.38]:
            washer(m,x,6.016,z)
    # The near gallery door reveal and wood doors sit off the circulation axis.
    gallery_door(m,-7.91,-57.58,3.78,3.12)


def inscription(m,row,x,y,z,width,side=False):
    half=width*.5
    h=half*216/1024
    pts=[(x,y-h,z+half),(x,y-h,z-half),(x,y+h,z-half),(x,y+h,z+half)] if side else [
         (x-half,y-h,z),(x+half,y-h,z),(x+half,y+h,z),(x-half,y+h,z)]
    lo,hi=1-(row+1)/6,1-row/6
    m.face("Gallery lettering",pts,[(0,lo),(1,lo),(1,hi),(0,hi)])


def gallery_threshold(m,x,z,span,side,row):
    # Local +depth faces the public corridor. Both reveals have a recessed
    # bronze edge, a line of light just inside the jamb and a timber sill.
    def panel(mat,a,c,y0,y1,d0,d1):
        if side: m.box(mat,x+d0,x+d1,y0,y1,z-c,z-a)
        else: m.box(mat,x+a,x+c,y0,y1,z+d0,z+d1)
    w=span*.5
    for a in [-w,w-.12]:
        panel("Shadow metal",a,a+.12,0,3.65,-.56,.08)
        panel("Brass edge",a-.025,a+.145,0,3.66,.08,.111)
        panel("Lamp",a-.006,a+.126,.05,3.53,-.38,-.356)
    panel("Shadow metal",-w-.16,w+.16,3.54,4.31,-.56,.12)
    panel("Brass edge",-w-.16,w+.16,4.297,4.335,-.56,.15)
    panel("Lamp",-w+.12,w-.12,3.526,3.542,-.38,-.34)
    panel("Brass edge",-w,w,.001,.012,-.5,.02)
    inscription(m,row,x+(.125 if side else 0),3.91,z+(0 if side else .125),2.43,side)


def gallery_one(m):
    b=m.box
    m.section="GalleryOne"
    # L-shaped western gallery and its two square columns, read from L1.
    for x0,x1,z1 in [(-49.7,-19.4,-8.05),(-19.4,-4.35,-19.85)]:
        b("Gallery parquet",x0,x1,-.12,0,-28.45,z1)
        b("Shadow metal",x0,x1,5.53,5.74,-28.45,z1)
        b("Ink plaster",x0,x1,0,5.6,z1-.2,z1)
        b("Lamp",x0,x1,5.28,5.31,z1-.27,z1-.2)
    b("Ink plaster",-19.6,-19.4,0,5.6,-19.85,-8.06)
    b("Ink plaster",-49.7,-49.44,0,5.6,-28.45,-8.05)
    b("Ink plaster",-49.7,-4.34,0,5.6,-28.4,-28.18)
    for x in [-39.9,-29.9]:
        b("Ink plaster",x-.49,x+.49,0,5.56,-18.55,-17.55)
        b("Brass edge",x-.508,x+.508,.075,.106,-18.56,-17.54)
        for k in range(11):
            a=x-.47+.09*k
            b("Oiled oak",a,a+.043,.12,5.53,-18.61,-18.55)
    for z in [-26.82,-24.05,-21.22,-15.72,-10.41]:
        right=-4.35 if z < -20 else -19.6
        b("Bronze aluminium",-49.45,right,4.68,4.78,z-.04,z+.04)
        for x in range(-48,int(right),3):
            m.rod("Shadow metal",(x,4.73,z),(x,5.55,z),.021)
            washer(m,x,4.68,z)
    for j in range(6):
        x=-12-5.7*j
        # Recessed bays, ribs and a thin line of reflected light at floor level.
        b("Patina silk",x-2.52,x+2.52,.13,4.61,-28.18,-27.89)
        b("Shadow metal",x-2.58,x+2.58,0,.13,-28.18,-27.84)
        b("Lamp",x-2.5,x+2.5,.094,.11,-27.84,-27.822)
        for edge in [x-2.47,x+2.47]:
            b("Brass edge",edge-.013,edge+.013,.14,4.62,-27.9,-27.856)
        for k in range(8):
            a=x-3.1+.074*k
            b("Bronze aluminium",a,a+.04,0,4.62,-28.18,-27.76)
        b("Shadow metal",x-2.62,x+2.62,4.58,4.72,-28.18,-27.52)
        b("Lamp",x-2.4,x+2.4,4.562,4.58,-27.66,-27.62)
    # A title screen to the left of the through-aisle, and return walls
    # for the bell and the stone fragment at the bend in the gallery.
    b("Ink plaster",-10.32,-9.92,0,4.45,-22.76,-19.91)
    inscription(m,0,-9.91,2.15,-21.33,2.58,True)
    b("Brass edge",-9.93,-9.905,.11,.14,-22.76,-19.91)
    b("Patina silk",-49.44,-49.14,.1,4.61,-23.43,-16.83)
    b("Lamp",-49.14,-49.11,.09,.11,-23.43,-16.83)
    for a in [-23.42,-16.84]:
        b("Brass edge",-49.15,-49.11,.1,4.61,a,a+.02)
    for end in [-27.9,-16.7]:
        # Timber screens flank the bell. Slatted seats face the columns.
        for j in range(19):
            a=end+j*.192
            b("Oiled oak",-49.4,-49.29,0,4.62,a,a+.058)
        for j in range(6):
            x=-49.04+j*.094
            b("Oiled oak",x,x+.079,.406,.485,end+.31,end+3.22)
        for a in [end+.54,end+2.94]:
            b("Bronze aluminium",-49.04,-48.48,0,.41,a,a+.09)
        b("Lamp",-49.245,-49.22,4.56,4.594,end,end+3.52)
    b("Ink plaster",-48.7,-40.5,0,4.56,-9.48,-9.2)
    b("Lamp",-48.6,-40.6,.08,.105,-9.5,-9.47)
    for x in [-46.6,-43.4]:
        b("Brass edge",x,x+.03,.08,4.56,-9.51,-9.47)
    for j in range(20):
        x=-40.5+.145*j
        b("Oiled oak",x,x+.075,0,4.56,-9.48,-9.2)


def gallery_four(m):
    b=m.box
    m.section="GalleryFour"
    b("Gallery parquet",2.5,52,-.13,0,-54.9,-35.3)
    b("Ink plaster",2.5,52,0,6.2,-54.9,-54.7)
    b("Ink plaster",51.8,52,0,6.2,-54.9,-35.22)
    b("Ink plaster",15.64,52,0,6.2,-35.4,-35.2)
    b("Pale ceiling",2.5,52,6.12,6.38,-54.9,-35.24)
    # Seven long roof lights in the plan. Opal diffusers sit inside deep
    # reveals with transverse glazing bars, above the four paired displays.
    for i in range(7):
        x=7+6.65*i
        b("Lamp",x-1,x+1,6.07,6.1,-51.4,-38.6)
        for a in [x-1,x+1]:
            b("Limestone trim",a-.06,a+.06,5.74,6.13,-51.4,-38.6)
        for k in range(9):
            z=-51.4+k*1.6
            b("Brushed alloy",x-1,x+1,6.012,6.07,z-.03,z+.03)
    for z in [-46.3,-41.6]:
        b("Shadow metal",2.5,51.8,4.66,4.72,z-.04,z+.04)
        for x in range(4,51,3):
            m.rod("Shadow metal",(x,4.71,z),(x,6.12,z),.016)
            washer(m,x,4.66,z)
    b("Cinnabar silk",3.12,7.38,0,4.48,-48.93,-48.51)
    inscription(m,1,5.25,2.07,-48.496,3.6)
    for i in range(4):
        center=12+9.5*i
        cloth=["Patina silk","Indigo silk","Cinnabar silk","Patina silk"][i]
        b(cloth,center-4.22,center+4.22,0,4.48,-48.92,-48.52)
        b("Shadow metal",center-4.26,center+4.26,0,.11,-48.58,-48.466)
        b("Brass edge",center-4.26,center+4.26,.11,.134,-48.58,-48.464)
        b("Oiled oak",center-4.24,center+4.24,4.42,4.55,-48.94,-48.33)
        b("Lamp",center-4.17,center+4.17,4.4,4.42,-48.41,-48.37)
        inscription(m,2+i,center,1.69,-48.5,1.51)
        for x in [center-4.13,center-.76,center+.76,center+4.13]:
            b("Brass edge",x-.009,x+.009,.13,4.42,-48.53,-48.494)
        for side in [-2,2]:
            x=center+side
            washer(m,x,4.66,-46.3)
        for k in range(7):
            z=-40.75+.085*k
            b("Oiled oak",center-1.75,center+1.75,.407,.49,z,z+.075)
        for x in [center-1.47,center+1.47]:
            b("Shadow metal",x-.06,x+.06,0,.41,-40.78,-40.15)


def source_view(scene):
    """Editable source opens on the approach with daylight for material preview."""
    world=bpy.data.worlds.new("Museum · daytime")
    world.use_nodes=True
    bg=next(n for n in world.node_tree.nodes if n.type=="BACKGROUND")
    bg.inputs[0].default_value=(.65,.72,.78,1)
    bg.inputs[1].default_value=.65
    scene.world=world
    sun=bpy.data.lights.new("Museum · southwest sunlight","SUN")
    sun.energy=2.1
    sun.angle=.055
    sun.color=(1,.87,.72)
    light=bpy.data.objects.new(sun.name,sun)
    scene.collection.objects.link(light)
    light.rotation_euler=Vector((8,15,-11)).to_track_quat("-Z","Y").to_euler()
    data=bpy.data.cameras.new("Museum · south entrance")
    camera=bpy.data.objects.new(data.name,data)
    scene.collection.objects.link(camera)
    camera.location=(-10,-29,2.9)
    camera.rotation_euler=(Vector((-3,1,2.5))-camera.location).to_track_quat("-Z","Y").to_euler()
    data.lens=32
    scene.camera=camera
    scene.render.resolution_x=1600
    scene.render.resolution_y=900


def build():
    window=bpy.context.window
    original=window.scene
    scene=bpy.data.scenes.new("ZJUMAA • Architecture")
    window.scene=scene
    before={id_type:set(getattr(bpy.data,id_type)) for id_type in
            ["objects","meshes","curves","materials","images","cameras","lights","worlds"]}
    try:
        m=Museum(scene)
        palette(m)
        exterior(m)
        walls(m)
        gallery_one(m)
        gallery_four(m)
        m.finalize()
        source_view(scene)
        # Write only this scene and its linked geometry/images to the editable file.
        source=ROOT/"source/halls/museum.blend"
        source.parent.mkdir(parents=True, exist_ok=True)
        bpy.data.libraries.write(str(source),{scene},compress=True,fake_user=True)
        target=ROOT/"public/models/museum.glb"
        bpy.ops.export_scene.gltf(filepath=str(target),export_format="GLB",
            use_active_scene=True,export_cameras=False,export_lights=False,
            export_yup=True,export_animations=False,export_extras=False,
            export_image_format="AUTO",export_materials="EXPORT")
        print(f"Architecture: {len(scene.objects)} batches, {target.stat().st_size:,} bytes")
    finally:
        window.scene=original
        bpy.data.scenes.remove(scene)
        for kind,existing in before.items():
            group=getattr(bpy.data,kind)
            for data in set(group)-existing:
                group.remove(data)


if __name__=="__main__":
    build()

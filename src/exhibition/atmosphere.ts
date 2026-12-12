import {
  AdditiveBlending, BackSide, BufferGeometry, DoubleSide, Float32BufferAttribute,
  InstancedMesh, Mesh, MeshStandardMaterial, PlaneGeometry, Points, ShaderMaterial, SphereGeometry, SRGBColorSpace,
  type Object3D, type Texture,
} from 'three'
import { ease, range } from './route'

// The photo retains the actual skyline. Only the sky above it and the colour of
// the reflected light change between the two times of day.
function dome(horizon: Texture, dusk: { value: number }) {
  horizon.colorSpace = SRGBColorSpace
  const sky = new Mesh(new SphereGeometry(155, 36, 20), new ShaderMaterial({
    side: BackSide, depthWrite: false,
    uniforms: { horizon:{value:horizon}, dusk },
    vertexShader: `varying vec3 ray;
    void main(){
      ray=(modelMatrix*vec4(position,1.)).xyz-cameraPosition;
      gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
    }`,
    fragmentShader: `varying vec3 ray; uniform sampler2D horizon; uniform float dusk;
    void main(){
      vec3 dir=normalize(ray);
      vec2 uv=vec2(atan(dir.z,dir.x)*.15915494,asin(dir.y)*.31830989)+.5;
      vec3 day=texture2D(horizon,uv).rgb;
      float clouds=smoothstep(.35,.76,day.r);
      float h=max(0.,dir.y);
      float west=pow(max(0.,dot(dir,normalize(vec3(.02,.19,-1.)))),12.);
      float glow=exp(-h*5.7)*(.2+.8*west);
      day*=vec3(.65,.83,.98);
      day+=vec3(.38,.17,.035)*glow;
      vec3 blue=mix(vec3(.0015,.006,.024),vec3(.045,.17,.38),exp(-4.7*h));
      vec3 sunset=blue+glow*vec3(1.18,.36,.125)+clouds*vec3(.17,.096,.056)*exp(-3.*h);
      vec3 night=mix(day*vec3(.06,.13,.22),sunset,smoothstep(.005,.05,h));
      gl_FragColor=vec4(mix(day,night,dusk),1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
  }))
  sky.position.z = -14
  sky.renderOrder = 1
  return sky
}

// Parallel streaks of light across the south gallery. The dust and the soft
// shaft share the same bay coordinates, so parallax comes from walking through
// the hall. Both layers can rest completely when the visitor stops.
function clerestory(dusk: {value:number}) {
  const beam = `
    vec3 ray(float bay,float t) {
      return vec3(6.5+3.*bay+2.44*t,6.52-6.49*t,-2.32-6.65*t);
    }`
  const common = {
    uniforms: { dusk }, transparent:true, depthWrite:false, blending:AdditiveBlending,
  }
  const light = new InstancedMesh(new PlaneGeometry(),new ShaderMaterial({
    ...common, side:DoubleSide, forceSinglePass:true,
    vertexShader: beam+`
      varying vec2 uvBeam;
      void main(){
        vec3 p=ray(float(gl_InstanceID),uv.y);
        p.z+=position.x*(1.34+1.67*uv.y);
        uvBeam=uv;
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }`,
    fragmentShader: `
      uniform float dusk; varying vec2 uvBeam;
      void main(){
        float x=uvBeam.x, t=uvBeam.y;
        float stripe=pow(max(0.,sin(x*3.14159)),2.)*(.7+.3*sin(13.*x));
        float fall=smoothstep(0.,.21,t)*(1.-smoothstep(.58,1.,t));
        gl_FragColor=vec4(1.,.84,.56,.079*stripe*fall*(1.-dusk));
      }`,
  }),10)
  const seeds = new Float32Array(3*940)
  for (let i=0;i<seeds.length;i++) seeds[i] = ((i+1)*.754877666 + i*i*.56984029)%1
  const motes = new BufferGeometry()
  motes.setAttribute('position',new Float32BufferAttribute(seeds,3))
  const dust = new Points(motes,new ShaderMaterial({
    ...common,
    vertexShader: beam+`
      uniform float dusk; varying float alpha;
      void main(){
        vec3 p=ray(floor(position.x*8.),position.y);
        p.x+=fract(position.x*8.)*1.94-1.;
        p.z+=position.z*1.68-.84;
        vec4 v=viewMatrix*vec4(p,1.);
        alpha=(1.-smoothstep(4.,21.,-v.z))*.69*(1.-dusk);
        gl_Position=projectionMatrix*v;
        gl_PointSize=clamp(29.*position.x/max(1.,-v.z),1.3,3.7);
      }`,
    fragmentShader: `varying float alpha;
      void main(){gl_FragColor=vec4(1.,.86,.58,alpha*(1.-smoothstep(.07,.5,length(gl_PointCoord-.5))));}`,
  }))
  light.frustumCulled = dust.frustumCulled = false
  light.add(dust)
  return light
}

// Repeating pools of indirect light are registered to the 3 m glazing bays,
// the canopy lights and the gallery tracks. No per-fixture shadow passes.
const surfaces: Record<string,string> = {
  'Gallery lettering': `
    outgoingLight = diffuseColor.rgb * (.97 + .23*dusk);
  `,
  'Brass edge': `
    float sheen=.5+.5*cos(2.*p.y+cameraPosition.x*.47);
    outgoingLight += bronze*(.28 + sheen*.38);
  `,
  'Ink plaster': `
    // The pendants skim down the cloth, widening towards the foot of each panel.
    float along=abs(normalWorld.x)>.5?p.z:p.x;
    float dx=mod(along+1.6,3.2)-1.6;
    if (p.x>2.5) {
      dx=abs(mod(p.x-12.+4.75,9.5)-4.75)-2.;
      if (p.x<7.4) dx=p.x-5.25;
    } else if (p.z< -27.5) dx=mod(p.x+12.+2.85,5.7)-2.85;
    else if (p.x< -49.) dx=mod(p.z+20.1+3.3,6.6)-3.3;
    else if (p.x> -10.4 && p.x< -9.9) dx=p.z+21.33;
    else if (p.z> -10.) dx=p.x+45.;
    float high=abs(p.y-2.77);
    float spot=exp(-dx*dx/max(.18,2.32-.43*p.y)-.34*high*high);
    float cove=exp(-5.*abs(4.42-p.y));
    float weave=fract(52.982*fract(dot(p,vec3(17.07,13.12,11.09))))-.5;
    vec3 cloth=diffuseColor.rgb*(1.+weave*.095);
    vec3 source=mix(vec3(1.,.88,.68),vec3(1.,.74,.44),dusk);
    vec3 wash=source*(cloth*1.78+vec3(.058,.052,.041));
    outgoingLight = outgoingLight*.55 + cloth*(.22+.13*(1.-dusk)) +
      wash*(spot+.25*cove+.17*exp(-.68*abs(dx)-.85*high));
    outgoingLight *= (.52+.48*smoothstep(.02,.53,p.y))*(.78+.22*abs(normalWorld.z+normalWorld.x));
  `,
  'Gallery parquet': `
    vec3 ray=reflect(normalize(p-cameraPosition),normalWorld);
    bool scrolls=p.x>2.;
    float beam=mod(p.x+.62,3.)-1.5;
    float wash=exp(-beam*beam*.77-.39*pow(abs(p.z+(scrolls?46.3:24.)),2.));
    float edge=scrolls?abs(p.z+48.5):min(abs(p.z+27.9),abs(p.x+49.1));
    float grazing=pow(1.-clamp(ray.y,0.,1.),3.);
    vec3 ceiling=p+ray*(5.9/max(.05,ray.y));
    float panel=abs(mod(ceiling.x-7.+3.325,6.65)-3.325);
    float skylight=scrolls?(1.-smoothstep(.65,2.9,panel))*(1.-smoothstep(5.,9.,abs(ceiling.z+45.))):0.;
    float cove=exp(-1.14*edge);
    vec3 floorLight=diffuseColor.rgb*vec3(1.,.82,.63);
    outgoingLight = floorLight*(.89-.42*dusk+.46*wash+.58*cove+.2*float(scrolls));
    outgoingLight += (vec3(.22,.17,.12)+floorLight)*grazing*(.46*skylight+.17*wash+.42*cove);
    outgoingLight *= .55+.45*smoothstep(.015,.38,edge);
  `,
  'Precast masonry': `
    float beam=abs(mod(p.x+1.5,3.)-1.5);
    float wash=exp(-beam*beam/(.3+.19*p.y)-.42*p.y);
    outgoingLight+=bronze*(.12+2.9*wash)*dusk;`,
  'Warm gallery stone': `
    float along=abs(normalWorld.z)>.5?p.x:p.z;
    float bay=mod(along+.5,3.)-1.5;
    float beam=exp(-bay*bay/max(.1,1.91-.29*p.y)-.3*pow(abs(p.y-3.68),2.));
    float aperture=mod(along+.44*p.y,3.);
    float streak=smoothstep(.29,.62,aperture)*(1.-smoothstep(2.1,2.43,aperture));
    streak*=smoothstep(1.23,2.2,p.y)*(1.-smoothstep(5.8,6.3,p.y));
    streak*=.25+.75*smoothstep(.012,.19,min(abs(p.y-3.65),abs(p.y-5.12)));
    float lit=abs(p.z+11.6)<.25 || abs(p.z+35.16)<.2 || p.z< -57.5 || (p.x>2.25 && p.z< -35.) ? 1. : 0.;
    outgoingLight+=bronze*(.08+dusk*(.46+2.45*beam)+(1.-dusk)*lit*2.16*streak);
    outgoingLight*=.58+.42*smoothstep(0.,.24,p.y);`,
  'Interior stone': `
    float bay=abs(mod(p.x-.5,3.)-1.5);
    float windows=(1.-smoothstep(.8,1.54,bay))*exp(-.43*abs(p.z+3.4));
    float track=pow(max(0.,cos(p.z*2.094)),6.)*exp(-1.1*abs(abs(p.x)-3.1));
    outgoingLight+=bronze*dusk*(.24+1.36*windows+.72*track);
    // Intersect the reflected eye ray with the south glazing. Far panes
    // dissolve into the polished stone, preserving its joints and grain.
    vec3 ray=reflect(normalize(p-cameraPosition),normalWorld);
    if(ray.z>.04 && p.z< -2. && p.z> -11.65 && normalWorld.y>.9) {
      vec3 glass=p+ray*((-2.-p.z)/ray.z);
      float sill=smoothstep(.08,.36,glass.y)*(1.-smoothstep(5.75,6.7,glass.y));
      float edge=abs(mod(glass.x-.5,3.)-1.5);
      float pane=smoothstep(.06,.3,edge)*smoothstep(.06,.21,abs(glass.y-3.65));
      float strength=.17*(1.-smoothstep(.24,1.,ray.y));
      vec3 reflected=mix(vec3(.73,.92,1.),vec3(.044,.095,.2),dusk);
      outgoingLight+=reflected*sill*pane*strength;
    }`,
  'Portico stone': `
    float bay=mod(p.x+4.86,2.45)-1.225;
    float pool=exp(-.41*bay*bay-.16*(p.z-1.5)*(p.z-1.5));
    float falloff=smoothstep(-6.,-3.8,p.x)*(1.-smoothstep(11.,14.,p.x));
    outgoingLight+=bronze*dusk*falloff*(1.9*pool+.34*exp(-.12*p.z*p.z));`,
  'Canopy': `
    float sign=exp(-3.*abs(p.y-3.7))*(1.-smoothstep(4.,4.9,abs(p.x)));
    outgoingLight+=bronze*dusk*(.22+1.55*sign);`,
  'Soffit': `
    float bay=mod(p.x+4.86,2.45)-1.225;
    float fall=exp(-1.8*bay*bay-1.2*pow(abs(abs(p.z-2.)-1.18),2.));
    outgoingLight+=bronze*dusk*(p.z>-.8?.58+3.*fall:.36);`,
  'Oiled oak': `
    float down=exp(-1.55*max(0.,3.-p.y));
    outgoingLight+=bronze*(.14+dusk*.21+.81*down);`,
  'Brushed alloy': `
    outgoingLight+=vec3(.066,.052,.038)*(.65+dusk);`,
  'Door glass': `
    vec3 ray=reflect(normalize(p-cameraPosition),normalWorld);
    vec3 sky=texture2D(horizon,vec2(atan(ray.z,ray.x)*.15915494,asin(ray.y)*.31830989)+.5).rgb;
    float edge=pow(1.-abs(dot(ray,normalWorld)),3.);
    outgoingLight=mix(outgoingLight,sky*mix(vec3(.86,.95,1.),vec3(.08,.14,.24),dusk),.74);
    diffuseColor.a=min(1.,diffuseColor.a+.52*edge);`,
}
for (const cloth of ['Patina silk','Indigo silk','Cinnabar silk']) surfaces[cloth] = surfaces['Ink plaster']
surfaces['Hall masonry'] = surfaces['Warm gallery stone']
surfaces['Reflected courtyard'] = surfaces['Door glass']

export function architectureLighting(building: Object3D, horizon: Texture, anisotropy: number) {
  const dusk = { value:0 }
  const west = building.getObjectByName('WestLeaf')!
  const east = building.getObjectByName('EastLeaf')!
  const materials = new Set<MeshStandardMaterial>()
  building.traverse(o => {
    if (!(o instanceof Mesh)) return
    const m: MeshStandardMaterial = o.material
    o.castShadow = !m.transparent && o.parent !== west && o.parent !== east
    o.receiveShadow = true
    materials.add(m)
  })
  const lamps: [MeshStandardMaterial,number][] = []
  const beams = clerestory(dusk)
  building.add(beams)
  for (const m of materials) {
    const name = m.name.replace('Museum | ','')
    if (m.transparent) m.depthWrite = false
    if (m.map) m.map.anisotropy = Math.min(anisotropy,8)
    if (name === 'Sculpture enamel' || name === 'Pale ceiling') {
      m.emissive.set(0xffbf79)
      lamps.push([m,name === 'Sculpture enamel' ? 1.6 : 0.1])
    }
    const surface = surfaces[name]
    if (!surface) continue
    m.customProgramCacheKey = () => surface
    m.onBeforeCompile = shader => {
      shader.uniforms.dusk = dusk
      shader.uniforms.horizon = {value:horizon}
      shader.vertexShader = 'varying vec3 point;\n' + shader.vertexShader.replace('#include <project_vertex>',
        '#include <project_vertex>\npoint=(modelMatrix*vec4(transformed,1.)).xyz;')
      shader.fragmentShader = 'varying vec3 point; uniform float dusk; uniform sampler2D horizon;\n' +
        shader.fragmentShader.replace('#include <opaque_fragment>', `
          vec3 p=point;
          vec3 normalWorld=inverseTransformDirection(normal,viewMatrix);
          vec3 bronze=diffuseColor.rgb*vec3(1.,.57,.24);
          ${surface}
          #include <opaque_fragment>`)
    }
  }
  return {
    sky: dome(horizon,dusk),
    update(light: number, entry: number) {
      dusk.value = light
      beams.visible = light < 1 && entry > .22 && entry < .47
      for (const [material,intensity] of lamps) material.emissiveIntensity = light * intensity
      // Each door swings into the vestibule and is fully open before the near plane reaches it.
      east.rotation.y = (1-ease(range(entry,.198,.227))) * Math.PI / 2
      west.rotation.y = -east.rotation.y
    },
  }
}

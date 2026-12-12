/** Finite photospheres, projected occultation and ring transmission. */
import type { AstronomyState } from './astronomy';
import type { WorldSpec } from './worlds';
import { add, cross, direction, dot, length, scale, stellarDisc, sub, unit } from './geometry';
import { AU_KM, BANDS, NM, SUN_KM, type Vec3 } from './spectrum';
import { HALF_MU, HALF_WEIGHTS } from './ordinates';
import { ringBand } from './rings';

export interface Obstacle {position:Vec3;radiusKm:number;}
export interface Shadow {
  bodies:Obstacle[];
  rings?:{origin:Vec3;normal:Vec3};
}

const TAU=2*Math.PI;

// Hestroffer & Magnan 1998, eq. 5. Smoothly bridge the transition between
// the two fitted regions in inverse wavelength. This fit is solar only.
export function solarExponent(nm:number) {
  const x=1000/nm,t=Math.max(0,Math.min(1,(x-2.4)/.4));
  return (1-t)*(-.023+.292*x)+t*(-.507+.441*x);
}
export const SOLAR_LIMB=NM.map(solarExponent);
export function limbRadiance(mu:number,exponent:number) {
  // 2 integral from 0 to 1 of mu * I(mu) dmu = 1.
  return (1+exponent/2)*Math.max(0,mu)**exponent;
}

export function shadowGeometry(w:WorldSpec,a:AstronomyState):Shadow|undefined {
  const sun=direction(a.sunAzDeg,a.sunElevDeg);
  const distance=a.distanceAU*AU_KM,sinRadius=w.star.radiusSun*SUN_KM/distance;
  // Keep possible partial shadows within a grazing atmospheric path even
  // when the observer is just outside the penumbra.
  const h=Math.max(12*w.scaleHeightKm,12*w.aerosolHeightKm,w.clouds.centreKm+6*w.clouds.sigmaKm,60);
  const reach=Math.sqrt(h*(2*w.radiusKm+h));
  const bodies=a.bodies.filter(body=>{
    const d=dot(body.position,sun);
    return d>0&&d<distance&&length(cross(body.position,sun))<body.radiusKm+length(body.position)*sinRadius+reach;
  }).map(({position,radiusKm})=>({position,radiusKm}));
  const rings=w.rings?{origin:a.ringOrigin,normal:a.ringNormal}:undefined;
  return bodies.length||rings?{bodies,rings}:undefined;
}

export function ringTransmission(ring:NonNullable<Shadow['rings']>,p:Vec3,dir:Vec3) {
  const cosine=dot(ring.normal,dir);
  if(Math.abs(cosine)<1e-10)return 1;
  const t=dot(sub(ring.origin,p),ring.normal)/cosine;
  if(t<=0)return 1;
  const r=length(sub(add(p,scale(dir,t)),ring.origin));
  return Math.exp(-ringBand(r).tau/Math.abs(cosine));
}

export interface DiscPoint {dir:Vec3;weight:number;limb?:Float64Array;}

/** Symmetric quadrature with exact normal irradiance at each wavelength. */
export function incidentDisc(centre:Vec3,radius:number,count:number,solar:boolean):DiscPoint[] {
  const cap=stellarDisc(centre,radius,count);
  if(!solar)return cap;
  const result=cap.map(q=>{
    const x=length(cross(q.dir,centre))/Math.sin(radius);
    const mu=Math.sqrt(Math.max(0,1-x*x));
    return {...q,limb:Float64Array.from(SOLAR_LIMB,a=>limbRadiance(mu,a))};
  });
  for(let i=0;i<BANDS;i++){
    const sum=result.reduce((total,q)=>total+q.limb[i]*dot(q.dir,centre)*q.weight,0);
    for(const q of result)q.limb[i]/=sum;
  }
  return result;
}

interface Circle {separation:number;radius:number;azimuth:number;}
/** Subtract the union of the occulted azimuth intervals on one stellar
 * annulus. This also resolves narrow crescents and overlapping moons. */
function clearArcs(theta:number,circles:Circle[]) {
  let arcs=[[0,TAU]];
  function cut(a:number,b:number) {
    const keep:number[][]=[];
    for(const [x,y] of arcs) {
      if(a>x)keep.push([x,Math.min(a,y)]);
      if(b<y)keep.push([Math.max(x,b),y]);
    }
    arcs=keep;
  }
  for(const c of circles) {
    if(c.separation+theta<=c.radius)return [];
    if(Math.abs(c.separation-theta)>=c.radius)continue;
    const ratio=(Math.cos(c.radius)-Math.cos(theta)*Math.cos(c.separation))
      /(Math.sin(theta)*Math.sin(c.separation));
    const half=Math.acos(Math.max(-1,Math.min(1,ratio)));
    const a=c.azimuth-half,b=c.azimuth+half;
    cut(a,b);
    if(a<0)cut(a+TAU,TAU);
    if(b>TAU)cut(0,b-TAU);
  }
  return arcs;
}

/** Integrate only visible sectors of the stellar cap. All positions are
 * relative to the reference surface, in the local east/up/south frame. */
export function visibleDisc(centre:Vec3,radius:number,solar:boolean,shadow:Shadow,observer:Vec3) {
  const a=unit(cross(Math.abs(centre[1])<.9?[0,1,0]:[1,0,0],centre)),b=cross(centre,a);
  const circles:Circle[]=[],edges=[0,1];
  for(const body of shadow.bodies) {
    const p=sub(body.position,observer);
    const separation=Math.atan2(length(cross(centre,p)),dot(centre,p));
    const r=Math.asin(Math.min(1,body.radiusKm/length(p)));
    if(separation>=r+radius)continue;
    circles.push({separation,radius:r,azimuth:(Math.atan2(dot(p,b),dot(p,a))+TAU)%TAU});
    for(const theta of [Math.abs(r-separation),r+separation])if(theta<radius) {
      edges.push(Math.sqrt(Math.max(0,1-(Math.sin(theta)/Math.sin(radius))**2)));
    }
  }
  const cap:DiscPoint[]=[],transmission=new Float64Array(BANDS),norm=new Float64Array(BANDS);
  edges.sort((x,y)=>x-y);
  for(let j=1;j<edges.length;j++)for(let k=0;k<HALF_MU.length;k++) {
    const span=edges[j]-edges[j-1];
    if(span<=0)continue;
    // Cluster quadrature nodes near contacts where arc lengths have
    // square-root behaviour.
    const phi=Math.PI*HALF_MU[k];
    const mu=edges[j-1]+span*(1-Math.cos(phi))/2;
    const sin=Math.sin(radius)*Math.sqrt(1-mu*mu),cos=Math.sqrt(1-sin*sin);
    const radial=mu*span*Math.PI*Math.sin(phi)*HALF_WEIGHTS[k];
    const limb=solar?Float64Array.from(SOLAR_LIMB,alpha=>limbRadiance(mu,alpha)):undefined;
    for(let i=0;i<BANDS;i++)norm[i]+=radial*(limb?.[i]??1);
    for(const [lo,hi] of clearArcs(Math.asin(sin),circles)) {
      const n=Math.max(2,Math.ceil((shadow.rings?64:16)*(hi-lo)/TAU));
      for(let u=0;u<n;u++) {
        const angle=lo+(hi-lo)*(u+.5)/n;
        const dir=add(scale(centre,cos),add(scale(a,sin*Math.cos(angle)),scale(b,sin*Math.sin(angle))));
        const ring=shadow.rings?ringTransmission(shadow.rings,observer,dir):1;
        const weight=ring*radial*(hi-lo)/(TAU*n*cos);
        for(let i=0;i<BANDS;i++)transmission[i]+=cos*weight*(limb?.[i]??1);
        cap.push({dir,weight,limb});
      }
    }
  }
  for(let i=0;i<BANDS;i++)transmission[i]=Math.min(1,transmission[i]/norm[i]);
  // Annulus points share a single spectral array.
  for(const l of new Set(cap.map(q=>q.limb)))if(l)for(let i=0;i<BANDS;i++)l[i]/=norm[i];
  return {cap,transmission};
}

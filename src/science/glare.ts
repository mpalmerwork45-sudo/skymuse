/** Equivalent veiling luminance in the eye, separate from atmospheric radiance. */
import { opticalDepth, type SkyState } from './atmosphere';
import { incidentDisc, visibleDisc } from './disc';
import { DEG, length, observerRayLookup, unit } from './geometry';
import { HALF_MU, HALF_WEIGHTS } from './ordinates';
import { BANDS, CIE, rgb, type Vec3 } from './spectrum';
import type { WorldSpec } from './worlds';

// CIE 146:2002, general disability glare. Illustrative 32-year-old observer
// and pigment factor 0.5. Hold at the 0.1° lower limit inside the core.
// The input is L dΩ, so project it onto the plane normal to the gaze.
const AGE_FACTOR=1+(32/62.5)**4, PIGMENT=.5;
const CORE=.1, HALF_PI=Math.PI/2;
function pointVeil(angle:number) {
  if(angle>=HALF_PI)return 0;
  const u=1/Math.max(CORE,angle/DEG);
  return Math.cos(angle)*(10*u**3+(5*u*u+.1*PIGMENT*u)*AGE_FACTOR+.0025*PIGMENT);
}

/** Average over a uniform stellar cap. Integrate in annuli centred on
 * the viewing direction, splitting at the limb and the small-angle core.
 * The haversine form stays accurate even for a very small apparent disc. */
export function veilingRatio(separationDeg:number,radiusDeg:number) {
  const beta=separationDeg*DEG,r=radiusDeg*DEG;
  if(beta>=HALF_PI+r)return 0;
  if(r<1e-7)return pointVeil(beta);
  const end=Math.min(HALF_PI,beta+r),full=Math.max(0,r-beta);
  const havR=Math.sin(r/2)**2,sinBeta=Math.sin(beta);
  let sum=0,lo=Math.max(0,beta-r),edge=CORE*DEG;
  while(lo<end){
    while(edge<=lo)edge*=2;
    const hi=Math.min(edge,end,lo<full?full:end);
    for(let i=0;i<HALF_MU.length;i++){
      // Cluster nodes at the square-root contact points.
      const a=Math.PI*HALF_MU[i],theta=lo+(hi-lo)*.5*(1-Math.cos(a));
      const st=Math.sin(theta),dTheta=HALF_WEIGHTS[i]*(hi-lo)*HALF_PI*Math.sin(a);
      const fraction=theta<=full?1:2/Math.PI*Math.asin(Math.sqrt(Math.max(0,Math.min(1,
        (havR-Math.sin((theta-beta)/2)**2)/(st*sinBeta)))));
      sum+=dTheta*st*fraction*pointVeil(theta);
    }
    lo=hi;
  }
  return sum/(2*havR);
}

// Concentrate samples near the limb, or the 0.1° CIE cutoff for
// unresolved stars. The final sample is exactly 90° beyond the limb.
export const GLARE_SAMPLES=513, GLARE_SCALE=50;
export function glareTable(radiusDeg:number) {
  const origin=Math.max(CORE,radiusDeg),span=Math.log1p((90+radiusDeg-origin)*GLARE_SCALE);
  const values=Float32Array.from({length:GLARE_SAMPLES},(_,i)=>{
    const t=2*i/(GLARE_SAMPLES-1)-1;
    return veilingRatio(Math.max(0,origin+Math.sign(t)*Math.expm1(Math.abs(t)*span)/GLARE_SCALE),radiusDeg);
  });
  return {origin,span,values};
}

// Mirror the local relief used by skyShader. The spherical lookup already
// rejects rays intercepted by the reference planet. Only test the nearby
// 16 m of relief for a star grazing the horizon.
function behindHill(d:Vec3,height:number,radius:number,gradient:number) {
  if(d[1]>.08)return false;
  for(let t=0;t<=35;t+=.002+.014*Math.min(1,t/5)){
    const bend=.5*gradient*t*t,s=t-bend*d[1],x=d[0]*s,z=d[2]*s;
    const y=height+d[1]*s+bend,r2=x*x+z*z;
    if(y>.016&&d[1]+gradient*t*(1-d[1]**2)>=0)return false;
    const relief=(1-Math.exp(-r2/.03))*(.012*Math.sin(x*4.1)*Math.sin(z*3.2)+.004*Math.sin(x*19.2+z*7.1));
    if(y-relief+r2/(radius+Math.sqrt(Math.max(0,radius**2-r2)))<.000002)return true;
  }
  return false;
}

export interface StellarGlare { centre:Vec3; radiusDeg:number; illumination:Vec3; }
/** Match the photopic centroid and angular second moment of the visible
 * photosphere. This approximates a crescent by a smaller displaced disc. */
export function stellarGlare(w:WorldSpec,s:SkyState,terrain:boolean):StellarGlare|null {
  if(!s.eyeAdapted||s.airglow==='only'||s.starTransmission===0)return null;
  const height=s.observerHeightKm??.0017,source=s.lights[0];
  if(s.sunElevDeg+s.starAngularDeg/2<s.refraction.inverseMinElevation/DEG)return null;
  const observer=observerRayLookup(w,height,s.refractionOn!==false);
  const cap=s.shadow?visibleDisc(source.direction,source.radiusRad,s.solarLimb,s.shadow,[0,height,0]).cap
    :incidentDisc(source.direction,source.radiusRad,192,s.solarLimb);
  const spectrum=new Float64Array(BANDS),moment:Vec3=[0,0,0];
  let total=0;
  for(const q of cap){
    const light=observer.sample(q.dir);
    if(!light)continue;
    const d=light.direction;
    if(terrain&&!w.horizonDiffuse&&behindHill(d,height,w.radiusKm,s.refraction.gradient))continue;
    let y=0;
    for(let i=0;i<BANDS;i++){
      const f=q.weight*light.focusing*(q.limb?.[i]??1)*s.spectrum[i]*Math.exp(-opticalDepth(s.optics,i,light.columns));
      spectrum[i]+=f;
      y+=CIE[i][1]*f;
    }
    for(let i=0;i<3;i++)moment[i]+=y*d[i];
    total+=y;
  }
  if(total<1e-9)return null;
  // Mean cosine of a uniform cap is (1 + cos(radius))/2.
  return {centre:unit(moment),radiusDeg:Math.acos(Math.min(1,2*length(moment)/total-1))/DEG,illumination:rgb(spectrum)};
}

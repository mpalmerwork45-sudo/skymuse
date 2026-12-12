/**
 * A spatial eclipse shadow, in the plane perpendicular to the stellar beam.
 * The direct term follows the local overlap. Higher orders use a circularly
 * averaged kernel for how far diffuse photons travel before scattering.
 * This resolves lateral transport across the umbra without a full 3-D solve.
 */
import type {WorldSpec} from './worlds';
import { opticalDepth, type SkyState } from './atmosphere';
import { direction, dot, cross, sub, length, DEG, raySegments, type Column, type ColumnLookup } from './geometry';
import { visibleDisc } from './disc';
import { HALF_MU, HALF_WEIGHTS } from './ordinates';
import { BANDS, type Vec3 } from './spectrum';
import { lowerIndex } from './sampling';
import { minimumEscapeElevation } from './refraction';

const RADII=128;
const LEVELS=[0,.125,.33,.66,1,1.5,2,3,4,5,7,9,12];
const STEP=(RADII+1)*BANDS;
const COS=Array.from({length:12},(_,i)=>Math.cos((i+.5)*Math.PI/12));

/** Radial histogram of path lengths projected onto the shadow plane.
 * Account for attenuation on both legs, the scattering phase function
 * and reflection at the lower boundary. Flux cancels in the normalization.
 */
function footprint(w:WorldSpec,s:SkyState,lookup:ColumnLookup,rho:Float64Array,h:number) {
  const {g}=lookup,r=g.radius+h;
  const elevation=s.sunElevDeg*DEG,mu0=Math.sin(elevation),cx=Math.cos(elevation);
  const horizon=Math.sin(minimumEscapeElevation(g,r));
  const bins=new Map<number,Float64Array>();
  const sun:Vec3=[cx,mu0,0];
  const {optics}=s;
  const phase=(dot:number,g:number)=>{
    const t=1+g*g-2*g*dot;
    return (1-g*g)/(t*Math.sqrt(t));
  };
  const accumulate=(x:number,y:number,az:number)=>{
    const projection=x*cx*Math.cos(az)+y*mu0;
    const distance=Math.sqrt(Math.max(0,x*x+y*y-projection**2));
    // Finer spacing for nearby sources.
    const index=Math.round(Math.sqrt(distance)*4);
    if(!bins.has(index))bins.set(index,new Float64Array(BANDS));
    return bins.get(index)!;
  };
  for(const [a,b] of [[-1,horizon],[horizon,0],[0,1]]) {
    if(b-a<1e-10)continue;
    for(let j=0;j<HALF_MU.length;j++) {
      const mu=a+(b-a)*HALF_MU[j],tangent=Math.sqrt(1-mu*mu);
      const weight=(b-a)*HALF_WEIGHTS[j];
      // At the boundary there is no atmospheric path below the ground.
      const path=mu<0&&h===0?{segments:[],ground:true}:raySegments(g,[0,r,0],[tangent,mu,0],18);
      const attenuation=new Float64Array(BANDS).fill(1);
      const mol=new Float64Array(BANDS),mist=new Float64Array(BANDS),cloud=new Float64Array(BANDS);
      let cumulative=0;
      for(const seg of path.segments) {
        const dc=seg.density.map(v=>v*seg.ds) as Column;
        for(let i=0;i<BANDS;i++) {
          const tau=opticalDepth(optics,i,dc,cumulative);
          const k=weight*attenuation[i]*(tau>1e-9?-Math.expm1(-tau)/tau:1)/(4*Math.PI);
          mol[i]=k*dc[0]*optics.rayleigh[i];
          mist[i]=k*dc[1]*optics.aerosol[i];
          cloud[i]=k*dc[3]*optics.cloud[i];
          attenuation[i]*=Math.exp(-tau);
        }
        cumulative+=dc[0];
        for(let l=0;l<6;l++) {
          const az=(l+.5)*Math.PI/6,cos=Math.cos(az);
          const source=lookup.sampleLight([seg.p[0]*cos,seg.p[1],seg.p[0]*Math.sin(az)],sun);
          if(!source)continue;
          const dst=accumulate(seg.p[0],seg.p[1]-r,az);
          const dot=seg.direction[0]*cx*cos+seg.direction[1]*mu0;
          const ray=.75*(1+dot*dot),p=phase(dot,w.clouds.g);
          for(let i=0;i<BANDS;i++) {
            const sunT=source.focusing*Math.exp(-opticalDepth(optics,i,source.columns));
            dst[i]+=sunT*(mol[i]*(ray+(1-ray)*optics.rayleighIsotropic[i])
              +mist[i]*phase(dot,optics.aerosolG[i])+cloud[i]*p);
          }
        }
      }
      if(path.ground) {
        const last=path.segments[path.segments.length-1],x=last?.p[0]??0;
        for(let l=0;l<6;l++) {
          const az=(l+.5)*Math.PI/6,dst=accumulate(x,-h,az);
          for(let i=0;i<BANDS;i++) dst[i]+=weight*attenuation[i]*rho[i]*s.directSpectrum[i]/(Math.PI*Math.max(1e-80,s.spectrum[i]));
        }
      }
    }
  }
  const norm=new Float64Array(BANDS);
  for(const v of bins.values())for(let i=0;i<BANDS;i++)norm[i]+=v[i];
  return [...bins].map(([index,weight])=>{
    for(let i=0;i<BANDS;i++)weight[i]=norm[i]>0?weight[i]/norm[i]:0;
    return {distance:(index/4)**2,weight};
  });
}

export interface EclipseField {
  direct:Float64Array;
  diffuse:Float64Array;
  coordinate:(horizontal:number,y:number,az:number)=>number;
  gasH:number;
}

export function eclipseField(w:WorldSpec,s:SkyState,lookup:ColumnLookup,rho:Float64Array,
                              full:SkyState):EclipseField|undefined {
  if(!s.shadow?.bodies.length||s.sunElevDeg< -s.starAngularDeg)return;
  const sun=direction(s.sunAzDeg,s.sunElevDeg),radius=s.starAngularDeg*DEG/2;
  const observer:Vec3=[0,s.observerHeightKm??.0017,0];
  // The dominant moon determines the spatial profile. The direct flux at
  // the observer is always integrated using all foreground silhouettes.
  const bodies=s.shadow.bodies.map(body=>{
    const p=sub(body.position,observer);
    const offset=length(cross(p,sun)),R=length(p)*Math.sin(radius);
    return {body,p,R,edge:(offset-body.radiusKm)/R};
  });
  bodies.sort((a,b)=>a.edge-b.edge);
  const {body,p,R}=bodies[0];
  const near=Math.max(0,body.radiusKm-R),far=body.radiusKm+R;
  if(R<=0||far===near)return;
  const direct=new Float64Array(STEP);
  // Move the shadow past an identical source. The small angular stellar
  // radius and the distance to the moon are held fixed within the scene.
  const distance=length(p);
  for(let i=0;i<=RADII;i++) {
    const x=near+(far-near)*i/RADII;
    const contact={radiusKm:body.radiusKm,position:[x,0,Math.sqrt(Math.max(0,distance**2-x*x))] as Vec3};
    const v=visibleDisc([0,0,1],radius,s.solarLimb,{bodies:[contact]},[0,0,0]);
    direct.set(v.transmission,i*BANDS);
  }
  if(near>0)direct.fill(0,0,BANDS);
  direct.fill(1,RADII*BANDS);
  const diffuse=new Float64Array(STEP*LEVELS.length);
  // Include points beyond first contact: an observer in full sunlight
  // can still receive some diffuse light from the adjacent penumbra.
  const end=far+Math.min(far,Math.sqrt(2*lookup.g.radius*lookup.g.gasH));
  for(let z=0;z<LEVELS.length;z++) {
    const kernel=footprint(w,full,lookup,rho,LEVELS[z]*lookup.g.gasH);
    for(let j=0;j<=RADII;j++) {
      const offset=j*end/RADII,base=z*STEP+j*BANDS;
      for(const {distance:d,weight} of kernel)for(const cos of COS) {
        const k=Math.sqrt(Math.max(0,offset*offset+d*d+2*d*offset*cos));
        const x=Math.max(0,Math.min(RADII,(k-near)*RADII/(far-near)));
        const index=Math.min(RADII-1,Math.floor(x)),f=x-index,a=index*BANDS;
        for(let i=0;i<BANDS;i++)diffuse[base+i]+=weight[i]*((1-f)*direct[a+i]+f*direct[a+BANDS+i])/COS.length;
      }
    }
  }
  // Regrid both lookups onto the same projected radius coordinate.
  const resampled=new Float64Array(STEP);
  for(let j=0;j<=RADII;j++) {
    const x=Math.max(0,Math.min(RADII,(j*end/RADII-near)*RADII/(far-near)));
    const k=Math.min(RADII-1,Math.floor(x)),f=x-k;
    for(let i=0;i<BANDS;i++)resampled[j*BANDS+i]=(1-f)*direct[k*BANDS+i]+f*direct[(k+1)*BANDS+i];
  }
  const azimuth=s.sunAzDeg*DEG,vertical=lookup.g.radius+observer[1];
  function coordinate(horizontal:number,y:number,az:number) {
    const dx=p[0]-Math.sin(az+azimuth)*horizontal,dy=p[1]-(y-vertical),dz=p[2]+Math.cos(az+azimuth)*horizontal;
    const px=dy*sun[2]-dz*sun[1],py=dz*sun[0]-dx*sun[2],pz=dx*sun[1]-dy*sun[0];
    return Math.min(RADII,Math.sqrt(px*px+py*py+pz*pz)*RADII/end);
  }
  return {direct:resampled,diffuse,coordinate,gasH:lookup.g.gasH};
}

export function eclipseWeights(field:EclipseField,x:number,h:number,direct:Float64Array,diffuse:Float64Array) {
  const i=Math.min(RADII-1,Math.floor(x)),u=x-i;
  const sigma=h/field.gasH,z=lowerIndex(LEVELS,sigma);
  const v=Math.max(0,Math.min(1,(sigma-LEVELS[z])/(LEVELS[z+1]-LEVELS[z])));
  const a=i*BANDS,b=z*STEP+a,c=b+STEP,k=field.diffuse;
  for(let j=0;j<BANDS;j++){
    direct[j]=(1-u)*field.direct[a+j]+u*field.direct[a+BANDS+j];
    diffuse[j]=(1-v)*((1-u)*k[b+j]+u*k[b+BANDS+j])+v*((1-u)*k[c+j]+u*k[c+BANDS+j]);
  }
}

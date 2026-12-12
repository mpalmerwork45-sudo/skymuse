/**
 * Indirect light crossing the planetary shadow.
 *
 * In a horizontally uniform atmosphere the mean intensity depends on radius
 * and local solar elevation. Trace incoming characteristics at each height.
 * The first order sees the actual stellar beam, including its curved path.
 * For subsequent orders an isotropic source lets the same ray weights act
 * on the previous mean intensity. A separate boundary row integrates the
 * downward flux divided by pi for diffuse surface reflection.
 */
import type { WorldSpec } from './worlds';
import { BANDS, NM } from './spectrum';
import { DEG, densities, type Column, type ColumnLookup } from './geometry';
import { minimumEscapeElevation, refractiveIndex, traceRefractedRay } from './refraction';
import { opticalDepth, type SkyState } from './atmosphere';
import { lineAtRow, lineRow } from './absorption';
import { HALF_MU, HALF_WEIGHTS } from './ordinates';
import { lowerIndex } from './sampling';

const PI = Math.PI;
const HEIGHTS = [0, .1, .25, .5, .8, 1.15, 1.55, 2, 2.6, 3.3, 4.1, 5, 6, 7.2, 8.6, 10.2, 12];
const BOUNDARY = HEIGHTS.length, ROWS = BOUNDARY+1;
// One unit in elevation is the angular distance sqrt(H/R) travelled in
// crossing about one scale height near the apparent limb.
const RES = 4, ZERO = 11*RES, N = ZERO+4*RES+1;
const STRIDE = N*BANDS;


function quadrature(horizon:number) {
  const rays:{mu:number,weight:number}[]=[];
  // Split at the apparent limb and at the local horizontal. Cluster rays
  // at grazing incidence where the illumination changes most rapidly.
  function range(a:number,b:number,quadratic:boolean) {
    // Eight-point Gauss–Legendre for each of the three smooth intervals.
    for(let i=0;i<HALF_MU.length;i++) {
      const x=HALF_MU[i];
      rays.push({mu:a+(b-a)*(quadratic?x*x:x),
        weight:Math.abs(b-a)*HALF_WEIGHTS[i]*(quadratic?2*x:1)});
    }
  }
  range(0,1,true);
  if(horizon<0)range(horizon,0,false);
  range(horizon,-1,true);
  return rays;
}

export interface TwilightField {
  step:number;
  scaleHeight:number;
  mean:Float64Array;
  // Trace-free second moments of the incoming first order. The horizontal
  // x-axis points toward the light, y is radial, and zz = -xx - yy.
  xx:Float64Array;
  yy:Float64Array;
  xy:Float64Array;
}

type Transfer = {source:number, shift:number, coefficient:Float64Array};
export function solveTwilight(w:WorldSpec,s:SkyState,lookup:ColumnLookup,rho:Float64Array,
                              radialSteps=12,azimuths=10,orders=12):TwilightField {
  const cosines=Array.from({length:azimuths},(_,i)=>Math.cos((i+.5)*PI/azimuths));
  const g=lookup.g, step=Math.sqrt(g.gasH/g.radius)/RES;
  const spectralPhase=!!w.aerosol.gRGB;
  const optics=s.optics, single=new Float64Array(ROWS*STRIDE);
  const xx=new Float64Array(single.length),yy=new Float64Array(single.length),xy=new Float64Array(single.length);
  const links:Transfer[][]=[];
  const sinE=Array.from({length:N},(_,i)=>Math.sin((i-ZERO)*step));
  const cosE=Array.from({length:N},(_,i)=>Math.cos((i-ZERO)*step));
  const weight=new Float64Array(BANDS),mol=new Float64Array(BANDS);
  const haze=new Float64Array(BANDS),cloud=new Float64Array(BANDS);
  const isotropic=new Float64Array(BANDS),lineMid=new Float64Array(BANDS);
  const direct=new Float64Array(BANDS*(Math.ceil(PI/step)+2));
  const hg=(cos:number,g:number)=>{const t=1+g*g-2*g*cos;return (1-g*g)/(t*Math.sqrt(t));};
  for(let z=0;z<ROWS;z++) {
    const h0=z===BOUNDARY?0:HEIGHTS[z]*g.gasH;
    const r0=g.radius+h0, gain=refractiveIndex(g,h0)**2;
    const local=new Map<number,Transfer>();
    function connect(source:number,shift:number,factor:number) {
      if(factor<=0||Math.abs(shift)>=N)return;
      const key=source*2*N+shift;
      let link=local.get(key);
      if(!link) {
        link={source,shift,coefficient:new Float64Array(BANDS)};
        local.set(key,link);
      }
      for(let i=0;i<BANDS;i++)link.coefficient[i]+=weight[i]*factor;
    }
    for(const {mu,weight:dmu} of quadrature(minimumEscapeElevation(g,r0))) {
      if(z===BOUNDARY&&mu<=0)continue;
      const dOmega=dmu*(z===BOUNDARY?2*mu:.5)/cosines.length;
      const ray=traceRefractedRay(g,[0,r0,0],[Math.sqrt(1-mu*mu),mu,0],radialSteps);
      const attenuation=new Float64Array(BANDS).fill(1);
      let gasBefore=0;
      // The ground is the final radiance source on rays hitting the surface.
      for(let j=0;j<ray.nodes.length+Number(ray.ground);j++) {
        const node=ray.nodes[j],ground=!node;
        const h=ground?0:node.h;
        const p=ground?ray.exitPoint:node.p;
        const d=ground?ray.exitDirection:node.direction;
        const sinArc=p[0]/(g.radius+h),cosArc=p[1]/(g.radius+h);
        const z1=ground?BOUNDARY:lowerIndex(HEIGHTS,h/g.gasH);
        const f=ground?0:Math.min(1,(h/g.gasH-HEIGHTS[z1])/(HEIGHTS[z1+1]-HEIGHTS[z1]));
        const dc:Column=[0,0,0,0,0];
        if(node)for(const sample of node.samples) {
          const density=densities(g,sample.height);
          for(let i=0;i<5;i++)dc[i]+=sample.ds*density[i];
        }
        const gainRatio=gain/refractiveIndex(g,h)**2;
        for(let i=0;i<BANDS;i++) {
          let k=dOmega*gainRatio*attenuation[i];
          if(ground)weight[i]=k*rho[i];
          else {
            const tau=opticalDepth(optics,i,dc,gasBefore);
            k*=tau>1e-9?-Math.expm1(-tau)/tau:1-tau/2;
            attenuation[i]*=Math.exp(-tau);
            mol[i]=k*dc[0]*optics.rayleigh[i];
            haze[i]=k*dc[1]*optics.aerosol[i];
            cloud[i]=k*dc[3]*optics.cloud[i];
            weight[i]=mol[i]+haze[i]+cloud[i];
            isotropic[i]=mol[i]*optics.rayleighIsotropic[i];
            mol[i]-=isotropic[i];
          }
        }
        const gasMid=gasBefore+.5*dc[0];
        gasBefore+=dc[0];
        // Precompute the unscattered boundary condition for this altitude.
        // The fine grid brackets the rapidly moving direct-beam shadow.
        const angleStep=step/2;
        const low=Math.floor(-Math.acos(g.radius/(g.radius+h))/angleStep)-Math.ceil(3*DEG/angleStep);
        const max=Math.ceil((Math.asin(sinArc)+4*RES*step)/angleStep)+1;
        const {lines,extinction}=optics;
        const row=lineRow(gasMid);
        for(let i=0;i<BANDS;i++)lineMid[i]=lines.active[i]?lineAtRow(lines.depth,i,row):0;
        let first=max+1;
        for(let a=low;a<=max;a++) {
          const e=a*angleStep;
          const beam=lookup.sampleLight([0,g.radius+h,0],[Math.cos(e),Math.sin(e),0]);
          if(!beam){direct.fill(0,(a-low)*BANDS,(a-low+1)*BANDS);continue;}
          const scale=beam.focusing*(ground?Math.max(0,beam.direction[1])/PI:1);
          if(!scale){direct.fill(0,(a-low)*BANDS,(a-low+1)*BANDS);continue;}
          first=Math.min(a,first);
          const base=(a-low)*BANDS,c=beam.columns;
          const x=lineRow(gasMid+c[0]);
          for(let i=0;i<BANDS;i++){
            const t=extinction[i];
            let tau=t[0]*c[0]+t[1]*c[1]+t[2]*c[2]+t[3]*c[3]+t[4]*c[4];
            if(lines.active[i])tau+=lineAtRow(lines.depth,i,x)-lineMid[i];
            direct[base+i]=scale*Math.exp(-tau);
          }
        }
        for(const cos of cosines) {
          const horizontal=Math.sqrt(1-mu*mu)*cos;
          const qxx=horizontal*horizontal-1/3,qyy=mu*mu-1/3,qxy=horizontal*mu;
          // In the thin shell the elevation increment for diffuse exchange
          // is evaluated at the terminator. Retain exact geometry for the
          // direct source, which has a much more abrupt shadow.
          const shift=Math.asin(sinArc*cos)/step;
          const ix=Math.floor(shift),u=shift-ix;
          connect(z1,ix,(1-u)*(1-f));connect(z1,ix+1,u*(1-f));
          if(f>0){connect(z1+1,ix,(1-u)*f);connect(z1+1,ix+1,u*f);}
          for(let y=Math.max(0,ZERO+Math.floor(first/2-shift)-2);y<N;y++) {
            const e=Math.asin(cosArc*sinE[y]+sinArc*cos*cosE[y]);
            const x=e/angleStep-low;
            if(x<Math.max(0,first-1-low)||x>=max-low)continue;
            const l=Math.floor(x),v=x-l,base=l*BANDS,to=z*STRIDE+y*BANDS;
            const dot=d[1]*sinE[y]+d[0]*cos*cosE[y];
            const dipole=.75*(1+dot*dot);
            const aerosol=hg(dot,w.aerosol.g),condensate=hg(dot,w.clouds.g);
            for(let i=0;i<BANDS;i++) {
              const beam=(1-v)*direct[base+i]+v*direct[base+BANDS+i];
              const phase=ground?weight[i]:(mol[i]*dipole+isotropic[i]+cloud[i]*condensate
                +haze[i]*(spectralPhase?hg(dot,optics.aerosolG[i]):aerosol))/(4*PI);
              const value=phase*beam;
              single[to+i]+=value;
              xx[to+i]+=qxx*value;
              yy[to+i]+=qyy*value;
              xy[to+i]+=qxy*value;
            }
          }
        }
      }
    }
    links.push([...local.values()].filter(link=>link.coefficient.some(c=>c>1e-11)));
  }
  // Fixed-point source iteration. All coefficients are nonnegative. The
  // unilluminated lower edge has zero incoming light and the day edge uses
  // the closest illuminated sample.
  let mean=single.slice(), next=single.slice();
  for(let order=2;order<=orders;order++) {
    next.set(single);
    for(let z=0;z<ROWS;z++)for(const {source,shift,coefficient} of links[z]) {
      for(let y=Math.max(0,-shift);y<N;y++) {
        const from=source*STRIDE+Math.min(N-1,y+shift)*BANDS,to=z*STRIDE+y*BANDS;
        for(let i=0;i<BANDS;i++)next[to+i]+=coefficient[i]*mean[from+i];
      }
    }
    [mean,next]=[next,mean];
  }
  const trim=(v:Float64Array)=>v.subarray(0,BOUNDARY*STRIDE);
  return {step,scaleHeight:g.gasH,mean:trim(mean),xx:trim(xx),yy:trim(yy),xy:trim(xy)};
}

// The standard terrestrial solution can be built offline. Its key excludes
// the incident spectrum, radius and direction of the light. Illumination
// remains linear in irradiance and is applied independently to every band.
export function twilightKey(w:WorldSpec,s:SkyState,lookup:ColumnLookup) {
  return JSON.stringify(['twilight-v1',HEIGHTS,RES,ZERO,N,BANDS,lookup.g,w.gases,w.pressureBar,
    w.molarMass,w.gravityMs2,w.temperatureK,w.aerosol,w.clouds,w.surfaceColor,w.groundAlbedo,
    w.ozoneDU,s.aerosolScale,s.absorptionOn,...(w.traceAbsorption?[w.traceAbsorption]:[])],(_,v)=>typeof v==='number'?Number(v.toPrecision(12)):v);
}

type Cache = {key:string,field:TwilightField};
let standard:Cache|undefined,cached:Cache|undefined;
/** Log-encoded positive means with three signed fractional quadrupoles.
 * A missing or stale asset falls back to solving the current atmosphere. */
export function loadTwilight(bytes:Uint8Array) {
  const end=bytes.indexOf(10);
  const size=BOUNDARY*STRIDE;
  if(end<0||bytes.length-end-1!==size*5)return false;
  const key=new TextDecoder().decode(bytes.subarray(0,end));
  const [version,,,,,,geometry]=JSON.parse(key);
  if(version!=='twilight-v1'||!(geometry?.gasH>0&&geometry?.radius>0))return false;
  const mean=new Float64Array(size),xx=new Float64Array(size),yy=new Float64Array(size),xy=new Float64Array(size);
  for(let j=0;j<size;j++) {
    const k=end+1+5*j,code=bytes[k]*256+bytes[k+1];
    const value=code?2**((code-65535)/1024):0;
    mean[j]=value;
    xx[j]=value*(bytes[k+2]-128)/180;
    yy[j]=value*(bytes[k+3]-128)/180;
    xy[j]=value*(bytes[k+4]-128)/180;
  }
  const scaleHeight=geometry.gasH,step=Math.sqrt(scaleHeight/geometry.radius)/RES;
  standard={key,field:{mean,xx,yy,xy,step,scaleHeight}};
  return true;
}

const ramp=(a:number,b:number,v:number)=>{
  const t=Math.min(1,Math.max(0,(v-a)/(b-a)));
  return t*t*(3-2*t);
};
export function twilightField(w:WorldSpec,s:SkyState,lookup:ColumnLookup,rho:Float64Array,useTable=true) {
  const g=lookup.g;
  const unit=Math.sqrt(g.gasH/g.radius);
  const depression=-s.sunElevDeg*DEG/unit;
  const i=NM.indexOf(550);
  const depth=s.optics.rayleigh[i]+s.optics.aerosol[i]+s.optics.cloud[i];
  // Use the thin-shell approximation only in a clear, weakly scattering
  // atmosphere. Thick or strongly refractive profiles keep the local solve.
  const mix=ramp(1,2.5,depression)*(1-ramp(9,11,depression))
    *(1-ramp(.4,.8,depth))*(1-ramp(.045,.07,unit))*(1-ramp(2,4,s.starAngularDeg));
  if(!mix||!depth||w.temperatureK>650||g.top/g.radius>.15||g.top>g.gasH*40||minimumEscapeElevation(g,g.radius)>0)return;
  const key=twilightKey(w,s,lookup);
  if(useTable&&standard?.key===key)return {field:broaden(standard.field,s.starAngularDeg*DEG/2),mix};
  if(cached?.key!==key)cached={key,field:solveTwilight(w,s,lookup,rho)};
  return {field:broaden(cached.field,s.starAngularDeg*DEG/2),mix};
}

// Integrate the extended disc over elevation. A central three-point rule
// preserves the variance of a circular uniform emitter, radius squared / 4.
function broaden(field:TwilightField,radius:number):TwilightField {
  const r=radius/field.step, offset=Math.max(1,Math.ceil(r/Math.SQRT2));
  const f=r*r/(8*offset*offset);
  const filter=(array:Float64Array)=>{
    const out=new Float64Array(BOUNDARY*STRIDE);
    for(let z=0;z<BOUNDARY;z++)for(let y=0;y<N;y++) {
      const a=z*STRIDE+Math.max(0,y-offset)*BANDS,b=z*STRIDE+Math.min(N-1,y+offset)*BANDS;
      const at=z*STRIDE+y*BANDS;
      for(let i=0;i<BANDS;i++)out[at+i]=array[at+i]*(1-2*f)+f*(array[a+i]+array[b+i]);
    }
    return out;
  };
  return {...field,mean:filter(field.mean),xx:filter(field.xx),yy:filter(field.yy),xy:filter(field.xy)};
}

/** Add indirect radiance at one point on the observer ray. The final
 * molecular scatter of once-scattered light uses its full dipole phase
 * function, the contraction of the ray with the incident second moment. */
export function addTwilight(field:TwilightField,h:number,elevation:number,vx:number,vy:number,
                            weights:Float64Array,rayleigh:Float64Array,out:Float64Array) {
  const x=Math.min(N-1,ZERO+elevation/field.step);
  if(x<=0)return;
  const y=Math.min(N-2,Math.floor(x)),u=x-y;
  const height=h/field.scaleHeight;
  const z=lowerIndex(HEIGHTS,height),f=Math.min(1,(height-HEIGHTS[z])/(HEIGHTS[z+1]-HEIGHTS[z]));
  const a=z*STRIDE+y*BANDS,b=a+STRIDE;
  const zz=1-vx*vx-vy*vy,sx=vx*vx-zz,sy=vy*vy-zz,sxy=2*vx*vy;
  function sample(array:Float64Array,i:number) {
    const lo=(1-u)*array[a+i]+u*array[a+BANDS+i];
    const hi=(1-u)*array[b+i]+u*array[b+BANDS+i];
    return (1-f)*lo+f*hi;
  }
  for(let i=0;i<BANDS;i++) {
    const anisotropy=sx*sample(field.xx,i)+sy*sample(field.yy,i)+sxy*sample(field.xy,i);
    out[i]+=weights[i]*sample(field.mean,i)+.75*rayleigh[i]*anisotropy;
  }
}

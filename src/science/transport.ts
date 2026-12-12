import type { WorldSpec } from './worlds';
import { computeSky, opticalDepth, type SkyOptions, type SkyState } from './atmosphere';
import { BANDS, NM, CIE, reflectance, rgb, planck, type Vec3 } from './spectrum';
import { atmosphereGeometry, ColumnLookup, direction, azElev, dot, length, raySegments, verticalColumn, heightGrid, DEG, type Column } from './geometry';
import { solveOrdinates, addDiffuse, azimuthOrders, type DiffuseField, type OpticalLayer } from './ordinates';
import { emittingLayer, solveLayers } from './twoStream';
import { scotopic } from './vision';
import { eclipseField, eclipseWeights, type EclipseField } from './eclipse';
import { incidentDisc } from './disc';
import { layerTemperature, overhead } from './vertical';
import { refractiveIndex } from './refraction';
import { lineAtRow, lineDepth, lineRow } from './absorption';
import { nightWeights, nightRadiance, hasPioneer, meanIncidentSky } from './nightSky';
import { glowStrip } from './airglow';
import { addTwilight, twilightField } from './twilight';

export const phaseR = (cos: number, isotropic = 0) =>
  ((1 - isotropic) * 3 * (1 + cos*cos) + 4 * isotropic) / (16 * Math.PI);
export function phaseHG(cos:number,g:number) {
  const d=1+g*g-2*g*cos;
  return (1-g*g)/(4*Math.PI*d*Math.sqrt(d));
}
export interface TransportResult {
  width:number; height:number;
  /** Linear photopic RGB plus independent scotopic luminance in alpha. */
  radiance:Float32Array; columns:Float32Array;
  fullAzimuth:boolean;
  /** Transmitted celestial background. Scattered light is already in radiance. */
  background?: {pixels:Float32Array;width:number;height:number;lux:number;scatteredLux:number};
  groundLights:{direction:Vec3;radiusRad:number;rgb:Vec3;scotopic:number}[];
  meanScotopic:number;groundScotopic:number;groundDiffuseScotopic:number;
  diffuseRGB:Vec3; groundRGB:Vec3; groundDirectRGB:Vec3; groundDiffuseRGB:Vec3;
  lux:number; diffuseLux:number; meanLuminance:number; diffuseSpectrum:Float64Array;
  /** Zenith spectral radiance in W m⁻² sr⁻¹ nm⁻¹ for reference checks. */
  zenithSpectrum:Float64Array;
  /** Downwelling flux from the angularly approximate two-stream solution. */
  twoStreamLux:number; elapsedMs:number;
  singleLux:number; multipleLux:number; airglowLux:number;
}
export interface Quality {width:number;height:number;steps:number;layers:number;discSamples:number;}
export const STANDARD:Quality={width:64,height:40,steps:48,layers:128,discSamples:24};

let geometryCache: {key:string;lookup:ColumnLookup}|undefined;
export function getLookup(w:WorldSpec,refractionOn=true):ColumnLookup {
  const g=atmosphereGeometry(w,refractionOn),key=JSON.stringify(g);
  if(geometryCache?.key!==key) geometryCache={key,lookup:new ColumnLookup(g)};
  return geometryCache!.lookup;
}

/** Logarithmic mean of beam transmissions, exact in a constant-opacity layer. */
function beamMean(a:number,b:number):number {
  if(Math.abs(a-b)<1e-5) return Math.exp(-(a+b)/2);
  return (Math.exp(-a)-Math.exp(-b))/(b-a);
}

export function diffuseProfile(w:WorldSpec,s:SkyState,lookup:ColumnLookup,n:number,thermalOn=true,angularOn=true,topRadiance?:Float64Array) {
  const g=lookup.g, heights=heightGrid(g,0,n+1);
  const sun=topRadiance?[]:incidentDisc(direction(0,s.sunElevDeg),s.starAngularDeg*DEG/2,s.starAngularDeg>2?64:12,s.solarLimb);
  const columns=Array.from(heights,h=>sun.map(q=>lookup.sampleLight([0,g.radius+Math.max(.001,h),0],q.dir)));
  const rho=reflectance(w.surfaceColor,w.groundAlbedo);
  const down:Float64Array[]=[],fields:(DiffuseField|null)[]=[];
  const middle=heights.slice(0,-1).map((h,i)=>(h+heights[i+1])/2);
  const temperature=middle.map(h=>layerTemperature(w,h));
  let orders=1;
  // The four sub-rays used at a layer straddling the shadow are geometric.
  // Evaluate each set once, independent of wavelength.
  const subRays=heights.slice(0,-1).map((h,j)=>sun.map((beam,k)=>
    (columns[j][k]&&columns[j+1][k])?null:Array.from({length:4},(_,l)=>
      lookup.sampleLight([0,g.radius+h+(l+.5)/4*(heights[j+1]-h),0],beam.dir))));
  const vertical=heights.slice(0,-1).map((h,j)=>verticalColumn(g,h,heights[j+1]));
  for(let i=0;i<BANDS;i++) {
    const layers=[], angular:OpticalLayer[]=[];
    for(let j=0;j<heights.length-1;j++) {
      const c=vertical[j];
      const tau=opticalDepth(s.optics,i,c,overhead(g,heights[j+1]));
      const tr=s.optics.rayleigh[i]*c[0],tm=s.optics.aerosol[i]*c[1],tc=s.optics.cloud[i]*c[3],scat=tr+tm+tc;
      const asym=scat>0?(tm*s.optics.aerosolG[i]+tc*w.clouds.g)/scat:0;
      let source=0,muWeighted=0;
      for(let k=0;k<sun.length;k++) {
        const a=columns[j][k],b=columns[j+1][k];
        const ta=a?opticalDepth(s.optics,i,a.columns):1e5,tb=b?opticalDepth(s.optics,i,b.columns):1e5;
        // For a layer straddling the planetary shadow, integrate its lit fraction
        // with midpoint rays instead of smearing the occulted endpoint.
        let mean=beamMean(ta,tb)*((a?.focusing??0)+(b?.focusing??0))/2;
        let apparentMu=((a?.direction[1]??0)+(b?.direction[1]??0))/2;
        if(!a || !b) {
          mean=0;let muNumerator=0;
          for(const cc of subRays[j][k]!) {
            if(cc){const light=cc.focusing*Math.exp(-opticalDepth(s.optics,i,cc.columns))/4;mean+=light;muNumerator+=light*cc.direction[1];}
          }
          apparentMu=mean>0?muNumerator/mean:0;
        }
        const q=s.spectrum[i]*sun[k].weight*(sun[k].limb?.[i]??1)*mean*scat;
        source+=q; muWeighted+=q*apparentMu;
      }
      const forward=source>0 ? .5*(1+asym*muWeighted/source):.5;
      const thermal=thermalOn?2*Math.PI*refractiveIndex(g,middle[j])**2*planck(NM[i],temperature[j])*Math.max(0,tau-scat):0;
      angular.push({tau,rayleigh:tr,aerosol:tm,cloud:tc,beam:scat>0?source/scat:0,mu:source>0?muWeighted/source:0,
        thermal:tau>0?thermal/(2*Math.PI*tau):0});
      layers.push(emittingLayer(tau,tau>0?scat/tau:0,asym,source*(1-forward)+thermal,source*forward+thermal));
    }
    const ground=rho[i]*s.directSpectrum[i]+(thermalOn?Math.PI*(1-rho[i])*refractiveIndex(g,0)**2*planck(NM[i],w.temperatureK):0);
    const f=solveLayers(layers,rho[i],ground,Math.PI*(topRadiance?.[i]??0));
    down.push(f.down);
    const hasScattering=s.optics.rayleigh[i]+s.optics.aerosol[i]+s.optics.cloud[i]>0;
    const illuminated=angular.some(layer=>layer.beam>0);
    if(!angularOn||!hasScattering||(!illuminated&&!topRadiance?.[i]&&ground===0&&!angular.some(layer=>layer.thermal>0))) {
      fields.push(null);
      continue;
    }
    const bandOrders=illuminated&&Math.abs(s.sunElevDeg)<89.9999 ? Math.max(
      azimuthOrders(s.optics.aerosol[i],s.optics.aerosolG[i]),
      azimuthOrders(s.optics.cloud[i],w.clouds.g)) : 1;
    orders=Math.max(orders,bandOrders);
    fields.push(solveOrdinates(angular,middle,rho[i],ground,s.optics.rayleighIsotropic[i],s.optics.aerosolG[i],w.clouds.g,bandOrders,topRadiance?.[i]));
  }
  return {fields,orders,down,rho};
}

/** Integrate a cell's solid angle and horizontal projection on the mirrored half-sky. */
export function hemisphereCellWeights(x:number,width:number,sinLower:number,sinUpper:number) {
  // The samples at 0 and pi have half a cell on the stored half-sky.
  // Reflection across the source meridian accounts for the other half-sky.
  const halfCell = x === 0 || x === width - 1;
  const azimuthSpan = (halfCell ? Math.PI : 2 * Math.PI) / (width - 1);
  const solidAngle = azimuthSpan * (sinUpper - sinLower);
  return {solidAngle, projectedAngle: solidAngle * (sinUpper + sinLower) / 2};
}

type DiffuseProfile = ReturnType<typeof diffuseProfile>;
type Disc = ReturnType<typeof incidentDisc>;
type ViewRay = ReturnType<typeof raySegments>;

interface ViewCell {
  radiusOffset:number;
  height:number;
  dx:number;
  dy:number;
  gasMid:number;
  dipole:Float64Array;
  isotropic:Float64Array;
  particles:Float64Array;
  cloud:Float64Array;
  lineMid:Float64Array;
  altitude:number;
  angular?:Float64Array;
  indirect?:Float64Array;
  indirectRayleigh?:Float64Array;
}

/** Rotation around the local vertical leaves the observer path, extinction,
 * diffuse angular coefficients and thermal source unchanged. Compute those just
 * once per elevation, leaving the solar path and phase for each azimuth. */
function prepareView(w:WorldSpec,s:SkyState,lookup:ColumnLookup,profile:DiffuseProfile|null,
                     ray:ViewRay,thermalOn:boolean,twilightMix:number,eclipse?:EclipseField) {
  const cells:ViewCell[]=[],background=new Float64Array(BANDS),multiple=new Float64Array(BANDS*(profile?.orders??1));
  if(!profile)return {cells,background,multiple};
  const optics=s.optics,atten=new Float64Array(BANDS).fill(1);
  const blackbody=!w.densityProfile&&thermalOn?Float64Array.from(NM,nm=>planck(nm,w.temperatureK)):undefined;
  let gasBefore=0;
  for(const seg of ray.segments) {
    const dc=seg.density.map(d=>d*seg.ds) as Column;
    const gasMid=gasBefore+.5*dc[0];
    const index2=refractiveIndex(lookup.g,seg.h)**2,rayGain=s.refraction.gain/index2;
    const mu=dot(seg.p,seg.direction)/length(seg.p);
    const cell:ViewCell={
      radiusOffset:seg.p[0],height:seg.p[1],altitude:seg.h,dx:seg.direction[0],dy:seg.direction[1],gasMid,
      angular:eclipse?new Float64Array(multiple.length):undefined,
      indirect:twilightMix?new Float64Array(BANDS):undefined,
      indirectRayleigh:twilightMix?new Float64Array(BANDS):undefined,
      dipole:new Float64Array(BANDS),isotropic:new Float64Array(BANDS),
      particles:new Float64Array(BANDS),cloud:new Float64Array(BANDS),lineMid:new Float64Array(BANDS),
    };
    const temperature=layerTemperature(w,seg.h);
    let scattering=false;
    for(let i=0;i<BANDS;i++) {
      if(atten[i]<1e-14)continue;
      const tau=opticalDepth(optics,i,dc,gasBefore);
      const tr=optics.rayleigh[i]*dc[0],tm=optics.aerosol[i]*dc[1],tc=optics.cloud[i]*dc[3],total=tr+tm+tc;
      const thermal=thermalOn&&tau>total?(tau-total)*index2*(blackbody?.[i]??planck(NM[i],temperature)):0;
      const integral=tau>1e-9?-Math.expm1(-tau)/tau:1-tau/2;
      const factor=rayGain*atten[i]*integral;
      const field=profile.fields[i];
      if(field&&total>0&&twilightMix<1)addDiffuse(field,seg.h,mu,tr,tm,tc,factor*(1-twilightMix),cell.angular??multiple,i*profile.orders);
      background[i]+=factor*thermal;
      atten[i]*=Math.exp(-tau);
      if(total<=0||s.spectrum[i]===0)continue;
      scattering=true;
      const beam=factor*s.spectrum[i],isotropic=optics.rayleighIsotropic[i];
      if(cell.indirect)cell.indirect[i]=twilightMix*total*beam;
      cell.dipole[i]=beam*tr*(1-isotropic);
      if(cell.indirectRayleigh)cell.indirectRayleigh[i]=twilightMix*cell.dipole[i];
      cell.isotropic[i]=beam*tr*isotropic/(4*Math.PI);
      cell.particles[i]=beam*tm;
      cell.cloud[i]=beam*tc;
      cell.lineMid[i]=lineDepth(optics.lines,i,gasMid);
    }
    if(scattering)cells.push(cell);
    gasBefore+=dc[0];
  }
  return {cells,background,multiple};
}

function singleScatter(w:WorldSpec,s:SkyState,lookup:ColumnLookup,cap:Disc,cells:ViewCell[],az:number,
                       multiple:Float64Array,orders:number,eclipse?:EclipseField) {
  const L=new Float64Array(BANDS),east=Math.sin(az),south=-Math.cos(az);
  const {extinction,lines,aerosolG}=s.optics;
  const spectralPhase=!!w.aerosol.gRGB;
  const direct=eclipse?new Float64Array(BANDS):null,diffuse=new Float64Array(BANDS);
  for(const cell of cells) {
    if(eclipse&&direct&&cell.angular) {
      const x=eclipse.coordinate(cell.radiusOffset,cell.height,az);
      eclipseWeights(eclipse,x,cell.altitude,direct,diffuse);
      for(let i=0;i<BANDS;i++)for(let m=0;m<orders;m++)multiple[i*orders+m]+=cell.angular[i*orders+m]*diffuse[i];
    }
    const p:Vec3=[east*cell.radiusOffset,cell.height,south*cell.radiusOffset];
    const tangent:Vec3=[east*cell.dx,cell.dy,south*cell.dx];
    for(const beam of cap) {
      const light=lookup.sampleLight(p,beam.dir);
      if(!light)continue;
      const mu=dot(tangent,light.direction),dipole=phaseR(mu);
      const aerosol=phaseHG(mu,w.aerosol.g),cloud=phaseHG(mu,w.clouds.g);
      const c=light.columns,factor=beam.weight*light.focusing;
      const row=lineRow(c[0]+cell.gasMid);
      for(let i=0;i<BANDS;i++) {
        const t=extinction[i];
        let tau=t[0]*c[0]+t[1]*c[1]+t[2]*c[2]+t[3]*c[3]+t[4]*c[4];
        if(lines.active[i])tau+=lineAtRow(lines.depth,i,row)-cell.lineMid[i];
        const phase=cell.dipole[i]*dipole+cell.isotropic[i]+cell.cloud[i]*cloud
          +cell.particles[i]*(spectralPhase?phaseHG(mu,aerosolG[i]):aerosol);
        L[i]+=phase*factor*(beam.limb?.[i]??1)*(direct?direct[i]:1)*Math.exp(-tau);
      }
    }
  }
  return L;
}

function integrateLight(w:WorldSpec,s:SkyState,quality:Quality,thermalOn:boolean):TransportResult {
  const start=performance.now(),opts=s,lookup=getLookup(w,opts.refractionOn!==false),g=lookup.g;
  const {height,steps,layers}=quality,p:Vec3=[0,w.radiusKm+(opts.observerHeightKm??.0017),0];
  const only=s.airglow==='only', emitThermal=thermalOn&&!only;
  const rho=reflectance(w.surfaceColor,w.groundAlbedo);
  // The angular field describes the unobscured atmosphere. Apply the
  // projected shadow along each ray. Actual ground light is kept separately.
  const full=!only&&s.shadow?.bodies.length?computeSky(w,{...s,shadow:undefined,illuminants:undefined}):s;
  const eclipse=only?undefined:eclipseField(w,s,lookup,rho,full);
  const width=eclipse?2*(quality.width-1)+1:quality.width;
  const illuminated=eclipse?{...s,directSpectrum:full.directSpectrum}:s;
  const twilight=only?undefined:twilightField(w,s,lookup,rho);
  const profile=only?null:diffuseProfile(w,illuminated,lookup,layers,emitThermal,twilight?.mix!==1);
  const sun=opts.sunElevDeg*DEG;
  const cap=incidentDisc(direction(0,opts.sunElevDeg),s.starAngularDeg*DEG/2,
    s.starAngularDeg>2?quality.discSamples:8,s.solarLimb);
  const radiance=new Float32Array(width*height*4),columns=new Float32Array(height*8);
  const diffuseSpectrum=new Float64Array(BANDS),zenithSpectrum=new Float64Array(BANDS);
  let meanLuminance=0,meanScotopic=0,singleLux=0,multipleLux=0,airglowLux=0;
  for(let y=0;y<height;y++) {
    // Quadratically concentrated samples at the horizon, with endpoints included.
    const elevation=(y/(height-1))**2*Math.PI/2;
    const ray=raySegments(g,p,[Math.cos(elevation),Math.sin(elevation),0],steps);
    const total:Column=[0,0,0,0,0];
    for(const q of ray.segments) for(let k=0;k<total.length;k++) total[k]+=q.density[k]*q.ds;
    columns.set(total.slice(0,4),y*4);
    columns[(height+y)*4]=total[4];
    const glow=thermalOn?glowStrip(w,s,lookup,elevation,total):null;
    const lo=y===0?0:((y-.5)/(height-1))**2*Math.PI/2;
    const hi=y===height-1?Math.PI/2:((y+.5)/(height-1))**2*Math.PI/2;
    const sinLower=Math.sin(lo),sinUpper=Math.sin(hi);
    const {cells,background,multiple}=prepareView(w,s,lookup,profile,ray,emitThermal,twilight?.mix??0,eclipse);
    for(let x=0;x<width;x++) {
      const az=x/(width-1)*Math.PI*(eclipse?2:1);
      const orders=profile?.orders??1;
      if(eclipse)multiple.fill(0);
      const L1=singleScatter(w,s,lookup,cap,cells,az,multiple,orders,eclipse),L=background.slice();
      const Lm=new Float64Array(BANDS);
      for(let m=0;m<orders;m++) {
        const scale=Math.cos(az*m);
        for(let i=0;i<BANDS;i++) Lm[i]+=scale*multiple[i*orders+m];
      }
      if(twilight)for(const cell of cells) {
        const mu=(cell.height*Math.sin(sun)+cell.radiusOffset*Math.cos(az)*Math.cos(sun))/(g.radius+cell.altitude);
        const vy=(cell.height*cell.dy+cell.radiusOffset*cell.dx)/(g.radius+cell.altitude);
        const vx=(cell.dy*Math.sin(sun)+cell.dx*Math.cos(az)*Math.cos(sun)-vy*mu)/Math.sqrt(Math.max(1e-12,1-mu*mu));
        addTwilight(twilight.field,cell.altitude,Math.asin(Math.max(-1,Math.min(1,mu))),vx,vy,
          cell.indirect!,cell.indirectRayleigh!,Lm);
      }
      for(let i=0;i<BANDS;i++) {
        Lm[i]=Math.max(0,Lm[i]);
        L[i]+=L1[i]+Lm[i];
      }
      const emitted=glow?.(az,L)??0;
      if(y===height-1&&x===0)zenithSpectrum.set(L);
      const colour=rgb(L),offset=(y*width+x)*4;
      const rod=scotopic(L);
      radiance.set([...colour,rod],offset);
      const {solidAngle,projectedAngle}=hemisphereCellWeights(x,width,sinLower,sinUpper);
      meanScotopic+=rod*solidAngle/(2*Math.PI);
      airglowLux+=emitted*projectedAngle;
      for(let i=0;i<BANDS;i++) {
        diffuseSpectrum[i]+=L[i]*projectedAngle;
        singleLux+=L1[i]*CIE[i][1]*projectedAngle;
        multipleLux+=Lm[i]*CIE[i][1]*projectedAngle;
      }
      meanLuminance+=Math.max(0,L.reduce((n,l,i)=>n+l*CIE[i][1],0))*solidAngle/(2*Math.PI);
    }
  }
  const diffuseRGB=rgb(diffuseSpectrum),groundDirect=new Float64Array(BANDS),groundDiffuse=new Float64Array(BANDS);
  for(let i=0;i<BANDS;i++) {
    groundDirect[i]=rho[i]*s.directSpectrum[i]/Math.PI;
    groundDiffuse[i]=rho[i]*diffuseSpectrum[i]/Math.PI+(emitThermal?(1-rho[i])*s.refraction.gain*planck(NM[i],w.temperatureK):0);
  }
  const groundDirectRGB=rgb(groundDirect),groundDiffuseRGB=rgb(groundDiffuse);
  const groundDiffuseScotopic=scotopic(groundDiffuse),groundDirectScotopic=scotopic(groundDirect);
  const groundRGB=groundDirectRGB.map((v,i)=>v+groundDiffuseRGB[i]) as Vec3;
  const diffuseLux=diffuseSpectrum.reduce((a,v,i)=>a+v*CIE[i][1],0);
  const twoStreamLux=profile?.down.reduce((a,v,i)=>a+v[0]*CIE[i][1],0)??0;
  return {width,height,radiance,columns,diffuseRGB,groundRGB,groundDirectRGB,groundDiffuseRGB,
    meanScotopic,groundScotopic:groundDirectScotopic+groundDiffuseScotopic,groundDiffuseScotopic,
    fullAzimuth:!!eclipse,groundLights:[{direction:direction(s.sunAzDeg,s.sunElevDeg),radiusRad:s.starAngularDeg*DEG/2,rgb:groundDirectRGB,scotopic:groundDirectScotopic}],
    lux:s.directLux+diffuseLux,diffuseLux,diffuseSpectrum,zenithSpectrum,meanLuminance,twoStreamLux,singleLux,multipleLux,airglowLux,elapsedMs:performance.now()-start};
}

/** Sample an axisymmetric half-sky at an arbitrary azimuth and row coordinate. */
function componentPixel(t:TransportResult,azimuth:number,row:number,channel:number):number {
  const f=t.fullAzimuth?((azimuth/(2*Math.PI))%1+1)%1:Math.acos(Math.max(-1,Math.min(1,Math.cos(azimuth))))/Math.PI;
  const xx=f*(t.width-1),yy=row*(t.height-1);
  const x=Math.min(t.width-2,Math.floor(xx)),y=Math.min(t.height-2,Math.floor(yy)),u=xx-x,v=yy-y;
  const at=(x:number,y:number)=>t.radiance[(y*t.width+x)*4+channel];
  return (at(x,y)*(1-u)+at(x+1,y)*u)*(1-v)+(at(x,y+1)*(1-u)+at(x+1,y+1)*u)*v;
}

export function computeTransport(w:WorldSpec,opts:SkyOptions,quality:Quality=STANDARD):TransportResult {
  const start=performance.now(),s=computeSky(w,opts);
  // Transfer is linear in incoming light. Solve each axisymmetric illumination
  // separately, then rotate and add its field. Thermal emission is counted once.
  const parts=s.lights.map((light,index)=>{
    const [az,el]=azElev(light.direction);
    const spatial=index===0&&!!s.shadow?.bodies.length&&el>=-s.starAngularDeg;
    const obscured=index===0&&s.starTransmission<1&&!spatial;
    const spectrum=obscured?light.spectrum.map((v,i)=>v*s.starThroughput[i]):light.spectrum;
    const state={...s,solarLimb:index===0&&s.solarLimb,shadow:index===0?s.shadow:undefined,sunAzDeg:az,sunElevDeg:el,spectrum,directSpectrum:light.directSpectrum,directLux:light.directLux,starAngularDeg:2*light.radiusRad/DEG};
    return {azimuth:az*DEG,result:integrateLight(w,state,quality,index===0)};
  });
  const first=parts[0].result;
  if(s.nightFrame&&s.airglow!=='only'&&hasPioneer())addNaturalSky(w,s,first,quality);
  if(parts.length===1){first.elapsedMs=performance.now()-start;return first;}
  const width=first.fullAzimuth?first.width:2*(first.width-1)+1,height=first.height,radiance=new Float32Array(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const phi=2*Math.PI*x/(width-1)+parts[0].azimuth;
    for(let c=0;c<4;c++)radiance[(y*width+x)*4+c]=parts.reduce((sum,p)=>sum+componentPixel(p.result,phi-p.azimuth,y/(height-1),c),0);
  }
  const vector=(key:'diffuseRGB'|'groundRGB'|'groundDirectRGB'|'groundDiffuseRGB'):Vec3=>[0,1,2].map(c=>parts.reduce((sum,p)=>sum+p.result[key][c],0)) as Vec3;
  const scalar=(key:'lux'|'diffuseLux'|'meanLuminance'|'meanScotopic'|'groundScotopic'|'groundDiffuseScotopic'|'twoStreamLux'|'singleLux'|'multipleLux')=>parts.reduce((sum,p)=>sum+p.result[key],0);
  const diffuseSpectrum=Float64Array.from({length:BANDS},(_,i)=>parts.reduce((sum,p)=>sum+p.result.diffuseSpectrum[i],0));
  const zenithSpectrum=Float64Array.from({length:BANDS},(_,i)=>parts.reduce((sum,p)=>sum+p.result.zenithSpectrum[i],0));
  return {...first,zenithSpectrum,width,height,radiance,fullAzimuth:true,groundLights:parts.flatMap(p=>p.result.groundLights),diffuseSpectrum,
    meanScotopic:scalar('meanScotopic'),groundScotopic:scalar('groundScotopic'),groundDiffuseScotopic:scalar('groundDiffuseScotopic'),
    diffuseRGB:vector('diffuseRGB'),groundRGB:vector('groundRGB'),groundDirectRGB:vector('groundDirectRGB'),groundDiffuseRGB:vector('groundDiffuseRGB'),
    lux:scalar('lux'),diffuseLux:scalar('diffuseLux'),meanLuminance:scalar('meanLuminance'),twoStreamLux:scalar('twoStreamLux'),singleLux:scalar('singleLux'),multipleLux:scalar('multipleLux'),elapsedMs:performance.now()-start};
}

/** Solar neighbourhood sky. Keep the transmitted structure separate from
 * atmospheric radiance so that foreground bodies can occult it. The much
 * smoother redistributed light uses a flux-matched isotropic top boundary.
 */
function addNaturalSky(w:WorldSpec,s:SkyState,t:TransportResult,quality:Quality) {
  const frame=s.nightFrame!,lookup=getLookup(w,s.refractionOn!==false),g=lookup.g;
  const p:Vec3=[0,w.radiusKm+(s.observerHeightKm??.0017),0];
  const zero=new Float64Array(BANDS);
  const source={...s,spectrum:zero,directSpectrum:zero};
  const profile=diffuseProfile(w,source,lookup,quality.layers,false,true,meanIncidentSky(frame));
  const flux=new Float64Array(BANDS);
  let scatteredLux=0;
  for(let y=0;y<t.height;y++){
    const elevation=(y/(t.height-1))**2*Math.PI/2;
    const ray=raySegments(g,p,[Math.cos(elevation),Math.sin(elevation),0],quality.steps);
    const {multiple}=prepareView(w,source,lookup,profile,ray,false,0);
    const col=rgb(multiple),rod=scotopic(multiple);
    const lo=Math.max(0,(y-.5)/(t.height-1))**2*Math.PI/2;
    const hi=Math.min(1,(y+.5)/(t.height-1))**2*Math.PI/2;
    const omega=2*Math.PI*(Math.sin(hi)-Math.sin(lo));
    const projected=Math.PI*(Math.sin(hi)**2-Math.sin(lo)**2);
    for(let i=0;i<BANDS;i++){
      const light=multiple[i]*CIE[i][1];
      flux[i]+=multiple[i]*projected;
      if(y===t.height-1)t.zenithSpectrum[i]+=multiple[i];
      scatteredLux+=light*projected;
      t.meanLuminance+=light*omega/(2*Math.PI);
    }
    t.meanScotopic+=rod*omega/(2*Math.PI);
    for(let k=4*y*t.width;k<4*(y+1)*t.width;k+=4){
      for(let c=0;c<3;c++)t.radiance[k+c]+=col[c];
      t.radiance[k+3]+=rod;
    }
  }
  // A separate local texture sampled every 1.5 degrees in azimuth and
  // 1 degree in apparent elevation. Repeat north for continuous filtering.
  const width=241,height=91,pixels=new Float32Array(4*width*height);
  const spectrum=new Float64Array(BANDS),{forward,size,minElevation,gain}=s.refraction;
  for(let y=0;y<height;y++){
    const el=y*DEG;
    const pos=Math.sqrt((el-minElevation)/(Math.PI/2-minElevation))*(size-1);
    const j=Math.min(size-2,Math.floor(pos)),u=pos-j;
    if(forward[4*j+3]*(1-u)+forward[4*j+7]*u<.5)continue;
    const geometric=forward[4*j]*(1-u)+forward[4*j+4]*u;
    const ray=raySegments(g,p,[Math.cos(el),Math.sin(el),0],quality.steps);
    if(ray.ground)continue;
    const total:Column=[0,0,0,0,0];
    for(const seg of ray.segments)for(let k=0;k<5;k++)total[k]+=seg.density[k]*seg.ds;
    const tr=Float64Array.from({length:BANDS},(_,i)=>gain*Math.exp(-opticalDepth(s.optics,i,total)));
    const lower=Math.sin(Math.max(0,y-.5)*DEG),upper=Math.sin(Math.min(90,y+.5)*DEG);
    for(let x=0;x<width;x++){
      const weights=nightWeights(frame,direction(x*360/(width-1),geometric/DEG));
      const {solidAngle,projectedAngle}=hemisphereCellWeights(x,width,lower,upper);
      let luminance=0;
      for(let i=0;i<BANDS;i++){
        spectrum[i]=tr[i]*nightRadiance(weights,i);
        flux[i]+=spectrum[i]*projectedAngle;
        if(y===height-1&&x===0)t.zenithSpectrum[i]+=spectrum[i];
        luminance+=spectrum[i]*CIE[i][1];
      }
      const rod=scotopic(spectrum),k=4*(y*width+x);
      pixels.set(rgb(spectrum),k);pixels[k+3]=rod;
      t.meanLuminance+=luminance*solidAngle/(2*Math.PI);
      t.meanScotopic+=rod*solidAngle/(2*Math.PI);
    }
  }
  const ground=flux.map((value,i)=>value*profile.rho[i]/Math.PI);
  const col=rgb(flux),reflected=rgb(ground),rod=scotopic(ground);
  const lux=flux.reduce((sum,v,i)=>sum+v*CIE[i][1],0);
  t.background={pixels,width,height,lux,scatteredLux};
  t.lux+=lux;t.diffuseLux+=lux;
  for(let i=0;i<BANDS;i++)t.diffuseSpectrum[i]+=flux[i];
  for(let c=0;c<3;c++){
    t.diffuseRGB[c]+=col[c];t.groundRGB[c]+=reflected[c];t.groundDiffuseRGB[c]+=reflected[c];
  }
  t.groundScotopic+=rod;t.groundDiffuseScotopic+=rod;
}

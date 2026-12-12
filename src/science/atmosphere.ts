/** Spectral optical depths and physical stellar boundary conditions. */
import type { NightFrame } from './astronomy';
import type { WorldSpec } from './worlds';
import { rayleighMixture } from './rayleigh';
import { makeLineAbsorption, lineDepth, type LineAbsorption } from './absorption';
import { METHANE } from './data/methane';
import { AU_KM, SUN_KM, NM, OZONE, BANDS, stellarSpectrum, stellarLuminosity, rgb, xyz, type Vec3 } from './spectrum';
import { incidentDisc, visibleDisc, type Shadow } from './disc';
import { observerRayLookup, direction, DEG, type Column, type RefractionView } from './geometry';
import type {IncidentLight} from './lighting';
import type {GlowMode} from './airglow';

export interface ChannelSet { r:number; g:number; b:number; }
export interface SkyOptions {
  sunElevDeg:number; sunAzDeg:number; aerosolScale:number; absorptionOn:boolean;
  eyeAdapted:boolean; exposure:number; observerHeightKm?:number;
  /** Spherical achromatic primary-ray refraction; enabled unless false. */
  refractionOn?:boolean;
  /** Reflected companion light in the observer's geometric frame. */
  illuminants?:IncidentLight[];
  /** Foreground bodies and ring plane relative to the surface observer. */
  shadow?:Shadow;
  /** Isolated airglow is a diagnostic view of emission and its ground reflection. */
  airglow?: GlowMode;
  /** High-energy excitation per unit bolometric flux, relative to the solar reference. */
  uvScale?: number;
  nightFrame?: NightFrame;
}
export interface Optics {
  lines: LineAbsorption;
  /** Extinction by gas (Rayleigh + methane), haze, trace absorbers, cloud and O₂ pairs. */
  extinction: Float64Array[];
  rayleigh: Float64Array; aerosol: Float64Array; cloud: Float64Array;
  aerosolG: Float64Array;
  rayleighIsotropic: Float64Array;
}
export interface SkyState extends SkyOptions {
  tauR:ChannelSet; tauM:ChannelSet; tauA:ChannelSet; tauT:ChannelSet;
  columnFactor:number; fluxWm2:number; fluxRel:number; starAngularDeg:number;
  spectrum:Float64Array; discRadiance:Float64Array; directSpectrum:Float64Array;
  directNormalRGB:Vec3; directHorizontalRGB:Vec3; starColor:Vec3;
  /** Direct component only until the worker integrates diffuse radiance. */
  lux:number; directLux:number; diffuseLux:number;
  adaptGain:number; exposureFinal:number;
  optics:Optics;
  refraction:RefractionView;
  /** Null if the centre has no primary ray above the planetary limb. */
  sunApparentElevDeg:number|null;
  lights:DirectLight[]; secondaryDirectLux:number;
  airglowLux?:number;
  backgroundLux?:number;
  solarLimb:boolean;
  /** Photopic fraction reaching the top of the local atmosphere. */
  starTransmission:number;
  starThroughput:Float64Array;
}
export interface DirectLight extends IncidentLight {directSpectrum:Float64Array;directLux:number;}
const AT_550 = NM.indexOf(550);
const standardAir = rayleighMixture({n2: .78, o2: .21, ar: .01},
  molecularColumn({pressureBar: 1.01325, gravityMs2: 9.81, molarMass: 28.97})).rayleigh[AT_550];

/** Rayleigh optical depth at 550 nm relative to dry standard air. */
export function columnFactor(w:WorldSpec):number {
  return rayleighMixture(w.gases, molecularColumn(w)).rayleigh[AT_550] / standardAir;
}
export function wavelengthValue(values:Vec3,nm:number):number {
  return nm<550 ? values[2]+(values[1]-values[2])*Math.max(0,(nm-440)/110)
    :values[1]+(values[0]-values[1])*Math.min(1,(nm-550)/130);
}
export function molecularColumn(w:Pick<WorldSpec, 'pressureBar' | 'gravityMs2' | 'molarMass'>):number {
  return w.pressureBar*1e5/w.gravityMs2/(w.molarMass*1e-3)*6.02214076e23;
}
function traceDepth(w:WorldSpec,nm:number) {
  const knots=w.traceAbsorption;
  if(!knots?.length)return 0;
  if(nm<=knots[0][0])return knots[0][1];
  for(let j=1;j<knots.length;j++){
    const [x,b]=knots[j];
    if(nm<=x){
      const [lo,a]=knots[j-1];
      return a+(b-a)*(nm-lo)/(x-lo);
    }
  }
  return knots[knots.length-1][1];
}
export function makeOptics(w:WorldSpec,o:SkyOptions):Optics {
  const {rayleigh, isotropic: rayleighIsotropic} = rayleighMixture(w.gases, molecularColumn(w));
  const lines = makeLineAbsorption(w, o.absorptionOn ? molecularColumn(w) : 0);
  const mixTotal=Object.values(w.gases).reduce((a,b)=>a+(b??0),0);
  const ch4Column=molecularColumn(w)*(w.gases.ch4??0)/Math.max(mixTotal,1e-20);
  // Do not extrapolate the cold-gas fit outside its measured temperature range.
  const z=(Math.max(100,Math.min(296,w.temperatureK))-198)/98;
  const extinction=NM.map((nm,i)=> {
    const m=METHANE[i];
    const sigma=m[0]>0 ? Math.exp(.5*z*(z-1)*Math.log(m[0])+(1-z*z)*Math.log(m[1])+.5*z*(z+1)*Math.log(m[2])):0;
    return Float64Array.of(rayleigh[i]+(o.absorptionOn?ch4Column*sigma:0),
      w.aerosol.density*o.aerosolScale*(550/nm)**w.aerosol.angstrom,
      o.absorptionOn?w.ozoneDU*2.687e20*OZONE[i]+traceDepth(w,nm):0,w.clouds.opticalDepth,lines.pairs[i]);
  });
  return {extinction,lines,rayleigh,rayleighIsotropic,
    aerosol:Float64Array.from(NM,(nm,i)=>extinction[i][1]*Math.max(0,Math.min(1,w.aerosol.albedo*wavelengthValue(w.aerosol.tint,nm)))),
    cloud:Float64Array.from(NM,()=>w.clouds.opticalDepth*w.clouds.singleScatteringAlbedo),
    aerosolG:Float64Array.from(NM,nm=>w.aerosol.gRGB?wavelengthValue(w.aerosol.gRGB,nm):w.aerosol.g)};
}
export function opticalDepth(optics:Optics,i:number,c:Column,gasBefore=0):number {
  const t=optics.extinction[i];
  const linear=t[0]*c[0]+t[1]*c[1]+t[2]*c[2]+t[3]*c[3]+t[4]*c[4];
  if(!optics.lines.active[i])return linear;
  return linear + (lineDepth(optics.lines,i,gasBefore+c[0])-lineDepth(optics.lines,i,gasBefore));
}
export function transmission(optics:Optics,c:Column|null):Float64Array {
  return Float64Array.from(NM,(_,i)=>c?Math.exp(-opticalDepth(optics,i,c)):0);
}
export function computeSky(w:WorldSpec,o:SkyOptions):SkyState {
  const optics=makeOptics(w,o),spectrum=stellarSpectrum(w.star,w.distanceAU);
  const radius=Math.asin(Math.min(.999,w.star.radiusSun*SUN_KM/(w.distanceAU*AU_KM)));
  const only=o.airglow==='only';
  const discRadiance=Float64Array.from(spectrum,e=>only?0:e/(Math.PI*Math.sin(radius)**2));
  const observer=observerRayLookup(w,o.observerHeightKm??.0017,o.refractionOn!==false);
  const dir=direction(o.sunAzDeg,o.sunElevDeg);
  const solarLimb=w.star.spectrum==='solar';
  const shadow=o.shadow?visibleDisc(dir,radius,solarLimb,o.shadow,[0,o.observerHeightKm??.0017,0]):undefined;
  const starThroughput=shadow?.transmission??new Float64Array(BANDS).fill(1);
  const admitted=spectrum.map((v,i)=>v*starThroughput[i]);
  const starTransmission=shadow?xyz(admitted)[1]/Math.max(1e-100,xyz(spectrum)[1]):1;
  const lights:DirectLight[]=[{name:w.star.name,direction:dir,radiusRad:radius,spectrum},...(only?[]:o.illuminants??[])].map((source,index)=>{
    const directSpectrum=new Float64Array(BANDS);
    const cap=index===0&&shadow?shadow.cap:incidentDisc(source.direction,source.radiusRad,96,index===0&&solarLimb);
    if(!only)for(const q of cap){
      const light=observer.sample(q.dir);if(!light||light.direction[1]<=0)continue;
      for(let i=0;i<BANDS;i++)directSpectrum[i]+=source.spectrum[i]*(q.limb?.[i]??1)*q.weight*light.focusing*light.direction[1]*Math.exp(-opticalDepth(optics,i,light.columns));
    }
    return {...source,directSpectrum,directLux:xyz(directSpectrum)[1]};
  });
  const directSpectrum=new Float64Array(BANDS);
  for(const light of lights)for(let i=0;i<BANDS;i++)directSpectrum[i]+=light.directSpectrum[i];
  const centre=observer.sample(dir);
  const normal=transmission(optics,only?null:centre?.columns??null).map((t,i)=>t*admitted[i]*(centre?.focusing??0));
  const select=(f:(i:number)=>number):ChannelSet=>({r:f(32),g:f(19),b:f(8)});
  const tauR=select(i=>optics.rayleigh[i]),tauM=select(i=>optics.extinction[i][1]);
  const tauA=select(i=>optics.extinction[i][0]-optics.rayleigh[i]+optics.extinction[i][2]+optics.extinction[i][4]+lineDepth(optics.lines,i,1));
  const tauT=select(i=>opticalDepth(optics,i,[1,1,1,1,1]));
  const fluxWm2=1361*stellarLuminosity(w.star)/w.distanceAU**2,directLux=xyz(directSpectrum)[1];
  return {...o,optics,spectrum,solarLimb,starTransmission,starThroughput,discRadiance,directSpectrum,tauR,tauM,tauA,tauT,
    columnFactor:optics.rayleigh[AT_550]/standardAir,fluxWm2,fluxRel:fluxWm2/1361,starAngularDeg:2*radius/DEG,
    directNormalRGB:rgb(normal),directHorizontalRGB:rgb(directSpectrum),starColor:rgb(spectrum),
    lux:directLux,directLux,diffuseLux:0,adaptGain:1,exposureFinal:o.exposure,
    refraction:observer.view,lights,secondaryDirectLux:lights.slice(1).reduce((sum,l)=>sum+l.directLux,0),
    sunApparentElevDeg:centre?Math.asin(Math.max(-1,Math.min(1,centre.direction[1])))/DEG:null};
}

export const CAMERA_GAIN=1/20000;
/** Display approximation, not a prediction of retinal perception. */
export function displayGain(luminance:number,adapted:boolean):number {
  return adapted ? .18/Math.max(.002,luminance) : CAMERA_GAIN;
}

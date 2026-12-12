/** Measured extraterrestrial sky. See docs/sky-realism-audit for units,
 * masks, sampling, spectral interpolation and twilight limitations. */
import type { NightFrame } from './astronomy';
import { BANDS, NM, SOLAR, type Vec3 } from './spectrum';
import { DEG, direction, dot } from './geometry';
import { lowerIndex } from './sampling';

const GAL_WIDTH=180,GAL_HEIGHT=91;
let pioneer:Uint16Array|undefined;

export function loadPioneer(data:Uint8Array) {
  const length=2*GAL_WIDTH*GAL_HEIGHT;
  if(data.byteLength!==2*length)return false;
  const view=new DataView(data.buffer,data.byteOffset,data.byteLength);
  const grid=Uint16Array.from({length},(_,i)=>view.getUint16(2*i,true));
  if(grid.some(v=>v===0))return false;
  pioneer=grid;
  return true;
}

/** Pioneer IPP B and R radiance in S10(G2V). Longitude wraps at 360°. */
export function galacticLight(longitude:number,latitude:number):[number,number] {
  if(!pioneer)return [0,0];
  const x=((longitude%360)+360)%360/2,y=Math.min(90,Math.max(0,(90+latitude)/2));
  const i=Math.floor(x),j=Math.min(89,Math.floor(y));
  const a=2*(j*GAL_WIDTH+i),b=2*(j*GAL_WIDTH+(i+1)%GAL_WIDTH);
  const row=(dy:number)=>pioneer![a+dy]*(1-x+i)+pioneer![b+dy]*(x-i);
  const sample=(channel:number)=>.25*((1-y+j)*row(channel)+(y-j)*row(channel+2*GAL_WIDTH));
  return [sample(0),sample(1)];
}

// Leinert et al. (1998) Table 17, 500 nm. Units of 10^-8 W m^-2 sr^-1 μm^-1.
// Fill the unsampled near-Sun corner with the smallest values consistent
// with the measured increase towards the Sun along both axes.
const LAT=[0,5,10,15,20,25,30,45,60,75,90];
const ZODIAC=[
  [0,11500,6780,4740,3140,1610,985,640,275,150,100,77],
  [5,11500,6780,4740,2940,1540,945,625,271,150,100,77],
  [10,11500,6780,4740,2470,1370,865,590,264,148,100,77],
  [15,11500,6780,3440,1860,1110,755,525,251,146,100,77],
  [20,6400,4480,2410,1410,910,635,454,237,141,99,77],
  [25,3840,2830,1730,1100,749,545,410,223,136,97,77],
  [30,2480,1870,1220,845,615,467,365,207,131,95,77],
  [35,1650,1270,910,680,510,397,320,193,125,93,77],
  [40,1180,940,700,530,416,338,282,179,120,92,77],
  [45,910,730,555,442,356,292,250,166,116,90,77],
  [60,505,442,352,292,243,209,183,134,104,86,77],
  [75,338,317,269,227,196,172,151,116,93,82,77],
  [90,259,251,225,193,166,147,132,104,86,79,77],
  [105,212,210,197,170,150,133,119,96,82,77,77],
  [120,188,186,177,154,138,125,113,90,77,74,77],
  [135,179,178,166,147,134,122,110,90,77,73,77],
  [150,179,178,165,148,137,127,116,96,79,72,77],
  [165,196,192,179,165,151,141,131,104,82,72,77],
  [180,230,212,195,178,163,148,134,105,83,72,77],
];
const LON=ZODIAC.map(row=>row[0]);
export function zodiacalLight(longitude:number,latitude:number) {
  const x=Math.abs(((longitude%360+540)%360)-180),y=Math.min(90,Math.abs(latitude));
  const i=lowerIndex(LON,x),j=lowerIndex(LAT,y);
  const u=(x-LON[i])/(LON[i+1]-LON[i]),v=(y-LAT[j])/(LAT[j+1]-LAT[j]);
  const at=(k:number)=>(1-v)*ZODIAC[k][j+1]+v*ZODIAC[k][j+2];
  return ((1-u)*at(i)+u*at(i+1))*1e-11;
}

// Reconstruct a spectrum by interpolating the relative colour of the
// two IPP bands on a solar spectral shape. Gordon et al. (1998), Table 2.
const t=NM.map(nm=>Math.max(0,Math.min(1,(nm-437)/(644.1-437))));
const blue=.3*SOLAR[NM.indexOf(430)]+.7*SOLAR[NM.indexOf(440)];
const red=.59*SOLAR[NM.indexOf(640)]+.41*SOLAR[NM.indexOf(650)];
const B=SOLAR.map((v,i)=>1.192e-11*(1-t[i])*v/blue);
const R=SOLAR.map((v,i)=>.992e-11*t[i]*v/red);
// Leinert et al. (1998), Eq. 22. Interpolating two fixed spectral
// shapes preserves the colour correction when averaging for scattering.
const zodiacSpectrum=(short:number,long:number)=>SOLAR.map((v,i)=>
  v/SOLAR[NM.indexOf(500)]*(1+(NM[i]<500?short:long)*Math.log10(NM[i]/500)));
const Z30=zodiacSpectrum(1.2,.8),Z90=zodiacSpectrum(.9,.6);
type SkyWeights=[blue:number,red:number,nearSun:number,farSun:number];

const latitude=(mu:number)=>Math.asin(Math.max(-1,Math.min(1,mu)))/DEG;
export function nightWeights(frame:NightFrame,ray:Vec3):SkyWeights {
  const [x,y,z]=frame.galactic;
  const [b,r]=galacticLight(Math.atan2(dot(y,ray),dot(x,ray))/DEG,latitude(dot(z,ray)));
  if(!frame.zodiac)return [b,r,0,0];
  const {sun,pole}=frame.zodiac;
  const sin=dot(pole,ray),cos=Math.sqrt(Math.max(0,1-sin*sin));
  const mu=dot(sun,ray);
  const longitude=Math.acos(Math.max(-1,Math.min(1,mu/Math.max(1e-10,cos))))/DEG;
  const elongation=Math.acos(Math.max(-1,Math.min(1,mu)))/DEG;
  const far=Math.max(0,Math.min(1,(elongation-30)/60));
  const brightness=zodiacalLight(longitude,latitude(sin));
  return [b,r,brightness*(1-far),brightness*far];
}

export function nightRadiance(weights:SkyWeights,i:number) {
  return B[i]*weights[0]+R[i]*weights[1]+Z30[i]*weights[2]+Z90[i]*weights[3];
}

/** Equivalent isotropic incident radiance with the same hemispheric flux.
 * Only the scattered component uses this averaging. Directly transmitted
 * light always uses the actual sky direction. */
export function meanIncidentSky(frame:NightFrame) {
  const w:SkyWeights=[0,0,0,0];
  for(let j=0;j<45;j++){
    const factor=(Math.sin((j+1)*2*DEG)**2-Math.sin(j*2*DEG)**2)/180;
    for(let k=0;k<180;k++){
      const a=nightWeights(frame,direction(2*k+1,2*j+1));
      for(let c=0;c<w.length;c++)w[c]+=a[c]*factor;
    }
  }
  return Float64Array.from({length:BANDS},(_,i)=>nightRadiance(w,i));
}

export function hasPioneer(){return !!pioneer;}

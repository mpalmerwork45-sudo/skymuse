/**
 * Reference density profiles sampled every 50 m in geometric height.
 * Integrate both number density and its square (collision pairs) using the
 * same piecewise linear interpolation as the refracted ray quadrature.
 */
export type DensityProfile = 'us76' | 'vira';
export interface GasProfile { gasH:number; densityProfile?:DensityProfile; }
const STEPS = 20;

function tabulate(topKm:number,sample:(height:number)=>number) {
  const end=topKm*STEPS;
  const ratio=Float64Array.from({length:end+1},(_,i)=>sample(i/STEPS));
  const gas=new Float64Array(end+1),pair=new Float64Array(end+1);
  for(let i=end-1;i>=0;i--){
    const a=ratio[i],b=ratio[i+1];
    gas[i]=gas[i+1]+(a+b)/(2*STEPS);
    pair[i]=pair[i+1]+(a*a+a*b+b*b)/(3*STEPS);
  }
  return {end,ratio,gas,pair};
}

// U.S. Standard Atmosphere 1976. The isothermal extension above 86 km
// only closes the optical column, never the airglow model.
function terrestrialAir() {
  const EARTH = 6356.766, GMR = 34.163195;
  const LEVELS = [0, 11, 20, 32, 47, 51, 71, 84.852];
  const LAPSE = [-6.5, 0, 1, 2.8, 0, -2.8, -2, 0];
  function pressure(t:number,slope:number,dz:number) {
    return slope===0 ? Math.exp(-GMR*dz/t) : (1+slope*dz/t)**(-GMR/slope);
  }
  let level=0,t=288.15,p=1;
  const temperature=new Float64Array(120*STEPS+1);
  const density=tabulate(120,z=>{
    const h=z*EARTH/(z+EARTH);
    while(level+1<LEVELS.length && h>=LEVELS[level+1]) {
      const dz=LEVELS[level+1]-LEVELS[level];
      p*=pressure(t,LAPSE[level],dz);
      t+=LAPSE[level]*dz;
      level++;
    }
    const dh=h-LEVELS[level];
    const tk=t+LAPSE[level]*dh;
    temperature[Math.round(z*STEPS)]=tk;
    return p*pressure(t,LAPSE[level],dh)*288.15/tk;
  });
  return {...density,temperature};
}

// Mean Venus International Reference Atmosphere, kg/m³ at 0, 10, … 150 km.
// NASA NTRS 20070032693, Table 3.1.1. Monotone cubic interpolation of
// ln(rho) keeps the index gradient smooth through the refracting layers.
function venusAir() {
  const density=[64.8,37.7,20.4,10.2,4.40,1.59,.469,.0839,.0119,.00115,
    7.99e-5,5.81e-6,3.20e-7,1.85e-8,1.39e-9,1.61e-10];
  const y=density.map(d=>Math.log(d/density[0]));
  const delta=y.slice(1).map((v,i)=>v-y[i]),n=delta.length;
  const slope=y.map((_,i)=>i===0?(3*delta[0]-delta[1])/2:i===n?(3*delta[n-1]-delta[n-2])/2
    :2*delta[i-1]*delta[i]/(delta[i-1]+delta[i]));
  return tabulate(150,h=>{
    const i=Math.min(n-1,Math.floor(h/10)),t=h/10-i;
    return Math.exp(y[i]+t*t*(3-2*t)*delta[i]+t*(1-t)*((1-t)*slope[i]-t*slope[i+1]));
  });
}

const profiles={us76:terrestrialAir(),vira:venusAir()};
// Temperatures in K on the same 10 km VIRA grid as the densities.
const VENUS_K=[735.3,658.2,580.7,496.9,417.6,350.5,262.8,229.8,197.1,169.4,
  173.9,158,159,166.8,176.2,194.2];

export function layerTemperature(world:{densityProfile?:DensityProfile;temperatureK:number},height:number) {
  if(!world.densityProfile)return world.temperatureK;
  const venus=world.densityProfile==='vira',grid=venus?VENUS_K:profiles.us76.temperature;
  const x=Math.max(0,Math.min(grid.length-1,venus?height/10:height*STEPS));
  const i=Math.min(grid.length-2,Math.floor(x));
  return grid[i]+(grid[i+1]-grid[i])*(x-i);
}

export function columnLength(profile:DensityProfile|undefined,H:number,squared=false) {
  if(!profile)return squared ? .5*H : H;
  return (squared?profiles[profile].pair:profiles[profile].gas)[0];
}

export function densityRatio(g:GasProfile,height:number) {
  if(!g.densityProfile)return Math.exp(-Math.max(0,height)/g.gasH);
  const {ratio,end}=profiles[g.densityProfile];
  const x=Math.max(0,height*STEPS);
  if(x>end)return 0;
  const i=Math.min(end-1,Math.floor(x));
  return ratio[i]+(ratio[i+1]-ratio[i])*(x-i);
}
export function logDensityGradient(g:GasProfile,height:number) {
  if(!g.densityProfile)return -1/g.gasH;
  const {ratio,end}=profiles[g.densityProfile];
  const x=Math.max(0,height*STEPS);
  if(x>end)return 0;
  const i=Math.min(end-1,Math.floor(x)),d=ratio[i+1]-ratio[i];
  return d*STEPS/(ratio[i]+d*(x-i));
}

/** Fractional overhead column, integrated consistently with linear density. */
export function overhead(g:GasProfile,height:number,squared=false) {
  if(!g.densityProfile)return Math.exp(-(squared?2:1)*height/g.gasH);
  const {ratio,gas,pair,end}=profiles[g.densityProfile];
  const x=Math.min(end,Math.max(0,height*STEPS)),i=Math.min(end-1,Math.floor(x));
  const a=ratio[i],b=a+(ratio[i+1]-a)*(x-i);
  return squared ? (pair[i]-(x-i)*(a*a+a*b+b*b)/(3*STEPS))/pair[0]
    : (gas[i]-(x-i)*(a+b)/(2*STEPS))/gas[0];
}

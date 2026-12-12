/**
 * Dry-air shape below the thermosphere, U.S. Standard Atmosphere 1976.
 * Heights are geometric km. Tabulate the hydrostatic solution at 50 m
 * intervals for the millions of interpolation steps in refractive tracing.
 * Above 86 km extend the last temperature isothermally. This very small
 * extrapolation only closes the optical column, never the airglow model.
 */
const EARTH = 6356.766, GMR = 34.163195;
const LEVELS = [0, 11, 20, 32, 47, 51, 71, 84.852];
const LAPSE = [-6.5, 0, 1, 2.8, 0, -2.8, -2, 0];
const STEPS = 20, END = 120*STEPS;
const ratio = new Float64Array(END+1);
const gas = new Float64Array(END+1), pair = new Float64Array(END+1);
function pressure(t:number,slope:number,dz:number) {
  return slope===0 ? Math.exp(-GMR*dz/t) : (1+slope*dz/t)**(-GMR/slope);
}
let level=0,t=288.15,p=1;
for(let i=0;i<=END;i++){
  const z=i/STEPS, h=z*EARTH/(z+EARTH);
  while(level+1<LEVELS.length && h>=LEVELS[level+1]) {
    const dz=LEVELS[level+1]-LEVELS[level];
    p*=pressure(t,LAPSE[level],dz);
    t+=LAPSE[level]*dz;
    level++;
  }
  const dh=h-LEVELS[level];
  ratio[i]=p*pressure(t,LAPSE[level],dh)*288.15/(t+LAPSE[level]*dh);
}
for(let i=END-1;i>=0;i--){
  const a=ratio[i],b=ratio[i+1];
  gas[i]=gas[i+1]+(a+b)/(2*STEPS);
  pair[i]=pair[i+1]+(a*a+a*b+b*b)/(3*STEPS);
}
export interface GasProfile { gasH:number; standardAir?:boolean; }
export const AIR_COLUMN_KM = gas[0];
export const AIR_PAIR_KM = pair[0];

export function airDensityRatio(height:number) {
  const x=Math.min(END,Math.max(0,height*STEPS)),i=Math.min(END-1,Math.floor(x));
  return ratio[i]+(ratio[i+1]-ratio[i])*(x-i);
}
export function airLogGradient(height:number) {
  const x=Math.min(END,Math.max(0,height*STEPS)),i=Math.min(END-1,Math.floor(x));
  return (ratio[i+1]-ratio[i])*STEPS/airDensityRatio(height);
}
/** Fractional overhead column, integrated consistently with linear density. */
export function overhead(g:GasProfile,height:number,squared=false) {
  if(!g.standardAir)return Math.exp(-(squared?2:1)*height/g.gasH);
  const x=Math.min(END,Math.max(0,height*STEPS)),i=Math.min(END-1,Math.floor(x));
  const a=ratio[i],b=a+(ratio[i+1]-a)*(x-i);
  return squared ? (pair[i]-(x-i)*(a*a+a*b+b*b)/(3*STEPS))/pair[0]
    : (gas[i]-(x-i)*(a+b)/(2*STEPS))/gas[0];
}

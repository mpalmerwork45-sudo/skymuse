// Venera 11, spectral radiance looking approximately up from the surface.
// Rounded graphical readings of Fig 9a, NASA NIAC Phase I, p. 14.
// https://www.nasa.gov/wp-content/uploads/2019/04/niac_2019_phi_brandon_powerbeaming_tagged.pdf#page=15
// W m^-2 sr^-1 µm^-1. Each point is an estimate from a plotted line.
import {scienceModule} from '../../tests/module.mjs';
const m=await scienceModule(),venus=m.WORLDS.find(w=>w.id==='venus');
const settings={sunAzDeg:90,sunElevDeg:70,aerosolScale:1,absorptionOn:true,eyeAdapted:false,exposure:1};
const readings=[13,16,18,20,26,34,44,51,58,64,69,74,78,81,83,84,84,84,82,79,75,69,62,55,51,51,54,62,67,66,61,56,50,46,45,46,47,49,53];
const controls=[450,480,520,550,600,650,690,730,790,830];
const measured=nm=>readings[(nm-450)/10];
const simulated=(t,nm)=>1000*t.zenithSpectrum[m.NM.indexOf(nm)];
if(process.argv.includes('--fit')){
  // Independent scalar inversion in each chosen band. The transfer is
  // monochromatic and increasing positive absorption decreases daylight.
  const lo=controls.map(()=>0),hi=controls.map(()=>.5);
  for(let j=0;j<14;j++){
    const traceAbsorption=controls.map((nm,i)=>[nm,(hi[i]+lo[i])*.5]);
    const t=m.computeTransport({...venus,traceAbsorption},settings,{...m.STANDARD,width:3,height:3});
    for(const [i,[nm,tau]] of traceAbsorption.entries()){
      if(simulated(t,nm)>measured(nm))lo[i]=tau;
      else hi[i]=tau;
    }
  }
  console.log('Equivalent vertical absorption knots',controls.map((nm,i)=>[nm,+((lo[i]+hi[i])*.5).toFixed(4)]));
}
const t=m.computeTransport(venus,settings);
const c=m.xyz(t.zenithSpectrum),xy=c.slice(0,2).map(v=>v/c.reduce((a,b)=>a+b,0));
const absolute=[];
console.log('nm   reading   simulated    % difference     * = fitted point');
for(const [j,value] of readings.entries()){
  const nm=450+10*j,sim=simulated(t,nm),err=100*(sim/value-1);
  if(!controls.includes(nm))absolute.push(Math.abs(err));
  console.log(nm,String(value).padStart(7),sim.toFixed(1).padStart(10),err.toFixed(1).padStart(15),controls.includes(nm)?'*':'');
}
console.log({horizontalLux:t.lux,zenithCdM2:c[1],xy,interpolatedBands:absolute.length,
  meanAbsolutePercent:absolute.reduce((a,b)=>a+b)/absolute.length,maxAbsolutePercent:Math.max(...absolute)});

// Koomen et al. (1952), Table II, Maryland. The small subscript in the
// original typography counts the zeros after the decimal point.
import {scienceModule} from '../../tests/module.mjs';
const m=await scienceModule(),earth=m.WORLDS[0];
const options={sunAzDeg:90,aerosolScale:1,absorptionOn:true,eyeAdapted:false,exposure:1};
const quality={width:33,height:46,steps:48,layers:128,discSamples:24};
const scans=[
 // geometric solar elevation, zenith and elevation 10° at relative azimuths 0,90,180. cd/ft².
 [-3,2,15,6,2],[-6,.06,.7,.09,.08],[-9,.0015,.03,.0045,.003],
 [-12,.00012,.0015,.00035,.00025],[-15,.00004,.00021,.00007,.000054],
];
for(const [sunElevDeg,...values] of scans) {
 const t=m.computeTransport(earth,{...options,sunElevDeg},quality);
 const pixel=(x,y)=>{
   const offset=4*(y*t.width+x);
   return m.luminance(t.radiance.subarray(offset,offset+3));
 };
 // Elevation increases with squared row coordinate. Row 15 is 10 degrees.
 const simulated=[pixel(0,45),pixel(0,15),pixel(16,15),pixel(32,15)];
 const measured=values.map(v=>v/(.3048**2));
 const relativePercent=simulated.map((v,i)=>100*(v/measured[i]-1));
 console.log(JSON.stringify({sunElevDeg,lux:t.lux,measured,simulated,relativePercent},
   (k,v)=>typeof v==='number'?+v.toPrecision(5):v));
}

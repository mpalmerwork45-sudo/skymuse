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

// The paper gives the season and state, without dates for individual
// pointings. Estimate the effect of the diffuse extraterrestrial background
// on the two faintest rows for three representative moonless evenings.
// Hold the orbit at 1 AU, as above, to isolate the background contribution.
if(process.argv.includes('--background')){
 for(const month of [0,1,2])for(const sunElevDeg of [-12,-15]){
   let lo=Date.UTC(1951,month,1,21),hi=lo+5*3600000;
   const observe=ms=>m.observe(earth,{mode:'ephemeris',latitude:39,longitude:-77,date:new Date(ms).toISOString()});
   for(let i=0;i<25;i++){
     const mid=(lo+hi)/2;
     if(observe(mid).sunElevDeg>sunElevDeg)lo=mid;else hi=mid;
   }
   const date=new Date(hi).toISOString(),a=observe(hi);
   if(m.azElev(a.bodies[0].position)[1]>=0)throw Error('Moon above the horizon on '+date);
   const t=m.computeTransport(earth,{...options,sunElevDeg,sunAzDeg:a.sunAzDeg,nightFrame:m.nightFrame(earth,a)},quality);
   const {width,height,pixels}=t.background;
   // Scattered background is already in the angular sky. Add only the
   // transmitted directional map at the sunset azimuth and 10° elevation.
   const x=a.sunAzDeg/360*(width-1),i=Math.floor(x),y=(height-1)*10/90;
   const sky=k=>m.luminance(pixels.subarray(4*(y*width+k),4*(y*width+k)+3));
   const low=m.luminance(t.radiance.subarray(4*15*t.width,4*15*t.width+3))+sky(i)*(1-x+i)+sky(i+1)*(x-i);
   const zenith=m.xyz(t.zenithSpectrum)[1];
   console.log(JSON.stringify({date,sunElevDeg,zenith,low,backgroundLux:t.background.lux}));
 }
}

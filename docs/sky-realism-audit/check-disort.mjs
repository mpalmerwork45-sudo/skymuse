// End-to-end comparison with the separately generated, independent reference.
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {scienceModule} from '../../tests/module.mjs';
const read = async file => JSON.parse(await readFile(new URL(file, import.meta.url)));
const m = await scienceModule(), earth=m.WORLDS[0];
const o = {sunElevDeg:45,sunAzDeg:0,aerosolScale:1,absorptionOn:false,refractionOn:false,
  eyeAdapted:false,exposure:1,observerHeightKm:.0001,airglow:'off'};
const band=m.NM.indexOf(550),tau=m.makeOptics(earth,o).rayleigh[band];
function column(c, radiusSun=.02) {
  // Flatten the local atmosphere, make particles well mixed, and use a small disc.
  return {...earth, densityProfile:undefined, radiusKm:1e7, star:{...earth.star,radiusSun},
    pressureBar:earth.pressureBar*c.rayleigh/tau, aerosolHeightKm:earth.scaleHeightKm,
    aerosol:{...earth.aerosol,density:c.aerosol,g:c.g,albedo:c.ssa,tint:[1,1,1]},
    groundAlbedo:c.albedo,surfaceColor:'#ffffff'};
}
const percent=(a,b)=>Math.abs(a/b-1)*100;
const flux=[],zenith=[],angles=[];
for(const c of await read('disort-reference.json')) {
  const w=column(c),s=m.computeSky(w,{...o,sunElevDeg:c.elevation});
  const result=m.computeTransport(w,s,{width:24,height:24,steps:48,layers:128,discSamples:16});
  flux.push(percent(result.diffuseSpectrum[band]/s.spectrum[band],c.flux));
  zenith.push(percent(result.zenithSpectrum[band]/s.spectrum[band],c.radiance));
}
for(const c of await read('disort-angles.json')) {
  // A 550 nm incident line exercises the same radiative transfer without
  // requiring a second 48-channel copy of the rendered hemisphere.
  const w=column(c,1e-8),spectrum=new Float64Array(m.BANDS);
  spectrum[band]=1;
  const source={name:'reference',spectrum,direction:m.direction(0,30),radiusRad:.0001};
  const t=m.computeTransport(w,{...o,sunElevDeg:30,illuminants:[source]},
    {width:37,height:37,steps:64,layers:128,discSamples:16});
  c.rows.forEach((y,j)=>c.cols.forEach((x,i)=>{
    const value=t.radiance[4*(t.width*y+x)+1]/m.BAND_RGB[band][1];
    angles.push(percent(value,c.radiance[j][i]));
  }));
}
for(const [name,errors,limit] of [['Diffuse flux',flux,2.5],['Zenith radiance',zenith,3.5],['Viewing directions',angles,3.5]]) {
  const mean=errors.reduce((a,b)=>a+b,0)/errors.length, max=Math.max(...errors);
  console.log(name,errors.length,'samples, mean absolute error',mean.toFixed(3)+'%, peak',max.toFixed(3)+'%');
  assert.ok(max<limit);
}

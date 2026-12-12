import assert from 'node:assert/strict';
import test from 'node:test';
import {scienceModule} from './module.mjs';

const m=await scienceModule();
test('scotopic and photopic integrals recover 1 nm CIE blackbody ratios',()=>{
 // Direct integrations of CIE_sle_scotopic.csv and CIE_xyz_1931_2deg.csv.
 for(const [k,reference] of [[2000,.942521],[2856,1.412457],[5772,2.316471],[10000,2.827111]]) {
   const spectrum=m.NM.map(nm=>m.planck(nm,k));
   assert.ok(Math.abs(m.scotopic(spectrum)/m.xyz(spectrum)[1]/reference-1)<.00015);
 }
 assert.equal(m.ROD_WEIGHT.length,m.BANDS);
 assert.equal(m.NM[m.ROD_WEIGHT.indexOf(Math.max(...m.ROD_WEIGHT))],510);
});

test('rod sensitivity shifts relative brightness toward blue-green at night',()=>{
 const mono=nm=>m.NM.map((w,i)=>nm===w?1/m.CIE[i][1]:0);
 const red=mono(650),green=mono(510);
 assert.equal(m.xyz(red)[1],m.xyz(green)[1]);
 assert.ok(m.scotopic(green)>250*m.scotopic(red));
 const night=m.mesopic(.0001,.0002),day=m.mesopic(20,50);
 assert.equal(night.cones,0);assert.equal(day.cones,1);
 assert.ok(Math.abs(night.luminance-.0002)<1e-12);assert.equal(day.luminance,20);
 assert.deepEqual(m.mesopic(0,0),{cones:0,luminance:0});
 const twilight=m.mesopic(.1,.2);
 assert.ok(Math.abs(twilight.cones-.47265)<1e-4);
 assert.ok(Math.abs(twilight.luminance-.13095)<1e-4);
});

test('radiance texture preserves the scotopic field for multiple sources without changing photopic lux',()=>{
 const world=m.WORLDS[0], options={sunElevDeg:-30,sunAzDeg:0,aerosolScale:1,absorptionOn:true,eyeAdapted:true,exposure:1};
 const source={name:'moon',spectrum:m.SOLAR.map(v=>v*1e-6),direction:m.direction(70,40),radiusRad:.0046};
 const q={width:10,height:10,layers:32,steps:24,discSamples:8};
 const t=m.computeTransport(world,{...options,illuminants:[source]},q);
 const index=(t.height-1)*t.width*4;
 assert.ok(Math.abs(t.radiance[index+3]/m.scotopic(t.zenithSpectrum)-1)<1e-5);
 assert.ok(Math.abs(t.diffuseLux/m.xyz(t.diffuseSpectrum)[1]-1)<1e-8);
 assert.ok(t.groundScotopic>t.groundDiffuseScotopic&&t.meanScotopic>0);
});

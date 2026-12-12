import assert from 'node:assert/strict';
import test from 'node:test';
import {scienceModule} from './module.mjs';

const m=await scienceModule();
const earth=m.WORLDS[0];
test('terrestrial density agrees with the U.S. Standard Atmosphere at geometric heights',()=>{
 // U.S. Standard Atmosphere 1976, Table I. kg/m³.
 for(const [km,density] of [[0,1.225],[10,.41351],[20,.088910],[30,.01841],[40,.003996],[50,.001027],[80,.00001846]]) {
   const actual=m.densityRatio(m.atmosphereGeometry(earth),km)*1.225;
   assert.ok(Math.abs(actual/density-1)<.001,km+' km, got '+actual);
 }
 assert.equal(earth.densityProfile,'us76');
 assert.ok(m.WORLDS.filter(w=>w.group==='Earth variants').every(w=>w.densityProfile==='us76'));
 assert.equal(m.WORLDS.find(w=>w.id==='mars').densityProfile,undefined);
});

test('the gas and squared density integrate consistently along vertical rays',()=>{
 const g=m.atmosphereGeometry(earth);
 for(const km of [.001,1.573,10.7,20,31.514,60]) {
   const exact=m.verticalColumn(g,km,g.top);
   const ray=m.pathColumns(g,[0,g.radius+km,0],[0,1,0],400);
   for(const i of [0,4])assert.ok(Math.abs(ray[i]/exact[i]-1)<2e-5,km+' km, column '+i);
   assert.ok(exact[4]<exact[0]);
 }
 // The isothermal comparison case has too many molecules at 40 km.
 assert.ok(m.overhead(g,40)<.4*Math.exp(-40/g.gasH));
 const base=m.makeOptics({...earth,densityProfile:undefined},{aerosolScale:1,absorptionOn:true});
 const air=m.makeOptics(earth,{aerosolScale:1,absorptionOn:true});
 const ratio=2*g.gasH*m.columnLength('us76',g.gasH,true)/m.columnLength('us76',g.gasH)**2;
 assert.ok(Math.abs(air.lines.pairs[22]/base.lines.pairs[22]-ratio)<1e-9);
});

test('editing Earth’s illumination alone retains its density profile',()=>{
 const draft=m.draftFromWorld(earth);
 draft.distanceAU='1.5';
 assert.equal(m.resolveCustomWorld(draft).world.densityProfile,'us76');
 draft.temperatureK='250';
 assert.equal(m.resolveCustomWorld(draft).world.densityProfile,undefined);
});

test('the Venus reference density and temperature follow VIRA and preserve the hydrostatic column',()=>{
 const venus=m.WORLDS.find(w=>w.id==='venus'),g=m.atmosphereGeometry(venus);
 assert.equal(g.densityProfile,'vira');
 for(const [km,density,temperature] of [[0,64.8,735.3],[30,10.2,496.9],[60,.469,262.8],[80,.0119,197.1]]) {
   assert.ok(Math.abs(m.densityRatio(g,km)*64.8/density-1)<1e-10);
   assert.equal(m.layerTemperature(venus,km),temperature);
   const expected=m.verticalColumn(g,km,g.top);
   const path=m.pathColumns(g,[0,g.radius+km,0],[0,1,0],400);
   for(const i of [0,4])assert.ok(Math.abs(path[i]/expected[i]-1)<2e-5);
 }
 assert.equal(m.overhead(g,0),1);
 assert.ok(Math.abs(m.columnLength(g.densityProfile,g.gasH)*1000*64.8*venus.gravityMs2/9.2e6-1)<.01);
 const draft=m.draftFromWorld(venus);
 draft.distanceAU='1.2';
 assert.equal(m.resolveCustomWorld(draft).world.densityProfile,'vira');
 draft.pressureBar='45';
 assert.equal(m.resolveCustomWorld(draft).world.densityProfile,undefined);
});

test('the Venus daylight model follows the broad Venera 11 spectrum away from the fit points',()=>{
 const venus=m.WORLDS.find(w=>w.id==='venus');
 const o={sunElevDeg:70,sunAzDeg:90,aerosolScale:1,absorptionOn:true,eyeAdapted:false,exposure:1};
 const t=m.computeTransport(venus,o,{...m.STANDARD,width:4,height:16});
 // Graphical readings in W m^-2 sr^-1 μm^-1. These measure agreement with
 // the rest of the same curve, not an independent site or weather forecast.
 for(const [nm,observed] of [[460,16],[500,34],[540,64],[590,83],[640,79],[680,55],[720,62],[750,61]]) {
   assert.ok(venus.traceAbsorption.every(([x])=>x!==nm));
   const result=1000*t.zenithSpectrum[m.NM.indexOf(nm)];
   assert.ok(Math.abs(result/observed-1)<.1,nm+' nm: '+result);
 }
 assert.ok(t.lux>11000&&t.lux<14000);
 assert.ok(t.singleLux<1e-8);
 const clear=m.computeSky(venus,{...o,absorptionOn:false});
 assert.equal(clear.tauA.g,0);
 assert.deepEqual(clear.tauR,m.computeSky(venus,o).tauR);
 const draft=m.draftFromWorld(venus);
 draft.pressureBar='30';
 assert.equal(m.resolveCustomWorld(draft).world.traceAbsorption,undefined);
});

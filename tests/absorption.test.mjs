import assert from 'node:assert/strict';
import test from 'node:test';
import {scienceModule} from './module.mjs';

const m = await scienceModule();
const world = id => m.WORLDS.find(w => w.id === id);
const options = {sunElevDeg:45, sunAzDeg:0, aerosolScale:1, absorptionOn:true, eyeAdapted:false, exposure:1};
const at = nm => m.NM.indexOf(nm);

test('saturated molecular lines depend on total path, independently of the number of segments', () => {
  for (const id of ['earth','steam-world','clear-ammonia','oxygen-remnant']) {
    const optics = m.makeOptics(world(id), options);
    for (let i=0; i<m.BANDS; i++) {
      const depth = m.opticalDepth(optics,i,[1,1,1,1,1]);
      let sum = 0;
      for (let j=0; j<64; j++) sum += m.opticalDepth(optics,i,[1/64,1/64,1/64,1/64,1/64],j/64);
      assert.ok(Math.abs(sum-depth) < 1e-10, id + ' at ' + m.NM[i] + ' nm');
      let previous = 0;
      for (let j=-100; j<=100; j++) {
        const tau = m.lineDepth(optics.lines,i,2**(j/5));
        assert.ok(tau>=previous && Number.isFinite(tau));
        previous = tau;
      }
    }
  }
  const lines = m.makeOptics(world('earth'), options).lines;
  const one = m.lineDepth(lines,at(760),1), two = m.lineDepth(lines,at(760),2);
  assert.ok(one > .25 && two > one && two < 1.7*one);
});

test('O₂ pairs follow the density squared and have separate slant and vertical columns', () => {
  const earth = {...world('earth'),densityProfile:undefined}, g = m.atmosphereGeometry(earth,false);
  const a = m.makeOptics(earth,options), b = m.makeOptics({...earth,pressureBar:earth.pressureBar*2},options);
  const peak = at(580);
  assert.ok(a.extinction[peak][4]>.008 && a.extinction[peak][4]<.010);
  assert.equal(b.extinction[peak][4], 4*a.extinction[peak][4]);
  assert.ok(a.extinction[at(630)][4]>20*a.extinction[at(650)][4]);
  const vertical = m.verticalColumn(g,g.gasH,g.top);
  assert.ok(Math.abs(vertical[4]-Math.exp(-2))<1e-9);
  const horizontal = m.pathColumns(g,[0,g.radius+.001,0],[1,0,0],512);
  assert.ok(Math.abs(horizontal[4]/horizontal[0]-Math.SQRT2)<.003);
});

test('ammonia and water selectively attenuate visible light and turn off in vacuum or with absorption disabled', () => {
  for(const [id, band, window] of [['clear-ammonia',650,620],['steam-world',720,680],['earth',760,750]]) {
    const w = world(id);
    const lines = m.makeOptics(w,options).lines;
    assert.ok(m.lineDepth(lines,at(band),1) > m.lineDepth(lines,at(window),1) + .2);
    for(const disabled of [m.makeOptics({...w,pressureBar:0},options),m.makeOptics(w,{...options,absorptionOn:false})]) {
      assert.ok(disabled.lines.depth.every(x=>x===0));
      assert.ok(disabled.lines.pairs.every(x=>x===0));
    }
  }
  const nh3 = m.makeOptics(world('clear-ammonia'),options).lines;
  // Independent ExoMolOP 0.1 bar, 300 K vertical reference at 8.35e28 molecules/m².
  for(const [nm,reference] of [[550,.5974],[620,.8807],[650,.1999],[770,.0500]]) {
    assert.ok(Math.abs(Math.exp(-m.lineDepth(nh3,at(nm),1))-reference)<.04);
  }
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { scienceModule } from './module.mjs';

const m = await scienceModule();
const scenarios = m.WORLDS.filter(world => world.group === 'Possible worlds');
const ammonia = scenarios.find(world => world.id === 'clear-ammonia');

test('possible worlds use consistent hydrostatic columns and have no inherited moons or ephemerides', () => {
  assert.ok(m.WORLD_GROUPS.includes('Possible worlds'));
  assert.equal(new Set(m.WORLDS.map(w => w.id)).size, m.WORLDS.length);
  const flux = new Map([
    ['dry-super-earth', 1.8], ['warm-sub-neptune', 8], ['hazy-archean', .8],
    ['snowball', .64], ['steam-world', 3.2], ['oxygen-remnant', 1.15], ['clear-ammonia', .47],
  ]);
  assert.equal(scenarios.length, flux.size);
  for (const w of scenarios) {
    assert.equal(w.provenance.status, 'Hypothetical atmosphere');
    assert.ok(w.provenance.sources.length);
    assert.ok(Math.abs(Object.values(w.gases).reduce((a,b) => a+b) - 1) < 1e-12);
    assert.ok(Math.abs(w.star.luminosity / w.distanceAU**2 - flux.get(w.id)) < 1e-10);
    assert.equal(w.molarMass, m.mixtureMolarMass(w.gases));
    const density = m.idealGasDensity(w.pressureBar, w.molarMass, w.temperatureK);
    assert.ok(Math.abs(w.pressureBar * 1e5 - 1000 * density * w.scaleHeightKm * w.gravityMs2) < 1e-6);
    const at = m.observe(w, {date:'2026-01-01T00:00:00Z', latitude:0, longitude:0, mode:'ephemeris'});
    assert.equal(at.hasEphemeris, false);
    assert.equal(at.distanceAU, w.distanceAU);
    assert.deepEqual(at.bodies, []);
    const roundTrip = m.resolveCustomWorld(m.draftFromWorld(w)).world;
    assert.ok(Math.abs(roundTrip.scaleHeightKm / w.scaleHeightKm - 1) < 1e-9);
  }
});

test('the ammonia atmosphere is unsaturated at the surface with optically thin cloud and haze', () => {
  const w = ammonia;
  assert.equal(w.gases.nh3, .8);
  assert.ok(w.aerosol.density + w.clouds.opticalDepth < .02);
  assert.ok(Math.abs(m.ammoniaSaturationBar(255) - 2.064) < .001);
  assert.ok(Math.abs(m.ammoniaSaturationBar(220) - .354) < .005);
  assert.equal(m.ammoniaSaturationBar(500), null);
  assert.equal(m.ammoniaSaturationBar(120), null);
  assert.ok(w.gases.nh3 * w.pressureBar < .1 * m.ammoniaSaturationBar(w.temperatureK));
  assert.ok(m.molecularScattering('nh3', 550).crossSection > m.molecularScattering('n2', 550).crossSection);
  assert.ok(m.gasLorentzFactor(w) > m.gasLorentzFactor({...w, gases:{n2:1}}));
});

test('saved worlds from before the addition of ammonia retain their original composition', () => {
  const draft = m.draftFromWorld(m.WORLDS[0]);
  const old = structuredClone(draft);
  delete old.gases.nh3;
  assert.deepEqual(m.parseCustomWorldDraft(JSON.stringify(old)), draft);
  assert.equal(m.parseCustomWorldDraft(JSON.stringify({...old, gases:{...old.gases, nh3:42}})), null);
});

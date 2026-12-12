import assert from 'node:assert/strict';
import test from 'node:test';
import { scienceModule } from './module.mjs';

const m=await scienceModule(),earth=m.WORLDS[0];
const world=id=>m.WORLDS.find(w=>w.id===id);
const night={mode:'ephemeris',date:'2024-06-06T15:30:00Z',latitude:-30,longitude:139};
const observation=m.observe(earth,night),frame=m.nightFrame(earth,observation);
const options={sunElevDeg:observation.sunElevDeg,sunAzDeg:observation.sunAzDeg,nightFrame:frame,
  aerosolScale:1,absorptionOn:true,eyeAdapted:true,exposure:1};
const q={width:9,height:21,steps:48,layers:96,discSamples:16};
const near=(x,y,eps)=>assert.ok(Math.abs(x-y)<eps,x+' vs '+y);

test('Pioneer coordinates wrap at north, have common poles and a bright Galactic bulge',()=>{
  assert.ok(m.hasPioneer());
  assert.deepEqual(m.galacticLight(0,90),m.galacticLight(117,90));
  assert.deepEqual(m.galacticLight(-23,-40),m.galacticLight(337,-40));
  assert.deepEqual(m.galacticLight(0,-4),[587.5,1236.25]);
  const [blue,red]=m.galacticLight(0,0),pole=m.galacticLight(0,90);
  assert.ok(blue>10*pole[0]&&red>15*pole[1]);
  for(let b=-90;b<=90;b+=2)for(let l=0;l<360;l+=2){
    assert.ok(m.galacticLight(l,b).every(value=>value>0&&value<1600));
  }
});

test('zodiacal light uses 500 nm SI radiance with a weaker ecliptic pole and antisolar enhancement',()=>{
  near(m.zodiacalLight(90,0),2.59e-9,1e-20);
  near(m.zodiacalLight(0,90),7.7e-10,1e-20);
  near(m.zodiacalLight(-110,30),m.zodiacalLight(110,-30),1e-20);
  assert.ok(m.zodiacalLight(180,0)>m.zodiacalLight(135,0));
  near(m.nightRadiance([0,0,0,2.59e-9],m.NM.indexOf(500)),2.59e-9,1e-20);
  const unitG2V=Float64Array.from(m.NM,(_,i)=>m.nightRadiance([1,1,0,0],i));
  const tenthMagnitude=2.54e-6*1e-4/m.DEG**2;
  near(m.xyz(unitG2V)[1]/tenthMagnitude,1,.10);
});

test('interplanetary dust reddens sunlight with solar elongation and preserves the 500 nm reference',()=>{
  const sky={galactic:frame.galactic,zodiac:{sun:[1,0,0],pole:[0,1,0]}};
  for(const [angle,short,long] of [[15,1.2,.8],[30,1.2,.8],[60,1.05,.7],[90,.9,.6],[180,.9,.6]]){
    const [,,a,b]=m.nightWeights(sky,m.direction(90+angle,0));
    for(const nm of [400,500,700]){
      const i=m.NM.indexOf(nm);
      const solar=m.zodiacalLight(angle,0)*m.SOLAR[i]/m.SOLAR[m.NM.indexOf(500)];
      near(m.nightRadiance([0,0,a,b],i)/solar,1+(nm<500?short:long)*Math.log10(nm/500),1e-12);
    }
  }
  // Identical ecliptic longitude and different latitude change elongation.
  const [,,nearSun,farSun]=m.nightWeights(sky,m.direction(90,60));
  near(nearSun/farSun,1,1e-12);
  for(let z=0;z<25;z++)assert.ok(m.zodiacalLight(z,0)>=m.zodiacalLight(z+1,0));
});

test('the South Australian night is moonless with Sagittarius overhead, axes follow the local frame',()=>{
  assert.ok(observation.sunElevDeg<-70&&m.azElev(observation.bodies[0].position)[1]<-70);
  near(m.azElev(frame.galactic[0])[1],88.9,.2);
  near(m.dot(frame.zodiac.sun,frame.zodiac.pole),0,1e-12);
  assert.ok(m.nightWeights(frame,[0,1,0])[1]>950);
  const opposite=m.nightFrame(earth,m.observe(earth,{...night,longitude:-41}));
  assert.ok(m.azElev(opposite.galactic[0])[1]<-30);
  const mars=world('mars'),planet=world('clear-ammonia');
  assert.equal(m.nightFrame(mars,m.observe(mars,night)).zodiac,undefined);
  assert.equal(m.nightFrame(planet,m.observe(planet,night)),undefined);
});

test('an airless observer receives the unattenuated map once, including its ground reflection',()=>{
  // Same frame as Earth to isolate transport from the change of axes.
  const moon=world('moon'),t=m.computeTransport(moon,options,q);
  const expected=m.meanIncidentSky(frame);
  near(t.lux/(Math.PI*m.xyz(expected)[1]),1,.002);
  assert.equal(t.lux,t.background.lux);
  assert.equal(t.background.scatteredLux,0);
  assert.ok(t.radiance.every(v=>v===0));
  const zenith=m.nightWeights(frame,[0,1,0]);
  for(const [i,v] of t.zenithSpectrum.entries())near(v/m.nightRadiance(zenith,i),1,1e-4);
  assert.ok(m.luminance(t.groundDiffuseRGB)>0);
  const b=t.background;
  for(let j=0;j<b.height;j++){
    const first=4*j*b.width,last=first+4*(b.width-1);
    for(let c=0;c<4;c++)near(b.pixels[first+c],b.pixels[last+c],1e-10);
  }
});

test('scattering redistributes incoming diffuse light while extinction dims the transmitted Milky Way',()=>{
  const t=m.computeTransport(earth,options,q);
  const bg=t.background;
  assert.ok(bg.lux<Math.PI*m.xyz(m.meanIncidentSky(frame))[1]);
  assert.ok(bg.scatteredLux>0&&bg.scatteredLux<bg.lux);
  near(t.lux,t.airglowLux+bg.lux,1e-8);
  const only=m.computeTransport(earth,{...options,airglow:'only'},q);
  assert.equal(only.background,undefined);
  near(t.lux-only.lux,bg.lux,1e-8);
  const i=m.NM.indexOf(550);
  const inc=m.nightRadiance(m.nightWeights(frame,[0,1,0]),i);
  const received=t.zenithSpectrum[i]-only.zenithSpectrum[i];
  assert.ok(received>0&&received<inc);
});

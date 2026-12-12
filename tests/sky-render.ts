import * as THREE from 'three';
import {WORLDS,type WorldSpec} from '../src/science/worlds';
import {computeSky,displayGain,transmission,type SkyOptions} from '../src/science/atmosphere';
import {computeTransport,STANDARD,type TransportResult} from '../src/science/transport';
import {loadPioneer} from '../src/science/nightSky';
import {observe,nightFrame,type AstronomyState} from '../src/science/astronomy';
import {direction,DEG,stellarDisc,observerRayLookup,sphereHit,scale,sub,unit,dot,length} from '../src/science/geometry';
import {luminance,rgb,BAND_RGB,NM} from '../src/science/spectrum';
import {SOLAR_LIMB,limbRadiance,shadowGeometry} from '../src/science/disc';
import {stellarGlare,veilingRatio} from '../src/science/glare';
import {scotopic} from '../src/science/vision';
import {createSkyMaterial,bindTransport,updateSkyUniforms} from '../src/three/skyShader';
import {adaptingWhite,createDisplay} from '../src/three/display';
import {createStars,starAttributes} from '../src/three/stars';
import {companionIlluminants} from '../src/science/lighting';

const checks:{name:string;passed:boolean;detail?:unknown}[]=[],errors:string[]=[];
const check=(name:string,passed:boolean,detail?:unknown)=>checks.push({name,passed,detail});
const world=(id:string)=>WORLDS.find(w=>w.id===id)!;
const options:SkyOptions={sunElevDeg:45,sunAzDeg:90,aerosolScale:1,absorptionOn:true,eyeAdapted:true,exposure:1};
const observation={date:'2026-10-30T06:00:00Z',latitude:20,longitude:0,mode:'manual' as const};
const examples=new URLSearchParams(location.search).has('gallery');
const quality=examples?STANDARD:{width:24,height:20,steps:48,layers:128,discSamples:32};
const renderer=new THREE.WebGLRenderer({antialias:false,preserveDrawingBuffer:true});renderer.setSize(320,200);renderer.outputColorSpace=THREE.LinearSRGBColorSpace;
renderer.debug.onShaderError=(gl,p,v,f)=>errors.push([gl.getProgramInfoLog(p),gl.getShaderInfoLog(v),gl.getShaderInfoLog(f)].join('\n'));
const sky=createSkyMaterial(),display=createDisplay(sky.uniforms),stars=createStars(),geometry=new THREE.PlaneGeometry(2,2),camera=new THREE.Camera();
const scene=new THREE.Scene(),post=new THREE.Scene(),starScene=new THREE.Scene();scene.add(new THREE.Mesh(geometry,sky.material));post.add(new THREE.Mesh(geometry,display.material));starScene.add(stars.points);
const target=new THREE.WebGLRenderTarget(320,200,{type:THREE.FloatType,depthBuffer:false}),starTarget=target.clone();
display.uniforms.uScene.value=target.texture;display.uniforms.uStars.value=starTarget.texture;
let current:TransportResult;
function point(yaw:number,pitch:number,fov=60,fisheye=false){
 const f=new THREE.Vector3().fromArray(direction(yaw,pitch)),r=new THREE.Vector3().crossVectors(f,new THREE.Vector3(0,1,0)).normalize(),up=new THREE.Vector3().crossVectors(r,f);
 for(const u of [sky.uniforms,stars.uniforms]){u.uForward.value.copy(f);u.uRight.value.copy(r);u.uUp.value.copy(up);u.uResolution.value.set(target.width,target.height);u.uFov.value=fov*DEG;u.uFisheye.value=fisheye;u.uYaw.value=yaw*DEG;}
}
function setup(w:WorldSpec,o:Partial<SkyOptions>={},bodies=true){
 display.setGlare(null);
 const s=computeSky(w,{...options,...o}),a=observe(w,observation,s.sunElevDeg,s.sunAzDeg);
 if(!bodies)a.bodies=[];
 current=computeTransport(w,s,quality);updateSkyUniforms(sky.uniforms,w,s,a);bindTransport(sky.uniforms,current);sky.uniforms.uTerrain.value=false;
 const mean=.5*(current.meanLuminance+Math.max(0,luminance(current.groundRGB)));display.uniforms.uGain.value=displayGain(mean,s.eyeAdapted)*s.exposure;
 display.uniforms.uAdaptation.value=s.eyeAdapted?.75:0;const e=current.diffuseRGB.map((v,i)=>v+s.directHorizontalRGB[i]);display.uniforms.uWhite.value.copy(adaptingWhite(e));
 return {s,a,t:current};
}
function render(){renderer.setClearColor(0,0);renderer.setRenderTarget(target);renderer.clear();renderer.render(scene,camera);renderer.setRenderTarget(starTarget);renderer.clear();renderer.render(starScene,camera);renderer.setRenderTarget(null);renderer.render(post,camera);}
function raw(x:number,y:number){const out=new Float32Array(4);renderer.readRenderTargetPixels(target,x,y,1,1,out);return Array.from(out);}
function fullRaw(){const p=new Float32Array(target.width*target.height*4);renderer.readRenderTargetPixels(target,0,0,target.width,target.height,p);return p;}
function gallery(name:string){const f=document.createElement('figure'),img=document.createElement('img'),c=document.createElement('figcaption');img.src=renderer.domElement.toDataURL();c.textContent=name;f.append(img,c);document.querySelector('#gallery')!.append(f);}
function resize(w:number,h:number){target.setSize(w,h);starTarget.setSize(w,h);renderer.setSize(w,h);}
function displayPixel(){
 const gl=renderer.getContext(),pixel=new Uint8Array(4);
 gl.readPixels(target.width>>1,target.height>>1,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
 return Array.from(pixel.slice(0,3));
}
// A 480 nm spectral line is physically real but lies outside the sRGB triangle.
// At exposed luminance 0.16 the specified shoulder should return Y = 0.16/1.16.
function checkDisplayGamut(){
 const band=BAND_RGB[NM.indexOf(480)],gain=.16/luminance(band);
 const blank=new THREE.DataTexture(new Float32Array(4),1,1,THREE.RGBAFormat,THREE.FloatType);
 const line=new THREE.DataTexture(new Float32Array([...band,0]),1,1,THREE.RGBAFormat,THREE.FloatType);
 blank.needsUpdate=true;line.needsUpdate=true;
 display.uniforms.uStars.value=blank;display.uniforms.uScene.value=line;display.uniforms.uGain.value=gain;
 display.uniforms.uAdaptation.value=0;display.uniforms.uNight.value=0;
 renderer.setRenderTarget(null);renderer.render(post,camera);
 const bytes=displayPixel(),y=luminance(bytes.map(b=>{const c=b/255;return c<=.04045?c/12.92:((c+.055)/1.055)**2.4;}));
 const expected=.16/1.16;
 check('Display gamut mapping preserves the target luminance of saturated spectral colours',Math.abs(y-expected)<.003,{bytes,y,expected});
 display.uniforms.uStars.value=starTarget.texture;display.uniforms.uScene.value=target.texture;
 blank.dispose();line.dispose();
}
function compareIlluminants(section:string,starElevation:number,yaw:number,pitch:number,fov:number){
 const grid=document.getElementById(section)!;
 const rows:Record<string,{title:string;cells:HTMLTableRowElement}>={};
 const table=document.createElement('table');grid.append(table);
 const header=table.insertRow();header.insertCell().textContent='Earth atmosphere';
 for(const [id,title] of [['fixed','Fixed camera'],['reference','Auto exposure, D65 white'],['adapted','Adapted display']]){
  const cells=table.insertRow();cells.insertCell().textContent=title;rows[id]={title,cells};
 }
 const measurements=[];
 for(const id of ['earth-m-dwarf','earth-k-dwarf','earth','earth-f-dwarf','earth-a-dwarf']){
  const preset=world(id);
  const w=id==='earth'?{...preset,distanceAU:1/Math.sqrt(.8)}:preset;
  const spectrum=w.star.spectrum;
  header.insertCell().textContent=`${w.star.type} · ${spectrum==='solar'?'ASTM G173':spectrum==='phoenix'?'PHOENIX':'Planck'}`;
  const {s,t}=setup(w,{sunAzDeg:90,sunElevDeg:starElevation},false);
  point(yaw,pitch,fov);render();
  const [r,g,b]=raw(target.width>>1,target.height>>1);
  const automaticGain=display.uniforms.uGain.value;
  const pixels:Record<string,number[]>={};
  for(const mode of ['fixed','reference','adapted']){
   display.setGlare(mode==='adapted'?stellarGlare(w,s,false):null);
   display.uniforms.uGain.value=mode==='fixed'?displayGain(0,false):automaticGain;
   display.uniforms.uAdaptation.value=mode==='adapted'?.75:0;
   renderer.setRenderTarget(null);renderer.render(post,camera);
   pixels[mode]=displayPixel();
   const img=document.createElement('img');img.alt=`${w.star.type}, ${rows[mode].title}`;img.src=renderer.domElement.toDataURL();rows[mode].cells.insertCell().append(img);
  }
  measurements.push({type:w.star.type,spectrum,temperatureK:w.star.tempK,distanceAU:w.distanceAU,fluxWm2:s.fluxWm2,lux:t.lux,radianceRGB:[r,g,b],luminance:luminance([r,g,b]),blueRed:b/r,pixels});
 }
 const cool=measurements[0],hot=measurements[4];
 check(`Matched terrestrial skies respond to stellar classes at ${starElevation}° elevation`,
  measurements.every(x=>Math.abs(x.fluxWm2-1088.8)<.01&&x.spectrum===(x.type==='G2V'?'solar':'phoenix'))&&
  hot.blueRed>cool.blueRed*1.5&&hot.pixels.fixed[2]>cool.pixels.fixed[2],measurements);
}
async function compareWorlds(){
 const panel=document.querySelector<HTMLElement>('#worlds')!;
 panel.hidden=false;
 stars.points.visible=false;
 resize(660,360);
 for(const id of ['earth','dry-super-earth','snowball','hazy-archean','venus','steam-world','warm-sub-neptune','oxygen-remnant','clear-ammonia']){
  const w=world(id);
  const {s,t}=setup(w,{sunElevDeg:12},false);
  sky.uniforms.uTerrain.value=!w.horizonDiffuse;
  display.setGlare(stellarGlare(w,s,true));
  point(115,16);render();
  const fig=document.createElement('figure'),img=document.createElement('img'),c=document.createElement('figcaption');
  const title=document.createElement('strong'),units=document.createElement('span');
  title.textContent=w.name;
  units.textContent=w.star.type+' · '+Math.round(t.lux).toLocaleString('en-US')+' lx';
  img.src=renderer.domElement.toDataURL();img.alt=w.name+' from the reference surface';
  c.append(title,units);fig.append(img,c);panel.querySelector('.tiles')!.append(fig);
  const pixel=displayPixel();
  check(w.name+' has finite daylight',Number.isFinite(t.lux)&&t.lux>0&&pixel.some(v=>v>0),{pixel,lux:t.lux});
  await img.decode();
 }
 display.setGlare(null);
}
try{
 if(examples){
  await compareWorlds();
 }else{
 const moon=world('moon');
 // Exercise the actual additive star pass. The earlier CPU-only test could
 // pass even when blending erased every stellar fragment from the framebuffer.
 setup(moon,{sunElevDeg:-45},false);point(90,45);
 stars.geometry.setAttribute('position',new THREE.Float32BufferAttribute(direction(90,45),3));
 const referenceFlux=2.54e-6;
 stars.geometry.setAttribute('flux',new THREE.Float32BufferAttribute(Array(3).fill(referenceFlux),3));
 render();
 const starPixels=new Float32Array(16*16*4);
 renderer.readRenderTargetPixels(starTarget,152,92,16,16,starPixels);
 const pixelAngle=2*Math.tan(30*DEG)/200;
 let measuredStarFlux=0;
 for(let y=0;y<16;y++)for(let x=0;x<16;x++){
  const u=(x-7.5)*pixelAngle,v=(y-7.5)*pixelAngle;
  measuredStarFlux+=starPixels[4*(16*y+x)]*pixelAngle**2/(1+u*u+v*v)**1.5;
 }
 check('Catalogue point flux reaches the HDR star buffer',Math.abs(measuredStarFlux/referenceFlux-1)<.02,{referenceFlux,measuredStarFlux});
 stars.geometry.setAttribute('position',new THREE.Float32BufferAttribute([],3));
 stars.geometry.setAttribute('flux',new THREE.Float32BufferAttribute([],3));
 // Look straight down from one cloud width above a half-Gaussian absorbing
 // layer. Its surface-to-observer column is erf(1/√2) of the prescribed tau.
 const fog={...moon,clouds:{...moon.clouds,opticalDepth:1,centreKm:0,sigmaKm:.1,singleScatteringAlbedo:0}};
 const fogScene=setup(fog,{observerHeightKm:.1},false);
 fogScene.t.groundDiffuseRGB.fill(1);fogScene.t.groundLights=[];fogScene.t.radiance.fill(0);
 bindTransport(sky.uniforms,fogScene.t);point(90,-89.99,2);render();
 const terrainTransmission=raw(160,100)[0],expectedFog=Math.exp(-.682689492);
 check('A ground-level cloud attenuates terrain by its specified above-surface column',Math.abs(terrainTransmission-expectedFog)<.002,{terrainTransmission,expectedFog});
 // Odd dimensions place the sampled pixel exactly at the photosphere
 // centre, independent of its apparent size and limb darkening.
 resize(321,201);
 const sunlitMoon=setup(moon,{},false);
 const glare=stellarGlare(moon,sunlitMoon.s,false)!;
 for(const fish of [false,true]){
   const angle=fish?45:5;
   point(90,45+angle,30,fish);
   const expected=luminance(glare.illumination)*veilingRatio(angle,glare.radiusDeg);
   display.uniforms.uAdaptation.value=0;display.uniforms.uGain.value=.2/expected;
   display.setGlare(glare);render();
   const veil=displayPixel().map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
   const y=luminance(veil),measured=y/(1-y)/display.uniforms.uGain.value;
   display.setGlare(null);renderer.render(post,camera);
   const original=displayPixel();
   check('Ocular glare at '+angle+'° affects only the display in '+(fish?'fisheye':'perspective'),
     Math.abs(measured/expected-1)<.025&&original.every(v=>v===0)&&raw(160,100)[0]===0,{expected,measured,original});
 }
 point(90,45,2);render();const disc1=raw(160,100)[0],outer=raw(182,100)[0];
 setup({...moon,distanceAU:2},{},false);point(90,45,2);render();const disc2=raw(160,100)[0];
 check('GPU resolved stellar radiance is independent of distance',Math.abs(disc1/disc2-1)<1e-5,{disc1,disc2});
 check('Resolved solar limb is darker than the centre',outer>0&&outer<disc1*.9,{disc1,outer});
 resize(320,200);
 for (const id of ['clear-ammonia','oxygen-remnant']) {
  const w=world(id), {s}=setup(w,{sunElevDeg:89.99},false);
  point(90,s.sunApparentElevDeg!,2);render();
  const medium=observerRayLookup(w).sample(direction(90,89.99))!;
  const tr=transmission(s.optics,medium.columns);
  const expected=rgb(s.discRadiance.map((v,i)=>v*tr[i]*s.refraction.gain)), measured=raw(160,100).slice(0,3);
  check(id+' disc transmission agrees with the CPU spectral model',expected.every((v,i)=>Math.abs(v-measured[i])<Math.max(...expected)*.002),{expected,measured});
 }
 resize(256,256);
 function integratedDisc(distanceAU:number){const w={...moon,distanceAU};setup(w,{},false);point(90,45,10);render();const p=fullRaw();let sum=0;for(let y=0;y<256;y++)for(let x=0;x<256;x++){const u=(2*(x+.5)/256-1)*Math.tan(5*DEG),v=(2*(y+.5)/256-1)*Math.tan(5*DEG);const omega=(2*Math.tan(5*DEG)/256)**2/(1+u*u+v*v)**1.5;sum+=p[(y*256+x)*4]*omega;}return sum;}
 const energyA=integratedDisc(20),energyB=integratedDisc(40);check('Unresolved stellar disc conserves inverse-square angular flux',Math.abs(energyA/energyB/4-1)<.08,{energyA,energyB});
 setup(moon,{sunElevDeg:0,sunAzDeg:0},false);point(0,90,60,true);render();const p=fullRaw();let centre=0,rim=0;
 for(let y=0;y<256;y++)for(let x=0;x<256;x++){const yval=p[(y*256+x)*4];const radius=Math.hypot(x+0.5-128,y+.5-128);if(radius<60)centre+=yval;else if(radius>105&&radius<111)rim+=yval;}
 check('Actual fisheye places a horizon star on the rim',rim>0&&centre===0,{centre,rim});gallery('Airless 180° fisheye: horizon star on rim');
 resize(320,200);
 setup(world('earth'),{sunElevDeg:45});point(180,35);render();const earthPixel=raw(160,100);check('Earth daylight side sky is spectrally blue',earthPixel[2]>earthPixel[0]*1.3,earthPixel);gallery('Earth · 45° stellar elevation');
 // A height field seen from above has no holes below the skyline.
 // Zoom in on near-tangent rays that used to exhaust the distance march.
 sky.uniforms.uTerrain.value=true;
 for(const yaw of [67,88]){
   point(yaw,1,4);render();const scene=fullRaw();
   let holes=0,terrainPixels=0;
   for(let x=0;x<target.width;x++){
     let skySeen=false;
     for(let y=0;y<target.height;y++){
       if(scene[4*(target.width*y+x)+3]<.5)skySeen=true;
       else {terrainPixels++;if(skySeen)holes++;}
     }
   }
   check('Continuous terrain silhouette at '+yaw+'° heading',holes===0&&terrainPixels>0&&terrainPixels<target.width*target.height,{holes,terrainPixels});
 }
 setup(world('earth'),{sunElevDeg:2});point(90,8);render();gallery('Earth · 2° · adapted display');
 setup(world('mars'),{sunElevDeg:2});point(90,8);render();gallery('Mars · assumed dust optics');
 setup(world('venus'),{sunElevDeg:45});point(90,45);render();const centreVenus=raw(160,100),leftVenus=raw(130,100);check('Opaque Venus clouds remove the direct stellar image',Math.abs(centreVenus[0]/leftVenus[0]-1)<.2,{centreVenus,leftVenus});gallery('Venus · 45° · prescribed clouds');
 const zenithOffset=4*(current.height-1)*current.width;
 const venusZenith=luminance(current.radiance.subarray(zenithOffset,zenithOffset+3));
 for(const dome of [false,true])for(const terrain of [false,true]) {
   sky.uniforms.uTerrain.value=terrain;
   point(90,89.999,60,dome);render();
   const pixels=fullRaw();
   let worst=0,opaque=0;
   // Sample a cap covering the old spurious ~10° black disc, including
   // rays both inside and immediately outside its rim.
   for(let y=0;y<200;y++)for(let x=0;x<320;x++) {
     const r=Math.hypot(x+.5-160,y+.5-100);
     if(r>(dome?13:42))continue;
     const offset=4*(y*320+x);
     worst=Math.max(worst,Math.abs(luminance(pixels.subarray(offset,offset+3))/venusZenith-1));
     if(pixels[offset+3]>.5)opaque++;
   }
   check('Venus zenith stays sky in '+(dome?'fisheye':'perspective')+(terrain?' with terrain':' on a smooth sphere'),
     venusZenith>0&&worst<.09&&opaque===0,{venusZenith,worst,opaque});
 }
 const vacuum=setup(moon,{sunElevDeg:-40},false);const a={...vacuum.a,bodies:[{name:'reference moon',position:direction(90,40).map(x=>x*300000) as [number,number,number],radiusKm:2000,albedo:.3,colour:'#cccccc',sunDirection:direction(270,-34),approximate:false}]};
 const full=computeSky(moon,{...options,sunElevDeg:-34,sunAzDeg:270});updateSkyUniforms(sky.uniforms,moon,full,a);point(90,40,5);render();const lit=raw(160,100)[0];
 const newMoon=computeSky(moon,{...options,sunElevDeg:40,sunAzDeg:90});updateSkyUniforms(sky.uniforms,moon,newMoon,a);render();const dark=raw(160,100)[0];
 check('Companion phase follows stellar illumination, with no positive night-light floor',lit>1&&dark<lit*.001,{lit,dark});
 const absorbing={...moon,aerosol:{...moon.aerosol,density:100,albedo:0}};
 setup(absorbing,{sunElevDeg:-34,sunAzDeg:270},false);updateSkyUniforms(sky.uniforms,absorbing,computeSky(absorbing,{...options,sunElevDeg:-34,sunAzDeg:270}),a);render();const obscured=raw(160,100)[0];
 check('Foreground absorption extinguishes a bright companion',obscured<lit*1e-8,{obscured});
 // Same catalogue source in clear vacuum and a purely absorbing column.
 const catalogue=[[1,0,0,10,0,0,0,0,.65]],frame={...vacuum.a,east:[1,0,0],up:[0,0,1],north:[0,1,0],observerEQJ:[0,0,0]} as AstronomyState;
 const clear=starAttributes(catalogue,moon,full,frame,observation,vacuum.t),blocked=starAttributes(catalogue,absorbing,computeSky(absorbing,options),frame,observation,current);
 check('Catalogue starlight is attenuated by the atmosphere',clear.colours.length>0&&blocked.colours.length===0);
 setup({...world('saturn'),clouds:{...world('saturn').clouds,opticalDepth:0}},{sunElevDeg:25});point(180,30);render();gallery('Saturn · latitude 20° · cloud layer disabled');
 setup(world('wasp-12b'),{sunElevDeg:-15});point(90,5);render();check('WASP partial-disc setting remains illuminated',current.lux>1000,current.lux);gallery('WASP-12b · centre −15°, upper limb above horizon');
 // An explicitly transparent reference medium isolates refraction geometry and
 // radiometry from Earth's very strong, wavelength-dependent horizon extinction.
 resize(512,512);
 const reference=setup(world('earth'),{sunElevDeg:0,refractionOn:true,absorptionOn:false},false);
 reference.s.optics.extinction.forEach(c=>c.fill(0));reference.t.radiance.fill(0);
 reference.t.groundDirectRGB.fill(0);reference.t.groundDiffuseRGB.fill(0);
 updateSkyUniforms(sky.uniforms,world('earth'),reference.s,reference.a);bindTransport(sky.uniforms,reference.t);
 const apparent=reference.s.sunApparentElevDeg!;
 point(90,apparent,2);render();const image=fullRaw();
 const intrinsic=rgb(reference.s.discRadiance.map((v,i)=>v*limbRadiance(1,SOLAR_LIMB[i])))[0],centreImage=raw(256,256)[0];
 check('Refracted resolved radiance follows the L/n² invariant',Math.abs(centreImage/(intrinsic*reference.s.refraction.gain)-1)<.00015,{centreImage,intrinsic,gain:reference.s.refraction.gain});
 let energy=0,sx=0,sy=0,sxx=0,syy=0;
 for(let y=0;y<512;y++)for(let x=0;x<512;x++){
  const u=(2*(x+.5)/512-1)*Math.tan(DEG),v=(2*(y+.5)/512-1)*Math.tan(DEG);
  const omega=(2*Math.tan(DEG)/512)**2/(1+u*u+v*v)**1.5,w=image[(y*512+x)*4]*omega;
  energy+=w;sx+=w*u;sy+=w*v;sxx+=w*u*u;syy+=w*v*v;
 }
 const flattening=Math.sqrt((syy/energy-(sy/energy)**2)/(sxx/energy-(sx/energy)**2));
 check('GPU horizon disc is lifted and flattened by the shared ray geometry',apparent>.4&&apparent<.7&&flattening>.65&&flattening<.95,{apparent,flattening});
 const lookup=observerRayLookup(world('earth'));
 const predicted=rgb(reference.s.spectrum)[0]*stellarDisc(direction(90,0),reference.s.starAngularDeg*DEG/2,4096).reduce((sum,q)=>sum+q.weight*(lookup.sample(q.dir)?.focusing??0),0);
 check('Refracted GPU disc flux agrees with independent incident-cap quadrature',Math.abs(energy/predicted-1)<.015,{energy,predicted,ratio:energy/predicted});
 gallery('Transparent refractive reference · true centre 0° · disc lifted and flattened');
 const below=direction(90,-.3),testFrame={...reference.a,east:[1,0,0],up:[0,1,0],north:[0,0,-1],observerEQJ:[0,0,0]} as AstronomyState;
 const refractedStar=starAttributes([[1,...below.map(v=>v*10),0,0,0,-5,.65]],world('earth'),reference.s,testFrame,observation,reference.t);
 const expectedStar=lookup.sample(below)!;
 check('Catalogue stars use the same apparent position and focusing as the disc',refractedStar.positions.length===3&&refractedStar.positions[1]>0&&Math.abs(refractedStar.positions[1]-expectedStar.direction[1])<2e-5&&Math.abs(luminance(Array.from(refractedStar.colours) as [number,number,number])/(2.54e-4*expectedStar.focusing)-1)<.005,{apparentY:refractedStar.positions[1],expectedY:expectedStar.direction[1],focusing:expectedStar.focusing});
 const sourceBody={name:'reference companion',position:direction(270,70).map(v=>v*300000) as [number,number,number],radiusKm:1737.4,albedo:.12,colour:'#bbbbbb',sunDirection:direction(90,-80),approximate:false};
 const sourceScene={...observe(moon,observation,-80,90),bodies:[sourceBody]};
 const illuminants=companionIlluminants(moon,sourceScene),moonlit=setup(moon,{sunElevDeg:-80,illuminants},false);
 updateSkyUniforms(sky.uniforms,moon,moonlit.s,sourceScene);point(270,70,2);render();
 const companionImage=fullRaw();let companionFlux=0,coveredOmega=0;
 for(let y=0;y<512;y++)for(let x=0;x<512;x++){
  const u=(2*(x+.5)/512-1)*Math.tan(DEG),v=(2*(y+.5)/512-1)*Math.tan(DEG);
  companionFlux+=companionImage[(y*512+x)*4]*(2*Math.tan(DEG)/512)**2/(1+u*u+v*v)**1.5;
  coveredOmega+=companionImage[(y*512+x)*4+3]*(2*Math.tan(DEG)/512)**2/(1+u*u+v*v)**1.5;
 }
 const incident=rgb(illuminants[0].spectrum)[0];
 const sphereFlux=stellarDisc(unit(sourceBody.position),Math.asin(sourceBody.radiusKm/length(sourceBody.position)),16384).reduce((sum,q)=>{
  const t=sphereHit(scale(sourceBody.position,-1),q.dir,sourceBody.radiusKm),normal=unit(sub(scale(q.dir,t),sourceBody.position));
  return sum+q.weight*Math.max(0,dot(normal,direction(90,-80)))*(sourceBody.radiusKm/length(sourceBody.position))**2;
 },0)*rgb(moonlit.s.spectrum)[0]*.12;
 const profile=[[-60,0],[-30,0],[0,0],[30,0],[60,0],[0,-60],[0,60]].map(([dx,dy])=>{
  const x=256+dx,y=256+dy,u=(2*(x+.5)/512-1)*Math.tan(DEG),v=(2*(y+.5)/512-1)*Math.tan(DEG);
  const d=sky.uniforms.uForward.value.clone().addScaledVector(sky.uniforms.uRight.value,u).addScaledVector(sky.uniforms.uUp.value,v).normalize().toArray() as [number,number,number];
  const t=sphereHit(scale(sourceBody.position,-1),d,sourceBody.radiusKm),normal=unit(sub(scale(d,t),sourceBody.position));
  return {dx,dy,gpu:companionImage[(y*512+x)*4],cpu:rgb(moonlit.s.spectrum)[0]*.12/Math.PI*Math.max(0,dot(normal,direction(90,-80)))};
 });
 check('Rendered companion flux agrees with its independent ground illuminant',Math.abs(companionFlux/incident-1)<.01&&Math.abs(companionFlux/sphereFlux-1)<.003,{companionFlux,incident,sphereFlux,ratio:companionFlux/incident,coveredOmega,expectedOmega:Math.PI*(sourceBody.radiusKm/300000)**2});
 check('Resolved companion surface normals agree with independent finite-sphere rays',profile.every(p=>Math.abs(p.gpu/p.cpu-1)<.01),profile);
 point(270,-30,60);render();const litGround=raw(256,256);
 check('Reflected companion light reaches the rendered night ground',litGround[0]>.001&&moonlit.s.secondaryDirectLux>.1,{litGround,directLux:moonlit.s.secondaryDirectLux});
 gallery('Airless night ground illuminated by a Lambertian companion');
 const moonSpectrum=reference.s.spectrum.map(e=>e*1e-6);
 setup(world('earth'),{sunElevDeg:-80,illuminants:[{name:'reference moon',direction:direction(20,35),radiusRad:.00465,spectrum:moonSpectrum}]},false);
 point(20,35,10);render();const nearMoon=raw(256,256)[0];point(160,35,10);render();const oppositeMoon=raw(256,256)[0];
 check('Secondary sky glow follows the companion azimuth in the GPU renderer',nearMoon>oppositeMoon*1.2&&oppositeMoon>0,{nearMoon,oppositeMoon});
 gallery('Earth night sky near the reference moon · scattering from reflected light');
 const night=setup(world('earth'),{sunElevDeg:-30,airglow:'only'},false);
 point(90,89.999,5);sky.uniforms.uNight.value=1;render();
 const rodPixel=raw(256,256),rodTarget=scotopic(night.t.zenithSpectrum);
 check('Dark-adapted shader preserves the CIE scotopic integral for nightglow',
   rodPixel.slice(0,3).every(v=>Math.abs(v/rodTarget-1)<.001)&&rodPixel[3]===0,{rodPixel,rodTarget});
 point(90,-80,5);render();
 const rodGround=raw(256,256);
 check('Dark-adapted ground retains its spectrum and occludes background stars',
   Math.abs(rodGround[0]/night.t.groundScotopic-1)<.005&&rodGround[3]===1,{rodGround,target:night.t.groundScotopic});
 sky.uniforms.uNight.value=0;
 const map=await fetch(new URL('../src/science/data/pioneer.bin',import.meta.url));
 check('Pioneer diffuse sky loads',map.ok&&loadPioneer(new Uint8Array(await map.arrayBuffer())));
 const sa=observe(world('earth'),{mode:'ephemeris',date:'2024-06-06T15:30:00Z',latitude:-30,longitude:139});
 const cosmos=setup(moon,{sunElevDeg:-77,nightFrame:nightFrame(world('earth'),sa)},false);
 const testStars=[6.4,6.6].map((mag,i)=>[i,0,0,10,0,0,0,mag,.65]);
 const selected=starAttributes(testStars,moon,cosmos.s,frame,observation,cosmos.t);
 check('Only stars brighter than the Pioneer cutoff are resolved with the map',selected.positions.length===3);
 point(0,89.999,2);render();
 const backgroundY=luminance(raw(256,256)),referenceY=luminance(rgb(cosmos.t.zenithSpectrum));
 check('Zenith through the celestial background texture matches the spectral calculation',referenceY>0&&Math.abs(backgroundY/referenceY-1)<.003,{backgroundY,referenceY});
 point(0,-80,5);render();const darkGround=raw(256,256);
 check('The celestial background illuminates ground without shining through it',
   darkGround[3]===1&&Math.abs(darkGround[0]/cosmos.t.groundRGB[0]-1)<.003,{darkGround,target:cosmos.t.groundRGB});
 const dallas={mode:'ephemeris' as const,date:'2024-04-08T18:43:00Z',latitude:32.78,longitude:-96.8};
 const eclipse=observe(world('earth'),dallas);
 const eWorld={...world('earth'),distanceAU:eclipse.distanceAU};
 const eOptions={...options,sunElevDeg:eclipse.sunElevDeg,sunAzDeg:eclipse.sunAzDeg,shadow:shadowGeometry(eWorld,eclipse)};
 const eSky=computeSky(eWorld,eOptions),eResult=computeTransport(eWorld,eOptions,quality);
 updateSkyUniforms(sky.uniforms,eWorld,eSky,eclipse);bindTransport(sky.uniforms,eResult);
 point(eclipse.sunAzDeg,eSky.sunApparentElevDeg!,2);
 display.uniforms.uGain.value=.18/eResult.meanLuminance;display.uniforms.uAdaptation.value=0;
 render();
 const darkCentre=luminance(raw(256,256)),halo=luminance(raw(343,256));
 const brightRim=fullRaw().reduce((v,c,i)=>i%4===1?Math.max(c,v):v,0);
 check('Dallas totality hides the photosphere with a visible, finite corona',
   eSky.starTransmission===0&&darkCentre>0&&darkCentre<20&&halo>darkCentre*10&&brightRim<2e4,
   {darkCentre,halo,brightRim,diffuseLux:eResult.diffuseLux});
 gallery('Dallas · 8 April 2024 · totality and solar corona');
 checkDisplayGamut();
 }
 resize(280,180);compareIlluminants('comparison',45,180,20,65);compareIlluminants('comparison-low',2,90,8,60);
 check('Shaders compile and link',errors.length===0,errors);check('No WebGL errors',renderer.getContext().getError()===0);
}catch(e){errors.push(String(e));check('Harness completed',false,String(e));}
finally{
 const result={passed:checks.every(c=>c.passed),checks,errors};(window as unknown as {skyRenderResults:typeof result}).skyRenderResults=result;
 document.querySelector('#results')!.textContent=JSON.stringify(result,null,2);document.title=`${result.passed?'PASS':'FAIL'} — physical rendering checks`;
 renderer.dispose();target.dispose();starTarget.dispose();geometry.dispose();sky.material.dispose();sky.uniforms.uBodyReflectance.value.dispose();sky.uniforms.uNightSky.value.dispose();display.material.dispose();display.uniforms.uGlare.value.dispose();stars.material.dispose();stars.geometry.dispose();
}

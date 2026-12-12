import {useEffect,useMemo,useState} from 'react';
import SkyView,{type ViewState} from './three/SkyView';
import {WORLDS,EARTH_HOSTS} from './science/worlds';
import {computeSky} from './science/atmosphere';
import {glowModel,type GlowMode} from './science/airglow';
import {hasPlanetaryEphemeris,nightFrame,observe,type Observation} from './science/astronomy';
import {useTransport} from './science/useTransport';
import {shadowGeometry} from './science/disc';
import {companionIlluminants} from './science/lighting';
import {DisplayPanel,Hud,Slider,WorldPanel} from './ui/controls';
import WorldEditor from './ui/WorldEditor';
import {CUSTOM_STORAGE_KEY,CUSTOM_WORLD_ID,draftFromWorld,parseCustomWorldDraft,resolveCustomWorld,type CustomWorldDraft} from './science/customWorld';

const compactView=()=>window.matchMedia('(max-width: 767px), (max-height: 549px)').matches;
const DEFAULT_VIEW:ViewState={yawDeg:90,pitchDeg:8,fisheye:false,fov:60,terrain:true};
// Comparison controls keep their own pointing, illuminant and exposure.
// Leaving comparison mode restores the observer's ordinary camera.
function useCamera(){
 const [sunElev,setSunElev]=useState(2),[sunAz,setSunAz]=useState(90);
 const [eye,setEye]=useState(true),[exposure,setExposure]=useState(1);
 const [view,setView]=useState(DEFAULT_VIEW);
 return {sunElev,setSunElev,sunAz,setSunAz,eye,setEye,exposure,setExposure,view,setView};
}
export default function App(){
 const [customDraft,setCustomDraft]=useState<CustomWorldDraft|null>(()=>{
  try{return parseCustomWorldDraft(localStorage.getItem(CUSTOM_STORAGE_KEY));}catch{return null;}
 });
 const customWorld=useMemo(()=>customDraft?resolveCustomWorld(customDraft).world:undefined,[customDraft]);
 const [worldId,setWorldId]=useState(customDraft?CUSTOM_WORLD_ID:'earth');
 const base=(worldId===CUSTOM_WORLD_ID?customWorld:WORLDS.find(w=>w.id===worldId))??WORLDS[0];
 const [editorOpen,setEditorOpen]=useState(false),[storageNotice,setStorageNotice]=useState('');
 const [aerosol,setAerosol]=useState(1);
 const [dustOn,setDustOn]=useState(true),[cloudsOn,setCloudsOn]=useState(true),[absorption,setAbsorption]=useState(true);
 const [glow,setGlow]=useState<GlowMode>('on'),[uv,setUv]=useState(1);
 const [refraction,setRefraction]=useState(true),[background,setBackground]=useState(true);
 const [glare,setGlare]=useState(true);
 const [adaptColours,setAdaptColours]=useState(true);
 const [worldsOpen,setWorldsOpen]=useState(()=>!compactView()),[displayOpen,setDisplayOpen]=useState(()=>!compactView()),[teleOpen,setTeleOpen]=useState(true);
 const [compact,setCompact]=useState(compactView),[skyOnly,setSkyOnly]=useState(false);
 const [observation,setObservation]=useState<Observation>({date:'2026-10-30T06:00:00Z',latitude:0,longitude:0,mode:'manual'});
 const comparing=observation.mode==='comparison';
 const normal=useCamera(),comparison=useCamera();
 const {sunElev,setSunElev,sunAz,setSunAz,eye,setEye,exposure,setExposure,view,setView}=comparing?comparison:normal;
 const [play,setPlay]=useState(false),[stepMinutes,setStepMinutes]=useState(10);
 const [follow,setFollow]=useState(false),[sceneCut,setSceneCut]=useState(0);
 useEffect(()=>{
  const resize=()=>{
   const small=compactView();setCompact(small);
   if(small){setWorldsOpen(false);setDisplayOpen(false);}
  };
  window.addEventListener('resize',resize);
  return()=>window.removeEventListener('resize',resize);
 },[]);
 useEffect(()=>{
  const shortcut=(event:KeyboardEvent)=>{
   if(editorOpen||event.ctrlKey||event.metaKey||event.altKey||event.repeat||
      (event.target instanceof Element&&event.target.closest('input, textarea, select, [contenteditable]')))return;
   if(event.key.toLowerCase()==='h')setSkyOnly(hidden=>!hidden);
   if(event.key==='Escape')setSkyOnly(false);
  };
  window.addEventListener('keydown',shortcut);
  return()=>window.removeEventListener('keydown',shortcut);
 },[editorOpen]);
 const astronomy=useMemo(()=>observe(base,observation,sunElev,sunAz),[base,observation,sunElev,sunAz]);
 const world=useMemo(()=>({...base,distanceAU:astronomy.distanceAU,clouds:cloudsOn?base.clouds:{...base.clouds,opticalDepth:0}}),[base,astronomy.distanceAU,cloudsOn]);
 const shadow=useMemo(()=>shadowGeometry(world,astronomy),[world,astronomy]);
 const illuminants=useMemo(()=>companionIlluminants(world,astronomy),[world,astronomy]);
 const airglow=glowModel(world)?glow:'off',uvScale=airglow==='off'?1:uv;
 const frame=useMemo(()=>background?nightFrame(world,astronomy):undefined,[background,world,astronomy]);
 const options=useMemo(()=>({nightFrame:frame,sunElevDeg:astronomy.sunElevDeg,sunAzDeg:astronomy.sunAzDeg,aerosolScale:dustOn?aerosol:0,absorptionOn:absorption,eyeAdapted:eye,exposure,refractionOn:refraction,shadow,illuminants,airglow,uvScale}),[frame,astronomy.sunElevDeg,astronomy.sunAzDeg,dustOn,aerosol,absorption,eye,exposure,refraction,shadow,illuminants,airglow,uvScale]);
 const state=useMemo(()=>computeSky(world,options),[world,options]);
 const transport=useTransport(world,options,{astronomy,observation,sceneCut});
 const renderedWorld=transport.completed?.world??world;
 const renderedSky=useMemo(()=>computeSky(renderedWorld,{...(transport.completed?.options??options),eyeAdapted:eye,exposure}),[renderedWorld,transport.completed,options,eye,exposure]);
 const renderedScene=!transport.current&&transport.completed?transport.completed.scene:{astronomy,observation,sceneCut};
 const sky=useMemo(()=>({...state,lux:transport.result?.lux??state.lux,diffuseLux:transport.result?.diffuseLux??0,airglowLux:transport.result?.airglowLux??0,backgroundLux:transport.result?.background?.lux}),[state,transport.result]);
 // A slow solve must publish its frame before the next time step is queued.
 useEffect(()=>{
  if(!play||observation.mode!=='ephemeris'||transport.busy||transport.error)return;
  const id=setTimeout(()=>setObservation(o=>({...o,date:new Date(Date.parse(o.date)+60000*stepMinutes).toISOString()})),3000);
  return()=>clearTimeout(id);
 },[play,stepMinutes,observation.mode,observation.date,transport.busy,transport.error]);
 const selectWorld=(id:string)=>{
  setSceneCut(n=>n+1);if(compact)setWorldsOpen(false);
  setWorldId(id);setPlay(false);setFollow(false);
  const selected=id===CUSTOM_WORLD_ID?customWorld:WORLDS.find(w=>w.id===id);
  if(comparing&&selected&&EARTH_HOSTS.includes(selected))return;
  setGlow(g=>g==='only'?'on':g);normal.setView({...DEFAULT_VIEW});
  if(id==='saturn')setObservation(o=>({...o,latitude:20}));
  if(comparing||!selected||!hasPlanetaryEphemeris(selected))setObservation(o=>({...o,mode:'manual'}));
 };
 const applyCustomWorld=(draft:CustomWorldDraft)=>{
  if(!resolveCustomWorld(draft).world)return;
  setSceneCut(n=>n+1);setGlow('on');setCustomDraft(draft);setWorldId(CUSTOM_WORLD_ID);setPlay(false);setFollow(false);
  normal.setSunElev(astronomy.sunElevDeg);normal.setSunAz(astronomy.sunAzDeg);
  if(comparing)normal.setView(view);
  setObservation(o=>({...o,mode:'manual'}));
  setAerosol(1);setDustOn(true);setCloudsOn(true);setAbsorption(true);
  setEditorOpen(false);
  try{localStorage.setItem(CUSTOM_STORAGE_KEY,JSON.stringify(draft));setStorageNotice('');}
  catch{setStorageNotice('Custom world applied. Browser storage is unavailable, so these settings will not survive a reload.');}
 };
 const showEclipse=()=>{
  setSceneCut(n=>n+1);
  setPlay(false);setStepMinutes(1);setFollow(true);setGlow('on');
  setObservation({mode:'ephemeris',date:'2024-04-08T18:43:00Z',latitude:32.78,longitude:-96.8});
  setView({...DEFAULT_VIEW,fov:3});
 };
 const showMilkyWay=()=>{
  setSceneCut(n=>n+1);
  setPlay(false);setFollow(false);setGlow('on');setBackground(true);normal.setEye(true);normal.setExposure(1);
  setObservation({mode:'ephemeris',date:'2024-06-06T15:30:00Z',latitude:-30,longitude:139});
  setView({...DEFAULT_VIEW,yawDeg:0,fisheye:true});
 };
 const track=follow&&observation.mode==='ephemeris'&&!view.fisheye;
 const pointing=track?{...view,yawDeg:renderedSky.sunAzDeg,pitchDeg:renderedSky.sunApparentElevDeg??renderedSky.sunElevDeg}:view;
 const changePointing=(v:ViewState)=>{
  if(v.pitchDeg!==pointing.pitchDeg||v.yawDeg!==pointing.yawDeg)setFollow(false);
  setView(v);
 };
 const comparisonView=(low:boolean)=>{
  setSceneCut(n=>n+1);comparison.setSunElev(low?2:45);comparison.setSunAz(90);
  comparison.setView({...DEFAULT_VIEW,terrain:false,...(low?{}:{yawDeg:180,pitchDeg:20,fov:65})});
 };
 const changeGeometry=(mode:Observation['mode'])=>{
  setPlay(false);setFollow(false);
  if(mode==='comparison'){
   comparisonView(false);setGlow('on');comparison.setEye(false);comparison.setExposure(1);
  }else if(comparing)setSceneCut(n=>n+1);
  else normal.setView(pointing);
  setObservation(o=>({...o,mode}));
 };
 const button='rounded-lg border border-white/10 bg-neutral-950/80 px-2 md:px-3 py-1.5 text-xs hover:bg-neutral-800';
 return <div className="relative h-full w-full overflow-hidden bg-black text-neutral-200">
  <SkyView glare={glare} sceneCut={renderedScene.sceneCut} adaptColours={adaptColours} world={renderedWorld} sky={renderedSky} astronomy={renderedScene.astronomy} observation={renderedScene.observation} transport={transport.result} view={pointing} onViewChange={changePointing}/>
  {skyOnly&&<button className={button+' absolute right-3 top-3 opacity-60 hover:opacity-100'} onClick={()=>setSkyOnly(false)} title="Restore controls (H or Escape)">Show controls</button>}
  <div className={skyOnly?'hidden':'sky-controls pointer-events-none absolute inset-0 flex flex-col gap-2 p-2 md:p-3'}>
  <div className="flex shrink-0 flex-col justify-between gap-2 sm:flex-row">
   <div className="pointer-events-auto max-w-lg rounded-lg border border-white/10 bg-neutral-950/85 px-3 py-2 backdrop-blur">
    <div className="flex items-center justify-between gap-3">
     <h1 className="text-sm font-bold tracking-[.2em] text-amber-100">SKYMUSE <span className="sky-tagline font-normal tracking-normal text-neutral-400">· planetary skies</span></h1>
     <button className="shrink-0 text-[11px] text-neutral-300 hover:text-white" onClick={()=>setSkyOnly(true)} title="Hide controls (H)">Sky only</button>
    </div>
    <p className="mt-1 text-xs"><strong>{base.name}</strong> · {world.star.name} · {world.distanceAU.toPrecision(4)} AU · {Number(world.pressureBar.toPrecision(4))} bar</p>
    <p className="sky-blurb mt-1 text-[11px] text-neutral-400">{comparing?'Same Earth atmosphere and incoming energy. Switch stars to compare brightness and colour.':base.blurb}</p>
    <p className="mt-1 text-[10px] text-amber-200/80">{comparing?'Matched orbits · 1,088.8 W/m²':base.provenance.status}{transport.busy?' · Calculating atmosphere…':''}</p>
    {airglow!=='only'&&sky.starTransmission<.99999&&<p className="text-[11px] text-amber-100">
     {sky.starTransmission===0?'Photosphere completely hidden':(100*sky.starTransmission).toFixed(2)+'% of direct starlight visible'} · {world.rings?'ring or moon shadow':'eclipse'}
    </p>}
    {airglow==='only'&&<p className="text-[11px] text-amber-200">Airglow only · amplified for inspection <button className="ml-1 underline" onClick={()=>setGlow('on')}>Full sky</button></p>}
    {transport.error&&<p role="alert" className="text-xs text-red-300">Atmosphere calculation failed: {transport.error}</p>}
    {storageNotice&&<p role="status" className="mt-1 text-[10px] text-amber-200">{storageNotice}</p>}
   </div>
   <div className="flex flex-col items-end gap-2"><div className="sky-hud"><Hud view={pointing}/></div><div className="pointer-events-auto flex flex-wrap justify-end gap-1">
    <button className={button} onClick={()=>setEditorOpen(true)}>Customise</button>
    <button className={button} aria-expanded={worldsOpen} onClick={()=>{setWorldsOpen(x=>!x);if(compact)setDisplayOpen(false);}}>Worlds</button>
    <button className={button} aria-expanded={displayOpen} onClick={()=>{setDisplayOpen(x=>!x);if(compact)setWorldsOpen(false);}}>Display</button>
    <button className={button} onClick={()=>{
     setFollow(!track&&observation.mode==='ephemeris');
     setView(track?pointing:{...view,yawDeg:sky.sunAzDeg,pitchDeg:Math.max(3,sky.sunApparentElevDeg??sky.sunElevDeg),fisheye:false});
    }}>{track?'Stop following':observation.mode==='ephemeris'?'Follow star':'Face star'}</button>
   </div></div>
  </div>
  <div className="relative min-h-0 flex-1">
  <div className="absolute inset-y-0 left-0"><WorldPanel worldId={base.id} customWorld={customWorld} onSelect={selectWorld} open={worldsOpen} onToggle={()=>setWorldsOpen(false)}/></div>
  {displayOpen&&<div className="absolute inset-y-0 right-0"><DisplayPanel glare={glare} onGlare={setGlare} nightAvailable={astronomy.hasEphemeris} onBackground={setBackground} onGlow={setGlow} onUv={setUv} adaptColours={adaptColours} onAdaptColours={setAdaptColours} calculating={transport.busy} world={world} sky={sky} aerosol={aerosol} dustOn={dustOn} cloudsOn={cloudsOn} absorption={absorption} refraction={refraction} eye={eye} exposure={exposure} fisheye={view.fisheye} terrain={view.terrain} teleOpen={teleOpen} onAerosol={setAerosol} onDust={setDustOn} onClouds={setCloudsOn} onAbsorption={setAbsorption} onRefraction={setRefraction} onEye={setEye} onExposure={setExposure} onFisheye={fisheye=>setView(v=>({...v,fisheye}))} onTerrain={terrain=>setView(v=>({...v,terrain}))} onTele={()=>setTeleOpen(x=>!x)}/></div>}
  </div>
  {(!compact||(!worldsOpen&&!displayOpen))&&<section aria-label="Observation" className="pointer-events-auto max-h-[42%] w-full max-w-[780px] shrink-0 self-center overflow-y-auto rounded-lg border border-white/10 bg-neutral-950/90 px-3 py-2 backdrop-blur">
   <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
    <label>Geometry <select aria-label="Geometry mode" className="ml-1 rounded bg-neutral-800 p-1" value={observation.mode} onChange={e=>changeGeometry(e.target.value as Observation['mode'])}>
     <option value="manual">Manual stellar position</option>
     {hasPlanetaryEphemeris(base)&&<option value="ephemeris">Date and location</option>}
     {EARTH_HOSTS.includes(base)&&<option value="comparison">Compare stars</option>}
    </select></label>
    {comparing?<div className="flex flex-wrap items-center gap-1">
     <div role="group" aria-label="Earth host star" className="mr-2 flex gap-1">
      {EARTH_HOSTS.map(w=><button key={w.id} aria-pressed={w.id===worldId} title={w.star.name}
       className={'rounded border px-2 py-1 '+(w.id===worldId?'border-amber-300/50 bg-amber-300/15 text-amber-100':'border-white/15 hover:bg-neutral-800')}
       onClick={()=>selectWorld(w.id)}>{w.star.type}</button>)}
     </div>
     <button className={button} onClick={()=>comparisonView(false)}>Daylight</button>
     <button className={button} onClick={()=>comparisonView(true)}>Low star</button>
     {airglow!=='only'&&<select aria-label="Comparison display" className="rounded bg-neutral-800 p-1.5" value={eye?'eye':'fixed'} onChange={e=>setEye(e.target.value==='eye')}>
      <option value="fixed">Fixed camera</option><option value="eye">Adapted display</option>
     </select>}
    </div>:<>
    {EARTH_HOSTS.includes(base)&&<button className="rounded border border-amber-200/30 px-2 py-1 text-amber-100 hover:bg-amber-200/15" onClick={()=>changeGeometry('comparison')}>Compare stars</button>}
    {base.id==='earth'&&<button className="rounded border border-amber-200/30 bg-amber-200/5 px-2 py-1 text-amber-100 hover:bg-amber-200/15" onClick={showEclipse} title="Jump to totality over Dallas on 8 April 2024">Dallas eclipse</button>}
    {base.id==='earth'&&<button className="rounded border border-sky-200/30 bg-sky-200/5 px-2 py-1 text-sky-100 hover:bg-sky-200/15" onClick={showMilkyWay} title="Moonless sky over South Australia, with the Galactic centre overhead">Milky Way</button>}
    <div className="flex flex-wrap items-center gap-2">
    <label>UTC <input aria-label="Observation UTC" className="rounded bg-neutral-800 p-1" type="datetime-local" value={observation.date.slice(0,16)} onChange={e=>{if(e.target.value)setObservation(o=>({...o,date:e.target.value+':00Z'}));}}/></label>
    <label>Lat <input aria-label="Latitude" className="w-16 rounded bg-neutral-800 p-1" type="number" min={-90} max={90} value={observation.latitude} onChange={e=>setObservation(o=>({...o,latitude:Math.max(-90,Math.min(90,Number(e.target.value)))}))}/></label>
    <label>Lon E <input aria-label="Longitude" className="w-16 rounded bg-neutral-800 p-1" type="number" min={-180} max={180} value={observation.longitude} onChange={e=>setObservation(o=>({...o,longitude:Math.max(-180,Math.min(180,Number(e.target.value)))}))}/></label>
    </div>
    </>}
   </div>
   {observation.mode!=='ephemeris'?<div className="grid grid-cols-2 gap-3 sm:gap-6"><Slider label="Stellar elevation (geometric)" value={sunElev} min={-90} max={90} step={.25} unit="°" onChange={setSunElev}/><Slider label="Stellar azimuth" value={sunAz} min={0} max={360} step={1} unit="°" onChange={setSunAz}/></div>:<div className="flex flex-wrap items-center gap-2 text-xs"><span>Star {sky.sunElevDeg.toFixed(2)}° elevation · {sky.sunAzDeg.toFixed(2)}° azimuth</span><button className={button} onClick={()=>setPlay(x=>!x)}>{play?'Pause':'Advance time'}</button><label className="text-[11px]">Step <select aria-label="Time step" className="rounded bg-neutral-800 p-1" value={stepMinutes} onChange={e=>setStepMinutes(Number(e.target.value))}>{[1,5,10,30,60].map(step=><option value={step} key={step}>{step} min</option>)}</select></label><span className="text-[10px] text-neutral-400">3 seconds per view</span></div>}
   <p className="sky-observer-note text-[10px] text-neutral-400">{observation.mode==='manual'?'Manual illumination; date and location orient catalogue stars and companions. ':''}{astronomy.note}</p>
   <p className="sky-help mt-1 text-center text-[10px] text-neutral-500">Drag to look · scroll or pinch to zoom · H to hide controls · {refraction?'apparent view / geometric stellar coordinates':'geometric rays'} · terrain is illustrative</p>
  </section>}
  </div>
  {editorOpen&&<WorldEditor initialDraft={worldId===CUSTOM_WORLD_ID&&customDraft?customDraft:draftFromWorld(comparing?world:base)} onApply={applyCustomWorld} onClose={()=>setEditorOpen(false)}/>}
 </div>;
}

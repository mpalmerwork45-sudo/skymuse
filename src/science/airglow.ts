import type { WorldSpec } from './worlds';
import { opticalDepth, type SkyState } from './atmosphere';
import { BANDS, CIE, NM, SOLAR, type Vec3 } from './spectrum';
import { DEG, type Column, type ColumnLookup } from './geometry';
import { lowerIndex } from './sampling';

export type GlowMode = 'off' | 'on' | 'only';
export type GlowModel = 'earth' | 'mars';

/** Reference profiles require both a suitable gas mixture and a comparable
 * column. They cannot be inferred from trace O₂ in an arbitrary atmosphere. */
export function glowModel(w: WorldSpec): GlowModel | null {
  if (!(w.pressureBar > 0)) return null;
  const {o2=0, n2=0, co2=0} = w.gases;
  if ((w.id==='earth' || w.group==='Earth variants' || w.group==='Custom') &&
      o2>=.12 && o2<=.32 && n2>=.6 && n2+o2>=.9 && w.pressureBar>=.5 && w.pressureBar<=1.5 &&
      w.scaleHeightKm>=5 && w.scaleHeightKm<=12) return 'earth';
  if ((w.id==='mars' || w.group==='Custom') && co2>=.9 && w.pressureBar>=.002 &&
      w.pressureBar<=.02 && w.scaleHeightKm>=7 && w.scaleHeightKm<=16) return 'mars';
  return null;
}

/** One rayleigh (R) is 10¹⁰ photons m⁻² s⁻¹ over 4π sr. Returns the
 * wavelength-integrated line radiance in W m⁻² sr⁻¹. */
export function rayleighRadiance(nm: number, rayleighs: number): number {
  return rayleighs * 1e10 / (4*Math.PI) * 6.62607015e-34 * 299792458 / (nm * 1e-9);
}

/** Deposit line energy on the adjacent CIE samples, accounting for bin width. */
export function emissionLines(...lines: [nm:number, rayleighs:number][]): Float64Array {
  const spectrum = new Float64Array(BANDS);
  for (const [nm, strength] of lines) {
    if (nm < NM[0] || nm > NM[BANDS-1]) continue;
    const i = lowerIndex(NM,nm), width = NM[i+1]-NM[i], f = (nm-NM[i])/width;
    const perNm = rayleighRadiance(nm,strength)/width;
    spectrum[i] += perNm*(1-f)*(i===0?2:1);
    spectrum[i+1] += perNm*f*(i===BANDS-2?2:1);
  }
  return spectrum;
}

// Paranal reference airglow continuum in photon units. Noll et al. (2012),
// Tables 2–3. The adopted background is 4.27 R/nm at 543 nm.
const continuumNm = [369,387,420,450,480,510,543,575,608,642,675,720,767,820,858];
const relative = [.92,.65,.69,.70,.79,.79,1,1.41,1.40,1.18,1.14,1.32,1.64,2.57,3.56];
const continuum = Float64Array.from(NM, nm => {
  const i = lowerIndex(continuumNm,nm);
  const f = Math.max(0,(nm-continuumNm[i])/(continuumNm[i+1]-continuumNm[i]));
  return rayleighRadiance(nm,4.27*(relative[i]*(1-f)+relative[i+1]*f));
});

interface Shell {
  height: number;
  spectrum: Float64Array;
  source: 'night' | 'day' | 'resonance';
}
const green = (r: number) => emissionLines([557.7,r]);
const red = (r630: number) => emissionLines([630.0,r630],[636.4,r630/3]);
const sodium = (r: number) => emissionLines([589.0,2*r/3],[589.6,r/3]);
const earth: Shell[] = [
  {height:90, spectrum:continuum, source:'night'},
  {height:97, spectrum:green(190), source:'night'},
  {height:270, spectrum:red(190*.75), source:'night'},
  {height:92, spectrum:sodium(43), source:'night'},
  // Representative midday strengths within the WINDII green-line and
  // ground-based red-line observations. See docs/sky-realism-audit.
  {height:99, spectrum:green(2000), source:'day'},
  {height:155, spectrum:green(6000), source:'day'},
  {height:230, spectrum:red(4000), source:'day'},
  // Visible Na D resonance fluorescence, distinct from UV excitation.
  // Three-point Gaussian quadrature around 92 km with 4 km standard deviation.
  ...[-1,0,1].map(i => ({height:92+4*Math.sqrt(3)*i,
    spectrum:sodium(2000*(i===0?2/3:1/6)), source:'resonance' as const})),
];

// Vertical equivalents of the two measured Martian green limb peaks and
// red doublet. The mixed-SZA reference is represented at 45° and 1.524 AU.
const mars: Shell[] = [
  {height:92.5, spectrum:green(3922), source:'day'},
  {height:125, spectrum:green(1777), source:'day'},
  {height:150, spectrum:red(273), source:'day'},
];

function shellGeometry(w: WorldSpec, s: SkyState, elevation: number, height: number) {
  if (height <= (s.observerHeightKm ?? .0017)) return null;
  const {size,forward,minElevation} = s.refraction;
  const x = Math.sqrt((elevation-minElevation)/(Math.PI/2-minElevation))*(size-1);
  const i = Math.max(0,Math.min(size-2,Math.floor(x))), f = x-i;
  const sample = (j:number) => (1-f)*forward[4*i+j]+f*forward[4*i+j+4];
  if (sample(3)<.5) return null;
  // Continue the outgoing refracted ray to the thin emitting sphere. The
  // angle at the shell also gives the van Rhijn slant/vertical path ratio.
  const e = sample(0), dx = Math.cos(e), dy = Math.sin(e);
  const px = sample(1), py = w.radiusKm+(s.observerHeightKm??.0017)+sample(2);
  const radius = w.radiusKm+height;
  const radial = Math.sqrt(Math.max(0,1-((dx*py-dy*px)/radius)**2));
  if (radial<=0) return null;
  const path = radius*radial - (px*dx+py*dy);
  return {x:px+dx*path, y:py+dy*path, radius, slant:1/radial};
}

/** Construct one strip in the primary star's azimuthal frame. The prompt
 * driver scales like irradiance, with an explicit, independent UV activity
 * ratio. It is never predicted by a photospheric blackbody extrapolation. */
export function glowStrip(w: WorldSpec, s: SkyState, lookup: ColumnLookup, elevation: number, total: Column) {
  const model = glowModel(w);
  if (!model || s.airglow==='off') return null;
  const shells = model==='earth' ? earth : mars;
  const sun = s.sunElevDeg*DEG;
  const star: Vec3 = [Math.cos(sun),Math.sin(sun),0];
  const uv = (s.uvScale??1)*s.fluxRel*s.starTransmission*(model==='mars'?1.524**2*Math.SQRT2:1);
  const sodiumBand = NM.indexOf(590);
  const pump = s.spectrum[sodiumBand]/SOLAR[sodiumBand];
  const layers = shells.flatMap(shell => {
    const hit = shellGeometry(w,s,elevation,shell.height);
    if (!hit) return [];
    // These layers sit above almost all of the absorbing column. The
    // observer sees the unscattered transmitted fraction of their radiance.
    const transmitted = shell.spectrum.map((v,i) => v*hit.slant*s.refraction.gain*Math.exp(-opticalDepth(s.optics,i,total)));
    const luminance = transmitted.reduce((a,v,i)=>a+v*CIE[i][1],0);
    return [{hit,source:shell.source,transmitted,luminance}];
  });
  return (az:number, radiance:Float64Array):number => {
    let luminance=0;
    const cos = Math.cos(az), sin = Math.sin(az);
    for (const {hit,source,transmitted,luminance:y} of layers) {
      const mu = (hit.x*cos*star[0]+hit.y*star[1])/hit.radius;
      let scale:number;
      if (source==='night') {
        // Climatological nightglow. Avoid instant response to UV activity.
        const dark = Math.max(0,Math.min(1,-mu/Math.sin(6*DEG)));
        scale=dark*dark*(3-2*dark);
      } else if (source==='resonance') {
        // A sunlit sodium layer can remain visible after sunset. At grazing
        // incidence the solar ray traverses the lower atmosphere or hits ground.
        const path = lookup.sampleLight([hit.x*cos,hit.y,hit.x*sin],star);
        scale=path ? pump*path.focusing*Math.exp(-opticalDepth(s.optics,sodiumBand,path.columns)) : 0;
      } else {
        scale=uv*Math.max(0,mu)**(model==='earth'?1.3:1);
      }
      if (scale<=0) continue;
      for (let i=0;i<BANDS;i++) radiance[i]+=transmitted[i]*scale;
      luminance+=scale*y;
    }
    return luminance;
  };
}

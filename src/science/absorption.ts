import { columnLength } from './vertical';
import data from './data/absorption.json';
import type { WorldSpec } from './worlds';
import { BANDS } from './spectrum';
import { lowerIndex } from './sampling';

// The grid is shared with the renderer. A row is the optical depth at that
// slant gas column relative to the world's vertical column.
export const LINE_MIN_POWER = -20;
export const LINE_STEPS_PER_OCTAVE = 4;
export const LINE_ROWS = (12 - LINE_MIN_POWER) * LINE_STEPS_PER_OCTAVE + 1;
export interface LineAbsorption {
  depth: Float32Array;
  active: Uint8Array;
  pairs: Float64Array;
}

function interval(grid: number[], x: number, logarithmic = false) {
  const i = lowerIndex(grid, x);
  const fraction = logarithmic ? Math.log(x/grid[i]) / Math.log(grid[i+1]/grid[i])
    : (x-grid[i]) / (grid[i+1]-grid[i]);
  return { i, fraction: Math.max(0, Math.min(1, fraction)) };
}

/**
 * Tabulate the curves of growth for the current atmosphere. Optical depths
 * add for statistically independent overlap of different gases within a band.
 * A single mass-weighted pressure ∫p dp / ∫dp = p0/2 represents broadening.
 */
export function makeLineAbsorption(w: WorldSpec, molecules: number): LineAbsorption {
  const depth = new Float32Array(BANDS * LINE_ROWS), active = new Uint8Array(BANDS);
  const pairs = new Float64Array(BANDS);
  const total = Object.values(w.gases).reduce((a, b) => a + (b ?? 0), 0);
  if (molecules <= 0 || total <= 0) return {depth, active, pairs};
  const {i:t, fraction:v} = interval(data.temperatureK, w.temperatureK);
  for (const gas of ['o2', 'h2o', 'nh3'] as const) {
    const column = molecules * (w.gases[gas] ?? 0) / total;
    if (column <= 0) continue;
    if (gas === 'o2') {
      // Integrate the squared vertical profile normalized by its column.
      const lengthKm = columnLength(w.densityProfile,w.scaleHeightKm)**2
        /columnLength(w.densityProfile,w.scaleHeightKm,true);
      for (let i=0; i<BANDS; i++) pairs[i] = data.oxygenPairs[i] * column**2 / (1000*lengthKm);
    }
    const {i:p, fraction:u} = interval(gas === 'o2' ? data.oxygenPressureBar : data.pressureBar, w.pressureBar/2, true);
    const table = data[gas];
    for (let i=0; i<BANDS; i++) {
      const a = table[p][t][i], b = table[p+1][t][i], c = table[p][t+1][i], d = table[p+1][t+1][i];
      if (!(a.length || b.length || c.length || d.length)) continue;
      const logSigma = Array.from({length:21}, (_,j) => {
        const low = (a[j] ?? 50000)*(1-u) + (b[j] ?? 50000)*u;
        const high = (c[j] ?? 50000)*(1-u) + (d[j] ?? 50000)*u;
        return -(low*(1-v) + high*v) / 1000;
      });
      let previous = 0;
      for (let row=0; row<LINE_ROWS; row++) {
        const slant = column * 2**(LINE_MIN_POWER + row/LINE_STEPS_PER_OCTAVE);
        const x = Math.max(0, Math.min(20, 2*(Math.log10(slant)-23)));
        const j = Math.min(19, Math.floor(x)), f = x-j;
        const tau = slant * 10**(logSigma[j]*(1-f) + logSigma[j+1]*f);
        previous = Math.max(previous, tau);
        depth[row*BANDS+i] += previous;
      }
      if (previous > 0) active[i] = 1;
    }
  }
  return {depth, active, pairs};
}

/** Fractional row coordinate, with a linear continuation to zero gas below
 * row zero. Compute once per path when evaluating all spectral bands. */
export function lineRow(gas:number):number {
  const m=gas*2**(-LINE_MIN_POWER);
  if(m<1)return Math.max(0,m)-1;
  return Math.min(LINE_ROWS-1,Math.log2(m)*LINE_STEPS_PER_OCTAVE);
}
export function lineAtRow(depth:Float32Array,i:number,x:number):number {
  if(x<=0)return depth[i]*(x+1);
  const j=Math.min(LINE_ROWS-2,Math.floor(x)), offset=j*BANDS+i;
  return depth[offset]+(x-j)*(depth[offset+BANDS]-depth[offset]);
}

/** Effective band optical depth -ln(mean transmission) along the entire path.
 * Adding segment optical depths directly would repeatedly reset saturated lines. */
export function lineDepth(lines: LineAbsorption, i: number, gas: number): number {
  return lines.active[i] ? lineAtRow(lines.depth,i,lineRow(gas)) : 0;
}

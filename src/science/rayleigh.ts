import { NM } from './spectrum';
import type { GasMix } from './worlds';

type Gas = keyof GasMix;

// Reference number densities in m⁻³. A dispersion formula and its reference
// density must be paired: O₂ uses 0 °C, most other fits use 15 °C.
const N_15C = 2.546899e25;
const N_0C = 2.68678e25;

function fromIndex(nMinusOne: number, density: number, king: number, nm: number) {
  const contrast = nMinusOne * (2 + nMinusOne);
  const molecularVolume = contrast / (3 + contrast) / density;
  const crossSection = 24 * Math.PI ** 3 * molecularVolume ** 2 * king / (nm * 1e-9) ** 4;
  // King factor -> natural-light depolarization ratio. The angular
  // distribution is a normalized mixture of Rayleigh and isotropic terms.
  const depolarization = 6 * (king - 1) / (7 * king + 3);
  const isotropic = 3 * depolarization / (2 + depolarization);
  return { crossSection, isotropic };
}

/** Visible Rayleigh cross section in m² per molecule. See the dispersion
 * equations in Sneep & Ubachs (2005) and He et al. (2021), Table 1 and Eq. 10.
 * Some fits are extrapolated at the edges of the 360–830 nm grid. */
export function molecularScattering(gas: Gas, nm: number) {
  const v2 = (1e7 / nm) ** 2; // squared wavenumber in cm⁻²
  switch (gas) {
    case 'n2': {
      const index = 1e7 / nm < 21360
        ? 6498.2 + 307.43305e12 / (14.4e9 - v2)
        : 5677.465 + 318.81874e12 / (14.4e9 - v2);
      return fromIndex(index * 1e-8, N_15C, 1.034 + 3.17e-12 * v2, nm);
    }
    case 'o2': {
      const index = 20564.8 + 2.480899e13 / (4.09e9 - v2);
      const king = 1.096 + 1.385e-11 * v2 + 1.448e-20 * v2 ** 2;
      return fromIndex(index * 1e-8, N_0C, king, nm);
    }
    case 'ar':
      return fromIndex((6432.135 + 286.06021e12 / (14.4e9 - v2)) * 1e-8, N_15C, 1, nm);
    case 'co2': {
      const index = 5799.25 / (128908.9 ** 2 - v2) + 120.05 / (89223.8 ** 2 - v2)
        + 5.3334 / (75037.5 ** 2 - v2) + 4.3244 / (67837.7 ** 2 - v2)
        + 1.218145e-5 / (2418.136 ** 2 - v2);
      return fromIndex(1142.7 * index, N_15C, 1.1364 + 2.53e-11 * v2, nm);
    }
    case 'ch4':
      return fromIndex((3603.09 + 4.40362e14 / (1.1741e10 - v2)) * 1e-8, N_15C, 1, nm);
    case 'he':
      return fromIndex((2283 + 1.8102e13 / (1.5342e10 - v2)) * 1e-8, N_15C, 1, nm);
    case 'h2': {
      // Dalgarno & Williams expansion, with wavelength in Å and area in cm².
      const a = nm * 10;
      const crossSection = 1e-4 * (8.14e-13 / a ** 4 + 1.28e-6 / a ** 6 + 1.61 / a ** 8);
      return { crossSection, isotropic: 0 };
    }
    case 'h2o': {
      // Ciddor water vapour at 293.15 K and 1333 Pa.
      const s2 = (1000 / nm) ** 2;
      const index = 1.022e-8 * (295.235 + s2 * (2.6422 + s2 * (-.032380 + s2 * .004028)));
      return fromIndex(index, 1333 / (1.380649e-23 * 293.15), 1, nm);
    }
    case 'nh3':
      // Edwards (1919), Table 1, ideal gas. Approximate at all wavelengths.
      return fromIndex(377.8e-6, N_0C, 1, nm);
    case 'so2':
      // D-line refractivity only. Dispersion and depolarization are unknown here.
      return fromIndex(662.8e-6, N_0C, 1, nm);
  }
}

const tables = new Map<Gas, ReturnType<typeof molecularScattering>[]>();

/** Each gas contributes its own optical depth. Averaging refractive indices
 * and then squaring the result would introduce spurious mixture cross terms. */
export function rayleighMixture(mix: GasMix, column: number) {
  const rayleigh = new Float64Array(NM.length);
  const isotropic = new Float64Array(NM.length);
  const total = Object.values(mix).reduce((sum, fraction) => sum + (fraction ?? 0), 0);
  for (const gas of Object.keys(mix) as Gas[]) {
    const fraction = mix[gas] ?? 0;
    if (fraction <= 0) continue;
    let table = tables.get(gas);
    if (!table) {
      table = NM.map(nm => molecularScattering(gas, nm));
      tables.set(gas, table);
    }
    const count = column * fraction / total;
    for (let i = 0; i < NM.length; i++) {
      const tau = count * table[i].crossSection;
      rayleigh[i] += tau;
      isotropic[i] += tau * table[i].isotropic;
    }
  }
  for (let i = 0; i < NM.length; i++) {
    if (rayleigh[i] > 0) isotropic[i] /= rayleigh[i];
  }
  return { rayleigh, isotropic };
}

import type { GasMix } from './worlds';

export const GAS_CONSTANT = 8.314462618;

/** Conventional molecular masses, g/mol; NIST Chemistry WebBook, SRD 69. */
const gasDefinitions = [
  { key: 'n2', name: 'Nitrogen', formula: 'N₂', molarMass: 28.0134 },
  { key: 'o2', name: 'Oxygen', formula: 'O₂', molarMass: 31.9988 },
  { key: 'ar', name: 'Argon', formula: 'Ar', molarMass: 39.948 },
  { key: 'co2', name: 'Carbon dioxide', formula: 'CO₂', molarMass: 44.0095 },
  { key: 'h2', name: 'Hydrogen', formula: 'H₂', molarMass: 2.01588 },
  { key: 'he', name: 'Helium', formula: 'He', molarMass: 4.002602 },
  { key: 'ch4', name: 'Methane', formula: 'CH₄', molarMass: 16.04246 },
  { key: 'h2o', name: 'Water vapour', formula: 'H₂O', molarMass: 18.01528 },
  { key: 'nh3', name: 'Ammonia', formula: 'NH₃', molarMass: 17.03052 },
  { key: 'so2', name: 'Sulfur dioxide', formula: 'SO₂', molarMass: 64.0638 },
] as const;
export const GAS_SPECIES = gasDefinitions.map(gas=>({...gas,label:`${gas.name} (${gas.formula})`}));
export type GasKey = typeof GAS_SPECIES[number]['key'];

export function mixtureMolarMass(gases: GasMix): number {
  let total = 0, mass = 0;
  for (const gas of GAS_SPECIES) {
    const fraction = gases[gas.key] ?? 0;
    total += fraction;
    mass += fraction * gas.molarMass;
  }
  return total > 0 ? mass / total : 0;
}

/** NIST WebBook, Stull (1947). Pure NH₃ equilibrium at the lower boundary
 * only. The isothermal approximation cannot diagnose an upper cloud deck. */
export function ammoniaSaturationBar(temperatureK: number): number | null {
  if (!(temperatureK >= 164 && temperatureK <= 371.5)) return null;
  const [a, b, c] = temperatureK < 239.6
    ? [3.18757, 506.713, -80.78] : [4.86886, 1113.928, -10.409];
  return 10 ** (a - b / (temperatureK + c));
}

import { GAS_CONSTANT, mixtureMolarMass } from './gases';
import type { StarSpec, WorldSpec } from './worlds';

type Scenario = Pick<WorldSpec, 'id' | 'name' | 'blurb' | 'radiusKm' | 'gravityMs2' | 'temperatureK'
  | 'pressureBar' | 'gases' | 'aerosol' | 'aerosolHeightKm' | 'groundAlbedo' | 'surfaceColor'> & {
  host: 'G2V' | 'K5V' | 'M3V' | 'F5V';
  fluxEarth: number;
  ozoneDU?: number;
  cloud?: [depth: number, centreKm: number, sigmaKm: number];
  cloudDeck?: boolean;
  assumptions: string;
  sources: WorldSpec['provenance']['sources'];
};

const sizes = { label: 'Fulton et al. · Kepler planet sizes', url: 'https://arxiv.org/abs/1703.10375' };

// The papers motivate scenarios. The particular weather, materials and orbits
// below are hypotheses made to explore sky optics, not retrieved atmospheres.
const scenarios: Scenario[] = [
  {
    id: 'dry-super-earth', name: 'Dry super-Earth', host: 'K5V', fluxEarth: 1.8,
    blurb: 'A rocky world 1.45 times Earth’s radius. A thin nitrogen atmosphere carries fine mineral dust over a dry plateau.',
    radiusKm: 9240, gravityMs2: 16.4, temperatureK: 321, pressureBar: .42,
    gases: { n2: .965, co2: .025, ar: .01 },
    aerosol: { name: 'Mineral dust', density: .16, g: .72, albedo: .96, angstrom: .45, tint: [1, .95, .82] },
    aerosolHeightKm: 2.1, surfaceColor: '#bf8861', groundAlbedo: .24,
    assumptions: 'Super-Earth sizes are common in Kepler surveys. This dry, eroded atmosphere with little surface water is one possibility.',
    sources: [sizes, { label: 'Abe et al. · land planets', url: 'https://doi.org/10.1089/ast.2010.0545' }],
  },
  {
    id: 'warm-sub-neptune', name: 'Warm sub-Neptune', host: 'M3V', fluxEarth: 8,
    blurb: 'A view from a 1-bar cloud deck in a deep hydrogen and helium envelope. Methane absorbs bands of red light.',
    radiusKm: 16300, gravityMs2: 11.5, temperatureK: 460, pressureBar: 1,
    gases: { h2: .81, he: .17, ch4: .01, h2o: .01 },
    aerosol: { name: 'High haze', density: .045, g: .63, albedo: .96, angstrom: 1.5, tint: [1, .99, .97] },
    aerosolHeightKm: 84, cloud: [.35, 128, 24], cloudDeck: true, surfaceColor: '#dad2c3', groundAlbedo: .49,
    assumptions: 'The radius is in a common sub-Neptune range. The envelope composition, vertical mixing and upper cloud opacity are uncertain. The lower boundary is a cloud deck.',
    sources: [sizes, { label: 'Hu · gas-rich planet photochemistry', url: 'https://doi.org/10.3847/1538-4357/ac1789' }],
  },
  {
    id: 'hazy-archean', name: 'Organic haze world', host: 'G2V', fluxEarth: .8,
    blurb: 'An early Earth analogue. Methane-rich chemistry supplies organic particles that absorb short wavelengths.',
    radiusKm: 6371, gravityMs2: 9.81, temperatureK: 278, pressureBar: 1,
    gases: { n2: .988, co2: .01, ch4: .002 },
    aerosol: { name: 'Organic haze', density: .48, g: .72, albedo: .98, angstrom: 1.65, tint: [1, .89, .51] },
    aerosolHeightKm: 19, surfaceColor: '#555144', groundAlbedo: .1,
    assumptions: 'A methane to CO₂ ratio of 0.2 motivates a photochemical haze. The incident spectrum is modern sunlight diluted to 80%. The particles are a proxy for complex aggregates.',
    sources: [{ label: 'Arney et al. · hazy Archean Earth', url: 'https://arxiv.org/abs/1610.04515' }],
  },
  {
    id: 'snowball', name: 'Snowball planet', host: 'F5V', fluxEarth: .64,
    blurb: 'Bright water ice reflects light back into a cold nitrogen atmosphere beneath a white F dwarf.',
    radiusKm: 5900, gravityMs2: 8.6, temperatureK: 213, pressureBar: .88,
    gases: { n2: .96, co2: .03, ar: .01 },
    aerosol: { name: 'Ice crystals', density: .012, g: .78, albedo: .999, angstrom: .15, tint: [1, 1, 1] },
    aerosolHeightKm: 1.2, cloud: [.08, 5, 1], surfaceColor: '#e3edf3', groundAlbedo: .82,
    assumptions: 'An ice-covered interval with sparse cirrus. The bright boundary represents snow over ice. The model does not calculate ice-albedo feedback or glaciation.',
    sources: [{ label: 'Shields et al. · snow and ice under different stars', url: 'https://arxiv.org/abs/1305.6926' }],
  },
  {
    id: 'steam-world', name: 'Steam world', host: 'K5V', fluxEarth: 3.2,
    blurb: 'A hot rocky surface lies under superheated water vapour. A high layer of condensate scatters the orange dwarf’s light.',
    radiusKm: 7200, gravityMs2: 11.3, temperatureK: 525, pressureBar: 2.5,
    gases: { h2o: .95, co2: .04, n2: .01 },
    aerosol: { name: 'Fine aerosol', density: .04, g: .65, albedo: .99, angstrom: 1, tint: [1, 1, 1] },
    aerosolHeightKm: 6, cloud: [1.3, 54, 8], surfaceColor: '#514840', groundAlbedo: .12,
    assumptions: 'A small volatile inventory after a runaway greenhouse. The upper cloud is prescribed as a possible cooler region. The isothermal gas profile does not predict where water condenses.',
    sources: [{ label: 'Turbet et al. · irradiated water-rich planets', url: 'https://arxiv.org/abs/1911.08878' }],
  },
  {
    id: 'oxygen-remnant', name: 'Oxygen remnant', host: 'M3V', fluxEarth: 1.15,
    blurb: 'A possible relic of ocean loss. Dense oxygen scatters light and absorbs particular colours in molecular pairs.',
    radiusKm: 6450, gravityMs2: 10, temperatureK: 285, pressureBar: 5,
    gases: { o2: .95, n2: .049, co2: .001 }, ozoneDU: 150,
    aerosol: { name: 'Residual dust', density: .015, g: .62, albedo: .95, angstrom: .9, tint: [1, .98, .96] },
    aerosolHeightKm: 1.2, surfaceColor: '#854c39', groundAlbedo: .16,
    assumptions: 'A highly oxidised, dry end state requires inefficient oxygen sinks after hydrogen escape. Oxygen and ozone abundances are assumed. Oxygen alone does not establish biology.',
    sources: [{ label: 'Luger & Barnes · ocean loss', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC4323125/' },
      { label: 'Schwieterman et al. · oxygen pairs', url: 'https://arxiv.org/abs/1602.05584' }],
  },
  {
    id: 'clear-ammonia', name: 'Clear ammonia world', host: 'M3V', fluxEarth: .47,
    blurb: 'A rare, temporary sky after a release of ammonia. The dry lower air is 80% NH₃, with only a faint veil of high cloud.',
    radiusKm: 5500, gravityMs2: 7.4, temperatureK: 255, pressureBar: .24,
    gases: { nh3: .80, n2: .18, h2: .02 },
    aerosol: { name: 'Trace aerosol', density: .003, g: .58, albedo: .98, angstrom: 1.2, tint: [1, 1, 1] },
    aerosolHeightKm: 3, cloud: [.012, 27, 3], surfaceColor: '#88837b', groundAlbedo: .19,
    assumptions: 'Speculative snapshot of a dry region following volatile release on a recently warmed planet. At 255 K, NH₃ partial pressure is 0.192 bar against about 2.06 bar saturation. Assume weak UV and little contact with liquid water. Photolysis, dissolution and cold traps make long-term dominance unlikely. The thin upper cloud is prescribed.',
    sources: [{ label: 'NIST · ammonia vapour pressure', url: 'https://webbook.nist.gov/cgi/cbook.cgi?ID=C7664417&Type=ANTOINE&Units=SI' },
      { label: 'Huang et al. · atmospheric NH₃ sinks', url: 'https://arxiv.org/abs/2107.12424' },
      { label: 'Irwin et al. · visible NH₃ bands', url: 'https://www.sciencedirect.com/science/article/pii/S0019103518305463' }],
  },
];

export function possibleWorlds(stars: StarSpec[]): WorldSpec[] {
  return scenarios.map(({ host, fluxEarth, cloud, cloudDeck, assumptions, sources, ...p }) => {
    const star = stars.find(s => s.type === host)!;
    const molarMass = mixtureMolarMass(p.gases);
    const [opticalDepth, centreKm, sigmaKm] = cloud ?? [0, 3, 1];
    return {
      ...p, group: 'Possible worlds', star: { ...star }, distanceAU: Math.sqrt(star.luminosity / fluxEarth),
      molarMass, scaleHeightKm: GAS_CONSTANT * p.temperatureK / (molarMass * p.gravityMs2),
      ozoneDU: p.ozoneDU ?? 0, horizonDiffuse: cloudDeck ?? false,
      clouds: { opticalDepth, centreKm, sigmaKm, singleScatteringAlbedo: .999, g: .85 },
      provenance: {
        status: 'Hypothetical atmosphere', epoch: 'Illustrative scenario', sources,
        assumptions: assumptions + ' Size, gravity, orbit, composition, temperature, weather and reflectance are assumed. Atmospheric chemistry and climate are not solved.',
      },
    };
  });
}

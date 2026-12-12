# Sky realism audit

## Molecular scattering and absorption

Rayleigh optical depths now come from the molecular column of each species. In standard dry air the vertical optical depths at 440, 550 and 680 nm are 0.2418, 0.09683 and 0.04088. Tests compare these against an independent dry-air fit and compare the individual 532.2 nm cross sections of nitrogen, argon and carbon dioxide with laboratory references. The phase function includes molecular depolarization. See the [equations and references](../science-model.md).

The existing model included methane and ozone. Omitting other visible molecular absorption caused the largest measurable Earth direct-beam discrepancy in the O₂ A band. It also made water vapour and ammonia behave like perfectly transparent scatterers.

### Independent sunlight check

The [ASTM G173 reference](https://www.nlr.gov/grid/solar-resource/spectra-am1.5) uses 41.81° solar elevation, 0.084 aerosol optical depth at 500 nm, 340 DU ozone and 14.2 kg/m² precipitable water. The comparison uses the same column of water distributed like the bulk gas, holding molar mass fixed at its nominal dry-air value for this check. The ordinary Earth preset is a dry-air reference. The laboratory and theoretical absorption data were chosen independently of these reference numbers.

| Measure | ASTM G173 | Simulator |
| --- | ---: | ---: |
| Normal illuminance, lux | 97,142 | 97,515 |
| 440 nm transmission | 0.601 | 0.599 |
| 550 nm | 0.732 | 0.737 |
| 580 nm | 0.734 | 0.744 |
| 630 nm | 0.768 | 0.782 |
| 650 nm | 0.801 | 0.809 |
| 680 nm | 0.847 | 0.850 |
| 690 nm | 0.750 | 0.764 |
| 720 nm | 0.741 | 0.790 |
| 760 nm | 0.574 | 0.607 |
| 770 nm | 0.819 | 0.823 |
| 820 nm | 0.751 | 0.815 |

The reference is direct plus circumsolar light. The simulation reports the direct beam. The reference ratios use 10 nm integrals of the direct and extraterrestrial spectra, centred at the given wavelength. The original 760 nm prediction was 0.889. The remaining discrepancies, especially in water bands, matter more for spectroscopy than for human daytime luminance. A single representative pressure and temperature, proxy broadening gases, assumed aerosol optics, and the 10 nm spectral spacing limit these comparisons.

### What is integrated

Within each band the calculation averages transmission over wavelength before converting to optical depth with `−ln(⟨T⟩)`. That matters when some lines are saturated and the adjacent wavelengths still transmit freely. Each gas has 21 tabulated columns from 10²³ to 10³³ molecules/m². At runtime the code interpolates log effective cross sections in log pressure, temperature and log column. It uses half the surface pressure, the mass-weighted mean for a hydrostatic column, and the prescribed temperature. Values outside the grid use the nearest temperature, pressure or effective cross section. Gases with unresolved lines are assumed to overlap statistically independently. The atmosphere is vertically well mixed.

An observer ray uses the difference in cumulative optical depth between segment boundaries. Direct illumination at a single scatter also includes the camera-side path when evaluating line saturation. The hemispheric approximation uses a vertical overlying column for diffuse layer opacities. This cannot track the full spectral correlations of successive scatterings. The browser, catalogue stars and numerical solver use the same slant-column table. The oxygen-pair contribution is independent. Its vertical number integral is `N(O₂)²/(2H)`, and the local profile falls off with scale height `H/2`. Mean oxygen-pair cross sections in a band remain approximate in the strongest optically thick features.

### Rebuild the absorption table

Run `python3 docs/sky-realism-audit/build-absorption.py /path/to/inputs` with NumPy, SciPy and h5py installed. No downloads or Python dependencies are required to run the app. The script expects these files in the input directory.

| Name | Source |
| --- | --- |
| `skymuse-o2.data` | [HITRAN line-list request](https://hitran.org/lbl/api?iso_ids_list=36&numin=11900&numax=27800) for the main oxygen isotopologue, 11900–27800 cm⁻¹. The reference file has 481 records of 160 characters plus newline. |
| `skymuse-q36.txt` | [HITRAN oxygen partition sums](https://hitran.org/data/Q/q36.txt) |
| `skymuse-o4.cia` | [HITRAN 2024 O₂–O₂ collision data](https://hitran.org/data/CIA/main/O2-O2_2024.cia) |
| `skymuse-nh3-kdemo.h5` | [ExoMolOP CoYuTe NH₃, R=1000](https://www.exomol.com/db/NH3/14N-1H3/CoYuTe/14N-1H3__CoYuTe.R1000_0.3-50mu.ktable.petitRADTRANS.h5) |
| `skymuse-h2o-kdemo.h5` | [ExoMolOP POKAZATEL H₂O, R=1000](https://www.exomol.com/db/H2O/1H2-16O/POKAZATEL/1H2-16O__POKAZATEL__R1000_0.3-50mu.ktable.petitRADTRANS.h5) |

For oxygen, [HITRAN line scaling](https://hitran.org/docs/definitions-and-units/) and partition sums drive normalized Voigt profiles on a 0.002 cm⁻¹ grid with 25 cm⁻¹ wings. Pressure shifts and air broadening use the individual HITRAN coefficients. O₂–O₂ uses the visible B band and double-transition measurements near room temperature, including [Thalman and Volkamer](https://doi.org/10.1039/C3CP50968K). Noise is averaged over each band before negative values are clipped.

For ammonia and water, the [ExoMolOP](https://doi.org/10.1051/0004-6361/202038350) distributions are integrated over 16 quadrature points per source bin and the actual wavelength overlap with each simulator band. [CoYuTe](https://doi.org/10.1093/mnras/stz2778) ends near 500 nm on the blue side. The shorter-wavelength ammonia contribution is left at zero. [POKAZATEL](https://doi.org/10.1093/mnras/sty1877) provides water. H₂/He broadening is a proxy when water or ammonia itself dominates. Neither the visible-band fits nor the isothermal model are suitable for predicting UV shielding or radiative equilibrium. The chosen pressure grid spans 0.1–10 bar and temperature spans 200–1000 K.

The source HDF5 files are large. The optional `--slices` switch permits using the same HDF5 metadata with separately extracted, contiguous little-endian float64 arrays of `kcoeff[p,t,4080:4944,:]` named `skymuse-k-{gas}-{p}-{t}.bin`. The indices are zero-based. The source data stay outside Git. Tests exercise the laboratory band ordering, optical-depth subdivision, the independent solar comparison and WebGL agreement with CPU direct transmission through the ammonia world and oxygen remnant.

# Sky realism audit

## Why stars can look similar

![Matched Earth skies in daylight](stars-daylight.png)

At the same bolometric irradiance, different stars supply very different amounts of visible light. The first row holds exposure and white balance fixed. The second adapts exposure. The third also adapts white balance 75% in cone space and includes the estimate of stellar glare. Each column changes only the host and orbit. The solar reference is moved to 1.118 AU for this test. All five Earth atmospheres receive 1088.8 W/m².

| Host | Horizontal illuminance | Blue/red radiance ratio | Centre sRGB at fixed exposure | Centre sRGB adapted |
| --- | ---: | ---: | --- | --- |
| M3V | 14,864 lx | 0.736 | 49, 46, 42 | 88, 103, 130 |
| K5V | 41,378 lx | 1.114 | 79, 76, 83 | 87, 103, 133 |
| G2V | 66,788 lx | 2.649 | 80, 98, 127 | 82, 105, 139 |
| F5V | 71,171 lx | 3.352 | 79, 101, 140 | 81, 105, 142 |
| A5V | 72,953 lx | 5.122 | 73, 102, 158 | 80, 106, 146 |

The ratio uses linear sRGB radiance before the display transform at 20° elevation and 90° in azimuth from a 45°-high star. Both hot and cool stars can yield blue skies after chromatic adaptation, even when the underlying spectra differ greatly. The adaptation strength is an assumption about an observer. It cannot establish what someone living under another star would perceive.

![Five low stars with the same Earth atmosphere](stars-sunset.png)

At 2° stellar elevation, atmospheric extinction and display adaptation narrow the visible differences still further. In the last row the M3V and A5V centre pixels are (255, 209, 167) and (255, 205, 152). The hosts still produce 390 and 1,968 lux respectively. Fixing exposure is useful for a physical comparison.

## Possible worlds

![Seven atmospheric scenarios beside Earth and Venus](possible-worlds.png)

The camera is 25° around from the star in azimuth, at 16° elevation with a 60° vertical field. It uses the adapted display and illustrative terrain, except at the sub-Neptune's cloud deck. Each world has its own prescribed orbit, aerosols, gases and cloud opacity. Differences combine all those inputs. The seven [hypothetical atmospheres](../science-model.md#possible-worlds) demonstrate the range of the model. Only Earth and Venus have measured atmospheric profiles here.

With the dev server running, open `/tests/sky-render.html?gallery` to reproduce these comparisons. The page uses standard transport quality, no companions or star catalogue, and the production WebGL shaders. The ordinary `/tests/sky-render.html` page runs the wider regression suite on a smaller angular grid.

## Molecular scattering and absorption

Rayleigh optical depths now come from the molecular column of each species. In standard dry air the vertical optical depths at 440, 550 and 680 nm are 0.2418, 0.09683 and 0.04088. Tests compare these against an independent dry-air fit and compare the individual 532.2 nm cross sections of nitrogen, argon and carbon dioxide with laboratory references. The phase function includes molecular depolarization. See the [equations and references](../science-model.md).

The existing model included methane and ozone. Omitting other visible molecular absorption caused the largest measurable Earth direct-beam discrepancy in the O₂ A band. It also made water vapour and ammonia behave like perfectly transparent scatterers.

### Independent sunlight check

The [ASTM G173 reference](https://www.nlr.gov/grid/solar-resource/spectra-am1.5) uses 41.81° solar elevation, 0.084 aerosol optical depth at 500 nm, 340 DU ozone and 14.2 kg/m² precipitable water. The comparison uses the same column of water distributed like the bulk gas, holding molar mass fixed at its nominal dry-air value for this check. The ordinary Earth preset is a dry-air reference. The laboratory and theoretical absorption data were chosen independently of these reference numbers.

| Measure | ASTM G173 | Simulator |
| --- | ---: | ---: |
| Normal illuminance, lux | 97,142 | 97,486 |
| 440 nm transmission | 0.601 | 0.598 |
| 550 nm | 0.732 | 0.737 |
| 580 nm | 0.734 | 0.743 |
| 630 nm | 0.768 | 0.781 |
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

An observer ray uses the difference in cumulative optical depth between segment boundaries. Direct illumination at a single scatter also includes the camera-side path when evaluating line saturation. The diffuse solver uses a vertical overlying column for diffuse layer opacities. This cannot track the full spectral correlations of successive scatterings. The browser, catalogue stars and numerical solver use the same slant-column table. The oxygen-pair contribution is independent. Earth uses the integrated square of the terrestrial density profile. For an exponential profile the vertical number integral is `N(O₂)²/(2H)`, and the local profile falls off with scale height `H/2`. Mean oxygen-pair cross sections in a band remain approximate in the strongest optically thick features.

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

## Upper-atmosphere light

Three sources can be inspected under **Display → Upper atmosphere → Airglow only**. The isolated view suppresses direct beams, reflected companions, ordinary atmospheric scattering, stars and thermal light. It sets a high exposure, disables white adaptation and shows photopic colours. The full sky adds the same physical radiance before display adaptation. None of the sources is a colour overlay.

### Dayglow driven by energetic radiation

On Earth, solar UV and extreme UV can dissociate molecules, ionize gases and generate energetic photoelectrons. Excitation, collisions and recombination populate radiating states of oxygen. [Culot et al.](https://angeo.copernicus.org/articles/22/1947/2004/) discuss the production mechanisms. On Mars, CO₂ photodissociation by solar Lyman-alpha and extreme UV creates excited oxygen. [Gérard et al.](https://www.nature.com/articles/s41550-020-1123-2) reported the visible 557.7 nm green line. These processes differ from resonant fluorescence of an intact atom.

* Earth uses two layers at 99 and 155 km with representative overhead green-line strengths of 2 and 6 kR. [WINDII observations](https://doi.org/10.1029/2004JA010887) span approximately 4.5–13.5 kR in total for an overhead Sun and give a strong correlation with the cosine of solar zenith angle raised to 1.3. A 4 kR 630 nm component at 230 km is a representative choice within [ground-based measurements](https://digital.library.adelaide.edu.au/server/api/core/bitstreams/9b209459-8ccf-45b7-b024-052a5e043508/content). It shares the angular approximation for green oxygen. The [red-line response](https://doi.org/10.1029/2020JA028715) differs in detail. Both planets use a 3:1 radiance ratio in photon units for 630.0 and 636.4 nm.
* Mars uses [Soret et al.](https://doi.org/10.1029/2022JE007220), figures 4–5. The spacecraft saw 115 and 55 kR at tangent heights of 82.5 and 117.5 km. Treating those as vertical radiances would be a substantial error. To estimate vertical equivalents, use unit-integral Chapman profiles `f(h)=exp(−z−exp(−z))/H`, where `z=(h−hpeak)/H`. Adopt (peak, H) of (92.5, 13) and (125, 20) km. At tangent height b, integrate `2 ∫ f(√((R+b)²+x²)−R) dx` from zero to infinity. The two rows of path factors are (23.645, 12.540) and (5.439, 18.954). Solving for the two green columns gives 3922 and 1777 R. The 5.3 kR red limb peak at 137.5 km gives about 273 R with an assumed 150 km peak and 20 km scale. The data combine many seasons and solar zenith angles up to 70°. Representing them by 45° incidence, 1.524 AU and a cosine response is an explicit simplification.
* **UV / EUV activity** multiplies prompt oxygen emission relative to a solar reference per unit bolometric flux. Distance dilution is included once. At 1× the Earth comparisons assume the same energetic fraction as the Sun. The [MUSCLES flare survey](https://doi.org/10.3847/1538-4357/aae2bd) illustrates why photospheric effective temperature cannot set the activity. Scaling far from 1× is a sensitivity experiment. Changes in chemistry, quenching, ozone, ionization, X-ray energy deposition and flare recovery are not predicted.

### Sodium resonance fluorescence

Neutral meteoric sodium in the terrestrial mesosphere scatters sunlight at 589.0 and 589.6 nm. [Hunten, Roach & Chamberlain](https://cedarscience.org/sites/default/files/workshops/2022/Hunten_Rayleigh_A.pdf) give examples of 820–4300 R at twilight. The assumed illuminated reference is 2000 R. A three-point Gaussian quadrature around 92 km with 4 km standard deviation follows the planet's shadow and extinction of the incident stellar beam. The pump scales with the stellar 590 nm band. At 10 nm sampling individual stellar D-line cores, Doppler shifts and resonant transfer are unresolved. The UV setting does not drive this visible pump.

### Nightglow and viewing geometry

The terrestrial night reference uses the 557.7 nm line (190 R, 97 km), red doublet (190 R total, 270 km), sodium (43 R, 92 km), and residual continuum (4.27 R/nm at 543 nm, 90 km) in [Noll et al., tables 2 and 3](https://arxiv.org/pdf/1205.2003). It represents a mean dark-site background. The local contribution rises smoothly between sunset and a solar depression of 6°. This is a transition assumption. Seasonal and spatial variability, most faint bands, aurorae and the seasonal polar nightglow of Mars are outside the model.

One rayleigh gives 10¹⁰/(4π) photons per square metre per second per steradian. Each line is converted to energy with hc/λ and split between adjacent spectral bins with their integration widths. At 557.7 nm one rayleigh gives approximately 1.93×10⁻⁷ cd/m². Outgoing refracted rays intersect each emitting sphere. Their local zenith angle gives the van Rhijn slant factor. The observer receives direct transmitted emission, with extinction through the lower air and the radiance factor n². The ground reflects that contribution. Further scattering of the glow is omitted.

At standard Earth settings, isolated zenith radiance at night is about 0.000126 cd/m² and the modelled overhead-Sun emission is about 0.00172 cd/m². The latter is ordinarily swamped by scattered daylight. The controls are limited to Earth and its comparison planets, Mars and custom atmospheres within the gas, pressure and scale-height ranges in `glowModel`. These borrowed terrestrial or Martian layers do not constitute an exoplanet detection.

## Solver checks during development

In a horizontally uniform atmosphere, all observers' rays at the same elevation share the same density columns, optical depth and beam-independent part of the source. The solver now reuses that work while retaining each ray's solar path, finite light-source quadrature and scattering angle. Refracted column calculations can also consume quadrature samples directly. The 3-second clock interval begins after a completed calculation, so the pending observation cannot starve the displayed frame.

Before changing the diffuse model, 11 standard-quality comparisons against commit `53006b8` gave identical float32 RGB samples. Comparisons covered Earth from +45° to −30°, Mars, the M-dwarf Earth, the ammonia world, the Moon and a partially set WASP-12b star. Single-run Node timings on this workstation fell from 7.14 to 1.53 s for a 45° Earth calculation with cached geometry, 8.66 to 2.54 s at +2° from cold and 19.35 to 6.06 s on the ammonia world. These are intermediate measurements, not performance guarantees.

## Diffuse angular transport

Previously all the light from each hemisphere was represented by one flux. This lost direction information after the first scatter. The worst errors in a controlled 550 nm set reached 38% for diffuse irradiance and 50% for zenith radiance. The new solver carries 16 discrete zenith directions and up to 16 Fourier modes. Rayleigh needs just the first three modes. Higher orders resolve the forward particle lobe. The scattering matrix preserves unit angular integral and reciprocity, including when a forward peak falls between quadrature points.

We compared the complete spectral renderer against [PythonicDISORT](https://doi.org/10.21105/joss.06442) 2.0.1 with 64 streams. A very large planet radius, small stellar disc, disabled refraction and well-mixed particles approximate the same flat, horizontally uniform atmosphere. The reference varies molecular optical depth from 0.1 to 2, particle depth from 0 to 30, surface reflectance from 0 to 0.3 and particle asymmetry up to 0.85. Solar elevations are 15° and 45° for flux and zenith, and 30° for the directional check.

| Quantity | Samples | Mean absolute relative error | Largest |
| --- | ---: | ---: | ---: |
| Diffuse irradiance | 18 | 0.276% | 1.968% |
| Zenith radiance | 18 | 0.482% | 2.963% |
| Radiance at six elevations and ten azimuths in five atmospheres | 300 | 0.665% | 2.646% |

Run `node docs/sky-realism-audit/check-disort.mjs` for the end-to-end comparison. The independent reference tables can be regenerated with `python3 docs/sky-realism-audit/build-disort.py` using NumPy and PythonicDISORT 2.0.1. The ordinary tests also check the layer solver directly. These controlled results describe numerical accuracy under matched assumptions. They cannot establish an exoplanet's chemistry, cloud structure or actual appearance.

### Clear-sky field comparison

The [Cornell comparison](../stellar-sky-audit/measured-zenith.md) exercises actual measured spectra. The zenith luminance errors in three clear skies were +15.6%, −11.9% and −0.8%. The largest error in azimuth-averaged radiance at 33.75° elevation was +26.4% with a low Sun. The fixed atmosphere, local ground cover, angular sampling and measurement times matter. The linked comparison includes sensitivity checks for aerosol amount and visible surface reflectance.

## Twilight

A local plane calculation underestimated late twilight by an order of magnitude. Light can reach the observer through air that sees the illuminated sky beyond the local planetary shadow. Another discrepancy went the other way. An isothermal Earth at its surface temperature retained too much gas in the upper atmosphere. The Earth density reference now uses the [U.S. Standard Atmosphere 1976](https://www.ngdc.noaa.gov/stp/space-weather/online-publications/miscellaneous/us-standard-atmosphere-1976/us-standard-atmosphere_st76-1562_noaa.pdf). For example, density at 40 km is about 0.00326 of the surface value.

We compared the same fixed Earth preset with photopic measurements from 30 m above sea level in Maryland. The published values are smoothed readings in cd/ft², converted here to cd/m². The low view points 10° above the horizon toward the sunset azimuth. [Koomen et al. (1952), Table II](https://static1.squarespace.com/static/54694fa6e4b0eaec4530f99d/t/5e876886cdfbaa441f538327/1585932427823/Measurements%2Bof%2Bthe%2BBrightness%2Bof%2Bthe%2BTwilight%2BSky%2B1952.pdf#page=2)

| Sun | Measured zenith | Modeled zenith | Measured low view | Modeled low view |
| ---: | ---: | ---: | ---: | ---: |
| −3° | 21.53 | 17.41 | 161.5 | 149.2 |
| −6° | 0.646 | 0.520 | 7.53 | 10.41 |
| −9° | 0.0161 | 0.0160 | 0.323 | 0.526 |
| −12° | 0.00129 | 0.00120 | 0.0161 | 0.0139 |
| −15° | 0.000431 | 0.000191 | 0.00226 | 0.000809 |

The low view can still differ by a factor of two or more. At −15° the model is too dark in all four sampled directions. These atmospheric values exclude the star catalogue, zodiacal light, unresolved Galactic light and artificial light. Nightglow itself varies. Twilight is particularly sensitive to aerosols, the density and ozone profiles, and multiple scattering in the shadow. The model is scalar, with no polarization. Run `node docs/sky-realism-audit/check-twilight.mjs` for all four directions and the corresponding horizontal illuminance.

### What changes with the celestial background

The observations span January to March 1951 in rural Maryland. The individual dates and sky coordinates are not specified for each averaged value. To separate the effect of the diffuse background from the atmospheric errors, we used the evening of the first day of each month at 39° N, 77° W. We solved for each solar depression and checked that the Moon was below the horizon. The Sun stays at 1 AU in both runs. Only the reference directions of the Milky Way and zodiacal light change between evenings. Run `node docs/sky-realism-audit/check-twilight.mjs --background` to reproduce the test.

| Sun | Measured zenith | With diffuse background | Measured low view | With diffuse background |
| ---: | ---: | ---: | ---: | ---: |
| −12° | 0.00129 | 0.00138–0.00148 | 0.0161 | 0.0146–0.0149 |
| −15° | 0.000431 | 0.000358–0.000437 | 0.00226 | 0.00136–0.00159 |

The background brings the −15° zenith much closer to the measurements. In the direction of sunset, the low sky still appears about 30–40% too dark at −15°. This is a sensitivity check. The range spans three illustrative dates and does not describe every possible sky or establish the exact observing conditions.

### Spherical calculation

For clear, thin atmospheres the indirect field depends on altitude and local stellar elevation. At 17 heights, Gauss–Legendre rays sample the ground, grazing shell and upper hemisphere. Direct illumination uses refracted stellar columns, spherical shadow geometry, the molecular and particle phase functions, and a separate Lambertian boundary. The angular mean is propagated between locations by successive orders. The ground receives a separate cosine-weighted flux. The camera's second molecular scattering uses the trace-free second moment of the once-scattered field. The remaining diffuse exchanges assume isotropic emission and use angular displacements evaluated at the terminator. Finite disc broadening preserves the variance of the projected stellar elevation.

The spherical approximation blends into the local solution for shallow depressions, optically thicker columns, broad stars and geometrically thick shells. The depression scale is `sqrt(H/R)` radians, about 2.1° for Earth. Very deep night, strong refractive trapping, very tall detached layers and hot atmospheres fall outside the approximation. Upper-atmosphere emission stays separate throughout.

The unmodified Earth atmosphere has an offline table of radiance per unit incident spectral irradiance. Rebuild it with `node docs/sky-realism-audit/build-twilight.mjs` using 20 radial subdivisions per leg, 16 azimuths and 18 orders. The asset stores a log mean and three signed moment fractions per cell and wavelength. Its key includes geometry, optical settings, surface properties and discretization. The four Earth comparison stars reuse the transfer coefficients. Their own spectra, apparent sizes and elevations determine illumination. For changed parameters or a missing file the live solver uses 12 radial subdivisions, ten azimuths and 12 orders, caching the resulting field as the star moves. Tests compare live and offline values.

## Dark-adapted vision

The [CIE standard scotopic observer](https://doi.org/10.25039/CIE.DS.gr6w4b5g) is sensitive to shorter wavelengths than the photopic observer. The simulator integrates the 380–780 nm portion of the same spectral radiance with V′(λ) at 10 nm intervals and 1700 lm/W. This extra channel allows faint blue-green light to appear brighter than equally photopic red light in a dark field. The interface still reports photopic lux. The fixed camera and isolated emission mode retain photopic colour.

The data are from CIE 018:2019, Table 2, [CIE_sle_scotopic.csv](https://files.cie.co.at/CIE_sle_scotopic.csv) with MD5 `3e45714a429d02e5d1f2a752226d7698`. Integrating the full 1 nm photopic and scotopic tables gives scotopic/photopic ratios of 0.94252, 1.41246, 2.31647 and 2.82711 for Planck spectra at 2000, 2856, 5772 and 10000 K. The 48-band integration agrees to better than 0.02% in those smooth-spectrum cases. Emission lines between samples have additional interpolation error.

[CIE 191, equations reproduced in §2.3](https://repo.lib.tut.ac.jp/record/2020/files/o243.pdf#page=31) describes mesopic photometry. With photopic luminance P, scotopic luminance S and k = 683/1700, the iteration updates L = (mP + (1−m)kS)/(m + (1−m)k) then m = clamp(0.767 + 0.3334 log₁₀ L, 0, 1). The adaptation field here equally weights mean sky and representative ground. The additional colour fade, retention of cone colour in locally bright objects, exposure time constants and SDR mapping are illustrative choices. The model cannot predict individual dark adaptation or colour perception.

## Stellar glare

The **Stellar glare** switch in **Adapted display** estimates the loss of contrast from light scattered within the eye. The extra veil is applied just before white balance and tone mapping. Switching it off leaves the atmospheric scattering intact. Fixed camera, Airglow only, physical spectra and lux readouts are unaffected.

The [CIE general disability glare equation](https://cie.co.at/publications/cie-collection-glare-2002) relates a point source's illuminance at the eye to an equivalent veiling luminance. We use [Uchida and Ohno, equation 4](https://tsapps.nist.gov/publication/get_pdf.cfm?pub_id=917534#page=5), with an illustrative age of 32 and a pigmentation factor of 0.5. For a separation θ in degrees and illuminance E on a plane normal to the gaze,

```text
Lveil = E [10/θ³ + (5/θ² + 0.1p/θ)(1 + (A/62.5)⁴) + 0.0025p]
```

Each direction is treated as a potential fixation point. We project the apparent source radiance onto the front of the eye, including the cosine of the separation. We hold the angular factor constant below 0.1°, the lower end of the empirical range. The source contribution goes to zero at 90° as the projected illuminance disappears. At 1° a point source providing 1 lux at normal incidence gives 15.40 cd/m² of veiling luminance. At 30° the same source gives 0.00809 cd/m².

We integrate the stellar spectrum over the visible photosphere, including refraction, occultation, local hills and atmospheric absorption. The effective uniform disc matches the intensity-weighted mean direction and mean cosine of that image. We integrate the equation over annuli around the gaze intersecting this disc. The approximation smooths fine structure in a crescent or a distorted sunrise. Only the primary star contributes, with its transmitted colour. The empirical model gives no prediction of the appearance of the solar core, discomfort or an individual observer's vision.

Run `node tests/glare.test.mjs` for a second numerical integration around the star, tests of the lookup table and occultation checks. The WebGL tests measure the display at 5° and 45° from the Sun on the Moon, where the airless sky radiance stays zero.

## Solar eclipses

From **Earth**, choose **Dallas eclipse**. At 32.78° N and 96.8° W on 8 April 2024, the simulator finds first full coverage at 18:40:40 UTC, closest centres at 18:42:37 and the last full coverage at 18:44:34. These estimates use one-second samples and spherical limbs. The local eclipse routine in Astronomy Engine gives 18:40:39, 18:42:37 and 18:44:35 with the same underlying ephemerides. [NASA’s city table](https://science.nasa.gov/eclipses/future-eclipses/eclipse-2024/where-when/) lists 13:40, 13:42 and 13:44 in Dallas daylight time. Actual contact times also depend on lunar topography and the exact observing site.

* The Sun uses the wavelength-dependent power law of [Hestroffer & Magnan (1998), eq. 5](https://legacy.adsabs.harvard.edu/pdf/1998A%26A...333..338H#page=3). For a point on the disc with direction cosine μ, radiance relative to the projected disc mean is (1 + α/2) μᵅ. The fitted exponents are interpolated across the gap between the two inverse-wavelength intervals. Integrating the projected area recovers the original spectrum. Other stars retain uniform discs.
* Direct light integrates the remaining arcs on annuli split at limb contacts. The union of multiple foreground discs avoids double counting. Ring crossings contribute the exponential transmission for the angle of incidence. The renderer samples the visible portion of each resolved pixel. With an unresolved source it applies the integrated attenuation.
* [Emde & Mayer (2007)](https://acp.copernicus.org/articles/7/2259/2007/) show why illumination in the umbra requires lateral transport. Here single scattering uses the local projected shadow. For diffuse light, attenuation is averaged over the projected distances travelled from directly lit air and ground, evaluated at 13 heights per wavelength. The field is averaged about the shadow axis and applied to the multiple-scattering source along each viewing ray. At 18:43 UTC a clear Earth calculation gives zero direct sunlight and about 2.4 lux of diffuse sunlight. This is an estimate. The method assumes parallel beams across the scene, a circularly averaged redistribution and one dominant foreground body. It omits the full three-dimensional redistribution of higher orders. Rings alone use a uniform screen for the diffuse calculation.
* At resolved scales the renderer adds the smooth white-light coronal profile from [Emde & Mayer, eq. 5](https://acp.copernicus.org/articles/7/2259/2007/acp-7-2259-2007.pdf) and blends to the [Baumbach approximation](https://www.swsc-journal.org/articles/swsc/pdf/2021/01/swsc200025.pdf#page=5) from 1.5 to 1.7 solar radii. It tapers out from 8 to 15 radii. This is a display of the attenuated source without streamers, prominences or an extra contribution to the atmospheric illumination budget.

Run `node tests/eclipse.test.mjs` for disc normalization, analytic overlap and annulus checks, ring gaps, contact times and the shadowed sky. The browser checks include complete photospheric occultation and the visible corona.

## Venus from the surface

### The dark circle overhead

The [original upward view](venus-before.png) showed a dark disc centred on the zenith. A local approximation to refractive bending extrapolated a second intersection with the ground thousands of kilometres away. Even rays escaping the atmosphere could hit this fictitious ground. The shader now respects the full spherical trace and restricts the terrain approximation to 35 km. [The same view after the geometric fix](venus-overhead.png) isolates that change, before recalibrating the colour. The [current view directly overhead](venus-zenith.png) also includes the density and colour revisions. At a solar elevation of 2° the adapted display gives sRGB (161, 150, 135) at the centre and (160, 149, 134) about 15° away. The browser regression scans the central cap in both projections, with and without terrain. A real feature of strong refraction remains. In the model a grazing ray can turn back toward the ground.

### Density and daylight

[View the calibrated daytime sky in fisheye projection](venus-daylight.png) with the Sun at 45°. Scattering in the thick cloud deck and dense gas blurs the Sun into diffuse light.

The mean [Venus International Reference Atmosphere, table 3.1.1](https://ntrs.nasa.gov/api/citations/20070032693/downloads/20070032693.pdf#page=10) gives density and temperature at 10 km intervals. The new profile has 0.263% of the gas column above 60 km. Using the 15.9 km surface scale height everywhere gave 2.30%. The total molecular column still comes from pressure and gravity. Refraction uses the relative density curve with an ideal-gas surface refractivity. Near the ground, real-gas and local thermal structure add uncertainty.

An exponential layer of tinted sulfuric acid droplets at the surface had suppressed green light by more than an order of magnitude. The main cloud is now confined to a Gaussian deck centred on 58 km with 5 km standard deviation, optical thickness 30 and single-scattering albedo 0.999. [Venera 11 and 12](https://doi.org/10.1016/0019-1035%2883%2990213-0) found visible optical thicknesses of about 29 and 38 below 63 km. [A review of the lower atmosphere](https://doi.org/10.1029/2006JE002794) discusses the 450–600 nm absorption at 10–30 km. Its attribution to gaseous sulfur remains uncertain.

For the remaining absorption we use a phenomenological spectrum. The [spectrometer](https://ntrs.nasa.gov/api/citations/19790017791/downloads/19790017791.pdf#page=5) viewed a cone around the zenith. We read radiance from the surface curve in [figure 9a of the NASA NIAC report](https://www.nasa.gov/wp-content/uploads/2019/04/niac_2019_phi_brandon_powerbeaming_tagged.pdf#page=15) and adopted 20° solar zenith angle. At ten wavelengths we solved for the extra vertical absorption needed to reproduce these readings. All use the existing 25 ± 8 km trace absorber layer. These effective depths incorporate unresolved molecular bands, including the broad red features, and depend on our cloud and gas model. The model interpolates optical depth linearly, holding the 450 nm value constant toward the violet where the instrument has no coverage. It does not identify the molecules or measure their altitude.

| Wavelength (nm) | Venera 11, approximate | Sky model |
| ---: | ---: | ---: |
| 460 | 16 | 15.2 |
| 500 | 34 | 32.4 |
| 540 | 64 | 62.5 |
| 590 | 83 | 81.4 |
| 640 | 79 | 78.3 |
| 680 | 55 | 55.3 |
| 720 | 62 | 62.6 |
| 750 | 61 | 57.3 |

Radiance is in W m⁻² sr⁻¹ μm⁻¹. None of these rows was fitted. Among 29 interpolated wavelengths the mean absolute percentage difference is 3.34% and the largest is 10.69%. This tests interpolation of the same low-resolution curve. It cannot verify brightness under different clouds or Sun angles. The modeled zenith at that geometry is 4821 cd/m², with CIE x, y of 0.450, 0.448, and the hemispheric illuminance is about 12,300 lux. The Venera 13 curve in the same figure illustrates the large variability.

Run `node docs/sky-realism-audit/check-venus.mjs` to compare all 39 readings. Add `--fit` to recompute the ten control points by bisection. Changing the primary gas mixture, planetary size, gravity, pressure or temperature in the editor drops the reference profile and the fitted absorption. Changing the star alone keeps them.

## The diffuse night sky

**Earth → Milky Way** selects 30° S, 139° E at 15:30 UTC on 6 June 2024. In the [rendered view](milky-way.png), the Galactic centre is about 1° off the zenith. Both Moon and Sun are more than 75° below the horizon. With the standard Earth atmosphere, the diffuse extraterrestrial sky contributes about 0.682 millilux at the surface, including about 0.104 millilux scattered in the air. Airglow adds about 0.537 millilux. The displayed horizontal illuminance excludes discrete catalogue stars and artificial lights.

* Karl D. Gordon's [Pioneer 10/11 IPP data](https://karllark.github.io/data_pioneer10_11_ipp.html) combine 11 surveys outside the zodiacal dust cloud. We use the first-iteration B and R coadds. [Melchior et al.](https://www.aanda.org/articles/aa/pdf/2007/06/aa6188-06.pdf#page=7) describe the bright-star removal. With the background enabled, point sources use V < 6.5. The map supplies the remaining integrated starlight and diffuse light. Disabling the map restores the separate catalogue limit of 8.5 within the available subset.
* The [photometric conversion](https://helda.helsinki.fi/server/api/core/bitstreams/de5f5ba2-e6f1-4440-b263-03ddaec1400f/content#page=11) gives 1.192 and 0.992 times 10⁻¹¹ W m⁻² sr⁻¹ nm⁻¹ per S10(G2V) at 437 and 644.1 nm. These are broad bands. We interpolate the two brightnesses relative to a solar spectrum and hold the relative factors constant outside these centres. This approximate colour reconstruction cannot recover individual lines.
* Run `python3 docs/sky-realism-audit/build-starlight.py P_all_1_B.fits P_all_1_R.fits` with NumPy and the [blue](https://www.stsci.edu/~kgordon/pioneer_ipp/P_all_1_B.fits) and [red](https://www.stsci.edu/~kgordon/pioneer_ipp/P_all_1_R.fits) files. The script verifies their hashes, computes solid-angle-weighted means in 2° Galactic cells and stores the two bands in quarter S10 units. Positive measurements cover 90.25% of the sphere. Gaps, predominantly at northern Galactic latitudes, use immediate neighbours and the median at that latitude. Both poles have a single value. The resulting 65,520-byte data file loads locally. No online survey is needed during use.
* From Earth and the Moon, scattered sunlight from interplanetary dust follows [Leinert et al. (1998), table 17](https://aas.aanda.org/articles/aas/pdf/1998/01/ds1449.pdf#page=36). The 500 nm brightness depends on ecliptic latitude and longitude relative to the Sun. For the colour we apply the empirical reddening in [equation 22](https://aas.aanda.org/articles/aas/pdf/1998/01/ds1449.pdf#page=41), interpolating between the 30° and 90° curves using the actual angular distance from the Sun. Holding the endpoint colours outside that interval follows the paper. The four spectral weights used in the diffuse solver preserve this adjustment when taking the hemispheric mean. The table lacks measurements in the inner 15° around the Sun. We fill missing entries with the minimum values that keep brightness from dropping toward the Sun along either axis. That extension cannot resolve the inner dust corona. No inward or outward extrapolation of the terrestrial dust model is made to other planets. Manual mode tilts the plane to contain the selected Sun. Distant observers and custom worlds have no assumed Galactic background map.
* The direct component uses apparent rays, the corresponding unrefracted sky direction, spectral extinction and the refractive radiance factor. A local map of these rays is filtered separately so that terrain, satellites and rings can occult the distant light. Scattering uses the 16-stream solver with an isotropic top radiance equal to the actual hemispheric incident flux divided by π. It resolves extinction, redistribution and ground reflection but loses directional structure in that part of the light. The measured field and scattered component both contribute to eye adaptation and the ground. A switch under **Display** isolates their effect. The physics readout includes both in **Diffuse night sky**.

Run `node tests/night-sky.test.mjs` to check the coordinate frame, photometric units, pole continuity, airless energy integral, terrestrial scattering and isolation from airglow. The shader tests cover the point-source cutoff, zenith radiance and ground occultation.

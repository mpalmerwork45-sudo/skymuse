# Skymuse — Planetary Sky Simulator

Explore 34 planetary, lunar, exoplanet and fictional skies using spectral atmospheric transport, a catalogue starfield and physical viewing geometry.

The current model integrates 48 visible wavelength bands using CIE colour matching functions. It combines spherical atmospheric refraction and single scattering, 16-stream multiple scattering, finite stellar discs, reflected companion illumination, [molecular absorption](docs/sky-realism-audit/README.md) including oxygen pairs, ozone, methane, water and ammonia, a reflecting lower boundary, and one photometric display pipeline. Real-world weather and exoplanet atmospheres are generally assumed. “Adapted display” uses the [CIE rod and cone responses](docs/sky-realism-audit/README.md#dark-adapted-vision) for brightness. The experience of viewing on an SDR screen remains approximate.

For a side-by-side comparison of the same atmosphere under five stellar spectra, see the [daylight and sunset comparisons](docs/sky-realism-audit/README.md#why-stars-can-look-similar). Read the [model specification, audit changes, sources and remaining limitations](docs/science-model.md). The [original audit](docs/science-authenticity-audit.md) and its evidence describe the pre-fix implementation.

## Run

```bash
npm install
npm run dev
```

Open the printed URL. Drag to look and scroll or pinch to zoom. Select **Sky only** or press **H** to hide the panels. Press **H** again or **Escape** to restore them. **Worlds** accepts world names, star types and gas names or formulae, including NH3. **Display → Physics** lists gas fractions by volume. Manual mode controls stellar elevation and azimuth; date/location mode calculates Solar System geometry. Latitude changes the visible orientation of Saturn's rings. Cloud, dust and absorption controls alter the physical column; changes recalculate in a worker.

The initial scene is Earth at a manually selected +2° geometric stellar elevation. Atmospheric refraction is enabled by default; its switch is in **Display**. The image and catalogue stars use apparent directions, while the position controls and ephemerides use geometric coordinates. The **Physics** readout shows both stellar elevations. Use east longitude. Latitude is geodetic on Earth and planetocentric on the other worlds. Saturn opens at 20° latitude; at the equator its idealized thin rings are edge-on. Giant-planet boundaries represent cloud levels, not solid ground.

Illuminated moons and parent planets also light the sky and ground. Their contribution follows their phase, size, distance, assumed spectral reflectance and eclipses; **Reflected body direct** shows their direct horizontal illuminance. Date/location controls orient the companions even in manual stellar mode. Their materials and the secondary illumination remain idealized Lambertian approximations.

On Earth, select **Dallas eclipse** to follow the Sun during totality on 8 April 2024. Step the time in minutes to see the photosphere, corona and [light scattered across the Moon’s shadow](docs/sky-realism-audit/README.md#solar-eclipses). Dragging the sky releases tracking. Use **Follow star** to resume.

On **Venus**, set stellar elevation to 45° and open the fisheye view. The cloud deck hides the Sun. The [daylight model and overhead views](docs/sky-realism-audit/README.md#venus-from-the-surface) use the Venera 11 spectrum and the Venus International Reference Atmosphere.

## See the upper atmosphere

Try Earth between −6° and −12° to see [twilight from sunlight scattered across the planetary shadow](docs/sky-realism-audit/README.md#twilight). The Earth comparisons share the same terrestrial density layers.

On Earth or Mars, open **Display → Upper atmosphere**. **Full sky** includes airglow at its physical scale. **Airglow only** boosts exposure and isolates the emission. Try Earth at +45° for oxygen dayglow, −7° for sodium resonance fluorescence in twilight and −25° for nightglow. The **UV / EUV activity** control varies the prompt oxygen component. The visible sodium pump and background nightglow respond separately. [Emission data and limits](docs/sky-realism-audit/README.md#upper-atmosphere-light)

Choose **Milky Way** on Earth for a moonless night over South Australia. Compare it with **Display → Diffuse night sky** switched off. The [Pioneer sky maps](docs/sky-realism-audit/README.md#the-diffuse-night-sky) cover Solar System observers. Earth and the Moon also include zodiacal light.

For a view close to a bright star, switch **Display → Stellar glare** on and off. The [glare model](docs/sky-realism-audit/README.md#stellar-glare) adds the contrast loss from light scattered inside the eye. Fixed camera and Airglow only omit this effect.

## Earth around other stars

Under **Earth**, choose a K5V, M3V, F5V or A5V star. All four comparisons keep Earth's atmosphere and surface and receive the same total stellar irradiance, 80% of Earth's. The F and A stars have larger radii than the Sun and sit farther away at 2.121 and 3.930 AU. The **Physics** readout gives the habitable-zone interval from the climate fit appropriate to each stellar temperature. [Model notes](docs/science-model.md#earth-comparisons-around-other-stars)

Choose **Compare stars** on any of these Earth presets. The Sun moves to 1.118 AU for the same 80% irradiance as the other stars. Switch between **M3V**, **K5V**, **G2V**, **F5V** and **A5V** without losing your view. **Daylight** looks across the sky with the star 45° high. **Low star** looks towards it at 2°. The comparison starts with a fixed camera. Try **Adapted display** to see how brightness and colour adaptation change the result. Return to **Manual stellar position** to restore the usual camera and orbit.

## Possible worlds

The [seven possible worlds beside Earth and Venus](docs/sky-realism-audit/possible-worlds.png) show the view at a stellar elevation of 12°. The **Possible worlds** group includes a dry super-Earth, a warm sub-Neptune, an organic haze world, a snowball, a steam world, an oxygen remnant and a clear ammonia world. **Display → Evidence and model limits** gives each scenario's assumptions and scientific motivation. The super-Earth and sub-Neptune size classes are common in Kepler surveys. The frequency of these specific atmospheric states is unknown.

**Clear ammonia world** orbits a representative M3 dwarf at 0.186 AU. The preset assumes recent volatile release, little liquid water and low UV activity. At 255 K the surface NH₃ partial pressure of 0.192 bar is well below saturation. A faint high cloud layer is prescribed. **Customise** shows a local saturation check when you vary the ammonia mixture. [Scenario details](docs/science-model.md#possible-worlds)

## Custom worlds

Click **Customise** to start from any preset. Choose a catalogue star or define a custom star by temperature and radius, set its distance in AU, and edit the planet’s radius, gravity and temperature.

The atmosphere accepts gas percentages by volume and either surface pressure in bar or gas density in kg/m³. Percentages must total 100%; mixture presets and **Normalize to 100%** help balance them. Molecular mass, the other pressure/density quantity, and hydrostatic scale height are calculated together. Set pressure or density to zero for an airless world. Advanced controls cover haze, clouds, ozone, surface colour and albedo.

**Apply world** recalculates the sky and saves one custom world in this browser. It remains selectable under **Your world** and is restored on reload. Custom worlds use manual stellar geometry, so catalogue ephemerides cannot override the selected orbital distance. Density uses the ideal-gas approximation; no climate, chemistry or phase-equilibrium calculation is implied.

## Verify

```bash
npm test
npm run build
```

With the dev server running, open `/tests/sky-render.html` for floating-point GPU checks and a scene gallery. Recorded results are in [science-fix-evidence](docs/science-fix-evidence/), [refraction-evidence](docs/refraction-evidence/) and [companion-evidence](docs/companion-evidence/).

## Structure

- `src/science/spectrum.ts`, `data/`: CIE integration, stellar spectra and sourced data.
- `src/science/atmosphere.ts`, `geometry.ts`, `refraction.ts`: optical columns, curved spherical paths, angular maps and finite-disc illumination.
- `src/science/ordinates.ts`, `twoStream.ts`, `transport.ts`, `sky.worker.ts`: layered diffuse transport and spectral sky integration.
- `src/science/worlds.ts`, `astronomy.ts`, `lighting.ts`: preset assumptions, ephemerides, observer frames, satellites, reflected illumination and rings.
- `src/science/customWorld.ts`, `src/ui/WorldEditor.tsx`: validated custom scenarios, composition/density coupling, browser persistence and the editor.
- `src/three/skyShader.ts`, `stars.ts`, `display.ts`: physical radiance, angular projection, terrain/bodies, catalogue stars and display adaptation.
- `src/three/SkyView.tsx`, `src/App.tsx`, `src/ui/controls.tsx`: viewport, asynchronous calculation and controls.

Important remaining limits include achromatic refraction in prescribed profiles, approximate multiple-scattering angles, incomplete distant-host star catalogues, simplified satellite orbits/materials, limited night-sky coverage away from the Solar System, approximate horizontal transport in eclipses, and unmeasured atmospheric profiles. See the model specification before interpreting a scene as a quantitative prediction.

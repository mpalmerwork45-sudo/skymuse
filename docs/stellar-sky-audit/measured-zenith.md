# Earth’s clear sky against field measurements

The Earth preset reproduced the rise in zenith luminance from the low-Sun to the midday scan. Its zenith luminance ranged from 11.9% below to 15.6% above the observations. The largest error was in the average around the sky at 33.749° viewing elevation with low Sun. In this scan the sky was also bluer than predicted.

| Capture, Ithaca local time (EDT) | Solar elevation | Measured cd/m² | Model cd/m² | Model error | Measured CIE x, y | Model CIE x, y |
|---|---:|---:|---:|---:|---|---|
| 2013-09-24 07:50 | 9.14° | 659 | 762 | +15.6% | 0.2431, 0.2537 | 0.2502, 0.2589 |
| 2013-05-27 09:30 | 41.07° | 2,081 | 1,834 | −11.9% | 0.2586, 0.2678 | 0.2541, 0.2603 |
| 2013-05-27 12:00 | 65.15° | 3,842 | 3,810 | −0.8% | 0.2691, 0.2785 | 0.2718, 0.2813 |

At 33.749° viewing elevation, measured samples 32–55 cover all 24 azimuths at 15° intervals. Each has the same weight. The model comparison integrates the standard sky texture over azimuth by trapezoidal quadrature, interpolating between the two bracketing elevation rows as in the renderer. Both means are taken in linear units before computing x and y. The steep brightness gradient near the Sun can make a discrete scan sensitive to angular sampling.

| Capture, Ithaca local time (EDT) | Solar elevation | Measured ring mean cd/m² | Model ring mean cd/m² | Model error | Measured CIE x, y | Model CIE x, y |
|---|---:|---:|---:|---:|---|---|
| 2013-09-24 07:50 | 9.14° | 1,476 | 1,866 | +26.4% | 0.2565, 0.2714 | 0.2666, 0.2801 |
| 2013-05-27 09:30 | 41.07° | 4,132 | 3,812 | −7.8% | 0.2737, 0.2851 | 0.2663, 0.2761 |
| 2013-05-27 12:00 | 65.15° | 3,059 | 3,247 | +6.1% | 0.2579, 0.2678 | 0.2578, 0.2666 |

Kider et al. measured clear skies on the roof of Rhodes Hall at Cornell University (42.443449° N, 76.481962° W). Sample 80 points at the zenith. Their spectroradiometer reports W m⁻² sr⁻¹ nm⁻¹ at 1 nm intervals. The calculation integrates the measured spectrum over 360–830 nm with CIE 1931 2° colour-matching functions and 683 lm/W. The resulting CIE Y is luminance in cd/m². [Field dataset](https://github.com/spectralskylight/sky-measurements-2014), [Kider et al. (2014), §4.1](https://spectralskylight.github.io/Kider2014.pdf), [CIE standard observer](https://cie.co.at/datatable/cie-1931-colour-matching-functions-2-degree-observer)

The model uses the date-specific Sun distance and geometric elevation. We sampled scene radiance before display adaptation and exposure. We kept the Earth preset’s sea-level pressure of 1.013 bar, 300 DU of ozone, aerosol optical depth of 0.06 at 550 nm, photopic surface reflectance of 0.12 and cloud-free sky. These inputs were never fitted to the site. The field instrument sampled a finite cone. Each model uses the scan’s nominal timestamp, while the instrument took about three minutes to visit all directions. The Sun could have moved between the nominal time and a given measurement. The differences include these acquisition conditions, local weather and transport approximations. The three scans constrain clear terrestrial daylight on two dates.

The assumed green terrain mixes vegetation with exposed soil. Their visible reflectances differ markedly, as illustrated by the [NASA surface spectra on slide 7](https://ntrs.nasa.gov/api/citations/20205009188/downloads/20205009188%20Wen%2C%20G%20STI.pdf#page=7). In an initial sensitivity run with an exponential gas profile, changing this parameter from 0.30 to 0.12 reduced the midday ring error from +24.8% to +6.0%. In the morning scan at 41° it shifted the error from +1.8% to −7.8%. Surface reflectance is one contributor among several. For example, halving the aerosol column reduces the low-Sun ring discrepancy to +9.7% but makes the midday zenith 30.5% too dim. No per-capture adjustments were made in the tables.

From the project root, after installing its npm dependencies, run `node docs/stellar-sky-audit/check-measured-zenith.mjs`. The main tables include the new U.S. Standard Atmosphere profile. Optional environment variables `HAZE_SCALE` and `SURFACE_REFLECTANCE` allow the same sensitivity checks on this profile. The script uses `curl` and `7z`, verifies the field archives and CIE table by checksum, and prints unrounded luminance and chromaticity for each scan.

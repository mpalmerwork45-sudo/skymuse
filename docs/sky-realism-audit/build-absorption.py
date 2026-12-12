"""Regenerate derived 10 nm optical depths. Usage and sources in README.md.

Requires numpy, scipy, h5py. Input paths are supplied by the user. Large raw
spectroscopic databases are not redistributed in the application.
"""
from pathlib import Path
import argparse
import json
import numpy as np
import h5py
from scipy.special import voigt_profile

WAVELENGTHS = np.arange(360, 831, 10)
# Effective cross section at these molecule columns (m^-2), stored as
# -1000 log10(m^2). Log interpolation preserves the optically thin limit.
COLUMNS = 10.0 ** np.arange(23, 33.1, .5)
PRESSURES = [.1, 1., 10.]
OXYGEN_PRESSURES = [.1, .5, 1., 2.5, 10.]
TEMPERATURES = [200, 300, 500, 1000]


def edges(nm):
    return max(nm - 5, 360), min(nm + 5, 830)


def effective(sigma, weight):
    # Resolve absorption before averaging. expm1 is used in the weak limit.
    sigma = np.asarray(sigma).ravel() * 1e-4  # cm² to m²
    weight = np.asarray(weight).ravel()
    weight = weight / weight.sum()
    if sigma.max() < 1e-39:
        return []
    t = sigma[:, None] * COLUMNS
    loss = (-np.expm1(-t) * weight[:, None]).sum(axis=0)
    transmission = (np.exp(-t) * weight[:, None]).sum(axis=0)
    tau = np.where(loss < .5, -np.log1p(-np.minimum(.5, loss)), -np.log(transmission.clip(1e-300)))
    encoded = np.rint(-1000 * np.log10((tau / COLUMNS).clip(1e-50))).astype(int)
    return np.maximum.accumulate(encoded).tolist()


def exomol(file, name, pressure, temperature, slices):
    k = file['kcoeff']
    p = int(np.argmin(abs(file['p'][:] - pressure)))
    t = int(np.argmin(abs(file['t'][:] - temperature)))
    assert np.isclose(file['p'][p], pressure) and file['t'][t] == temperature
    # Only these visible bins of the ExoMolOP R=1000 files are needed.
    if slices:
        coeff = np.fromfile(slices / f'skymuse-k-{name}-{p}-{t}.bin', dtype='<f8').reshape(864, 16)
    else:
        coeff = k[p, t, 4080:4944]
    nm = 1e7 / file['bin_edges'][4080:4945]
    assert nm[0] > 830 and nm[-1] < 360 and np.max(coeff) > 0
    result = []
    for centre in WAVELENGTHS:
        lo, hi = edges(centre)
        width = (np.minimum(nm[:-1], hi) - np.maximum(nm[1:], lo)).clip(min=0)
        keep = width > 0
        result.append(effective(coeff[keep], width[keep, None] * file['weights'][:]))
    return result


def oxygen(lines, partition, pressure, temperature):
    # HITRAN 16O2. Wavenumbers in cm^-1, air broadening in cm^-1/atm.
    v, s, gamma, energy, n, shift = lines
    atm, c2 = pressure / 1.01325, 1.438776877
    strength = s * partition[296] / partition[temperature] * np.exp(c2 * energy * (1/296 - 1/temperature))
    strength *= np.expm1(-c2*v/temperature) / np.expm1(-c2*v/296)
    # Normalized Voigt, 25 cm^-1 wing cut. Doppler width as a standard deviation.
    sd = v * np.sqrt(1.380649e-23 * temperature / (31.98983 * 1.660539e-27)) / 299792458
    lorentz = atm * gamma * (296 / temperature)**n
    step = .002
    grid = np.arange(12750, 17350, step)
    sigma = np.zeros(len(grid))
    for centre, amp, width, half in zip(v + shift*atm, strength, sd, lorentz):
        a, b = np.searchsorted(grid, [centre - 25, centre + 25])
        sigma[a:b] += amp * voigt_profile(grid[a:b] - centre, width, half)
    result = []
    for centre in WAVELENGTHS:
        lo, hi = edges(centre)
        a, b = np.searchsorted(grid, [1e7/hi, 1e7/lo])
        if a == b:
            result.append([])
            continue
        # Weight by wavelength interval. Include any uncovered, transparent part.
        width = 1e7 * step / grid[a:b]**2
        result.append(effective(np.r_[sigma[a:b], 0], np.r_[width, max(0, hi-lo-width.sum())]))
    return result


def oxygen_pairs(path):
    # Visible pairs. Use a single dataset per frequency in overlap regions.
    nm = np.arange(360, 830, .01) + .005
    sigma = np.zeros(len(nm))
    with path.open() as f:
        for header in f:
            if not header.strip():
                continue
            fields = header.split()
            points = int(fields[3])
            key = (int(float(fields[1])), int(float(fields[4])), fields[-1])
            rows = [next(f) for _ in range(points)]
            if key not in [(14206, 293, '30'), (15290, 287, '32'), (16645, 293, '32')]:
                continue
            v, k = np.loadtxt(rows).T
            mask = (1e7/nm >= v[0]) & (1e7/nm <= v[-1])
            sigma[mask] = np.interp(1e7/nm[mask], v, k)
    assert sigma.max() > 1e-45
    # Average first and only then clip negatives due to experimental noise.
    return [float('%.6g' % (max(0, sigma[(nm >= lo) & (nm < hi)].mean()) * 1e-10))
            for lo, hi in map(edges, WAVELENGTHS)]  # cm^5 to m^5


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('inputs', type=Path)
    cli.add_argument('--slices', action='store_true', help='Use pre-extracted visible ExoMolOP blocks')
    args = cli.parse_args()
    src = args.inputs
    lines = np.array([[float(row[a:b]) for a, b in [(3,15),(15,25),(35,40),(45,55),(55,59),(59,67)]]
                      for row in (src / 'skymuse-o2.data').read_text().splitlines() if row.startswith(' 71')]).T
    assert lines.shape == (6, 481)
    partition = dict(np.loadtxt(src / 'skymuse-q36.txt'))
    data = {'temperatureK': TEMPERATURES, 'pressureBar': PRESSURES, 'oxygenPairs': oxygen_pairs(src / 'skymuse-o4.cia')}
    for name in ['nh3', 'h2o']:
        with h5py.File(src / f'skymuse-{name}-kdemo.h5') as f:
            data[name] = [[exomol(f, name, p, t, src if args.slices else None)
                           for t in TEMPERATURES] for p in PRESSURES]
    data['oxygenPressureBar'] = OXYGEN_PRESSURES
    data['o2'] = [[oxygen(lines, partition, p, t) for t in TEMPERATURES] for p in OXYGEN_PRESSURES]
    path = Path(__file__).resolve().parents[2] / 'src/science/data/absorption.json'
    path.write_text(json.dumps(data, separators=(',', ':')) + '\n')
    print(f'Wrote {path} ({path.stat().st_size} bytes)')

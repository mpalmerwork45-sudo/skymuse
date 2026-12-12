"""Regenerate the independent 550 nm plane-parallel checks with PythonicDISORT 2.0.1."""
import json
from pathlib import Path
import warnings
import numpy as np
from PythonicDISORT import pydisort

# Rayleigh optical depth, particle depth, gray albedo, HG g, particle SSA.
CASES = [
    (.1, 0, 0, 0, 1), (.1, 0, .3, 0, 1), (.5, 0, .12, 0, 1), (2, 0, .1, 0, 1),
    (.1, .06, .12, .65, .95), (.1, .3, .3, .72, .9), (.1, 1, .3, .85, .999),
    (.1, 4, .3, .85, .999), (.1, 30, .1, .85, .999),
]
N = 64
ISO = .04024347295919617  # imposed molecular isotropic fraction at 550 nm
ROOT = Path(__file__).resolve().parent
warnings.filterwarnings('ignore', message='Some delta-scaled single-scattering albedos are very close to 1.*')


def solve(case, elevation, modes):
    gas, particle, albedo, g, ssa = case
    tau = gas + particle
    scatter = gas + particle * ssa
    # Purely conservative columns are approached from below for numerical stability.
    omega = min(.99999999, scatter / tau)
    ray = np.array([1, 0, .1*(1-ISO)] + [0]*(N-3))
    legendre = (ray*gas + particle*ssa*g**np.arange(N))/scatter
    mu0 = np.sin(np.deg2rad(elevation))
    _, _, down, _, intensity = pydisort(tau, omega, legendre, mu0, 1, 0, N,
                                       BDRF=[albedo], interpolate_mu=True, NFourier=modes)
    return float(down(tau)[0]), intensity


result = []
views = []
for i, case in enumerate(CASES):
    r, h, albedo, g, ssa = case
    medium = dict(rayleigh=r, aerosol=h, albedo=albedo, g=g, ssa=ssa)
    for el in (45, 15):
        flux, intensity = solve(case, el, 1)
        result.append(dict(**medium, elevation=el, isotropic=ISO, flux=flux,
                           radiance=float(intensity(-1,r+h,0))))
    if i in (0,4,6,7,8):
        _, intensity = solve(case, 30, N)
        rows = [12, 16, 21, 25, 30, 34]
        cols = [0, 1, 2, 4, 8, 12, 18, 24, 30, 36]
        mus = np.sin((np.array(rows)/36)**2*np.pi/2)
        angles = np.array(cols)/36*np.pi
        values = intensity(-mus, r+h, angles)
        views.append(dict(**medium, rows=rows, cols=cols, radiance=values.tolist()))

(ROOT / 'disort-reference.json').write_text(json.dumps(result, indent=2) + '\n')
(ROOT / 'disort-angles.json').write_text(json.dumps(views, indent=2) + '\n')

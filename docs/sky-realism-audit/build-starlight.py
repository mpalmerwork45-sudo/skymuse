"""Bin the Pioneer IPP measurements into 2 degree Galactic cells.

Download the two first-iteration FITS data files linked at
https://karllark.github.io/data_pioneer10_11_ipp.html then run
python3 docs/sky-realism-audit/build-starlight.py P_all_1_B.fits P_all_1_R.fits
Uses numpy. Input units are S10(G2V). Output units are 0.25 S10(G2V).
"""
from pathlib import Path
import hashlib
import sys

import numpy as np

CHECKSUMS = [
    "9e0f68b4780f38d16cedd91d6405d3e675cab0a2362680125b9a04ed89025ea4",
    "f8fa52e34d2a491035cc45375590ff09cbdb9ad241e194cccae3dd084a115af2",
]


def reduce_band(path, checksum):
    data = Path(path).read_bytes()
    if hashlib.sha256(data).hexdigest() != checksum:
        raise ValueError(f"unexpected Pioneer input file {path}")
    # The verified files contain one big-endian real array, no data padding.
    # FITS pixels are 1-based, with (720, 360) at (180 deg, 0 deg).
    values = np.frombuffer(data[-720*1440*4:], dtype=">f4").reshape(720, 1440)
    lon = np.arange(1, 1441)/4
    lat = np.arange(1, 721)/4-90
    x = np.floor((lon+1)/2).astype(int) % 180
    y = np.floor((lat+91)/2).astype(int)
    index = (y[:, None]*180+x).ravel()

    def total(weight):
        return np.bincount(index, weights=weight.ravel()).reshape(91, 180)

    area = np.cos(np.radians(lat[:, None])) * (values > 0)
    covered = total(area)
    means = total(area*values)/np.maximum(covered, 1e-12)
    print(path, 'covered solid angle fraction', area.sum() /
          (1440*np.cos(np.radians(lat)).sum()))
    # A blank is an unsampled direction. Blend local measurements into the
    # median for this latitude, then converge to a common value at each pole.
    medians = np.nanmedian(np.where(covered > 0, means, np.nan), axis=1)
    for j in range(91):
        # Neighbouring cells are used only for gaps.
        weights = covered[j]
        neighbour = np.roll(weights, 1) + np.roll(weights, -1)
        summed = weights * means[j]
        estimate = (np.roll(summed, 1)+np.roll(summed, -1)+medians[j]*10)/(neighbour+10)
        means[j] = np.where(weights > 0, means[j], estimate)
    for j in (0, 90):
        means[j] = medians[j]
    assert np.all(np.isfinite(means)) and np.all(means > 0)
    return np.rint(4*means).astype('<u2')


if __name__ == '__main__':
    blue, red = [reduce_band(path, digest) for path, digest in zip(sys.argv[1:], CHECKSUMS)]
    output = Path(__file__).resolve().parents[2] / "src/science/data/pioneer.bin"
    output.write_bytes(np.stack([blue, red], axis=2).astype('<u2').tobytes())
    print(output, output.stat().st_size, 'bytes')

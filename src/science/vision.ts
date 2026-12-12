// CIE 018:2019 Table 2, https://doi.org/10.25039/CIE.DS.gr6w4b5g
// V′(λ) sampled every 10 nm, multiplied by 1700 lm/W and the trapezoid
// widths on [380, 780] nm. Outside the table the weight is zero.
export const ROD_WEIGHT = Float64Array.of(
  0, 0, 5.0065, 37.553, 157.93, 592.28, 1642.2, 3396.6,
  5577.7, 7735, 9639, 11492, 13481, 15368, 16694, 16949,
  15895, 13787, 11050, 8177, 5589.6, 3529.2, 2060.4, 1113.5,
  563.55, 270.81, 125.29, 56.695, 25.449, 11.509, 5.3193, 2.516,
  1.2155, 0.60061, 0.3026, 0.15538, 0.08126, 0.043282, 0.023443, 0.01292,
  0.007225, 0.0041021, 0.0011815, 0, 0, 0, 0, 0,
);

export function scotopic(spectrum:ArrayLike<number>):number {
  let y=0;
  for(let i=0;i<ROD_WEIGHT.length;i++)y+=spectrum[i]*ROD_WEIGHT[i];
  return y;
}

/** CIE 191 mesopic luminance iteration for a chosen adaptation field.
 * The resulting cone fraction is used as an approximate chroma control,
 * an additional display choice outside the photometry recommendation. */
const v555=683/1700;
export function mesopic(photopic:number,rod:number) {
  let cones=.5;
  const luminance=()=>{
    const rods=(1-cones)*v555;
    return (cones*photopic+rods*rod)/(cones+rods);
  };
  for(let i=0;i<16;i++) {
    const next=Math.max(0,Math.min(1,.767+.3334*Math.log10(Math.max(1e-12,luminance()))));
    const delta=Math.abs(next-cones);
    cones=next;
    if(delta<1e-6)break;
  }
  return {cones,luminance:luminance()};
}

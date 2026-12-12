export function ringBand(radiusKm:number):{tau:number;albedo:number} {
  // NASA/JPL annular radii; gaps are checked before broad containing bands.
  if(radiusKm<74658||radiusKm>136775) return {tau:0,albedo:0};
  if(radiusKm>=117580&&radiusKm<122170) return {tau:.08,albedo:.35}; // Cassini division
  if(radiusKm>=133410&&radiusKm<133740) return {tau:0,albedo:0}; // Encke
  if(radiusKm>=136480&&radiusKm<136520) return {tau:0,albedo:0}; // Keeler
  if(radiusKm<92000) return {tau:.15,albedo:.3};
  if(radiusKm<117580) return {tau:1.5,albedo:.65};
  return {tau:.5,albedo:.55};
}

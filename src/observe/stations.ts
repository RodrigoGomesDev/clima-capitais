/**
 * One airport weather station (METAR) per capital, the ground truth the model is compared with.
 * Coordinates and elevation as published by the Iowa Environmental Mesonet (network BR__ASOS).
 */
export interface Station {
  readonly uf: string;
  readonly icao: string;
  readonly latitude: number;
  readonly longitude: number;
  readonly elevationM: number;
}

const s = (uf: string, icao: string, latitude: number, longitude: number, elevationM: number): Station => ({ uf, icao, latitude, longitude, elevationM });

export const STATIONS: readonly Station[] = [
  s('AC', 'SBRB', -10.0, -67.8, 143),
  s('AL', 'SBMO', -9.5108, -35.7917, 115),
  s('AP', 'SBMQ', 0.0333, -51.05, 15),
  s('AM', 'SBEG', -3.0386, -60.0497, 2),
  s('BA', 'SBSV', -12.911, -38.331, 6),
  s('CE', 'SBFZ', -3.7763, -38.5326, 25),
  s('DF', 'SBBR', -15.8667, -47.9333, 1061),
  s('ES', 'SBVT', -20.2581, -40.2864, 4),
  s('GO', 'SBGO', -16.632, -49.2207, 747),
  s('MA', 'SBSL', -2.5854, -44.2341, 53),
  s('MT', 'SBCY', -15.65, -56.1, 182),
  s('MS', 'SBCG', -20.4687, -54.6725, 567),
  s('MG', 'SBBH', -19.85, -43.95, 785),
  s('PA', 'SBBE', -1.3792, -48.4763, 16),
  s('PB', 'SBJP', -7.1, -34.8667, 7),
  s('PR', 'SBCT', -25.5285, -49.1758, 908),
  s('PE', 'SBRF', -8.126, -34.9233, 14),
  s('PI', 'SBTE', -5.0599, -42.8235, 69),
  s('RJ', 'SBRJ', -22.9105, -43.1631, 3),
  s('RN', 'SBSG', -5.7689, -35.3664, 85),
  s('RS', 'SBPA', -29.9944, -51.1714, 3),
  s('RO', 'SBPV', -8.7667, -63.9167, 88),
  s('RR', 'SBBV', 2.8463, -60.6901, 140),
  s('SC', 'SBFL', -27.6705, -48.5472, 5),
  s('SP', 'SBSP', -23.6267, -46.6554, 803),
  s('SE', 'SBAR', -10.984, -37.0703, 9),
  s('TO', 'SBPJ', -10.2915, -48.357, 236),
];

/** Great-circle distance in km (haversine). */
export function distanceKm(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }): number {
  const rad = Math.PI / 180;
  const dLat = (b.latitude - a.latitude) * rad;
  const dLon = (b.longitude - a.longitude) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

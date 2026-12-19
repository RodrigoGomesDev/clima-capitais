/**
 * The 27 Brazilian state capitals (26 states + Distrito Federal).
 *
 * `uf` is the natural key: there is exactly one capital per federative unit.
 * `timezone` is the capital's own IANA zone, so a "day" is the local calendar day
 * of each city (Rio Branco is UTC-5, Manaus UTC-4, most of the coast UTC-3).
 */
export interface City {
  readonly uf: string;
  readonly name: string;
  readonly ibgeCode: number;
  readonly latitude: number;
  readonly longitude: number;
  readonly timezone: string;
  readonly region: 'N' | 'NE' | 'CO' | 'SE' | 'S';
}

export const CITIES: readonly City[] = [
  { uf: 'AC', name: 'Rio Branco', ibgeCode: 1200401, latitude: -9.9747, longitude: -67.8243, timezone: 'America/Rio_Branco', region: 'N' },
  { uf: 'AL', name: 'Maceió', ibgeCode: 2704302, latitude: -9.6658, longitude: -35.7353, timezone: 'America/Maceio', region: 'NE' },
  { uf: 'AP', name: 'Macapá', ibgeCode: 1600303, latitude: 0.0349, longitude: -51.0694, timezone: 'America/Belem', region: 'N' },
  { uf: 'AM', name: 'Manaus', ibgeCode: 1302603, latitude: -3.119, longitude: -60.0217, timezone: 'America/Manaus', region: 'N' },
  { uf: 'BA', name: 'Salvador', ibgeCode: 2927408, latitude: -12.9777, longitude: -38.5016, timezone: 'America/Bahia', region: 'NE' },
  { uf: 'CE', name: 'Fortaleza', ibgeCode: 2304400, latitude: -3.7319, longitude: -38.5267, timezone: 'America/Fortaleza', region: 'NE' },
  { uf: 'DF', name: 'Brasília', ibgeCode: 5300108, latitude: -15.7939, longitude: -47.8828, timezone: 'America/Sao_Paulo', region: 'CO' },
  { uf: 'ES', name: 'Vitória', ibgeCode: 3205309, latitude: -20.3155, longitude: -40.3128, timezone: 'America/Sao_Paulo', region: 'SE' },
  { uf: 'GO', name: 'Goiânia', ibgeCode: 5208707, latitude: -16.6869, longitude: -49.2648, timezone: 'America/Sao_Paulo', region: 'CO' },
  { uf: 'MA', name: 'São Luís', ibgeCode: 2111300, latitude: -2.5307, longitude: -44.3068, timezone: 'America/Fortaleza', region: 'NE' },
  { uf: 'MT', name: 'Cuiabá', ibgeCode: 5103403, latitude: -15.6014, longitude: -56.0979, timezone: 'America/Cuiaba', region: 'CO' },
  { uf: 'MS', name: 'Campo Grande', ibgeCode: 5002704, latitude: -20.4697, longitude: -54.6201, timezone: 'America/Campo_Grande', region: 'CO' },
  { uf: 'MG', name: 'Belo Horizonte', ibgeCode: 3106200, latitude: -19.9167, longitude: -43.9345, timezone: 'America/Sao_Paulo', region: 'SE' },
  { uf: 'PA', name: 'Belém', ibgeCode: 1501402, latitude: -1.4558, longitude: -48.4902, timezone: 'America/Belem', region: 'N' },
  { uf: 'PB', name: 'João Pessoa', ibgeCode: 2507507, latitude: -7.1195, longitude: -34.845, timezone: 'America/Fortaleza', region: 'NE' },
  { uf: 'PR', name: 'Curitiba', ibgeCode: 4106902, latitude: -25.4284, longitude: -49.2733, timezone: 'America/Sao_Paulo', region: 'S' },
  { uf: 'PE', name: 'Recife', ibgeCode: 2611606, latitude: -8.0476, longitude: -34.877, timezone: 'America/Recife', region: 'NE' },
  { uf: 'PI', name: 'Teresina', ibgeCode: 2211001, latitude: -5.092, longitude: -42.8038, timezone: 'America/Fortaleza', region: 'NE' },
  { uf: 'RJ', name: 'Rio de Janeiro', ibgeCode: 3304557, latitude: -22.9068, longitude: -43.1729, timezone: 'America/Sao_Paulo', region: 'SE' },
  { uf: 'RN', name: 'Natal', ibgeCode: 2408102, latitude: -5.7945, longitude: -35.211, timezone: 'America/Fortaleza', region: 'NE' },
  { uf: 'RS', name: 'Porto Alegre', ibgeCode: 4314902, latitude: -30.0346, longitude: -51.2177, timezone: 'America/Sao_Paulo', region: 'S' },
  { uf: 'RO', name: 'Porto Velho', ibgeCode: 1100205, latitude: -8.7612, longitude: -63.9004, timezone: 'America/Porto_Velho', region: 'N' },
  { uf: 'RR', name: 'Boa Vista', ibgeCode: 1400100, latitude: 2.8235, longitude: -60.6758, timezone: 'America/Boa_Vista', region: 'N' },
  { uf: 'SC', name: 'Florianópolis', ibgeCode: 4205407, latitude: -27.5954, longitude: -48.548, timezone: 'America/Sao_Paulo', region: 'S' },
  { uf: 'SP', name: 'São Paulo', ibgeCode: 3550308, latitude: -23.5505, longitude: -46.6333, timezone: 'America/Sao_Paulo', region: 'SE' },
  { uf: 'SE', name: 'Aracaju', ibgeCode: 2800308, latitude: -10.9472, longitude: -37.0731, timezone: 'America/Maceio', region: 'NE' },
  { uf: 'TO', name: 'Palmas', ibgeCode: 1721000, latitude: -10.184, longitude: -48.3336, timezone: 'America/Araguaina', region: 'N' },
];

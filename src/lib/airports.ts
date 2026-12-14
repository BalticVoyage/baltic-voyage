// Airports with scheduled flights near the route (approximate positions), to see how easy it is
// to get off the boat for a few days. Straight-line distance only: check the connections.
export type Airport = { code: string; name: string; lat: number; lon: number };

export const AIRPORTS: Airport[] = [
  { code: "CPH", name: "København Kastrup", lat: 55.618, lon: 12.656 },
  { code: "MMX", name: "Malmö", lat: 55.536, lon: 13.376 },
  { code: "AGH", name: "Ängelholm–Helsingborg", lat: 56.296, lon: 12.847 },
  { code: "HAD", name: "Halmstad", lat: 56.691, lon: 12.82 },
  { code: "GOT", name: "Göteborg Landvetter", lat: 57.663, lon: 12.28 },
  { code: "THN", name: "Trollhättan–Vänersborg", lat: 58.318, lon: 12.345 },
  { code: "LPI", name: "Linköping", lat: 58.406, lon: 15.68 },
  { code: "NRK", name: "Norrköping", lat: 58.586, lon: 16.25 },
  { code: "NYO", name: "Stockholm Skavsta", lat: 58.789, lon: 16.912 },
  { code: "ARN", name: "Stockholm Arlanda", lat: 59.652, lon: 17.919 },
  { code: "BMA", name: "Stockholm Bromma", lat: 59.354, lon: 17.941 },
  { code: "MHQ", name: "Mariehamn", lat: 60.122, lon: 19.898 },
  { code: "TKU", name: "Turku", lat: 60.514, lon: 22.263 },
  { code: "HEL", name: "Helsinki-Vantaa", lat: 60.317, lon: 24.963 },
  { code: "TLL", name: "Tallinn", lat: 59.413, lon: 24.833 },
  { code: "URE", name: "Kuressaare", lat: 58.23, lon: 22.51 },
  { code: "RIX", name: "Riga", lat: 56.924, lon: 23.971 },
  { code: "LPX", name: "Liepāja", lat: 56.517, lon: 21.097 },
  { code: "PLQ", name: "Palanga", lat: 55.973, lon: 21.094 },
  { code: "GDN", name: "Gdańsk", lat: 54.378, lon: 18.466 },
  { code: "SZZ", name: "Szczecin", lat: 53.585, lon: 14.902 },
  { code: "RLG", name: "Rostock-Laage", lat: 53.918, lon: 12.279 },
  { code: "BER", name: "Berlin", lat: 52.366, lon: 13.503 },
  { code: "RNN", name: "Bornholm (Rønne)", lat: 55.063, lon: 14.759 },
  { code: "KID", name: "Kristianstad", lat: 55.922, lon: 14.085 },
  { code: "RNB", name: "Ronneby (Karlskrona)", lat: 56.267, lon: 15.265 },
  { code: "KLR", name: "Kalmar", lat: 56.685, lon: 16.288 },
  { code: "VBY", name: "Visby", lat: 57.663, lon: 18.346 },
];

const km = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) => {
  const R = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * R) / 2) ** 2 + Math.cos(a.lat * R) * Math.cos(b.lat * R) * Math.sin(((b.lon - a.lon) * R) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
};

export function nearestAirport(p: { lat: number; lon: number }): Airport & { km: number } {
  return AIRPORTS.map((a) => ({ ...a, km: km(p, a) })).sort((x, y) => x.km - y.km)[0];
}

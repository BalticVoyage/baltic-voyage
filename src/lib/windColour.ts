// Colour scale (knots), close to what sailing apps use: calm blue → green → yellow → orange → red → purple.
export const SCALE: [number, [number, number, number]][] = [
  [0, [98, 113, 183]],
  [4, [57, 97, 159]],
  [7, [74, 148, 169]],
  [10, [77, 141, 123]],
  [13, [83, 165, 83]],
  [16, [53, 159, 53]],
  [19, [167, 157, 81]],
  [22, [159, 127, 58]],
  [25, [161, 108, 92]],
  [29, [129, 58, 78]],
  [34, [175, 80, 136]],
  [40, [117, 74, 147]],
];
export function windRgb(kn: number): [number, number, number] {
  if (kn <= SCALE[0][0]) return SCALE[0][1];
  for (let i = 1; i < SCALE.length; i++) {
    if (kn <= SCALE[i][0]) {
      const [k0, c0] = SCALE[i - 1];
      const [k1, c1] = SCALE[i];
      const f = (kn - k0) / (k1 - k0);
      return [0, 1, 2].map((j) => Math.round(c0[j] + (c1[j] - c0[j]) * f)) as [number, number, number];
    }
  }
  return SCALE[SCALE.length - 1][1];
}


export const windCss = (kn: number | null | undefined) => (kn == null ? "#cbd5e1" : `rgb(${windRgb(kn).join(",")})`);

/** The calmer chart scale for small wind strips in lists: five blues, darker = more wind. */
export const WIND_BANDS: [number, string][] = [
  [7, "#eaf2f7"],
  [11, "#b9d4e5"],
  [15, "#6fa6c8"],
  [19, "#2f6f9f"],
  [Infinity, "#13294b"],
];
export const windBand = (kn: number | null | undefined) => (kn == null ? "#f2f7fa" : WIND_BANDS.find(([max]) => kn < max)![1]);

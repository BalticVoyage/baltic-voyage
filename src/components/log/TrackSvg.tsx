// A small drawing of a day's track: magenta on the water (our course on the chart), dashed ink on land. No map tiles, so it
// loads instantly in long lists.
type Track = { sea: [number, number][][]; land: [number, number][][] } | null;

export function TrackSvg({ track, height = 120, label }: { track: Track; height?: number; label: string }) {
  const W = 360;
  const H = height;
  const all = [...(track?.sea ?? []), ...(track?.land ?? [])].flat();
  if (all.length < 2) return null;
  const lats = all.map((p) => p[1]);
  const lons = all.map((p) => p[0]);
  const k = Math.cos((((Math.min(...lats) + Math.max(...lats)) / 2) * Math.PI) / 180);
  const minX = Math.min(...lons) * k;
  const maxX = Math.max(...lons) * k;
  const minY = Math.min(...lats);
  const maxY = Math.max(...lats);
  const pad = 16;
  const s = Math.min((W - 2 * pad) / Math.max(maxX - minX, 1e-4), (H - 2 * pad) / Math.max(maxY - minY, 1e-4));
  const ox = (W - (maxX - minX) * s) / 2;
  const oy = (H - (maxY - minY) * s) / 2;
  const xy = ([lon, lat]: [number, number]) => `${(ox + (lon * k - minX) * s).toFixed(1)},${(H - oy - (lat - minY) * s).toFixed(1)}`;
  const path = (line: [number, number][]) => `M${line.map(xy).join("L")}`;
  const sea = track?.sea ?? [];
  const ends = sea.length ? [sea[0][0], sea[sea.length - 1][sea[sea.length - 1].length - 1]] : [];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="block w-full" style={{ height: "auto", maxHeight: H }} role="img" aria-label={label}>
      <rect width={W} height={H} fill="#f2f7fa" />
      {(track?.land ?? []).map((l, i) => (
        <path key={`l${i}`} d={path(l)} fill="none" stroke="#13294b" strokeWidth={2.5} strokeDasharray="3 6" strokeLinecap="round" strokeLinejoin="round" />
      ))}
      {sea.map((l, i) => (
        <path key={`s${i}`} d={path(l)} fill="none" stroke="#a3176b" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
      ))}
      {ends.map((p, i) => {
        const [x, y] = xy(p).split(",");
        return <circle key={i} cx={x} cy={y} r={5.5} fill="#13294b" stroke="#fff" strokeWidth={2} />;
      })}
    </svg>
  );
}

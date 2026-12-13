// Development only (OPEN_METEO_FAKE=1): made-up Open-Meteo answers, for testing pages when the
// shared test machine has used up the free quota. Never active on the live site.
export function fakeOpenMeteo(url: string): unknown {
  const u = new URL(url);
  const lats = (u.searchParams.get("latitude") ?? "0").split(",").map(Number);
  const lons = (u.searchParams.get("longitude") ?? "0").split(",").map(Number);
  const days = Number(u.searchParams.get("forecast_days") ?? 8);
  const day0 = Math.floor(Date.now() / 86_400_000) * 86400;
  const start = u.searchParams.get("start_hour") ? Date.parse(u.searchParams.get("start_hour")! + "Z") / 1000 : day0;
  const end = u.searchParams.get("end_hour") ? Date.parse(u.searchParams.get("end_hour")! + "Z") / 1000 : day0 + days * 86400 - 3600;
  const times: number[] = [];
  for (let t = start; t <= end; t += 3600) times.push(t);
  const wind = (t: number, lon: number, m = 0) => Math.max(0, 11 + 8 * Math.sin((t - day0) / 3600 / 30 + lon / 3) + 3 * Math.sin((t - day0) / 3600 / 7) + m * (1 + 2 * Math.abs(Math.sin((t - day0) / 3600 / 40))));
  const dir = (t: number) => (230 + 70 * Math.sin((t - day0) / 3600 / 45) + 360) % 360;
  const models = (u.searchParams.get("models") ?? "").split(",").filter(Boolean);
  const one = (lat: number, lon: number) => {
    if (u.searchParams.get("daily")) {
      const off = 3600;
      const dt = Array.from({ length: days }, (_, i) => day0 + i * 86400 - off);
      return {
        utc_offset_seconds: off,
        timezone: "Europe/Stockholm",
        daily: { time: dt, sunrise: dt.map((x) => x + 4.5 * 3600), sunset: dt.map((x) => x + 21.8 * 3600), temperature_2m_max: dt.map(() => 21), temperature_2m_min: dt.map(() => 14), uv_index_max: dt.map((_, i) => 4 + (i % 3)), precipitation_sum: dt.map((_, i) => (i % 4 === 1 ? 6 : 0)) },
      };
    }
    if (u.pathname.includes("marine")) return { hourly: { time: times, wave_height: times.map((t) => wind(t, lon) / 14) } };
    const hourly: Record<string, number[]> = { time: times };
    if (models.length) {
      models.forEach((m, i) => {
        hourly[`wind_speed_10m_${m}`] = times.map((t) => wind(t, lon, i - 1));
        hourly[`wind_gusts_10m_${m}`] = times.map((t) => wind(t, lon, i - 1) * 1.4);
        hourly[`wind_direction_10m_${m}`] = times.map(dir);
      });
    } else {
      hourly.wind_speed_10m = times.map((t) => wind(t, lon));
      hourly.wind_direction_10m = times.map(dir);
    }
    return { latitude: lat, longitude: lon, hourly };
  };
  const list = lats.map((lat, i) => one(lat, lons[i]));
  return list.length === 1 ? list[0] : list;
}

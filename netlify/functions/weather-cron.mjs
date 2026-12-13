// Runs every hour on Netlify: refreshes the saved forecasts (every 3 h) and sends forecast alerts.
// The work happens in the app route; it refuses to run more than about once an hour, so it needs no secret.
export default async () => {
  const base = process.env.URL || "https://baltic-voyage.netlify.app";
  const res = await fetch(`${base}/api/cron/weather`, { method: "POST" });
  console.log("weather cron", res.status, await res.text());
};

export const config = { schedule: "@hourly" };

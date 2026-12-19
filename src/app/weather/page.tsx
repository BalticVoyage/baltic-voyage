import { redirect } from "next/navigation";

/** The weather tab opens the 3-day planner. */
export default function WeatherPage() {
  redirect("/weather/plan");
}

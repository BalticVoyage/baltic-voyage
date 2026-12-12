import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Baltic Voyage",
    short_name: "Voyage",
    start_url: "/",
    display: "standalone",
    background_color: "#f0f9ff",
    theme_color: "#0c4a6e",
    icons: [{ src: "/favicon.ico", sizes: "any", type: "image/x-icon" }],
  };
}

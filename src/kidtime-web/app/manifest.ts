import type { MetadataRoute } from "next";
import { appPath } from "@/lib/paths";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "KidTime",
    short_name: "KidTime",
    description: "Private screen-time and application controls for your Windows PCs.",
    start_url: appPath("/dashboard"),
    scope: appPath("/"),
    display: "standalone",
    background_color: "#F6F7F9",
    theme_color: "#2563EB",
    icons: [
      { src: appPath("/icon.svg"), sizes: "any", type: "image/svg+xml", purpose: "any" },
      { src: appPath("/icon.svg"), sizes: "any", type: "image/svg+xml", purpose: "maskable" },
    ],
  };
}

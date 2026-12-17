import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter";
import "./globals.css";
import { Providers } from "@/components/providers";

export const metadata: Metadata = {
  title: {
    default: "KidTime",
    template: "%s · KidTime",
  },
  description: "Private screen-time and application controls for your Windows PCs.",
  applicationName: "KidTime",
  appleWebApp: { capable: true, title: "KidTime", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  themeColor: "#2563EB",
  colorScheme: "light",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="font-sans">
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}

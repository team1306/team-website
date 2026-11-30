import type { Metadata } from "next";
import "./globals.css";
import { Toaster } from "@/components/ui/toast"
import { isLocalMode } from "@/lib/local-mode";

export const metadata: Metadata = {
  title: "1306 Purchasing App",
  description: "",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className="h-full antialiased font-sans"
    >
      <body className="min-h-full flex flex-col">
        {isLocalMode() && (
          <div className="bg-amber-100 px-4 py-2 text-center text-sm font-medium text-amber-950">
            Local data mode · Changes are saved on this computer
          </div>
        )}
        {children}
        <Toaster />
      </body>
    </html>
  );
}

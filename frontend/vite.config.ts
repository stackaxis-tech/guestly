import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// `make ios|android CAP_DEV=0` is a release build for real users: refuse an unencrypted or missing API.
if (process.env.CAP_DEV === "0" && !process.env.VITE_API_URL?.startsWith("https://")) {
  throw new Error("Release app builds need VITE_API_URL to be an https:// address.");
}

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5180,
    strictPort: true,
    proxy: {
      "/api": {
        target: "http://localhost:8080",
        changeOrigin: true,
      },
    },
  },
});

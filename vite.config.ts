import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    // The backend runs separately on port 8080. Forwarding /api through this dev server
    // keeps the browser on one address, so it never has to make a cross-site request.
    proxy: {
      "/api": "http://localhost:8080",
    },
  },
});

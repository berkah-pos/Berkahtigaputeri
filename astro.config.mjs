import { defineConfig } from "astro/config";

export default defineConfig({
  site: "https://berkahtigaputeri.co.id",
  output: "static",
  trailingSlash: "always",
  build: { format: "directory" }
});

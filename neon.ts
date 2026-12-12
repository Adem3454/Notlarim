import { defineConfig } from "@neon/config/v1";

// Tüm backend burada tanımlı: giriş, dosya klasörü (bucket) ve API fonksiyonu.
export default defineConfig({
  auth: true,
  buckets: { notlarim: {} },
  functions: { api: { name: "Notlarim API", source: "./functions/api.ts" } },
});

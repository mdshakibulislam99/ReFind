import path from "node:path";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig(({ mode }) => {
  const android = mode === "android";
  const env = android ? {} : loadEnv(mode, process.cwd(), "");

  const supabaseUrl =
    env.VITE_SUPABASE_URL ||
    env.NEXT_PUBLIC_SUPABASE_URL ||
    env.SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    process.env.SUPABASE_URL ||
    "";

  const supabaseAnonKey =
    env.VITE_SUPABASE_ANON_KEY ||
    env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    env.SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    "";

  const amapWebKey =
    env.VITE_AMAP_WEB_KEY ||
    env.AMAP_WEB_KEY ||
    process.env.VITE_AMAP_WEB_KEY ||
    process.env.AMAP_WEB_KEY ||
    "";

  const amapSecurityCode =
    env.VITE_AMAP_WEB_SECURITY_CODE ||
    env.AMAP_WEB_SECURITY_CODE ||
    process.env.VITE_AMAP_WEB_SECURITY_CODE ||
    process.env.AMAP_WEB_SECURITY_CODE ||
    "";

  return {
    plugins: [react(), tailwindcss()],
    define: {
      "import.meta.env.VITE_SUPABASE_URL": JSON.stringify(supabaseUrl),
      "import.meta.env.VITE_SUPABASE_ANON_KEY": JSON.stringify(supabaseAnonKey),
      "import.meta.env.VITE_AMAP_WEB_KEY": JSON.stringify(android ? "" : amapWebKey),
      "import.meta.env.VITE_AMAP_WEB_SECURITY_CODE":
        JSON.stringify(android ? "" : amapSecurityCode),
    },
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "src"),
      },
    },
    server: {
      host: "0.0.0.0",
      port: 3000,
      hmr: false,
      allowedHosts: true,
    },
  };
});

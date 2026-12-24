import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parse } from "dotenv";
import { build } from "vite";

const root = fileURLToPath(new URL("../", import.meta.url));
const envFile = process.env.REFIND_ENV_FILE;
const config = envFile ? parse(readFileSync(envFile)) : {};
const url = process.env.VITE_SUPABASE_URL ?? config.VITE_SUPABASE_URL ?? config.SUPABASE_URL;
const clientKey = process.env.VITE_SUPABASE_ANON_KEY ??
  config.VITE_SUPABASE_ANON_KEY ?? config.SUPABASE_ANON_KEY;

let isPublicKey = clientKey?.startsWith("sb_publishable_");
if (clientKey && !isPublicKey) {
  try {
    const [, payload] = clientKey.split(".");
    isPublicKey = JSON.parse(Buffer.from(payload, "base64url").toString()).role === "anon";
  } catch {
    isPublicKey = false;
  }
}

if (!url || new URL(url).protocol !== "https:" || !isPublicKey) {
  throw new Error("Set a Supabase HTTPS URL and a publishable or anon key for the Android build.");
}

process.env.VITE_SUPABASE_URL = url;
process.env.VITE_SUPABASE_ANON_KEY = clientKey;

await build({
  root,
  mode: "android",
  envDir: false,
  build: {
    outDir: "refind/android/app/src/main/assets/refind-web",
    emptyOutDir: true,
  },
});

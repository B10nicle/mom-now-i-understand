// Only public browser configuration; administrative credentials never belong here.
import { appendFileSync, readFileSync } from "node:fs";
const config = JSON.parse(readFileSync(new URL("../deploy/supabase-public.json", import.meta.url), "utf8"));
const url = new URL(config.url);
if (url.protocol !== "https:" || !url.hostname.endsWith(".supabase.co") || url.pathname !== "/" || url.search || url.hash)
  throw new Error("Expected a hosted Supabase HTTPS URL");
if (!/^sb_publishable_[A-Za-z0-9_-]+$/.test(config.publishableKey))
  throw new Error("Only a Supabase publishable key is allowed in Pages configuration");
if (!process.env.GITHUB_ENV) throw new Error("Run this script in GitHub Actions");
appendFileSync(process.env.GITHUB_ENV, `VITE_SUPABASE_URL=${url.origin}\nVITE_SUPABASE_ANON_KEY=${config.publishableKey}\n`);

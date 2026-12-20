import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { clearServerCache, getOrLoad } from "../server-cache.server";
import { DEFAULT_NATA_BRAND_SETTINGS, type NataBrandSettings } from "./types";

const BRAND_CACHE_NS = "nata-brand";

export function clearNataBrandCache(): void {
  clearServerCache(BRAND_CACHE_NS);
}

export async function loadNataBrandSettingsServer(): Promise<NataBrandSettings> {
  const loader = async (): Promise<NataBrandSettings> => {
    try {
      const { data } = await (supabaseAdmin as any)
        .from("nata_brand_settings")
        .select("*")
        .eq("singleton", true)
        .maybeSingle();
      if (!data) return { ...DEFAULT_NATA_BRAND_SETTINGS };
      return {
        ...DEFAULT_NATA_BRAND_SETTINGS,
        ...data,
        brand_name: String(data.brand_name || DEFAULT_NATA_BRAND_SETTINGS.brand_name),
        domain: String(data.domain || DEFAULT_NATA_BRAND_SETTINGS.domain),
        accent_color: String(data.accent_color || DEFAULT_NATA_BRAND_SETTINGS.accent_color),
        secondary_accent: String(data.secondary_accent || DEFAULT_NATA_BRAND_SETTINGS.secondary_accent),
      };
    } catch {
      return { ...DEFAULT_NATA_BRAND_SETTINGS };
    }
  };
  if (process.env.VITEST) return loader();
  return getOrLoad(BRAND_CACHE_NS, "public-brand", 60_000, loader);
}

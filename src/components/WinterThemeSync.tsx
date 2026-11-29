import { useEffect } from "react";
import { supabase } from "../db/supabase";
export default function WinterThemeSync() {
 useEffect(() => {
  let active = true;
  const load = async () => { const { data } = await supabase.from("app_settings").select("value").eq("key", "winter_theme_enabled").maybeSingle(); if (active && data) document.documentElement.classList.toggle("winter-theme", data.value === true); };
  void load();
  const channel = supabase.channel("winter-theme-setting").on("postgres_changes", { event: "*", schema: "public", table: "app_settings", filter: "key=eq.winter_theme_enabled" }, (payload) => { const value = (payload.new as { value?: unknown })?.value; if (typeof value === "boolean") document.documentElement.classList.toggle("winter-theme", value); }).subscribe();
  return () => { active = false; void supabase.removeChannel(channel); };
 }, []);
 return null;
}

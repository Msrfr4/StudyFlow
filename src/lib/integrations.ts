import { invoke } from "@tauri-apps/api/core";

export { validateYouTubeUrl } from "../engine/integrations.js";

export type ConnectivityState = "checking" | "online" | "offline" | "network-only";

export async function checkConnectivity(): Promise<boolean> {
  try { return (await invoke<boolean>("check_connectivity")) === true; }
  catch { return false; }
}

export async function openExternalUrl(url: string): Promise<void> {
  await invoke("open_external_url", { url });
}

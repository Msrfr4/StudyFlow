import { invoke } from "@tauri-apps/api/core";

export { validateYouTubeUrl } from "../engine/integrations.js";

export interface GoogleProfile {
  id: string;
  name: string;
  email: string;
  picture?: string;
}

/**
 * True on Android/iOS (phone or tablet) based on the user agent.
 * Google sign-in uses a desktop loopback (localhost) OAuth callback that
 * mobile operating systems cannot complete, so the UI disables connecting
 * on mobile instead of starting a flow that can never finish.
 */
export function isMobilePlatform(userAgent: string = typeof navigator !== "undefined" ? navigator.userAgent : ""): boolean {
  return /Android|iPhone|iPad|iPod/i.test(userAgent);
}

/** Connectivity as shown in the UI; see App.tsx for how it is derived. */
export type ConnectivityState = "checking" | "online" | "offline" | "network-only";

/** Shape returned by the Rust `google_connect` / `google_connection_status` commands. */
interface GoogleConnection {
  id: string;
  name: string;
  email: string;
  picture?: string | null;
  connectedAt?: string;
  clientId?: string;
}

function toGoogleProfile(connection: GoogleConnection): GoogleProfile {
  return {
    id: connection.id,
    name: connection.name || connection.email,
    email: connection.email,
    picture: connection.picture ?? undefined,
  };
}

/**
 * Connect a Google account. The whole OAuth flow (PKCE, loopback callback,
 * token exchange, and userinfo lookup) runs in the Rust backend via the
 * `google_connect` command; the frontend never talks to Google directly
 * and never sees an access token.
 */
export async function connectGoogleAccount(clientId: string): Promise<GoogleProfile> {
  const trimmed = clientId?.trim() ?? "";
  if (!trimmed.endsWith(".apps.googleusercontent.com")) {
    throw new Error("Enter a valid Google Desktop OAuth Client ID first.");
  }
  const connection = await invoke<GoogleConnection>("google_connect", { clientId: trimmed });
  return toGoogleProfile(connection);
}

/** Remove the stored Google connection in the Rust backend. */
export async function disconnectGoogleAccount(): Promise<void> {
  await invoke("google_disconnect");
}

/**
 * Return the previously connected Google profile, if the backend still has
 * one stored, so the UI can restore it when no local copy exists.
 * Returns null when there is no connection or it cannot be read.
 */
export async function getGoogleConnectionStatus(): Promise<GoogleProfile | null> {
  try {
    const connection = await invoke<GoogleConnection | null>("google_connection_status");
    return connection ? toGoogleProfile(connection) : null;
  } catch {
    return null;
  }
}

/**
 * Probe real internet reachability in the Rust backend. `navigator.onLine`
 * alone only proves a network interface is up, so this distinguishes
 * "online" from "network available, no internet". Any failure means the
 * probe did not confirm reachability, so it resolves to false.
 */
export async function checkConnectivity(): Promise<boolean> {
  try {
    return (await invoke<boolean>("check_connectivity")) === true;
  } catch {
    return false;
  }
}

export async function openExternalUrl(url: string): Promise<void> {
  await invoke("open_external_url", { url });
}

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

export interface GoogleProfile {
  id: string;
  name: string;
  email: string;
  picture?: string;
}

interface OAuthCallback {
  state: string;
  code?: string | null;
  error?: string | null;
}

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function randomToken(): string {
  return base64Url(crypto.getRandomValues(new Uint8Array(32)));
}

export async function connectGoogleAccount(clientId: string): Promise<GoogleProfile> {
  if (!clientId || !clientId.endsWith(".apps.googleusercontent.com")) {
    throw new Error("Enter a valid Google Desktop OAuth Client ID first.");
  }
  if (!crypto.subtle) throw new Error("Secure cryptography is unavailable in this app runtime.");

  const verifier = randomToken();
  const state = randomToken();
  const challenge = base64Url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));

  let callbackResolver: ((value: OAuthCallback) => void) | null = null;
  const unlisten = await listen<OAuthCallback>("google-oauth-callback", event => {
    callbackResolver?.(event.payload);
  });
  const callbackPromise = new Promise<OAuthCallback>(resolve => { callbackResolver = resolve; });

  try {
    const redirectUri = await invoke<string>("google_oauth_start", { expectedState: state });
    const authorizationUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    authorizationUrl.search = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: "openid email profile",
      code_challenge: challenge,
      code_challenge_method: "S256",
      state,
      prompt: "select_account",
      access_type: "online",
    }).toString();

    await invoke("open_external_url", { url: authorizationUrl.toString() });
    let timeoutId = 0;
    const timeout = new Promise<never>((_, reject) => {
      timeoutId = window.setTimeout(() => reject(new Error("Google sign-in timed out. Please try again.")), 180_000);
    });
    const callback = await Promise.race([callbackPromise, timeout]);
    window.clearTimeout(timeoutId);

    if (callback.state !== state) throw new Error("Google sign-in could not be verified. Please try again.");
    if (callback.error) {
      throw new Error(callback.error === "access_denied" ? "Google sign-in was cancelled." : `Google sign-in failed: ${callback.error}`);
    }
    if (!callback.code) throw new Error("Google did not return an authorization code.");

    const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: clientId,
        code: callback.code,
        code_verifier: verifier,
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
      }),
    });
    const tokenBody = await tokenResponse.json() as { access_token?: string; error_description?: string; error?: string };
    if (!tokenResponse.ok || !tokenBody.access_token) {
      throw new Error(tokenBody.error_description || tokenBody.error || "Google token exchange failed.");
    }

    const profileResponse = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { Authorization: `Bearer ${tokenBody.access_token}` },
    });
    if (!profileResponse.ok) throw new Error("Google account details could not be loaded.");
    const data = await profileResponse.json() as { sub?: string; name?: string; email?: string; picture?: string };
    if (!data.sub || !data.email) throw new Error("Google returned an incomplete account profile.");
    return { id: data.sub, name: data.name || data.email, email: data.email, picture: data.picture };
  } finally {
    callbackResolver = null;
    unlisten();
  }
}

export async function openExternalUrl(url: string): Promise<void> {
  await invoke("open_external_url", { url });
}

export function validateYouTubeUrl(input: string): string {
  let url: URL;
  try { url = new URL(input.trim()); }
  catch { throw new Error("Enter a valid YouTube or YouTube Music URL."); }
  const hosts = new Set(["music.youtube.com", "youtube.com", "www.youtube.com", "youtu.be"]);
  if (url.protocol !== "https:" || !hosts.has(url.hostname)) {
    throw new Error("For safety, only YouTube and YouTube Music playlist links are accepted.");
  }
  return url.toString();
}

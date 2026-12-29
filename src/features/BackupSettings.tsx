import { useState } from "react";
import { Download, ExternalLink, Lock, RefreshCw, ShieldCheck } from "lucide-react";
import { openExternalUrl } from "../lib/integrations";
import { CURRENT_APP_VERSION, checkForUpdates } from "../lib/update-check";
import { checkAutoUpdate } from "../lib/auto-update";
import type { UpdateCheckResult } from "../lib/update-check";

// Settings -> Backup + Updates.
//
// Backups: plain JSON export/import works exactly as before. The optional
// encrypted export wraps that same backup in an AES-256-GCM envelope whose
// key is derived from the user's password with Argon2id in Rust; importing
// an encrypted file needs the password typed here first. The password is
// held only in this component's state, cleared after every attempt, and
// never persisted anywhere.
//
// Updates: launch/manual checks against GitHub Releases. Installing a
// signed update happens in-app only after the user confirms; "Later"
// dismisses the prompt without permanently skipping the version.

const MIN_PASSWORD_LENGTH = 8;

export function BackupSettings({
  onExport,
  onExportEncrypted,
  onImport,
}: {
  onExport: () => void;
  onExportEncrypted: (password: string) => Promise<{ status: "saved"; path: string } | { status: "cancelled" }>;
  onImport: (file: File, password: string) => Promise<void>;
}) {
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState<"export" | "import" | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const passwordReady = password.length >= MIN_PASSWORD_LENGTH;
  const passwordsMatch = password === confirmPassword;

  async function handleExportEncrypted() {
    if (!passwordReady || !passwordsMatch || busy) return;
    setBusy("export");
    setMessage(null);
    try {
      const result = await onExportEncrypted(password);
      setMessage(
        result.status === "saved"
          ? "Encrypted backup exported. Store the password somewhere safe — without it, this backup cannot be restored, and there is no recovery."
          : "Export cancelled — no file was written.",
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setPassword("");
      setConfirmPassword("");
      setBusy(null);
    }
  }

  async function handleImport(file: File) {
    if (busy) return;
    setBusy("import");
    setMessage(null);
    try {
      await onImport(file, password);
    } finally {
      setPassword("");
      setConfirmPassword("");
      setBusy(null);
    }
  }

  return (
    <section className="panel settings-section">
      <div className="settings-section-head">
        <div className="settings-icon"><Download size={18} /></div>
        <div>
          <h2>Backup</h2>
          <p>Your records are stored locally in SQLite on this device.</p>
        </div>
      </div>
      <div className="settings-row">
        <div>
          <strong>Back up your workspace</strong>
          <span>Export subjects, tasks, exams, sessions, and preferences to a portable JSON file.</span>
        </div>
        <button className="button secondary small" onClick={onExport}>
          <Download size={14} /> Export backup
        </button>
      </div>
      <div className="settings-row">
        <div>
          <strong>Backup password</strong>
          <span>
            For encrypted backups only (at least {MIN_PASSWORD_LENGTH} characters). The same
            password decrypts the file on import. It is never stored — if you forget it, the
            encrypted backup cannot be restored.
          </span>
        </div>
        <div>
          <input
            type="password"
            aria-label="Backup password"
            autoComplete="new-password"
            placeholder="Backup password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />{" "}
          <input
            type="password"
            aria-label="Confirm backup password"
            autoComplete="new-password"
            placeholder="Confirm password"
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
          />
        </div>
      </div>
      <div className="settings-row">
        <div>
          <strong>Encrypted backup</strong>
          <span>
            Export the same workspace encrypted with AES-256-GCM; the key is derived from your
            password with Argon2id. Safe to store in cloud drives or send to yourself.
            {password && !passwordReady && ` Password needs at least ${MIN_PASSWORD_LENGTH} characters.`}
            {passwordReady && confirmPassword && !passwordsMatch && " The two passwords do not match."}
          </span>
        </div>
        <button
          className="button secondary small"
          disabled={!passwordReady || !passwordsMatch || busy !== null}
          onClick={() => void handleExportEncrypted()}
        >
          <Lock size={14} /> {busy === "export" ? "Encrypting…" : "Export encrypted"}
        </button>
      </div>
      <div className="settings-row">
        <div>
          <strong>Restore a backup</strong>
          <span>
            Restore a previous StudyFlow backup — plain or encrypted. For an encrypted file,
            type its password above first, then choose the file. This replaces the current workspace.
          </span>
        </div>
        <label className="button secondary small">
          {busy === "import" ? "Restoring…" : "Import backup"}
          <input
            type="file"
            accept="application/json,.json"
            hidden
            disabled={busy !== null}
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void handleImport(file);
              event.currentTarget.value = "";
            }}
          />
        </label>
      </div>
      {message && <div className="privacy-note" role="status">{message}</div>}
      <div className="privacy-note">
        <ShieldCheck size={14} /> No account is required. Core planning and focus features work offline.
      </div>
    </section>
  );
}

export function UpdatesSettings() {
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<Exclude<UpdateCheckResult, { status: "invalid" }> | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [installing, setInstalling] = useState<{ pct: number | null } | null>(null);
  async function handleInstall() {
    setError(null); setInstalling({ pct: null });
    try {
      const update = await checkAutoUpdate(true);
      if (!update) { setInstalling(null); setError("No signed update is available to install in-app yet."); return; }
      await update.downloadAndInstall((pct) => setInstalling({ pct }));
    } catch (e) {
      setInstalling(null);
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  async function handleCheck() {
    if (checking) return;
    setChecking(true);
    setError(null);
    try {
      setResult(await checkForUpdates());
    } catch (checkError) {
      setResult(null);
      setError(checkError instanceof Error ? checkError.message : String(checkError));
    } finally {
      setChecking(false);
    }
  }

  async function handleOpenRelease() {
    if (!result) return;
    setError(null);
    try {
      await openExternalUrl(result.releaseUrl);
    } catch (openError) {
      setError(openError instanceof Error ? openError.message : String(openError));
    }
  }

  return (
    <section className="panel settings-section">
      <div className="settings-section-head">
        <div className="settings-icon"><RefreshCw size={18} /></div>
        <div>
          <h2>Updates</h2>
          <p>You are running StudyFlow {CURRENT_APP_VERSION}. StudyFlow checks for updates on launch (once a day) and asks before installing.</p>
        </div>
      </div>
      <div className="settings-row">
        <div>
          <strong>Check for updates</strong>
          <span>
            Asks GitHub Releases (Msrfr4/StudyFlow) for the latest version. This is the only
            update-related network request, and it sends no study data.
          </span>
        </div>
        <button className="button secondary small" disabled={checking} onClick={() => void handleCheck()}>
          <RefreshCw size={14} /> {checking ? "Checking…" : "Check for updates"}
        </button>
      </div>
      {result?.status === "update-available" && (
        <div className="settings-row">
          <div>
            <strong>StudyFlow {result.latestVersion} is available</strong>
            <span>
              Update now downloads and installs the signed update inside StudyFlow, then restarts.
              You can also open the official GitHub release page instead. The Windows installer is
              currently unsigned, so SmartScreen may warn for manual installs — only continue for a
              build you downloaded from that official page (More info → Run anyway).
            </span>
          </div>
          <span>
            <button className="button primary small" disabled={installing !== null} onClick={() => void handleInstall()}>
              {installing !== null ? (installing.pct === null ? "Downloading update…" : `Updating… ${Math.round(installing.pct)}%`) : "Update now"}
            </button>{" "}
            <button className="button secondary small" onClick={() => void handleOpenRelease()}>
              <ExternalLink size={14} /> Release page
            </button>
          </span>
        </div>
      )}
      {result?.status === "up-to-date" && (
        <div className="privacy-note" role="status">
          <ShieldCheck size={14} /> You are on the latest release ({result.latestVersion}).
        </div>
      )}
      {result?.status === "ahead" && (
        <div className="privacy-note" role="status">
          <ShieldCheck size={14} /> Your build ({result.currentVersion}) is newer than the latest
          published release ({result.latestVersion}).
        </div>
      )}
      {error && <div className="privacy-note" role="alert">{error}</div>}
    </section>
  );
}

const SOUNDSCAPE_CREDITS: Array<[string, string, string, string]> = [
  ["Rain on glass", "Rain against the window", "cori (pdsounds)", "Public domain"],
  ["Quiet ocean", "Oceanwavescrushing (Kalundborg Fjord at Røsnæs)", "Luftrum", "CC BY 3.0"],
  ["Forest dusk", "Forest ambience", "nille (pdsounds)", "Public domain"],
  ["Soft keys", "Meekness", "Kai Engel", "CC BY 4.0"],
  ["Gentle piano", "The Long Dark (Ambient Neoclassical Piano)", "Scott Buckley", "CC BY 3.0"],
  ["Fireplace", "Bones breaking, wood, fire, ice crackling", "stephan (pdsounds)", "Public domain"],
  ["Slow wind", "Wind in forest", "Gravity Sound", "CC BY 4.0"],
  ["Quiet night", "Nature sounds ambience in a Dordogne pond", "Glaneur de sons", "CC BY 3.0"],
];

/**
 * About / open-source licenses, shipped in the app (not only in the repo
 * docs): soundscape CC BY attribution, Bergamot MPL-2.0, and the main
 * bundled components.
 */
export function AboutSettings() {
  return (
    <section className="panel settings-section">
      <div className="settings-section-head">
        <div className="settings-icon"><ShieldCheck size={18} /></div>
        <div>
          <h2>About &amp; licenses</h2>
          <p>StudyFlow {CURRENT_APP_VERSION} — MIT License. Third-party components keep their own licenses, credited here.</p>
        </div>
      </div>
      <div className="settings-row">
        <div>
          <strong>Real recordings, not generated audio</strong>
          <span>
            Focus Room soundscapes are seamless loops edited from real recordings on Wikimedia
            Commons (trimmed, crossfaded, loudness-normalized). CC BY recordings are credited
            below as their licenses require; full source links are in docs/SOUNDSCAPE_CREDITS.md
            in the StudyFlow repository.
          </span>
        </div>
      </div>
      {SOUNDSCAPE_CREDITS.map(([profile, source, author, license]) => (
        <div className="settings-row" key={profile}>
          <div>
            <strong>{profile}</strong>
            <span>{source} — {author} · {license} (Wikimedia Commons)</span>
          </div>
        </div>
      ))}
      <div className="settings-row">
        <div>
          <strong>Offline translation (Bergamot)</strong>
          <span>
            English ↔ Arabic models and the translation engine are Mozilla Bergamot /
            Firefox Translations, licensed under the Mozilla Public License 2.0 (MPL-2.0).
            Downloaded language packs come from Mozilla's model registry under the same license.
          </span>
        </div>
      </div>
      <div className="settings-row">
        <div>
          <strong>Other bundled components</strong>
          <span>
            Tauri (MIT / Apache-2.0), React (MIT), Lucide icons (ISC), SQLite (public domain),
            and yt-dlp for "Import audio from link" (Unlicense). Each retains its own license
            and copyright notices.
          </span>
        </div>
      </div>
    </section>
  );
}

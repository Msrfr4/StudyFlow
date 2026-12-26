import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Info } from "lucide-react";

// In-app replacement for native confirm()/alert() ("tauri.localhost says…").
// Promise-based singleton: confirmDialog() resolves true only when the user
// explicitly confirms; Cancel, Escape, and backdrop click all resolve false,
// preserving the exact decision semantics of the native dialogs.

export interface ConfirmOptions {
  title?: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

interface PendingDialog extends ConfirmOptions {
  kind: "confirm" | "alert";
  resolve: (value: boolean) => void;
}

let enqueue: ((dialog: PendingDialog) => void) | null = null;

export function confirmDialog(options: ConfirmOptions | string): Promise<boolean> {
  const opts = typeof options === "string" ? { message: options } : options;
  if (!enqueue) return Promise.resolve(false);
  return new Promise(resolve => enqueue!({ ...opts, kind: "confirm", resolve }));
}

export function alertDialog(message: string, title?: string): Promise<void> {
  if (!enqueue) return Promise.resolve();
  return new Promise(resolve => enqueue!({ message, title, kind: "alert", resolve: () => resolve() }));
}

export function ConfirmHost() {
  const [queue, setQueue] = useState<PendingDialog[]>([]);
  const dialog = queue[0] || null;
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const returnFocusRef = useRef<Element | null>(null);

  useEffect(() => {
    enqueue = pending => setQueue(current => [...current, pending]);
    return () => { enqueue = null; };
  }, []);

  useEffect(() => {
    if (!dialog) return;
    returnFocusRef.current = document.activeElement;
    // Focus the safe choice for destructive confirms; OK for alerts.
    (dialog.kind === "alert" ? confirmRef : cancelRef).current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); settle(false); }
      if (event.key === "Tab") {
        const buttons = [cancelRef.current, confirmRef.current].filter(Boolean) as HTMLButtonElement[];
        if (!buttons.length) return;
        const first = buttons[0], last = buttons[buttons.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dialog]);

  function settle(value: boolean) {
    if (!dialog) return;
    dialog.resolve(dialog.kind === "alert" ? true : value);
    setQueue(current => current.slice(1));
    const target = returnFocusRef.current as HTMLElement | null;
    if (target && typeof target.focus === "function") target.focus();
  }

  if (!dialog) return null;
  const title = dialog.title || (dialog.kind === "alert" ? "StudyFlow" : "Are you sure?");
  return (
    <div className="confirm-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) settle(false); }}>
      <div className="confirm-card" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby="confirm-message">
        <div className={`confirm-icon${dialog.danger ? " danger" : ""}`}>
          {dialog.kind === "alert" ? <Info size={20}/> : <AlertTriangle size={20}/>}
        </div>
        <h2 id="confirm-title">{title}</h2>
        <p id="confirm-message">{dialog.message}</p>
        <div className="confirm-actions">
          {dialog.kind === "confirm" && (
            <button type="button" ref={cancelRef} className="button secondary" onClick={() => settle(false)}>
              {dialog.cancelLabel || "Cancel"}
            </button>
          )}
          <button type="button" ref={confirmRef} className={`button ${dialog.danger ? "danger" : "primary"}`} onClick={() => settle(true)}>
            {dialog.confirmLabel || (dialog.kind === "alert" ? "OK" : "Confirm")}
          </button>
        </div>
      </div>
    </div>
  );
}

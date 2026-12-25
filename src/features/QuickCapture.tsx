import { useState, type FormEvent } from "react";
import { CalendarDays, Plus, Zap } from "lucide-react";
import { parseQuickCapture, resolveQuickCaptureDueAt } from "../engine/quick-capture.js";

type QuickCaptureProps = {
  onSave: (title: string, dueAt: string | null) => Promise<void>;
};

function formatDueDate(dateKey: string): string {
  return new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" })
    .format(new Date(dateKey + "T12:00:00"));
}

export default function QuickCapture({ onSave }: QuickCaptureProps) {
  const [value, setValue] = useState("");
  const [period, setPeriod] = useState<"am" | "pm" | null>(null);
  const [feedback, setFeedback] = useState("");
  const [saving, setSaving] = useState(false);
  const parsed = parseQuickCapture(value);
  const resolvedDueAt = parsed.needsTimeClarification && period
    ? resolveQuickCaptureDueAt(parsed, period)
    : parsed.dueAt;
  const previewDate = parsed.dueDate ? formatDueDate(parsed.dueDate) : "";
  const previewTime = resolvedDueAt && parsed.hasTime
    ? new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(new Date(resolvedDueAt))
    : "";

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!parsed.title) {
      setFeedback("Add a task title first.");
      return;
    }
    if (parsed.error) {
      setFeedback(parsed.error);
      return;
    }
    if (parsed.needsTimeClarification && !period) {
      setFeedback("Choose AM or PM so the deadline is correct.");
      return;
    }

    setSaving(true);
    setFeedback("");
    try {
      await onSave(parsed.title, resolvedDueAt);
      setValue("");
      setPeriod(null);
      setFeedback("Added to your tasks.");
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "The task could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="quick-capture" onSubmit={handleSubmit}>
      <div className="quick-capture-icon"><Zap size={18} /></div>
      <div className="quick-capture-main">
        <div className="quick-capture-label">QUICK CAPTURE</div>
        <input
          className="quick-capture-input"
          aria-label="Quickly add a task"
          value={value}
          onChange={event => { setValue(event.target.value); setPeriod(null); setFeedback(""); }}
          placeholder="Add a task in one line… try: شيت 3 بكرة 7"
          autoComplete="off"
          maxLength={180}
        />
        <div className="quick-capture-hint">Works offline · Arabic and English</div>
        {parsed.dueDate && !parsed.error && (
          <div className="quick-capture-preview" aria-live="polite">
            <CalendarDays size={13} />
            <span>Due {previewDate}{previewTime ? " · " + previewTime : parsed.hasTime ? "" : " · end of day"}</span>
          </div>
        )}
        {parsed.needsTimeClarification && (
          <div className="quick-capture-clarify">
            <span>Which {parsed.hour} did you mean?</span>
            <button type="button" className={period === "am" ? "selected" : ""} aria-pressed={period === "am"} onClick={() => { setPeriod("am"); setFeedback(""); }}>{parsed.hour} AM</button>
            <button type="button" className={period === "pm" ? "selected" : ""} aria-pressed={period === "pm"} onClick={() => { setPeriod("pm"); setFeedback(""); }}>{parsed.hour} PM</button>
          </div>
        )}
        {(feedback || parsed.error) && (
          <div className={parsed.error ? "quick-capture-message error" : "quick-capture-message"} role="status">
            {parsed.error || feedback}
          </div>
        )}
      </div>
      <button className="button primary quick-capture-submit" type="submit" disabled={!value.trim() || saving}>
        <Plus size={15} /> {saving ? "Adding…" : "Add task"}
      </button>
    </form>
  );
}

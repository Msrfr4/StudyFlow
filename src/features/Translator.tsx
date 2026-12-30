import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeftRight, BookOpen, Bookmark, Check, ClipboardPaste, Copy,
  Download, History, Languages, LoaderCircle, Star, Trash2, Volume2,
  Wifi, WifiOff, X,
} from "lucide-react";
import SelectField from "./SelectField";
import {
  AUTO_DETECT, LANGUAGES, OFFLINE_PACK_PAIRS, addEntry, directionFor,
  hasEntry, isSingleEnglishWord, languageName, pairAvailability,
  parseStoredEntries, resolvePair, toggleEntry, ttsAvailability, ttsTag,
} from "../engine/translator.js";
import type { DictionaryEntry, TranslatorEntry } from "../engine/translator.js";
import {
  getOnlineStatus, installOfflinePack, listOfflinePacks,
  lookupDictionary, removeOfflinePack, translateText,
} from "../lib/translator";
import type { OfflinePack, TranslationMode, TranslationProgress } from "../lib/translator";

// Translator page + Focus Room / mini translator, sharing one hook and
// the hybrid engine in lib/translator.ts (online MyMemory first,
// silent Bergamot offline fallback, English <-> Arabic bundled).

const MAX_CHARS = 5000;
const HISTORY_KEY = "studyflow-translator-history";
const FAVORITES_KEY = "studyflow-translator-favorites";
const SAVED_KEY = "studyflow-translator-saved-words";

/**
 * Picker options labelled by offline status against the language on
 * the other side: "Offline available", "Online only", or
 * "Download pack for offline" (pairAvailability in the engine).
 */
function languageOptions(includeAuto: boolean, availabilityLabel: (code: string) => string) {
  const options = LANGUAGES.map((language) => {
    const availability = availabilityLabel(language.code);
    return {
      value: language.code,
      label: language.name,
      sublabel: language.native !== language.name
        ? `${language.native} · ${availability}`
        : availability,
    };
  });
  return includeAuto
    ? [{ value: AUTO_DETECT, label: "Detect language", sublabel: "Automatic" }, ...options]
    : options;
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const area = document.createElement("textarea");
      area.value = text;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand("copy");
      area.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

function useVoices(): { voices: SpeechSynthesisVoice[]; ready: boolean } {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  // Voices load asynchronously in some WebViews: `ready` stays false
  // briefly so "no voice installed" is not shown before the real
  // voice list has had a chance to arrive.
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!("speechSynthesis" in window)) {
      setReady(true);
      return;
    }
    const update = () => {
      const list = window.speechSynthesis.getVoices();
      setVoices(list);
      if (list.length) setReady(true);
    };
    update();
    window.speechSynthesis.addEventListener("voiceschanged", update);
    const timer = window.setTimeout(() => {
      update();
      setReady(true);
    }, 800);
    return () => {
      window.clearTimeout(timer);
      window.speechSynthesis.removeEventListener("voiceschanged", update);
    };
  }, []);
  return { voices, ready };
}

/** Speak text, or explain how to install the missing voice. */
function speak(
  text: string,
  code: string,
  voices: SpeechSynthesisVoice[],
  onNote: (note: string) => void,
) {
  if (!text.trim()) return;
  const supported = "speechSynthesis" in window;
  // Re-read the live list: voices may have arrived since render.
  const liveVoices = supported ? window.speechSynthesis.getVoices() : [];
  const availability = ttsAvailability(
    liveVoices.length ? liveVoices : voices,
    code,
    supported,
  );
  if (availability.status !== "available" || !availability.voice) {
    onNote(availability.message);
    return;
  }
  onNote("");
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.voice = availability.voice;
  utterance.lang = ttsTag(code);
  utterance.rate = 0.95;
  utterance.onerror = (event) => {
    // cancel() above reports canceled/interrupted for the previous
    // utterance; only surface real playback failures.
    if (event.error === "canceled" || event.error === "interrupted") return;
    onNote(
      `Could not play ${languageName(code)} speech. The installed voice may have ` +
        "been removed or disabled; check it in your system speech settings and try again.",
    );
  };
  window.speechSynthesis.speak(utterance);
}

function TranslationProgressBar({ progress }: { progress: TranslationProgress | null }) {
  if (!progress || progress.totalChunks <= 1) return null;
  return (
    <div
      role="progressbar"
      aria-label="Translation progress"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={progress.percent}
      style={{
        height: 6, borderRadius: 999, background: "var(--surface-2)", overflow: "hidden",
      }}
    >
      <div
        style={{
          height: "100%",
          width: `${progress.percent}%`,
          background: "var(--mint)",
          borderRadius: 999,
          transition: "width 160ms ease",
        }}
      />
    </div>
  );
}

function progressText(progress: TranslationProgress | null): string {
  if (progress && progress.totalChunks > 1) {
    return `Translating… ${progress.completedChunks}/${progress.totalChunks} parts (${progress.percent}%)`;
  }
  return progress?.phase === "offline" ? "Translating offline…" : "Translating…";
}

interface TranslatorState {
  source: string;
  target: string;
  input: string;
  output: string;
  detected: string | null;
  resultFrom: string;
  resultTo: string;
  mode: TranslationMode | null;
  translating: boolean;
  progress: TranslationProgress | null;
  installedPairs: string[];
  refreshInstalledPacks: () => Promise<void>;
  error: string;
  online: boolean;
  setSource: (value: string) => void;
  setTarget: (value: string) => void;
  setInput: (value: string) => void;
  swap: () => void;
  clear: () => void;
  loadEntry: (entry: TranslatorEntry) => void;
}

function useTranslator(): TranslatorState {
  const [source, setSourceState] = useState<string>(AUTO_DETECT);
  const [target, setTargetState] = useState("ar");
  const [input, setInput] = useState("");
  const [output, setOutput] = useState("");
  const [detected, setDetected] = useState<string | null>(null);
  const [resultFrom, setResultFrom] = useState("en");
  const [resultTo, setResultTo] = useState("ar");
  const [mode, setMode] = useState<TranslationMode | null>(null);
  const [translating, setTranslating] = useState(false);
  const [progress, setProgress] = useState<TranslationProgress | null>(null);
  const [installedPairs, setInstalledPairs] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [online, setOnline] = useState(true);
  const sequence = useRef(0);

  useEffect(() => {
    let cancelled = false;
    const refresh = () => {
      void getOnlineStatus(true).then((value) => { if (!cancelled) setOnline(value); });
    };
    refresh();
    window.addEventListener("online", refresh);
    window.addEventListener("offline", refresh);
    return () => {
      cancelled = true;
      window.removeEventListener("online", refresh);
      window.removeEventListener("offline", refresh);
    };
  }, []);

  const refreshInstalledPacks = useCallback(async () => {
    const packs = await listOfflinePacks();
    setInstalledPairs(packs.map((pack) => pack.pair));
  }, []);

  useEffect(() => {
    void refreshInstalledPacks();
  }, [refreshInstalledPacks]);

  useEffect(() => {
    const text = input.trim();
    if (!text) {
      sequence.current += 1;
      setOutput("");
      setDetected(null);
      setMode(null);
      setError("");
      setTranslating(false);
      setProgress(null);
      return;
    }
    const resolved = resolvePair({ source, target, text });
    setDetected(resolved.detected);
    const current = ++sequence.current;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setTranslating(true);
      setProgress(null);
      translateText({
        text,
        from: resolved.from,
        to: resolved.to,
        signal: controller.signal,
        onProgress: (next) => {
          if (sequence.current === current) setProgress(next);
        },
      })
        .then((result) => {
          if (sequence.current !== current) return;
          setOutput(result.text);
          setResultFrom(result.from);
          setResultTo(result.to);
          setMode(result.mode);
          setError("");
          void getOnlineStatus().then(setOnline);
        })
        .catch((cause: unknown) => {
          if (sequence.current !== current) return;
          if ((cause as Error)?.name === "AbortError") return;
          setOutput("");
          setMode(null);
          setError(cause instanceof Error ? cause.message : "Translation failed.");
          void getOnlineStatus(true).then(setOnline);
        })
        .finally(() => {
          if (sequence.current === current) {
            setTranslating(false);
            setProgress(null);
          }
        });
    }, 400);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [input, source, target]);

  const setSource = useCallback((value: string) => {
    setSourceState((previous) => {
      if (value !== AUTO_DETECT && value === target) {
        setTargetState(previous !== AUTO_DETECT && previous !== value ? previous : value === "en" ? "ar" : "en");
      }
      return value;
    });
  }, [target]);

  const setTarget = useCallback((value: string) => {
    if (value === source) {
      setSourceState(target);
    }
    setTargetState(value);
  }, [source, target]);

  const swap = useCallback(() => {
    const effectiveFrom = source === AUTO_DETECT ? detected || resultFrom : source;
    setSourceState(target);
    setTargetState(effectiveFrom);
    if (output.trim()) setInput(output);
  }, [source, target, detected, resultFrom, output]);

  const clear = useCallback(() => {
    setInput("");
    setOutput("");
    setError("");
  }, []);

  const loadEntry = useCallback((entry: TranslatorEntry) => {
    setSourceState(entry.from);
    setTargetState(entry.to);
    setInput(entry.source);
  }, []);

  return {
    source, target, input, output, detected, resultFrom, resultTo,
    mode, translating, progress, installedPairs, refreshInstalledPacks,
    error, online,
    setSource, setTarget, setInput, swap, clear, loadEntry,
  };
}

function OnlineBadge({ online }: { online: boolean }) {
  return (
    <span className={`translator-badge ${online ? "online" : "offline"}`}>
      {online ? <Wifi size={13} /> : <WifiOff size={13} />}
      {online ? "Online" : "Offline"}
    </span>
  );
}

function LanguageBar({ state, compact = false }: { state: TranslatorState; compact?: boolean }) {
  const effectiveFrom = state.source === AUTO_DETECT
    ? state.detected || state.resultFrom
    : state.source;
  const availability = pairAvailability(effectiveFrom, state.target, state.installedPairs);
  return (
    <div className={`translator-langbar ${compact ? "compact" : ""}`}>
      <SelectField
        ariaLabel="Translate from"
        value={state.source}
        onChange={state.setSource}
        options={languageOptions(
          true,
          (code) => pairAvailability(code, state.target, state.installedPairs).label,
        )}
      />
      <button
        type="button"
        className="translator-swap"
        aria-label="Swap languages"
        title="Swap languages"
        onClick={state.swap}
      >
        <ArrowLeftRight size={16} />
      </button>
      <SelectField
        ariaLabel="Translate to"
        value={state.target}
        onChange={state.setTarget}
        options={languageOptions(
          false,
          (code) => pairAvailability(effectiveFrom, code, state.installedPairs).label,
        )}
      />
      <span
        className={`translator-badge ${availability.status === "offline" ? "online" : "offline"}`}
        aria-label={`${languageName(effectiveFrom)} to ${languageName(state.target)}: ${availability.label}`}
        title={`${languageName(effectiveFrom)} → ${languageName(state.target)}: ${availability.label}`}
      >
        {availability.label}
      </span>
      {state.source === AUTO_DETECT && state.detected && state.input.trim() && (
        <span className="translator-detected">Detected: {languageName(state.detected)}</span>
      )}
    </div>
  );
}

function loadStored(key: string): TranslatorEntry[] {
  try {
    return parseStoredEntries(localStorage.getItem(key));
  } catch {
    return [];
  }
}

function storeEntries(key: string, entries: TranslatorEntry[]) {
  try {
    localStorage.setItem(key, JSON.stringify(entries));
  } catch { /* Storage full/blocked: lists live for this session. */ }
}

export function TranslatorPage() {
  const state = useTranslator();
  const { voices, ready: voicesReady } = useVoices();
  const [note, setNote] = useState("");
  const [copied, setCopied] = useState<"input" | "output" | null>(null);
  const [dictionary, setDictionary] = useState<DictionaryEntry | null>(null);
  const [history, setHistory] = useState<TranslatorEntry[]>(() => loadStored(HISTORY_KEY));
  const [favorites, setFavorites] = useState<TranslatorEntry[]>(() => loadStored(FAVORITES_KEY));
  const [savedWords, setSavedWords] = useState<TranslatorEntry[]>(() => loadStored(SAVED_KEY));
  const [listTab, setListTab] = useState<"history" | "favorites" | "saved">("history");
  const [packs, setPacks] = useState<OfflinePack[]>([]);
  const [packChoice, setPackChoice] = useState("en-de");
  const [packBusy, setPackBusy] = useState("");
  const [packProgress, setPackProgress] = useState<number | null>(null);
  const [packError, setPackError] = useState("");

  useEffect(() => { storeEntries(HISTORY_KEY, history); }, [history]);
  useEffect(() => { storeEntries(FAVORITES_KEY, favorites); }, [favorites]);
  useEffect(() => { storeEntries(SAVED_KEY, savedWords); }, [savedWords]);
  useEffect(() => { void listOfflinePacks().then(setPacks); }, []);

  const currentEntry: TranslatorEntry | null = state.output.trim() && state.input.trim()
    ? {
        id: `${state.resultFrom}|${state.resultTo}|${state.input.trim()}`,
        from: state.resultFrom,
        to: state.resultTo,
        source: state.input.trim(),
        target: state.output.trim(),
        at: Date.now(),
      }
    : null;

  // Record finished translations in history (de-duplicated by engine).
  const lastRecorded = useRef("");
  useEffect(() => {
    if (!currentEntry || state.translating) return;
    const key = `${currentEntry.from}|${currentEntry.to}|${currentEntry.source}|${currentEntry.target}`;
    if (lastRecorded.current === key) return;
    lastRecorded.current = key;
    setHistory((list) => addEntry(list, currentEntry, 50));
    // currentEntry is rebuilt each render; its fields are the deps.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.output, state.input, state.resultFrom, state.resultTo, state.translating]);

  // Dictionary card for a single English word (either side).
  const dictionaryWord = isSingleEnglishWord(state.input)
    ? state.input.trim()
    : isSingleEnglishWord(state.output) && state.resultTo === "en"
      ? state.output.trim()
      : "";
  useEffect(() => {
    if (!dictionaryWord) {
      setDictionary(null);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      lookupDictionary(dictionaryWord, controller.signal)
        .then(setDictionary)
        .catch(() => setDictionary(null));
    }, 500);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [dictionaryWord]);

  const installedPairs = useMemo(() => new Set(packs.map((pack) => pack.pair)), [packs]);
  const packOptions = useMemo(
    () => OFFLINE_PACK_PAIRS
      .filter((pair) => !installedPairs.has(pair))
      .map((pair) => {
        const [from, to] = pair.split(/-(?=[^-]+$)/);
        return { value: pair, label: `${languageName(from)} → ${languageName(to)}` };
      }),
    [installedPairs],
  );
  // Offline status of the pair currently chosen (not just the last
  // result), including pivot pairs whose missing leg is downloadable
  // even when no direct pack exists for the pair itself.
  const effectiveFrom = state.source === AUTO_DETECT
    ? state.detected || state.resultFrom
    : state.source;
  const currentAvailability = pairAvailability(
    effectiveFrom,
    state.target,
    state.installedPairs,
  );
  const missingPackPairs = currentAvailability.missingPairs;

  async function downloadPacks(pairs: string[]) {
    if (!pairs.length) return;
    setPackBusy(pairs.join(","));
    setPackError("");
    setPackProgress(0);
    try {
      // Sequential: each pack installs atomically on its own, and
      // parallel ~25 MB downloads would fight for bandwidth.
      for (const pair of pairs) {
        const [from, to] = pair.split(/-(?=[^-]+$)/);
        await installOfflinePack(from, to, (loaded, total) => {
          setPackProgress(total ? Math.min(100, Math.round((loaded / total) * 100)) : null);
        });
      }
    } catch (cause) {
      setPackError(cause instanceof Error ? cause.message : "Pack download failed.");
    } finally {
      setPacks(await listOfflinePacks());
      await state.refreshInstalledPacks();
      setPackBusy("");
      setPackProgress(null);
    }
  }

  async function deletePack(pair: string) {
    setPackBusy(pair);
    setPackError("");
    try {
      await removeOfflinePack(pair);
      setPacks(await listOfflinePacks());
      await state.refreshInstalledPacks();
    } catch (cause) {
      setPackError(cause instanceof Error ? cause.message : "Could not remove the pack.");
    } finally {
      setPackBusy("");
    }
  }

  async function paste() {
    try {
      const text = await navigator.clipboard.readText();
      if (text) state.setInput(text.slice(0, MAX_CHARS));
      else setNote("Clipboard is empty.");
    } catch {
      setNote("Clipboard access was blocked; paste with Ctrl+V instead.");
    }
  }

  async function copy(which: "input" | "output", text: string) {
    if (await copyText(text)) {
      setCopied(which);
      window.setTimeout(() => setCopied(null), 1600);
    }
  }

  const listEntries = listTab === "history" ? history : listTab === "favorites" ? favorites : savedWords;
  const isFavorite = currentEntry ? hasEntry(favorites, currentEntry) : false;
  const isSaved = currentEntry ? hasEntry(savedWords, currentEntry) : false;
  const canSaveWord = Boolean(currentEntry) &&
    (isSingleEnglishWord(state.input) || state.input.trim().split(/\s+/).length === 1);
  const speechSupported = typeof window !== "undefined" && "speechSynthesis" in window;
  const sourceVoice = ttsAvailability(voices, state.resultFrom, speechSupported);
  const targetVoice = ttsAvailability(voices, state.resultTo, speechSupported);

  return (
    <div className="translator-page" data-tour="translator-main">
      <div className="translator-heading">
        <div>
          <h1>Translator</h1>
          <p>English ↔ Arabic works offline. Other languages translate online, or offline with a downloaded pack.</p>
        </div>
        <OnlineBadge online={state.online} />
      </div>

      <section className="panel translator-card" aria-label="Translator">
        <LanguageBar state={state} />
        <div className="translator-panes">
          <div className="translator-pane">
            <textarea
              value={state.input}
              onChange={(event) => state.setInput(event.target.value.slice(0, MAX_CHARS))}
              placeholder="Type or paste text…"
              aria-label="Text to translate"
              dir={directionFor(state.source, state.input)}
              rows={7}
            />
            <div className="translator-pane-foot">
              <span className="translator-count">{state.input.length} / {MAX_CHARS}</span>
              <div className="translator-actions">
                <button type="button" className="translator-icon-btn" title="Paste" aria-label="Paste" onClick={() => void paste()}>
                  <ClipboardPaste size={16} />
                </button>
                <button
                  type="button" className="translator-icon-btn"
                  title={voicesReady && sourceVoice.status !== "available"
                    ? `Listen — no ${languageName(state.resultFrom)} voice installed`
                    : "Listen"}
                  aria-label="Listen to source text"
                  disabled={!state.input.trim()}
                  onClick={() => speak(state.input, state.resultFrom, voices, setNote)}
                >
                  <Volume2 size={16} />
                </button>
                <button
                  type="button" className="translator-icon-btn" title="Copy" aria-label="Copy source text"
                  disabled={!state.input.trim()}
                  onClick={() => void copy("input", state.input)}
                >
                  {copied === "input" ? <Check size={16} /> : <Copy size={16} />}
                </button>
                <button
                  type="button" className="translator-icon-btn" title="Clear" aria-label="Clear"
                  disabled={!state.input}
                  onClick={state.clear}
                >
                  <X size={16} />
                </button>
              </div>
            </div>
          </div>

          <div className="translator-pane output">
            <div
              className="translator-output"
              dir={directionFor(state.resultTo, state.output)}
              aria-label="Translation"
              aria-live="polite"
            >
              {state.output || <span className="translator-placeholder">Translation</span>}
            </div>
            <div className="translator-pane-foot">
              <span className="translator-mode">
                {state.translating
                  ? <><LoaderCircle size={13} className="translator-spin" /> {progressText(state.progress)}</>
                  : state.mode === "offline"
                    ? "Translated offline"
                    : state.mode === "online"
                      ? "Translated online"
                      : state.mode === "cache"
                        ? "From cache"
                        : ""}
              </span>
              <div className="translator-actions">
                <button
                  type="button" className="translator-icon-btn"
                  title={voicesReady && targetVoice.status !== "available"
                    ? `Listen — no ${languageName(state.resultTo)} voice installed`
                    : "Listen"}
                  aria-label="Listen to translation"
                  disabled={!state.output.trim()}
                  onClick={() => speak(state.output, state.resultTo, voices, setNote)}
                >
                  <Volume2 size={16} />
                </button>
                <button
                  type="button" className="translator-icon-btn" title="Copy" aria-label="Copy translation"
                  disabled={!state.output.trim()}
                  onClick={() => void copy("output", state.output)}
                >
                  {copied === "output" ? <Check size={16} /> : <Copy size={16} />}
                </button>
                <button
                  type="button"
                  className={`translator-icon-btn ${isFavorite ? "active" : ""}`}
                  title={isFavorite ? "Remove from favorites" : "Add to favorites"}
                  aria-label={isFavorite ? "Remove from favorites" : "Add to favorites"}
                  aria-pressed={isFavorite}
                  disabled={!currentEntry}
                  onClick={() => currentEntry && setFavorites((list) => toggleEntry(list, currentEntry))}
                >
                  <Star size={16} fill={isFavorite ? "currentColor" : "none"} />
                </button>
                <button
                  type="button"
                  className={`translator-icon-btn ${isSaved ? "active" : ""}`}
                  title={isSaved ? "Remove saved word" : "Save word"}
                  aria-label={isSaved ? "Remove saved word" : "Save word"}
                  aria-pressed={isSaved}
                  disabled={!canSaveWord}
                  onClick={() => currentEntry && setSavedWords((list) => toggleEntry(list, currentEntry))}
                >
                  <Bookmark size={16} fill={isSaved ? "currentColor" : "none"} />
                </button>
              </div>
            </div>
          </div>
        </div>
        <TranslationProgressBar progress={state.progress} />
        {state.error && <p className="translator-error" role="alert">{state.error}</p>}
        {note && <p className="translator-note" role="status">{note}</p>}
        {voicesReady && !note && state.output.trim() && targetVoice.status !== "available" && (
          <p className="translator-note" role="status">{targetVoice.message}</p>
        )}
        {missingPackPairs.length > 0 && (
          <p className="translator-note">
            <button
              type="button" className="text-button"
              disabled={packBusy !== ""}
              onClick={() => void downloadPacks(missingPackPairs)}
            >
              <Download size={13} /> Download pack{missingPackPairs.length > 1 ? "s" : ""} for offline:{" "}
              {missingPackPairs.map((pair) => {
                const [from, to] = pair.split(/-(?=[^-]+$)/);
                return `${languageName(from)} → ${languageName(to)}`;
              }).join(", ")}
            </button>
            {" "}to translate {languageName(effectiveFrom)} → {languageName(state.target)} without internet.
          </p>
        )}
      </section>

      {dictionary && (
        <section className="panel translator-dictionary" aria-label="Dictionary" data-no-translate>
          <div className="translator-section-head">
            <BookOpen size={16} />
            <strong>{dictionary.word}</strong>
            {dictionary.phonetic && <span className="translator-phonetic">{dictionary.phonetic}</span>}
            {dictionary.audio && (
              <button
                type="button" className="translator-icon-btn" title="Play pronunciation"
                aria-label="Play pronunciation"
                onClick={() => { void new Audio(dictionary.audio).play().catch(() => setNote("Could not play the pronunciation audio.")); }}
              >
                <Volume2 size={15} />
              </button>
            )}
          </div>
          {dictionary.meanings.map((meaning, index) => (
            <div className="translator-meaning" key={`${meaning.partOfSpeech}-${index}`}>
              <em>{meaning.partOfSpeech}</em>
              <ol>
                {meaning.definitions.map((definition, defIndex) => (
                  <li key={defIndex}>
                    {definition.definition}
                    {definition.example && <span className="translator-example">“{definition.example}”</span>}
                    {definition.synonyms.length > 0 && (
                      <span className="translator-synonyms">Synonyms: {definition.synonyms.join(", ")}</span>
                    )}
                  </li>
                ))}
              </ol>
            </div>
          ))}
        </section>
      )}

      <section className="panel translator-packs" aria-label="Offline packs">
        <div className="translator-section-head">
          <Download size={16} />
          <strong>Offline packs</strong>
          <span className="translator-pack-bundled">English ↔ Arabic is built in</span>
        </div>
        <p className="translator-pack-copy">
          Download a Mozilla language pack once and that pair keeps working
          with no internet. Pairs without a direct pack pivot through English.
        </p>
        <div className="translator-pack-row">
          <SelectField
            ariaLabel="Offline pack language pair"
            value={packOptions.some((option) => option.value === packChoice) ? packChoice : packOptions[0]?.value || ""}
            onChange={setPackChoice}
            options={packOptions}
            placeholder="All packs downloaded"
            disabled={!packOptions.length || packBusy !== ""}
          />
          <button
            type="button" className="button secondary small"
            disabled={!packOptions.length || packBusy !== ""}
            onClick={() => void downloadPacks([
              packOptions.some((option) => option.value === packChoice) ? packChoice : packOptions[0].value,
            ])}
          >
            {packBusy && packProgress !== null
              ? `Downloading… ${packProgress}%`
              : packBusy
                ? "Downloading…"
                : <><Download size={14} /> Download pack</>}
          </button>
        </div>
        {packs.length > 0 && (
          <ul className="translator-pack-list">
            {packs.map((pack) => (
              <li key={pack.pair}>
                <span>
                  {languageName(pack.from)} → {languageName(pack.to)}
                  <small>{(pack.totalBytes / (1024 * 1024)).toFixed(1)} MB</small>
                </span>
                <button
                  type="button" className="translator-icon-btn"
                  title="Remove pack" aria-label={`Remove ${languageName(pack.from)} to ${languageName(pack.to)} pack`}
                  disabled={packBusy !== ""}
                  onClick={() => void deletePack(pack.pair)}
                >
                  <Trash2 size={15} />
                </button>
              </li>
            ))}
          </ul>
        )}
        {packError && <p className="translator-error" role="alert">{packError}</p>}
      </section>

      <section className="panel translator-lists" aria-label="Translation history">
        <div className="translator-tabs" role="tablist" aria-label="Saved translations">
          {([
            ["history", "History", History],
            ["favorites", "Favorites", Star],
            ["saved", "Saved words", Bookmark],
          ] as const).map(([id, label, Icon]) => (
            <button
              key={id} type="button" role="tab" aria-selected={listTab === id}
              className={listTab === id ? "active" : ""}
              onClick={() => setListTab(id)}
            >
              <Icon size={14} /> {label}
            </button>
          ))}
          {listTab === "history" && history.length > 0 && (
            <button type="button" className="text-button translator-clear-history" onClick={() => setHistory([])}>
              Clear history
            </button>
          )}
        </div>
        {listEntries.length ? (
          <ul className="translator-entry-list">
            {listEntries.map((entry) => (
              <li key={`${entry.id}-${entry.at}`}>
                <button type="button" onClick={() => state.loadEntry(entry)}>
                  <span className="translator-entry-source" data-no-translate dir={directionFor(entry.from, entry.source)}>{entry.source}</span>
                  <span className="translator-entry-target" data-no-translate dir={directionFor(entry.to, entry.target)}>{entry.target}</span>
                  <small>{languageName(entry.from)} → {languageName(entry.to)}</small>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="translator-empty">
            {listTab === "history"
              ? "Translations you make will appear here."
              : listTab === "favorites"
                ? "Star a translation to keep it here."
                : "Bookmark a single word to build your vocabulary list."}
          </p>
        )}
      </section>
    </div>
  );
}

/** Compact translator for the Focus Room and the mini window. */
export function FocusTranslator({ compact = false }: { compact?: boolean } = {}) {
  const state = useTranslator();
  const { voices, ready: voicesReady } = useVoices();
  const [note, setNote] = useState("");
  const [copied, setCopied] = useState(false);
  const targetVoice = ttsAvailability(
    voices,
    state.resultTo,
    typeof window !== "undefined" && "speechSynthesis" in window,
  );

  return (
    <section
      className={`focus-translator ${compact ? "compact" : ""}`}
      data-tour={compact ? undefined : "focus-translator"}
      aria-label="Translator"
    >
      <div className="translator-mini-head">
        <Languages size={15} />
        <strong>Translator</strong>
        <OnlineBadge online={state.online} />
      </div>
      <LanguageBar state={state} compact />
      <textarea
        className="translator-mini-input"
        value={state.input}
        onChange={(event) => state.setInput(event.target.value.slice(0, MAX_CHARS))}
        placeholder="Type or paste text…"
        aria-label="Text to translate"
        dir={directionFor(state.source, state.input)}
        rows={compact ? 3 : 4}
      />
      <div
        className="translator-mini-output"
        dir={directionFor(state.resultTo, state.output)}
        aria-label="Translation"
        aria-live="polite"
      >
        {state.output || (
          <span className="translator-placeholder">
            {state.translating ? progressText(state.progress) : "Translation"}
          </span>
        )}
      </div>
      <TranslationProgressBar progress={state.progress} />
      <div className="translator-mini-foot">
        <span className="translator-count">{state.input.length} / {MAX_CHARS}</span>
        <div className="translator-actions">
          <button
            type="button" className="translator-icon-btn"
            title={voicesReady && targetVoice.status !== "available"
              ? `Listen — no ${languageName(state.resultTo)} voice installed`
              : "Listen"}
            aria-label="Listen to translation"
            disabled={!state.output.trim()}
            onClick={() => speak(state.output, state.resultTo, voices, setNote)}
          >
            <Volume2 size={15} />
          </button>
          <button
            type="button" className="translator-icon-btn" title="Copy translation" aria-label="Copy translation"
            disabled={!state.output.trim()}
            onClick={() => {
              void copyText(state.output).then((ok) => {
                if (ok) {
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1600);
                }
              });
            }}
          >
            {copied ? <Check size={15} /> : <Copy size={15} />}
          </button>
          <button
            type="button" className="translator-icon-btn" title="Clear" aria-label="Clear"
            disabled={!state.input}
            onClick={state.clear}
          >
            <X size={15} />
          </button>
        </div>
      </div>
      {state.error && <p className="translator-error" role="alert">{state.error}</p>}
      {note && <p className="translator-note" role="status">{note}</p>}
      {voicesReady && !note && state.output.trim() && targetVoice.status !== "available" && (
        <p className="translator-note" role="status">{targetVoice.message}</p>
      )}
    </section>
  );
}

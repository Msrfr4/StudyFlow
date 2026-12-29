import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeftRight, BookOpen, Bookmark, Check, ClipboardPaste, Copy,
  Download, History, Languages, LoaderCircle, Star, Trash2, Volume2,
  Wifi, WifiOff, X,
} from "lucide-react";
import SelectField from "./SelectField";
import {
  AUTO_DETECT, LANGUAGES, OFFLINE_PACK_PAIRS, addEntry, directionFor,
  hasEntry, isSingleEnglishWord, languageName, parseStoredEntries,
  pickVoice, resolvePair, toggleEntry, ttsTag,
} from "../engine/translator.js";
import type { DictionaryEntry, TranslatorEntry } from "../engine/translator.js";
import {
  getOnlineStatus, installOfflinePack, listOfflinePacks,
  lookupDictionary, removeOfflinePack, translateText,
} from "../lib/translator";
import type { OfflinePack, TranslationMode } from "../lib/translator";

// Translator page + Focus Room / mini translator, sharing one hook and
// the hybrid engine in lib/translator.ts (online MyMemory first,
// silent Bergamot offline fallback, English <-> Arabic bundled).

const MAX_CHARS = 5000;
const HISTORY_KEY = "studyflow-translator-history";
const FAVORITES_KEY = "studyflow-translator-favorites";
const SAVED_KEY = "studyflow-translator-saved-words";

function languageOptions(includeAuto: boolean) {
  const options = LANGUAGES.map((language) => ({
    value: language.code,
    label: language.name,
    sublabel: language.native !== language.name ? language.native : undefined,
  }));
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

function useVoices(): SpeechSynthesisVoice[] {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  useEffect(() => {
    if (!("speechSynthesis" in window)) return;
    const update = () => setVoices(window.speechSynthesis.getVoices());
    update();
    window.speechSynthesis.addEventListener("voiceschanged", update);
    return () => window.speechSynthesis.removeEventListener("voiceschanged", update);
  }, []);
  return voices;
}

/** Speak text, or explain how to install the missing voice. */
function speak(
  text: string,
  code: string,
  voices: SpeechSynthesisVoice[],
  onNote: (note: string) => void,
) {
  if (!text.trim()) return;
  if (!("speechSynthesis" in window)) {
    onNote("Text-to-speech is not available in this WebView.");
    return;
  }
  const voice = pickVoice(voices, code);
  if (!voice) {
    onNote(
      `No ${languageName(code)} voice is installed. Add one in Windows Settings → ` +
        "Time & language → Speech → Manage voices, then try again.",
    );
    return;
  }
  onNote("");
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.voice = voice;
  utterance.lang = ttsTag(code);
  utterance.rate = 0.95;
  window.speechSynthesis.speak(utterance);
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

  useEffect(() => {
    const text = input.trim();
    if (!text) {
      sequence.current += 1;
      setOutput("");
      setDetected(null);
      setMode(null);
      setError("");
      setTranslating(false);
      return;
    }
    const resolved = resolvePair({ source, target, text });
    setDetected(resolved.detected);
    const current = ++sequence.current;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setTranslating(true);
      translateText({ text, from: resolved.from, to: resolved.to, signal: controller.signal })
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
          if (sequence.current === current) setTranslating(false);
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
    mode, translating, error, online,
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
  return (
    <div className={`translator-langbar ${compact ? "compact" : ""}`}>
      <SelectField
        ariaLabel="Translate from"
        value={state.source}
        onChange={state.setSource}
        options={languageOptions(true)}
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
        options={languageOptions(false)}
      />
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
  const voices = useVoices();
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
  const currentPair = `${state.resultFrom}-${state.resultTo}`;
  const currentPairPackAvailable =
    OFFLINE_PACK_PAIRS.includes(currentPair) && !installedPairs.has(currentPair);

  async function downloadPack(pair: string) {
    const [from, to] = pair.split(/-(?=[^-]+$)/);
    setPackBusy(pair);
    setPackError("");
    setPackProgress(0);
    try {
      await installOfflinePack(from, to, (loaded, total) => {
        setPackProgress(total ? Math.min(100, Math.round((loaded / total) * 100)) : null);
      });
      setPacks(await listOfflinePacks());
    } catch (cause) {
      setPackError(cause instanceof Error ? cause.message : "Pack download failed.");
    } finally {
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
                  type="button" className="translator-icon-btn" title="Listen" aria-label="Listen to source text"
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
                  ? <><LoaderCircle size={13} className="translator-spin" /> Translating…</>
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
                  type="button" className="translator-icon-btn" title="Listen" aria-label="Listen to translation"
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
        {state.error && <p className="translator-error" role="alert">{state.error}</p>}
        {note && <p className="translator-note" role="status">{note}</p>}
        {currentPairPackAvailable && (
          <p className="translator-note">
            <button
              type="button" className="text-button"
              disabled={packBusy !== ""}
              onClick={() => void downloadPack(currentPair)}
            >
              <Download size={13} /> Download the {languageName(state.resultFrom)} → {languageName(state.resultTo)} offline pack
            </button>
            {" "}to translate this pair without internet.
          </p>
        )}
      </section>

      {dictionary && (
        <section className="panel translator-dictionary" aria-label="Dictionary">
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
            onClick={() => void downloadPack(
              packOptions.some((option) => option.value === packChoice) ? packChoice : packOptions[0].value,
            )}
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
                  <span className="translator-entry-source" dir={directionFor(entry.from, entry.source)}>{entry.source}</span>
                  <span className="translator-entry-target" dir={directionFor(entry.to, entry.target)}>{entry.target}</span>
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
  const voices = useVoices();
  const [note, setNote] = useState("");
  const [copied, setCopied] = useState(false);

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
            {state.translating ? "Translating…" : "Translation"}
          </span>
        )}
      </div>
      <div className="translator-mini-foot">
        <span className="translator-count">{state.input.length} / {MAX_CHARS}</span>
        <div className="translator-actions">
          <button
            type="button" className="translator-icon-btn" title="Listen" aria-label="Listen to translation"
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
    </section>
  );
}

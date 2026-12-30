// Interface language: English is the source/default; Arabic is a full
// RTL translation layer over the rendered UI (text nodes + attributes),
// so every page, dialog, toast and mini window is covered without
// duplicating components. Originals are remembered so switching back
// to English restores the exact source strings without a reload.
import AR from "./ar.json" with { type: "json" };

export const LANGUAGE_STORAGE_KEY = "studyflow-language";
export const LANGUAGES = ["en", "ar"];

export function normalizeLanguage(value) {
  return value === "ar" ? "ar" : "en";
}

export function languageDirection(language) {
  return normalizeLanguage(language) === "ar" ? "rtl" : "ltr";
}

export function languageLocale(language) {
  return normalizeLanguage(language) === "ar" ? "ar-EG-u-nu-latn" : "en-US";
}

// Dynamic strings the dictionary cannot key exactly (counts, names,
// durations). Ordered: first match wins.
const PATTERNS = [
  [/^(\d+) tasks?$/, (n) => `${n} مهمة`],
  [/^(\d+) completed overall$/, (n) => `${n} مكتملة إجمالًا`],
  [/^Out of (\d+) tasks$/, (n) => `من أصل ${n} مهمة`],
  [/^(\d+) minutes?$/, (n) => `${n} دقيقة`],
  [/^(\d+) hours?$/, (n) => `${n} ساعة`],
  [/^(\d+) days?$/, (n) => `${n} يوم`],
  [/^(\d+) days? left$/, (n) => `تبقّى ${n} يوم`],
  [/^In (\d+) days?$/, (n) => `بعد ${n} يوم`],
  [/^(\d+) sessions?$/, (n) => `${n} جلسة`],
  [/^(\d+) subjects?$/, (n) => `${n} مادة`],
  [/^(\d+) exams?$/, (n) => `${n} امتحان`],
  [/^(\d+) topics?$/, (n) => `${n} موضوع`],
  [/^(\d+) of (\d+)$/, (a, b) => `${a} من ${b}`],
  [/^(\d+)% complete$/, (n) => `اكتمل ${n}%`],
  [/^Step (\d+) of (\d+)$/, (a, b) => `الخطوة ${a} من ${b}`],
  [/^Close (.+)$/, (s) => `إغلاق ${s}`],
  [/^Delete (.+)$/, (s) => `حذف ${s}`],
  [/^Edit (.+)$/, (s) => `تعديل ${s}`],
  [/^Good morning, (.+)$/, (s) => `صباح الخير، ${s}`],
  [/^Good afternoon, (.+)$/, (s) => `طاب يومك، ${s}`],
  [/^Good evening, (.+)$/, (s) => `مساء الخير، ${s}`],
  [/^Welcome back, (.+)$/, (s) => `مرحبًا بعودتك، ${s}`],
  [/^Nice to meet you, (.+)\. StudyFlow will greet you by name\.$/, (s) => `سعيد بلقائك، ${s}. سيحيّيك StudyFlow باسمك.`],
  [/^StudyFlow ([\d.]+) is available\. Update now\? The app will download, install, and restart\. Choosing Later only dismisses this prompt — the update stays available\.$/,
    (v) => `يتوفر StudyFlow ${v}. هل تريد التحديث الآن؟ سينزّل التطبيق التحديث ويثبّته ويعيد التشغيل. اختيار «لاحقًا» يغلق هذه الرسالة فقط ويبقى التحديث متاحًا.`],
  [/^Downloading update ([\d.]+)…$/, (v) => `جارٍ تنزيل التحديث ${v}…`],
  [/^Downloading update ([\d.]+)… (\d+)%$/, (v, n) => `جارٍ تنزيل التحديث ${v}… ${n}%`],
];

const MONTHS = {
  January: "يناير", February: "فبراير", March: "مارس", April: "أبريل",
  May: "مايو", June: "يونيو", July: "يوليو", August: "أغسطس",
  September: "سبتمبر", October: "أكتوبر", November: "نوفمبر", December: "ديسمبر",
  Jan: "يناير", Feb: "فبراير", Mar: "مارس", Apr: "أبريل", Jun: "يونيو",
  Jul: "يوليو", Aug: "أغسطس", Sep: "سبتمبر", Oct: "أكتوبر", Nov: "نوفمبر", Dec: "ديسمبر",
  Monday: "الاثنين", Tuesday: "الثلاثاء", Wednesday: "الأربعاء", Thursday: "الخميس",
  Friday: "الجمعة", Saturday: "السبت", Sunday: "الأحد",
  Mon: "الاثنين", Tue: "الثلاثاء", Wed: "الأربعاء", Thu: "الخميس",
  Fri: "الجمعة", Sat: "السبت", Sun: "الأحد",
};

let phraseKeys = null;
function sortedPhraseKeys() {
  if (!phraseKeys) {
    phraseKeys = Object.keys(AR)
      .filter((key) => key.length >= 4 && /[A-Za-z]{3}/.test(key))
      .sort((a, b) => b.length - a.length);
  }
  return phraseKeys;
}

export function translateText(text, dictionary = AR) {
  if (typeof text !== "string" || !/[A-Za-z]/.test(text)) return text;
  const leading = text.match(/^\s*/)[0];
  const trailing = text.match(/\s*$/)[0];
  const core = text.trim().replace(/\s+/g, " ");
  if (dictionary[core]) return leading + dictionary[core] + trailing;
  for (const [pattern, make] of PATTERNS) {
    const match = core.match(pattern);
    if (match) return leading + make(...match.slice(1)) + trailing;
  }
  // Composite node (e.g. a date or a sentence built from fragments):
  // replace known phrases longest-first, then month/weekday names.
  let result = core.split("StudyFlow").join("\uE000");
  // Quoted segments are user content (e.g. Delete the step “Project
  // Management”?) — never translate inside the quotes.
  const quoted = [];
  result = result.replace(/“[^”]*”/g, (match) => {
    quoted.push(match);
    return `\uE001${quoted.length - 1}\uE002`;
  });
  let changed = false;
  for (const key of sortedPhraseKeys()) {
    if (!dictionary[key] || dictionary[key] === key) continue;
    // Whole-phrase only: never substitute inside a larger word
    // ("Manage" must not rewrite "Management").
    const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`(?<![A-Za-z0-9])${escaped}(?![A-Za-z0-9])`, "g");
    if (re.test(result)) {
      result = result.replace(re, dictionary[key]);
      changed = true;
    }
  }
  for (const [en, ar] of Object.entries(MONTHS)) {
    const re = new RegExp(`\\b${en}\\b`, "g");
    if (re.test(result)) { result = result.replace(re, ar); changed = true; }
  }
  result = result.replace(/\bAM\b/g, "ص").replace(/\bPM\b/g, "م");
  if (result !== core) changed = true;
  result = result.replace(/\uE001(\d+)\uE002/g, (_, i) => quoted[Number(i)] ?? _);
  result = result.split("\uE000").join("StudyFlow");
  return changed ? leading + result + trailing : text;
}

// --- DOM layer -----------------------------------------------------------
const originalText = new WeakMap();
const originalAttrs = new WeakMap();
const appliedText = new WeakMap();
const ATTRS = ["placeholder", "title", "aria-label", "alt"];
let observer = null;
let activeLanguage = "en";

function skipped(node) {
  const el = node.nodeType === 1 ? node : node.parentElement;
  if (!el) return true;
  return Boolean(el.closest("script,style,code,pre,[data-no-translate],[contenteditable='true']"));
}

function translateNode(node) {
  if (node.nodeType === 3) {
    if (skipped(node)) return;
    if (!originalText.has(node)) originalText.set(node, node.nodeValue);
    const next = translateText(originalText.get(node));
    appliedText.set(node, next);
    if (node.nodeValue !== next) node.nodeValue = next;
    return;
  }
  if (node.nodeType !== 1 || skipped(node)) return;
  let saved = originalAttrs.get(node);
  if (node.hasAttribute?.("data-no-translate-attrs")) {
    for (const child of node.childNodes) translateNode(child);
    return;
  }
  for (const attr of ATTRS) {
    const value = node.getAttribute?.(attr);
    if (value == null) continue;
    if (!saved) { saved = {}; originalAttrs.set(node, saved); }
    if (!(attr in saved)) saved[attr] = value;
    const next = translateText(saved[attr]);
    if (value !== next) node.setAttribute(attr, next);
  }
  for (const child of node.childNodes) translateNode(child);
}

function restoreNode(node) {
  if (node.nodeType === 3) {
    if (originalText.has(node) && node.nodeValue !== originalText.get(node)) {
      node.nodeValue = originalText.get(node);
    }
    return;
  }
  if (node.nodeType !== 1) return;
  const saved = originalAttrs.get(node);
  if (saved) {
    for (const [attr, value] of Object.entries(saved)) {
      if (node.getAttribute(attr) !== value) node.setAttribute(attr, value);
    }
  }
  for (const child of node.childNodes) restoreNode(child);
}

export function applyLanguage(language, root = globalThis.document) {
  const lang = normalizeLanguage(language);
  activeLanguage = lang;
  if (!root?.documentElement) return lang;
  root.documentElement.lang = lang;
  root.documentElement.dir = languageDirection(lang);
  root.documentElement.dataset.language = lang;
  try { globalThis.localStorage?.setItem(LANGUAGE_STORAGE_KEY, lang); } catch { /* storage optional */ }
  if (observer) { observer.disconnect(); observer = null; }
  const body = root.body;
  if (!body) return lang;
  if (lang === "ar") {
    translateNode(body);
    if (typeof MutationObserver !== "undefined") {
      observer = new MutationObserver((mutations) => {
        if (activeLanguage !== "ar") return;
        for (const mutation of mutations) {
          if (mutation.type === "characterData") {
            // Ignore our own write; anything else is fresh English.
            if (appliedText.get(mutation.target) === mutation.target.nodeValue) continue;
            originalText.set(mutation.target, mutation.target.nodeValue);
            translateNode(mutation.target);
          } else if (mutation.type === "attributes") {
            const saved = originalAttrs.get(mutation.target);
            if (saved) delete saved[mutation.attributeName];
            translateNode(mutation.target);
          } else {
            for (const added of mutation.addedNodes) translateNode(added);
          }
        }
      });
      observer.observe(body, {
        childList: true, subtree: true, characterData: true,
        attributes: true, attributeFilter: ATTRS,
      });
    }
  } else {
    restoreNode(body);
  }
  return lang;
}

export function storedLanguage() {
  try { return normalizeLanguage(globalThis.localStorage?.getItem(LANGUAGE_STORAGE_KEY)); }
  catch { return "en"; }
}

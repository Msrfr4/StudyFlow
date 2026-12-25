function normalizeDigits(value) {
  return value.replace(/[٠-٩]/g, digit => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)));
}

function dateKey(date) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
}

function localIso(dateKeyValue, hour, minute, second = 0, millisecond = 0) {
  const [year, month, day] = dateKeyValue.split("-").map(Number);
  return new Date(year, month - 1, day, hour, minute, second, millisecond).toISOString();
}

function weekdayOffset(targetDay, now, forceNext = false) {
  const offset = (targetDay - now.getDay() + 7) % 7;
  return forceNext && offset === 0 ? 7 : offset;
}

function findDate(text, now) {
  const expressions = [
    { regex: /\\bday\\s+after\\s+tomorrow\\b/i, offset: 2 },
    { regex: /بعد\\s+(?:بكرة|بكره|غدا|غداً|غدًا)/i, offset: 2 },
    { regex: /\\btomorrow\\b/i, offset: 1 },
    { regex: /بكرة|بكره|غدا|غداً|غدًا/i, offset: 1 },
    { regex: /\\btoday\\b|اليوم|النهارده|النهاردة/i, offset: 0 },
  ];

  for (const item of expressions) {
    const match = item.regex.exec(text);
    if (match) return { index: match.index, length: match[0].length, offset: item.offset };
  }

  const englishDays = {
    sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6,
  };
  const englishNext = /\\bnext\\s+(sun(?:day)?|mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?)\\b/i.exec(text);
  if (englishNext) {
    const targetDay = englishDays[englishNext[1].slice(0, 3).toLowerCase()];
    return { index: englishNext.index, length: englishNext[0].length, offset: weekdayOffset(targetDay, now, true) };
  }

  const englishDay = /\\b(sun(?:day)?|mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?)\\b/i.exec(text);
  if (englishDay) {
    const targetDay = englishDays[englishDay[1].slice(0, 3).toLowerCase()];
    return { index: englishDay.index, length: englishDay[0].length, offset: weekdayOffset(targetDay, now) };
  }

  const arabicDays = {
    الاحد: 0, الاثنين: 1, الثلاثاء: 2, الاربعاء: 3, الخميس: 4, الجمعة: 5, السبت: 6,
  };
  const arabicDay = /(?:يوم\\s+)?(الاحد|الاثنين|الثلاثاء|الاربعاء|الخميس|الجمعة|السبت)(?:\\s+(الجاي|القادم))?/i.exec(text);
  if (arabicDay) {
    const targetDay = arabicDays[arabicDay[1]];
    return {
      index: arabicDay.index,
      length: arabicDay[0].length,
      offset: weekdayOffset(targetDay, now, Boolean(arabicDay[2])),
    };
  }
  return null;
}

function findTime(text, hasDate) {
  const marker = /(?:\b(?:at|by)\s+|الساعة\s*|الساعه\s*)(\d{1,2})(?::(\d{2}))?\s*(am|pm|صباحا?|مساء|م|ص)?[ًٌٍَُِّْ]*/i.exec(text);
  if (marker) return { match: marker, hour: Number(marker[1]), minute: Number(marker[2] || 0), suffix: marker[3] || "" };

  const suffix = /(?<!\d)(\d{1,2})(?::(\d{2}))?\s*(am|pm|صباحا?|مساء|م|ص)[ًٌٍَُِّْ]*(?=$|\s|[.,،])/i.exec(text);
  if (suffix) return { match: suffix, hour: Number(suffix[1]), minute: Number(suffix[2] || 0), suffix: suffix[3] || "" };

  const clock = /(?<!\d)(\d{1,2}):(\d{2})(?!\d)/.exec(text);
  if (clock) return { match: clock, hour: Number(clock[1]), minute: Number(clock[2]), suffix: "" };

  if (hasDate) {
    const trailing = /\s+(\d{1,2})\s*$/.exec(text);
    if (trailing) return { match: trailing, hour: Number(trailing[1]), minute: 0, suffix: "" };
  }
  return null;
}

function normalizedPeriod(suffix) {
  const value = suffix.toLowerCase();
  if (value === "pm" || value.startsWith("مساء") || value === "م") return "pm";
  if (value === "am" || value === "ص" || value.startsWith("صباح")) return "am";
  return null;
}

function stripSpans(value, spans) {
  let result = value;
  for (const span of spans.sort((a, b) => b.start - a.start)) {
    result = result.slice(0, span.start) + " " + result.slice(span.end);
  }
  return result
    .replace(/\b(?:due|on)\s*$/i, "")
    .replace(/^[\s,،:؛؛–—-]+|[\s,،:؛؛–—-]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function parseTimeValue(hour, minute, suffix) {
  if (minute < 0 || minute > 59) return { error: "Minutes must be between 00 and 59." };
  if (hour < 0 || hour > 23) return { error: "Use a valid time between 00:00 and 23:59." };

  const period = normalizedPeriod(suffix);
  if (period) {
    if (hour < 1 || hour > 12) return { error: "With AM/PM, the hour must be between 1 and 12." };
    return { hour: (hour % 12) + (period === "pm" ? 12 : 0), minute, needsTimeClarification: false };
  }

  if (hour === 0 || hour >= 13) return { hour, minute, needsTimeClarification: false };
  return { hour, minute, needsTimeClarification: true };
}

export function parseQuickCapture(input, now = new Date()) {
  const source = normalizeDigits(String(input || "").normalize("NFKC"));
  const searchable = source.toLowerCase().replace(/[أإآ]/g, "ا").replace(/ى/g, "ي");
  const dateMatch = findDate(searchable, now);
  const time = findTime(searchable, Boolean(dateMatch));
  const spans = [];

  if (dateMatch) spans.push({ start: dateMatch.index, end: dateMatch.index + dateMatch.length });

  let timeValue = null;
  let error = null;
  if (time) {
    spans.push({ start: time.match.index, end: time.match.index + time.match[0].length });
    timeValue = parseTimeValue(time.hour, time.minute, time.suffix);
    error = timeValue.error || null;
  }

  const title = stripSpans(source, spans);
  const date = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (dateMatch) date.setDate(date.getDate() + dateMatch.offset);
  const dueDate = dateMatch || time ? dateKey(date) : null;

  if (error) {
    return { title, dueAt: null, dueDate, hour: time.hour, minute: time.minute, hasDate: Boolean(dateMatch), hasTime: true, needsTimeClarification: false, error };
  }

  if (time && timeValue.needsTimeClarification) {
    return {
      title,
      dueAt: null,
      dueDate,
      hour: time.hour,
      minute: time.minute,
      hasDate: Boolean(dateMatch),
      hasTime: true,
      needsTimeClarification: true,
      error: null,
    };
  }

  let dueAt = null;
  if (time) dueAt = localIso(dueDate, timeValue.hour, timeValue.minute);
  else if (dateMatch) dueAt = localIso(dueDate, 23, 59, 59, 999);

  return {
    title,
    dueAt,
    dueDate,
    hour: time ? timeValue.hour : null,
    minute: time ? timeValue.minute : null,
    hasDate: Boolean(dateMatch),
    hasTime: Boolean(time),
    needsTimeClarification: false,
    error: null,
  };
}

export function resolveQuickCaptureDueAt(parsed, period) {
  if (!parsed || !parsed.needsTimeClarification || !parsed.dueDate || !["am", "pm"].includes(period)) return null;
  const hour = (parsed.hour % 12) + (period === "pm" ? 12 : 0);
  return localIso(parsed.dueDate, hour, parsed.minute || 0);
}

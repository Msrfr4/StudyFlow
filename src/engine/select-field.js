// Pure helpers for the custom in-app select picker (SelectField).
// Options are { value, label, sublabel? } with string values, exactly
// like the native select element values they replace — stored data and
// onChange semantics do not change shape.

/** Show the search box only when the list is long enough to need it. */
export const SELECT_SEARCH_THRESHOLD = 8;

export function shouldShowSelectSearch(optionCount) {
  return optionCount >= SELECT_SEARCH_THRESHOLD;
}

function normalize(text) {
  return String(text || "").trim().toLowerCase();
}

/**
 * Filter options by a search query. Matches the label and the sublabel
 * (e.g. a task title or its subject), case-insensitively, and requires
 * every whitespace-separated word in the query to match somewhere.
 * An empty query returns every option, in the original order.
 */
export function filterSelectOptions(options, query) {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [...options];
  return options.filter(option => {
    const haystack = `${normalize(option.label)} ${normalize(option.sublabel)}`;
    return words.every(word => haystack.includes(word));
  });
}

/**
 * Keyboard movement inside the option list. Arrow keys wrap around,
 * Home/End jump to the edges. Returns the next index, or -1 when the
 * key is not a navigation key or there are no options. A current index
 * of -1 (nothing active yet) starts from the first/last option.
 */
export function nextSelectIndex(count, currentIndex, key) {
  if (!count || count < 1) return -1;
  switch (key) {
    case "ArrowDown":
      return currentIndex < 0 ? 0 : (currentIndex + 1) % count;
    case "ArrowUp":
      return currentIndex < 0 ? count - 1 : (currentIndex - 1 + count) % count;
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return -1;
  }
}

/** Index of the option with the given value, or -1 when absent. */
export function selectedSelectIndex(options, value) {
  return options.findIndex(option => option.value === value);
}

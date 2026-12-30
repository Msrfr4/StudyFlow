import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { MiniTimerWindow, MiniTranslatorWindow } from "./features/MiniWindows";
import "./styles/app.css";
import "./styles/mobile.css";
import "./styles/app-tour.css";
import "./styles/rtl.css";
import { applyLanguage, storedLanguage, LANGUAGE_STORAGE_KEY } from "./engine/i18n.js";
import { STUDYFLOW_LOGO } from "./assets/logo";
import { normalizeTheme } from "./engine/themes.js";

const favicon = document.createElement("link");
favicon.rel = "icon";
favicon.type = "image/png";
favicon.href = STUDYFLOW_LOGO;
document.head.appendChild(favicon);

// Native mini windows load the same bundle with ?mini=timer|translator and
// render only that widget, so they stay floating when the main window is
// minimized. Everything else renders the full app.
const mini = new URLSearchParams(window.location.search).get("mini");
if (mini) document.documentElement.dataset.miniWindow = mini;
try { const savedTheme = localStorage.getItem("studyflow-theme"); if (savedTheme) document.documentElement.dataset.theme = normalizeTheme(savedTheme); } catch { /* default theme */ }
// Live theme updates: the main window writes studyflow-theme on every
// theme change; storage events fire in the *other* windows (the native
// mini timer/translator), so they re-theme immediately instead of
// keeping the theme from when they were opened.
applyLanguage(storedLanguage());
window.addEventListener("storage", (event) => {
  if (event.key === LANGUAGE_STORAGE_KEY) applyLanguage(event.newValue);
  if (event.key === "studyflow-theme" && event.newValue) {
    document.documentElement.dataset.theme = normalizeTheme(event.newValue);
  }
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {mini === "timer" ? <MiniTimerWindow/> : mini === "translator" ? <MiniTranslatorWindow/> : <App/>}
  </StrictMode>,
);

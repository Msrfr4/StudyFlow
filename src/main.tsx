import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { MiniTimerWindow, MiniTranslatorWindow } from "./features/MiniWindows";
import "./styles/app.css";
import "./styles/mobile.css";
import "./styles/app-tour.css";
import { STUDYFLOW_LOGO } from "./assets/logo";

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
try { const savedTheme = localStorage.getItem("studyflow-theme"); if (savedTheme) document.documentElement.dataset.theme = savedTheme; } catch { /* default theme */ }

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {mini === "timer" ? <MiniTimerWindow/> : mini === "translator" ? <MiniTranslatorWindow/> : <App/>}
  </StrictMode>,
);

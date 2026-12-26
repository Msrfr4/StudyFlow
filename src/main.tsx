import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles/app.css";
import "./styles/mobile.css";

const mount = document.getElementById("root");
if (!mount) throw new Error("StudyFlow could not find its application mount point.");

createRoot(mount).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

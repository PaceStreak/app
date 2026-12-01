import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { installErrorReporting } from "./lib/errors";
import { loadMessages } from "./lib/i18n";
import { applyDisplay, applyTheme } from "./lib/prefs";
import { registerServiceWorker } from "./lib/pwa";
import "./styles.css";

installErrorReporting();
// Most of the catalog loads alongside the session check rather than in the
// first download; signed-in screens wait for it (App.tsx, RequireSession).
loadMessages().catch(() => undefined);
applyTheme();
applyDisplay();
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
registerServiceWorker();

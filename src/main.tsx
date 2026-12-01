import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { installErrorReporting } from "./lib/errors";
import { loadMessages } from "./lib/i18n";
import { reloadForNewBuild } from "./lib/chunks";
import { applyDisplay, applyTheme } from "./lib/prefs";
import { registerServiceWorker } from "./lib/pwa";
import "./styles.css";

installErrorReporting();
// Vite's own preload of a lazy screen's dependencies hit a file a deploy
// removed: reload into the new build instead of failing (lib/chunks.ts).
window.addEventListener("vite:preloadError", (e) => {
  if (reloadForNewBuild()) e.preventDefault();
});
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

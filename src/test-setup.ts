import { loadMessages } from "./lib/i18n";

// The app loads everything outside the core catalog at start-up and signed-in
// screens wait for it; tests start with it loaded.
await loadMessages();

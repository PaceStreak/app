import { Logo } from "../components/Logo";
import { t } from "../lib/i18n";
export function Splash() {
  return (
    <div className="grid min-h-[100dvh] place-items-center" role="status" aria-label={t("shell.splash")}>
      <Logo className="splash-bolt size-12" />
    </div>
  );
}

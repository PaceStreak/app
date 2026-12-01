import { useEffect, useState } from "react";
import { useConfirm } from "../../components/Confirm";
import { DownloadSimple, Moon, Sun, CircleHalf } from "../../components/phosphor";
import { toast } from "../../components/toast";
import { Section, Segmented, Switch } from "../../components/ui";
import { wipe } from "../../lib/db";
import { prefs, type BadgeMode, type Density, type TextSize, type Theme } from "../../lib/prefs";
import { canInstall, install, isStandalone, onInstallChange } from "../../lib/pwa";
import { syncNow } from "../../lib/sync";
import { useSyncState } from "../../lib/queries";
import { t } from "../../lib/i18n";

export function Appearance() {
  const [theme, setTheme] = useState<Theme>(prefs.theme());
  const [, bump] = useState(0);
  const flip = (fn: (v: boolean) => void, v: boolean) => {
    fn(v);
    bump((n) => n + 1);
  };
  return (
    <div>
      <Section title={t("settings.appearance.theme")} className="mt-0">
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              ["system", t("settings.appearance.automatic"), CircleHalf],
              ["dark", t("settings.appearance.dark"), Moon],
              ["light", t("settings.appearance.light"), Sun],
            ] as const
          ).map(([v, label, Icon]) => (
            <button
              key={v}
              type="button"
              aria-pressed={theme === v}
              onClick={() => {
                prefs.setTheme(v);
                setTheme(v);
              }}
              className={`press flex flex-col items-center gap-2 rounded-md border py-4 text-sm font-semibold ${theme === v ? "border-accent-text bg-accent-soft" : "border-line bg-surface"}`}
            >
              <Icon size={22} /> {label}
            </button>
          ))}
        </div>
        <p className="field-hint">{t("settings.appearance.lightHint")}</p>
      </Section>
      <DisplaySettings />
      <BadgeSetting />
      <Section title={t("settings.appearance.duringWorkouts")}>
        <div className="card divide-y divide-line">
          <Switch checked={prefs.autoRest()} onChange={(v) => flip(prefs.setAutoRest, v)} label={t("settings.appearance.autoRest")} />
          <Switch
            checked={prefs.autofill()}
            onChange={(v) => flip(prefs.setAutofill, v)}
            label={t("settings.appearance.autofill")}
            description={t("settings.appearance.autofillBody")}
          />
          <Switch checked={prefs.keepAwake()} onChange={(v) => flip(prefs.setKeepAwake, v)} label={t("settings.appearance.keepAwake")} description={t("settings.appearance.keepAwakeBody")} />
          <Switch checked={prefs.haptics()} onChange={(v) => flip(prefs.setHaptics, v)} label={t("settings.appearance.haptics")} />
          <Switch checked={prefs.sound()} onChange={(v) => flip(prefs.setSound, v)} label={t("settings.appearance.sound")} />
        </div>
      </Section>
    </div>
  );
}

export function AppSection() {
  const sync = useSyncState();
  const [installable, setInstallable] = useState(canInstall());
  const [confirmSheet, ask] = useConfirm();
  useEffect(() => onInstallChange(() => setInstallable(canInstall())), []);
  return (
    <div>
      <Section title={t("settings.app.install")} className="mt-0">
        {isStandalone() ? (
          <p className="text-muted">{t("settings.app.installed")}</p>
        ) : installable ? (
          <button
            type="button"
            className="btn btn-primary w-full"
            onClick={async () => {
              const r = await install();
              if (r === "ios") toast(t("settings.app.iosInstall"), { duration: 8000 });
            }}
          >
            <DownloadSimple size={18} /> {t("settings.app.installButton")}
          </button>
        ) : (
          <p className="text-muted">{t("settings.app.installManual")}</p>
        )}
      </Section>
      <Section title={t("settings.app.sync")}>
        <div className="card p-4">
          <p className="font-medium">{sync.pending ? t("settings.app.pending", { count: sync.pending, n: String(sync.pending) }) : t("settings.app.synced")}</p>
          <p className="text-sm text-dim">{sync.lastSyncedAt ? t("settings.app.lastSynced", { time: new Date(sync.lastSyncedAt).toLocaleTimeString() }) : t("settings.app.notSynced")}</p>
          <button type="button" className="btn btn-secondary btn-sm mt-3" onClick={() => void syncNow()}>
            {t("settings.app.syncNow")}
          </button>
        </div>
      </Section>
      <Section title={t("settings.app.device")}>
        <button
          type="button"
          className="btn btn-secondary w-full"
          onClick={async () => {
            if (sync.pending && !(await ask({ title: t("settings.app.clearTitle"), body: t("settings.app.clearBody", { n: String(sync.pending) }), confirm: t("settings.app.clearConfirm"), danger: true }))) return;
            await wipe();
            window.location.reload();
          }}
        >
          {t("settings.app.clear")}
        </button>
        <p className="field-hint">{t("settings.app.clearHint")}</p>
      </Section>
      {confirmSheet}
    </div>
  );
}

export function About() {
  return (
    <div className="space-y-4 text-muted">
      <p>{t("settings.about.intro")}</p>
      <ul className="card divide-y divide-line">
        {[
          [t("settings.about.privacy"), "https://www.pacestreak.com/privacy"],
          [t("settings.about.terms"), "https://www.pacestreak.com/terms"],
          [t("settings.about.blog"), "https://blog.pacestreak.com"],
          [t("settings.about.status"), "https://status.pacestreak.com"],
          [t("settings.about.docs"), "https://docs.pacestreak.com"],
          [t("settings.about.source"), "https://github.com/PaceStreak"],
          [t("settings.about.contact"), "mailto:hello@pacestreak.com"],
        ].map(([label, href]) => (
          <li key={href}>
            <a href={href} target="_blank" rel="noopener" className="block px-4 py-3.5 text-ink hover:bg-surface-2/60">
              {label}
            </a>
          </li>
        ))}
      </ul>
      <p className="text-sm">{t("settings.about.medical")}</p>
    </div>
  );
}

/** Only shown where the browser can badge an installed app's icon. */
function BadgeSetting() {
  const [mode, setMode] = useState(prefs.badge());
  if (!("setAppBadge" in navigator)) return null;
  return (
    <Section title={t("settings.badge.title")}>
      <Segmented
        label={t("settings.badge.title")}
        value={mode}
        onChange={(m: BadgeMode) => {
          prefs.setBadge(m);
          setMode(m);
        }}
        options={[
          { value: "unread", label: t("settings.badge.unread") },
          { value: "needed", label: t("settings.badge.needed") },
          { value: "habits", label: t("settings.badge.habits") },
          { value: "off", label: t("settings.badge.off") },
        ]}
      />
      <p className="field-hint">
        {mode === "needed" ? t("settings.badge.neededHint") : mode === "habits" ? t("settings.badge.habitsHint") : mode === "unread" ? t("settings.badge.unreadHint") : t("settings.badge.offHint")}
      </p>
    </Section>
  );
}

/** Per device: a phone and a laptop often want different sizes. */
function DisplaySettings() {
  const [text, setText] = useState(prefs.textSize());
  const [density, setDensity] = useState(prefs.density());
  const [contrast, setContrast] = useState(prefs.highContrast());
  return (
    <Section title={t("settings.display.title")}>
      <div className="card space-y-4 p-4">
        <div>
          <p className="field-label">{t("settings.display.textSize")}</p>
          <Segmented
            label={t("settings.display.textSize")}
            value={text}
            onChange={(v: TextSize) => {
              prefs.setTextSize(v);
              setText(v);
            }}
            options={[
              { value: "default", label: t("settings.display.default") },
              { value: "large", label: t("settings.display.large") },
              { value: "larger", label: t("settings.display.larger") },
            ]}
          />
        </div>
        <div>
          <p className="field-label">{t("settings.display.layout")}</p>
          <Segmented
            label={t("settings.display.density")}
            value={density}
            onChange={(v: Density) => {
              prefs.setDensity(v);
              setDensity(v);
            }}
            options={[
              { value: "comfortable", label: t("settings.display.comfortable") },
              { value: "compact", label: t("settings.display.compact") },
            ]}
          />
          <p className="field-hint">{t("settings.display.compactHint")}</p>
        </div>
        <div className="-mx-4 -mb-4 border-t border-line">
          <Switch
            checked={contrast}
            onChange={(v) => {
              prefs.setHighContrast(v);
              setContrast(v);
            }}
            label={t("settings.display.contrast")}
            description={t("settings.display.contrastBody")}
          />
        </div>
      </div>
    </Section>
  );
}

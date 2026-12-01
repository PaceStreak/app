import { useConfirm } from "../../components/Confirm";
import { loadChunk } from "../../lib/chunks";
import { unsentCount } from "../../lib/db";
import { Link, useParams } from "react-router";
import {
  Bell,
  Buildings,
  DeviceMobile,
  Export,
  Info,
  Lock,
  Palette,
  ShieldCheck,
  SignOut,
  Sneaker,
  Target,
  UserCircle,
} from "../../components/phosphor";
import { Suspense, lazy, type ComponentType } from "react";
import { List, Loading, PageHeader, RowLink } from "../../components/ui";
import { useSession } from "../../lib/session";
import { t, type MessageKey } from "../../lib/i18n";
import { rich } from "../../lib/i18n-rich";

// Each section is its own chunk: the list itself needs none of them, and one
// section (Security, with its QR encoder) used to make every visit to
// /settings download all eleven.
const section = <K extends string>(load: () => Promise<Record<K, ComponentType>>, name: K) =>
  lazy(() => loadChunk(load).then((m) => ({ default: m[name] })));
const About = section(() => import("./AppSettings"), "About");
const AppSection = section(() => import("./AppSettings"), "AppSection");
const Appearance = section(() => import("./AppSettings"), "Appearance");
const Data = section(() => import("./Data"), "Data");
const GearSettings = section(() => import("./GearSettings"), "GearSettings");
const GymSettings = section(() => import("./GymSettings"), "GymSettings");
const NotificationSettings = section(() => import("./NotificationSettings"), "NotificationSettings");
const Privacy = section(() => import("./Privacy"), "Privacy");
const ProfileSettings = section(() => import("./ProfileSettings"), "ProfileSettings");
const Security = section(() => import("./Security"), "Security");
const Training = section(() => import("./Training"), "Training");

const SECTIONS = {
  profile: { title: "settings.section.profile", icon: UserCircle, Component: ProfileSettings },
  training: { title: "settings.section.training", icon: Target, Component: Training },
  gear: { title: "settings.section.gear", icon: Sneaker, Component: GearSettings },
  gyms: { title: "settings.section.gyms", icon: Buildings, Component: GymSettings },
  privacy: { title: "settings.section.privacy", icon: Lock, Component: Privacy },
  notifications: { title: "settings.section.notifications", icon: Bell, Component: NotificationSettings },
  security: { title: "settings.section.security", icon: ShieldCheck, Component: Security },
  data: { title: "settings.section.data", icon: Export, Component: Data },
  appearance: { title: "settings.section.appearance", icon: Palette, Component: Appearance },
  app: { title: "settings.section.app", icon: DeviceMobile, Component: AppSection },
  about: { title: "settings.section.about", icon: Info, Component: About },
} as const satisfies Record<string, { title: MessageKey; icon: unknown; Component: unknown }>;

export default function Settings() {
  const { section } = useParams();
  const { signOut, me } = useSession();
  const [confirmSheet, ask] = useConfirm();
  const current = section ? SECTIONS[section as keyof typeof SECTIONS] : null;
  if (current) {
    return (
      <div>
        <PageHeader title={t(current.title)} back="/settings" />
        <Suspense fallback={<Loading />}>
          <current.Component />
        </Suspense>
      </div>
    );
  }
  return (
    <div>
      <PageHeader title={t("settings.title")} back="/you" subtitle={me?.user.email} />
      <List>
        {Object.entries(SECTIONS).map(([id, s]) => (
          <RowLink key={id} to={`/settings/${id}`} icon={<s.icon size={20} />} title={t(s.title)} />
        ))}
      </List>
      <button
        type="button"
        className="btn btn-secondary mt-6 w-full"
        onClick={async () => {
          const unsent = await unsentCount();
          if (
            unsent &&
            !(await ask({
              title: t("settings.signOut.unsentTitle"),
              body: t("settings.signOut.unsentBody", { count: unsent, n: String(unsent) }),
              confirm: t("settings.signOut.button"),
            }))
          )
            return;
          await signOut();
        }}
      >
        <SignOut size={18} /> {t("settings.signOut.button")}
      </button>
      <p className="mt-6 text-center text-xs text-dim">
        {rich("settings.footer", {
          about: (text) => <Link to="/settings/about" className="underline">{text}</Link>,
          source: (text) => (
            <a href="https://github.com/PaceStreak" target="_blank" rel="noopener" className="underline">
              {text}
            </a>
          ),
        })}
      </p>
      {confirmSheet}
    </div>
  );
}

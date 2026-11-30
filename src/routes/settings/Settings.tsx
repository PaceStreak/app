import { useConfirm } from "../../components/Confirm";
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

// Each section is its own chunk: the list itself needs none of them, and one
// section (Security, with its QR encoder) used to make every visit to
// /settings download all eleven.
const section = <K extends string>(load: () => Promise<Record<K, ComponentType>>, name: K) =>
  lazy(() => load().then((m) => ({ default: m[name] })));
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
  profile: { title: "Profile", icon: UserCircle, Component: ProfileSettings },
  training: { title: "Training", icon: Target, Component: Training },
  gear: { title: "Gear", icon: Sneaker, Component: GearSettings },
  gyms: { title: "Gyms", icon: Buildings, Component: GymSettings },
  privacy: { title: "Privacy", icon: Lock, Component: Privacy },
  notifications: { title: "Notifications", icon: Bell, Component: NotificationSettings },
  security: { title: "Security", icon: ShieldCheck, Component: Security },
  data: { title: "Your data", icon: Export, Component: Data },
  appearance: { title: "Appearance and feel", icon: Palette, Component: Appearance },
  app: { title: "App", icon: DeviceMobile, Component: AppSection },
  about: { title: "About", icon: Info, Component: About },
} as const;

export default function Settings() {
  const { section } = useParams();
  const { signOut, me } = useSession();
  const [confirmSheet, ask] = useConfirm();
  const current = section ? SECTIONS[section as keyof typeof SECTIONS] : null;
  if (current) {
    return (
      <div>
        <PageHeader title={current.title} back="/settings" />
        <Suspense fallback={<Loading />}>
          <current.Component />
        </Suspense>
      </div>
    );
  }
  return (
    <div>
      <PageHeader title="Settings" back="/you" subtitle={me?.user.email} />
      <List>
        {Object.entries(SECTIONS).map(([id, s]) => (
          <RowLink key={id} to={`/settings/${id}`} icon={<s.icon size={20} />} title={s.title} />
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
              title: "Some changes haven't synced",
              body: `${unsent} change${unsent === 1 ? "" : "s"} will stay on this device and upload the next time you sign in here. Sign in on another device first and they won't be there yet.`,
              confirm: "Sign out",
            }))
          )
            return;
          await signOut();
        }}
      >
        <SignOut size={18} /> Sign out
      </button>
      <p className="mt-6 text-center text-xs text-dim">
        <Link to="/settings/about" className="underline">PaceStreak</Link> ·{" "}
        <a href="https://github.com/PaceStreak" target="_blank" rel="noopener" className="underline">
          open source
        </a>
        , AGPL-3.0
      </p>
      {confirmSheet}
    </div>
  );
}

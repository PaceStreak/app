import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import {
  Barbell,
  BookOpenText,
  Lightbulb,
  MagnifyingGlass,
  Trash,
  ForkKnife,
  CalendarBlank,
  ChartLineUp,
  Gear,
  ListBullets,
  Medal,
  Scales,
  ShieldCheck,
  Sparkle,
  Trophy,
  UsersThree,
  Wrench,
  CalendarCheck,
} from "../components/phosphor";
import { personName } from "../components/social";
import { Avatar, List, RowLink, Section } from "../components/ui";
import { useStats } from "../lib/queries";
import { api } from "../lib/api";
import { t } from "../lib/i18n";
import { useMe } from "../lib/session";

export default function You() {
  const me = useMe();
  const stats = useStats().data;
  // Only coaches see the Coaching row; for everyone else this is an empty list.
  const coaching = useQuery({ queryKey: ["coaching"], queryFn: () => api<{ groups: unknown[] }>("/coaching"), staleTime: 300_000 });
  const main = stats?.chains[0];
  const staff = me.user.role !== "user";
  const name = me.profile.display_name || me.profile.handle || t("nav.you");
  return (
    <div className="pt-6">
      <Link to={me.profile.handle ? `/u/${me.profile.handle}` : "/settings/profile"} className="press flex items-center gap-4">
        <Avatar name={personName({ display_name: me.profile.display_name, handle: me.profile.handle ?? "" })} hue={me.profile.avatar_hue} size={64} />
        <div className="min-w-0">
          <h1 className="truncate text-2xl font-semibold tracking-tight">{name}</h1>
          <p className="text-muted wrap-anywhere">@{me.profile.handle} · {t("you.publicProfile")}</p>
        </div>
      </Link>

      {stats && (
        <div className="mt-6 grid grid-cols-3 gap-2">
          <div className="card p-4">
            <p className="text-sm text-dim">{t("social.boards.streak")}</p>
            <p className="num mt-1 text-2xl font-semibold">{main?.current ?? 0}<span className="text-sm text-dim"> {t("you.wk")}</span></p>
          </div>
          <div className="card p-4">
            <p className="text-sm text-dim">{t("you.best")}</p>
            <p className="num mt-1 text-2xl font-semibold">{main?.longest ?? 0}<span className="text-sm text-dim"> {t("you.wk")}</span></p>
          </div>
          {stats.gamification_enabled ? (
            <Link to="/progress/xp" className="card press p-4">
              <p className="text-sm text-dim">{t("you.level")}</p>
              <p className="num mt-1 text-2xl font-semibold">{stats.level.level}</p>
            </Link>
          ) : (
            <div className="card p-4">
              <p className="text-sm text-dim">{t("you.days")}</p>
              <p className="num mt-1 text-2xl font-semibold">{stats.totals.active_days}</p>
            </div>
          )}
        </div>
      )}

      {/* Two independent columns on a wide screen, not grid rows: a row is as
          tall as its tallest section, which left a hole under Training. */}
      <div className="lg:flex lg:items-start lg:gap-6">
      <div className="min-w-0 lg:flex-1">
      <Section title={t("shell.nav.training")}>
        <List>
          <RowLink to="/habits" icon={<Sparkle size={20} />} title={t("shell.nav.habits")} detail={stats?.habits?.count ? t("you.habitsTracked", { count: String(stats.habits.count) }) : t("you.habitsHint")} />
          <RowLink to="/history" icon={<CalendarBlank size={20} />} title={t("shell.nav.sessions")} detail={stats ? t("you.sessionsLogged", { count: String(stats.totals.sessions) }) : undefined} />
          <RowLink to="/plans" icon={<CalendarCheck size={20} />} title={t("you.plans")} />
          <RowLink to="/routines" icon={<ListBullets size={20} />} title={t("shell.nav.routines")} />
          <RowLink to="/exercises" icon={<Barbell size={20} />} title={t("shell.nav.exercises")} />
          <RowLink to="/tools" icon={<Wrench size={20} />} title={t("nav.tools")} detail={t("you.toolsDetail")} />
        </List>
      </Section>
      <Section title={t("you.together")}>
        <List>
          <RowLink to="/feed" icon={<UsersThree size={20} />} title={t("social.nav.feed")} detail={t("you.feedDetail")} />
          <RowLink to="/people" icon={<UsersThree size={20} />} title={t("social.findPeople")} />
          <RowLink to="/groups" icon={<UsersThree size={20} />} title={t("social.nav.groups")} />
          {coaching.data && coaching.data.groups.length > 0 && <RowLink to="/coaching" icon={<UsersThree size={20} />} title={t("social.coaching.title")} detail={t("you.coachingDetail")} />}
          <RowLink to="/challenges" icon={<Trophy size={20} />} title={t("social.nav.challenges")} />
          <RowLink to="/leaderboards" icon={<Medal size={20} />} title={t("nav.leaderboards")} />
        </List>
      </Section>
      </div>
      <div className="min-w-0 lg:flex-1">
      <Section title={t("nav.progress")}>
        <List>
          <RowLink to="/progress" icon={<ChartLineUp size={20} />} title={t("you.progress")} />
          <RowLink to="/records" icon={<Trophy size={20} />} title={t("you.records")} />
          <RowLink to="/achievements" icon={<Medal size={20} />} title={t("you.achievements")} />
          {stats?.gamification_enabled && <RowLink to="/progress/xp" icon={<Sparkle size={20} />} title={t("you.xp")} />}
          <RowLink to="/body" icon={<Scales size={20} />} title={t("you.body")} detail={t("you.private")} />
          <RowLink to="/search" icon={<MagnifyingGlass size={20} />} title={t("search.title")} detail={t("search.placeholder")} />
          <RowLink to="/insights" icon={<Lightbulb size={20} />} title={t("you.insights")} detail={t("you.insightsDetail")} />
          <RowLink to="/journal" icon={<BookOpenText size={20} />} title={t("you.journal")} detail={t("you.journalDetail")} />
          <RowLink to="/food" icon={<ForkKnife size={20} />} title={t("you.food")} detail={t("you.foodDetail")} />
        </List>
      </Section>
      <Section title={t("you.account")}>
        <List>
          <RowLink to="/settings" icon={<Gear size={20} />} title={t("nav.settings")} />
          <RowLink to="/trash" icon={<Trash size={20} />} title={t("you.trash")} detail={t("you.trashDetail")} />
          {staff && <RowLink to="/admin" icon={<ShieldCheck size={20} />} title={t("nav.moderation")} />}
        </List>
      </Section>
      </div>
      </div>
    </div>
  );
}

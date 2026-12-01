import { IconContext } from "@phosphor-icons/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { Suspense, lazy, type ReactNode } from "react";
import { Navigate, Outlet, RouterProvider, createBrowserRouter, useLocation } from "react-router";
import { Toaster } from "./components/toast";
import { Shell } from "./shell/Shell";
import { Splash } from "./shell/Splash";
import { queryClient } from "./lib/queries";
import { useEmailCapability } from "./lib/capabilities";
import { SessionProvider, useSession } from "./lib/session";
import Today from "./routes/Today";
import { t } from "./lib/i18n";

const page = (load: Parameters<typeof lazy>[0]) => {
  const Component = lazy(load);
  return (
    <Suspense fallback={<RouteFallback />}>
      <Component />
    </Suspense>
  );
};

function RouteFallback() {
  return (
    <div className="space-y-3 pt-6" role="status" aria-label={t("common.loading")}>
      <div className="skeleton h-9 w-40" />
      <div className="skeleton h-28" />
      <div className="skeleton h-20" />
    </div>
  );
}

/** Signed in and onboarded; otherwise off to login or welcome. */
function RequireSession({ onboarding = false, children }: { onboarding?: boolean; children: ReactNode }) {
  const { status, me } = useSession();
  const location = useLocation();
  if (status === "loading") return <Splash />;
  if (status === "anon") {
    const next = location.pathname + location.search;
    return <Navigate to={`/login${next !== "/" ? `?next=${encodeURIComponent(next)}` : ""}`} replace />;
  }
  if (!onboarding && me?.needs_onboarding) return <Navigate to="/welcome" replace />;
  return <>{children}</>;
}

function PublicOnly({ children }: { children: ReactNode }) {
  const { status, me } = useSession();
  const location = useLocation();
  if (status === "loading") return <Splash />;
  if (status === "ready") {
    // Signing in flips the session to ready before Login's own navigate runs, so honour ?next= here too.
    const next = new URLSearchParams(location.search).get("next");
    const safe = next?.startsWith("/") && !next.startsWith("//") ? next : "/";
    return <Navigate to={me?.needs_onboarding ? "/welcome" : safe} replace />;
  }
  return <>{children}</>;
}

/** Screens that only exist to send or redeem an emailed code: with email off, go where the job is done instead. */
function EmailOnly({ otherwise, children }: { otherwise: string; children: ReactNode }) {
  const on = useEmailCapability();
  if (on === undefined) return <Splash />;
  return on ? <>{children}</> : <Navigate to={otherwise} replace />;
}

const routeError = page(() => import("./routes/RouteError"));

const router = createBrowserRouter([
  {
    // One boundary around everything: any route that throws while rendering
    // gets the friendly screen, and the crash is reported.
    errorElement: routeError,
    children: [
      {
        element: (
          <PublicOnly>
            <Outlet />
          </PublicOnly>
        ),
        children: [
          { path: "/login", element: page(() => import("./routes/auth/Login")) },
          { path: "/signup", element: page(() => import("./routes/auth/Signup")) },
          { path: "/forgot-password", element: <EmailOnly otherwise="/recover">{page(() => import("./routes/auth/ForgotPassword"))}</EmailOnly> },
          { path: "/recover", element: page(() => import("./routes/auth/Recover")) },
        ],
      },
      // Reachable signed in or out: they arrive from an email.
      { path: "/reset-password", element: <EmailOnly otherwise="/recover">{page(() => import("./routes/auth/ResetPassword"))}</EmailOnly> },
      { path: "/verify-email", element: <EmailOnly otherwise="/">{page(() => import("./routes/auth/VerifyEmail"))}</EmailOnly> },
      { path: "/confirm-email", element: <EmailOnly otherwise="/settings/security">{page(() => import("./routes/auth/ConfirmEmail"))}</EmailOnly> },
      { path: "/unsubscribe", element: page(() => import("./routes/auth/Unsubscribe")) },
      {
        path: "/welcome",
        element: <RequireSession onboarding>{page(() => import("./routes/Welcome"))}</RequireSession>,
      },
      {
        element: (
          <RequireSession>
            <Shell />
          </RequireSession>
        ),
        children: [
          { path: "/", element: <Today /> },
          { path: "/log", element: page(() => import("./routes/log/LogPage")) },
          { path: "/workouts/live", element: page(() => import("./routes/log/LiveWorkout")) },
          { path: "/workouts/:id", element: page(() => import("./routes/log/WorkoutDetail")) },
          { path: "/workouts/:id/edit", element: page(() => import("./routes/log/EditWorkout")) },
          { path: "/history", element: page(() => import("./routes/History")) },
          { path: "/progress", element: page(() => import("./routes/progress/Progress")) },
          { path: "/progress/xp", element: page(() => import("./routes/progress/Xp")) },
          { path: "/recap", element: page(() => import("./routes/Recap")) },
          { path: "/recap/month", element: page(() => import("./routes/MonthRecap")) },
          { path: "/records", element: page(() => import("./routes/progress/Records")) },
          { path: "/records/history", element: page(() => import("./routes/progress/RecordHistory")) },
          { path: "/review", element: page(() => import("./routes/Review")) },
          { path: "/achievements", element: page(() => import("./routes/progress/Achievements")) },
          { path: "/body", element: page(() => import("./routes/progress/Body")) },
          { path: "/food", element: page(() => import("./routes/progress/Food")) },
          { path: "/journal", element: page(() => import("./routes/Journal")) },
          { path: "/insights", element: page(() => import("./routes/Insights")) },
          { path: "/search", element: page(() => import("./routes/Search")) },
          { path: "/trash", element: page(() => import("./routes/Trash")) },
          { path: "/day/:date", element: page(() => import("./routes/Day")) },
          { path: "/share", element: page(() => import("./routes/Share")) },
          { path: "/habits", element: page(() => import("./routes/habits/Habits")) },
          { path: "/habits/:id", element: page(() => import("./routes/habits/HabitDetail")) },
          { path: "/exercises", element: page(() => import("./routes/library/Exercises")) },
          { path: "/exercises/:id", element: page(() => import("./routes/library/ExerciseDetail")) },
          { path: "/routines", element: page(() => import("./routes/library/Routines")) },
          { path: "/plans", element: page(() => import("./routes/plans/Plans")) },
          { path: "/plans/:id", element: page(() => import("./routes/plans/PlanDetail")) },
          { path: "/routines/:id", element: page(() => import("./routes/library/RoutineEditor")) },
          { path: "/feed", element: page(() => import("./routes/social/Feed")) },
          { path: "/feed/:id", element: page(() => import("./routes/social/EventDetail")) },
          { path: "/people", element: page(() => import("./routes/social/People")) },
          { path: "/u/:handle", element: page(() => import("./routes/social/Profile")) },
          { path: "/u/:handle/:list", element: page(() => import("./routes/social/FollowList")) },
          { path: "/groups", element: page(() => import("./routes/social/Groups")) },
          { path: "/coaching", element: page(() => import("./routes/social/Coaching")) },
          { path: "/buddies", element: page(() => import("./routes/social/Buddies")) },
          { path: "/groups/:id", element: page(() => import("./routes/social/GroupDetail")) },
          { path: "/challenges", element: page(() => import("./routes/social/Challenges")) },
          { path: "/challenges/:id", element: page(() => import("./routes/social/ChallengeDetail")) },
          { path: "/leaderboards", element: page(() => import("./routes/social/Leaderboards")) },
          { path: "/notifications", element: page(() => import("./routes/Notifications")) },
          { path: "/you", element: page(() => import("./routes/You")) },
          { path: "/settings", element: page(() => import("./routes/settings/Settings")) },
          { path: "/settings/:section", element: page(() => import("./routes/settings/Settings")) },
          { path: "/tools", element: page(() => import("./routes/Tools")) },
          { path: "/admin", element: page(() => import("./routes/Admin")) },
          { path: "*", element: page(() => import("./routes/NotFound")) },
        ],
      },
    ],
  },
]);

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <IconContext.Provider value={{ size: 20, weight: "regular", mirrored: false }}>
        <SessionProvider>
          <RouterProvider router={router} />
          <Toaster />
        </SessionProvider>
      </IconContext.Provider>
    </QueryClientProvider>
  );
}

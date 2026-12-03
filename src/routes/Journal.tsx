import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { MOODS, MoodPicker, saveJournal, useJournal } from "../components/Mood";
import { CaretLeft, CaretRight, Lock } from "../components/phosphor";
import { toast } from "../components/toast";
import { ErrorState, Field, Loading, PageHeader, Section } from "../components/ui";
import { api, errorText } from "../lib/api";
import { addDays, fmtMonthDay, localToday } from "../lib/dates";
import { useMe } from "../lib/session";
import { t, type MessageKey } from "../lib/i18n";
import { rich } from "../lib/i18n-rich";
import type { JournalDay } from "../lib/types";

const MONTHS: MessageKey[] = [
  "journal.month.jan",
  "journal.month.feb",
  "journal.month.mar",
  "journal.month.apr",
  "journal.month.may",
  "journal.month.jun",
  "journal.month.jul",
  "journal.month.aug",
  "journal.month.sep",
  "journal.month.oct",
  "journal.month.nov",
  "journal.month.dec",
];

export default function Journal() {
  const me = useMe();
  const today = localToday(me.profile.timezone);
  const q = useJournal();
  const [day, setDay] = useState(today);
  const [mood, setMood] = useState<number | null>(null);
  const entry = q.data?.find((j) => j.date === day);
  const [note, setNote] = useState("");
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const found = useQuery({
    queryKey: ["journal", "search", search],
    queryFn: () => {
      return api<JournalDay[]>(`/journal?days=1100&q=${encodeURIComponent(search)}`);
    },
    enabled: search.trim().length >= 2,
  });

  useEffect(() => {
    setMood(entry?.mood ?? null);
    setNote(entry?.note ?? "");
  }, [entry?.mood, entry?.note, day]);

  const save = async (nextMood = mood) => {
    setBusy(true);
    try {
      const result = await saveJournal(day, nextMood, note.trim() || null);
      toast.success(result === "queued" ? t("journal.queued") : t("journal.saved"));
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const byDate = new Map((q.data ?? []).map((j) => [j.date, j]));
  const year = Number(today.slice(0, 4));
  const earliest = addDays(today, -60);

  return (
    <div>
      <PageHeader
        title={t("journal.title")}
        back="/you"
        subtitle={
          <span className="inline-flex items-center gap-1.5">
            <Lock size={14} aria-hidden /> {t("journal.private")}
          </span>
        }
      />

      <Section
        title={day === today ? t("nav.today") : fmtMonthDay(day)}
        action={
          <div className="flex items-center gap-1">
            {/* The pixels show this year only; early in January, last
                year's days in the window are reached from here. */}
            <button type="button" className="btn btn-ghost btn-icon btn-sm" aria-label={t("journal.prevDay")} disabled={day <= earliest} onClick={() => setDay(addDays(day, -1))}>
              <CaretLeft size={18} />
            </button>
            <button type="button" className="btn btn-ghost btn-icon btn-sm" aria-label={t("journal.nextDay")} disabled={day >= today} onClick={() => setDay(addDays(day, 1))}>
              <CaretRight size={18} />
            </button>
            <Link to={`/day/${day}`} className="ml-1 text-sm font-semibold text-accent-text">
              {t("journal.everything")}
            </Link>
          </div>
        }
      >
        <div className="card space-y-4 p-4">
          <MoodPicker
            day={day}
            value={mood}
            onPick={(m) => {
              const next = m === mood ? null : m;
              setMood(next);
              void save(next);
            }}
          />
          <div>
            <label className="field-label" htmlFor="journal-note">
              {t("journal.noteLabel")}
            </label>
            <textarea id="journal-note" className="input min-h-24" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <button type="button" className="btn btn-primary w-full" disabled={busy || (note.trim() || null) === (entry?.note ?? null)} onClick={() => void save()}>
            {t("journal.saveNote")}
          </button>
        </div>
      </Section>

      <Section title={t("journal.pixels", { year: String(year) })}>
        {!q.data ? (
          <Loading />
        ) : (
          <div className="card overflow-x-auto p-4">
            <table className="w-full border-separate border-spacing-[3px]">
              <caption className="sr-only">{t("journal.pixelsCaption")}</caption>
              <tbody>
                {MONTHS.map((month, m) => {
                  const name = t(month);
                  const days = new Date(Date.UTC(year, m + 1, 0)).getUTCDate();
                  return (
                    <tr key={name}>
                      <th scope="row" className="pr-2 text-left text-xs font-normal text-dim">
                        {name}
                      </th>
                      {Array.from({ length: 31 }, (_, i) => {
                        if (i >= days) return <td key={i} />;
                        const date = `${year}-${String(m + 1).padStart(2, "0")}-${String(i + 1).padStart(2, "0")}`;
                        const j = byDate.get(date);
                        const editable = date <= today && date >= earliest;
                        const tone = MOODS.find((x) => x.value === j?.mood);
                        const label = t("journal.cell", { date: fmtMonthDay(date), state: tone ? tone.label : j?.note ? t("journal.noteOnly") : t("journal.nothing") });
                        return (
                          <td key={i} className="p-0">
                            <button
                              type="button"
                              title={label}
                              aria-label={label}
                              disabled={!editable}
                              onClick={() => setDay(date)}
                              className={`block aspect-square w-full min-w-2 rounded-[3px] ${tone ? tone.cell : date <= today ? "bg-surface-2" : "bg-surface-2/40"} ${date === day ? "ring-2 ring-ink" : ""}`}
                            />
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="mt-3 flex flex-wrap gap-3 text-xs text-dim">
              {MOODS.map((m) => (
                <span key={m.value} className="inline-flex items-center gap-1">
                  <span className={`inline-block size-3 rounded-[3px] ${m.cell}`} aria-hidden /> {m.label}
                </span>
              ))}
            </p>
          </div>
        )}
      </Section>

      <Section title={t("journal.search")}>
        <Field label={t("journal.searchLabel")} value={search} onChange={(e) => setSearch(e.target.value)} />
        {search.trim().length >= 2 && (
          <ul className="card mt-3 divide-y divide-line">
            {(found.data ?? []).slice().reverse().map((j) => (
              <li key={j.date} className="px-4 py-3">
                <p className="text-sm text-dim">
                  {fmtMonthDay(j.date)} {MOODS.find((m) => m.value === j.mood)?.emoji ?? ""}
                </p>
                <p className="whitespace-pre-line">{j.note}</p>
              </li>
            ))}
            {found.data?.length === 0 && <li className="px-4 py-3 text-sm text-dim">{t("journal.noMatch")}</li>}
          </ul>
        )}
      </Section>

      <p className="mt-8 text-center text-sm text-dim">
        {rich("journal.feeds", {
          insights: (text) => (
            <Link to="/insights" className="underline">
              {text}
            </Link>
          ),
        })}
      </p>
    </div>
  );
}

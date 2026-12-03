import { useQuery } from "@tanstack/react-query";
import { toast } from "./toast";
import { t } from "../lib/i18n";
import { api, errorText, NetworkError } from "../lib/api";
import { queryClient } from "../lib/queries";
import { sendOrQueue } from "../lib/requests";
import type { JournalDay } from "../lib/types";

// Labels are getters so they're read in the current language, not frozen at load.
export const MOODS = [
  { value: 1, emoji: "😞", get label() { return t("today.mood.1"); }, cell: "bg-flame/80" },
  { value: 2, emoji: "😕", get label() { return t("today.mood.2"); }, cell: "bg-flame/40" },
  { value: 3, emoji: "😐", get label() { return t("today.mood.3"); }, cell: "bg-surface-3" },
  { value: 4, emoji: "🙂", get label() { return t("today.mood.4"); }, cell: "bg-accent/50" },
  { value: 5, emoji: "😄", get label() { return t("today.mood.5"); }, cell: "bg-accent" },
];

/** Save a day's mood and note; both empty clears it. Queues when offline. */
export async function saveJournal(day: string, mood: number | null, note: string | null) {
  const result = await sendOrQueue(`/journal/${day}`, "PUT", { mood, note });
  await queryClient.invalidateQueries({ queryKey: ["journal"] });
  return result;
}

/**
 * Add text to a day's note, keeping the mood and what's already written:
 * PUT replaces the whole day, and nothing it replaces goes to the trash.
 * With no signal it builds on the copy this device holds; with no copy
 * either it doesn't guess, and the failure says so.
 */
export async function addToJournal(day: string, text: string) {
  let entry: JournalDay | null | undefined;
  try {
    entry = (await api<JournalDay[]>("/journal?days=1")).find((j) => j.date === day) ?? null;
  } catch (err) {
    if (!(err instanceof NetworkError)) throw err;
    const held = queryClient.getQueriesData<JournalDay[]>({ queryKey: ["journal"] }).filter(([, data]) => data);
    if (!held.length) throw err;
    entry = held.flatMap(([, data]) => data ?? []).find((j) => j.date === day) ?? null;
  }
  const before = entry?.note?.trim() ?? "";
  const note = (before ? `${before}\n\n${text.trim()}` : text.trim()).slice(0, JOURNAL_NOTE_MAX);
  return saveJournal(day, entry?.mood ?? null, note);
}

/** The API's longest note (insights/schemas.ts JournalIn). */
const JOURNAL_NOTE_MAX = 1000;

/** One tap for today's mood, for the Today screen. */
export function MoodPicker({ day, value, onPick }: { day: string; value: number | null; onPick?: (mood: number) => void }) {
  return (
    <div className="flex justify-between gap-1" role="group" aria-label={t("today.mood.label")}>
      {MOODS.map((m) => (
        <button
          key={m.value}
          type="button"
          className={`press flex flex-1 flex-col items-center rounded-lg py-2 ${value === m.value ? "bg-accent-soft ring-1 ring-accent" : "hover:bg-surface-2"}`}
          aria-pressed={value === m.value}
          onClick={() => onPick?.(m.value)}
          data-day={day}
        >
          <span className="text-2xl" aria-hidden>
            {m.emoji}
          </span>
          <span className="text-xs text-dim">{m.label}</span>
        </button>
      ))}
    </div>
  );
}

export function useJournal(days = 366) {
  return useQuery({ queryKey: ["journal", days], queryFn: () => api<JournalDay[]>(`/journal?days=${days}`) });
}


/** Today's mood in one tap, on the Today screen, until it's been given. */
export function MoodToday({ today }: { today: string }) {
  const q = useJournal(1);
  if (!q.data || q.data.some((j) => j.date === today && j.mood != null)) return null;
  return (
    <div className="card mt-4 p-4">
      <p className="mb-2 font-semibold">{t("today.mood.prompt")}</p>
      <MoodPicker
        day={today}
        value={null}
        onPick={(mood) =>
          void saveJournal(today, mood, q.data?.find((j) => j.date === today)?.note ?? null).catch((err) => toast.error(errorText(err)))
        }
      />
    </div>
  );
}

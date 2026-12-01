import { useEffect, useMemo, useRef, useState } from "react";
import { errorText } from "../lib/api";
import { fmtMonthDay } from "../lib/dates";
import type { Photo } from "../lib/db";
import { addPhoto, deletePhoto, listPhotos, startPhotoBackup, stopPhotoBackup, syncPhotos } from "../lib/photos";
import { prefs } from "../lib/prefs";
import { useConfirm } from "./Confirm";
import { Camera, CloudCheck, Trash } from "./phosphor";
import { Sheet } from "./Sheet";
import { toast } from "./toast";
import { Segmented, Switch } from "./ui";
import { t, type MessageKey } from "../lib/i18n";

const POSES: { value: Photo["pose"]; label: MessageKey; word: MessageKey }[] = [
  { value: "front", label: "body.photos.pose.front", word: "body.photos.pose.frontWord" },
  { value: "side", label: "body.photos.pose.side", word: "body.photos.pose.sideWord" },
  { value: "back", label: "body.photos.pose.back", word: "body.photos.pose.backWord" },
];
/** The pose as a lowercase word inside a sentence: "Add a front photo". */
const poseWord = (pose: Photo["pose"]) => {
  const known = POSES.find((p) => p.value === pose);
  return known ? t(known.word) : pose;
};

/** Object URLs for photo blobs, revoked when the list changes or on unmount. */
function useUrls(photos: Photo[]) {
  const urls = useMemo(() => new Map(photos.map((p) => [p.id, URL.createObjectURL(p.blob)])), [photos]);
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls]);
  return urls;
}

/**
 * Progress photos. Taken or picked here, stored in this browser's own storage
 * and compared side by side with a slider. Backup to the account is opt-in:
 * with it on they follow you to another phone and survive clearing the
 * browser; with it off they never leave this one. Both are said plainly.
 */
export function ProgressPhotos({ today }: { today: string }) {
  const [photos, setPhotos] = useState<Photo[] | null>(null);
  const [pose, setPose] = useState<Photo["pose"]>("front");
  const [compare, setCompare] = useState<[string, string] | null>(null);
  const [split, setSplit] = useState(50);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const urls = useUrls(photos ?? []);
  const [backup, setBackup] = useState(prefs.photoBackup);
  const [syncing, setSyncing] = useState(false);
  const [confirmSheet, ask] = useConfirm();

  const reload = () => void listPhotos().then(setPhotos);
  const sync = async (quiet = true) => {
    setSyncing(true);
    try {
      await syncPhotos();
      setBackup(prefs.photoBackup());
    } catch (err) {
      if (!quiet) toast.error(errorText(err));
    } finally {
      setSyncing(false);
      reload();
    }
  };
  useEffect(() => {
    reload();
    void sync();
  }, []);

  const toggleBackup = async (on: boolean) => {
    if (on) {
      try {
        await startPhotoBackup();
      } catch (err) {
        toast.error(errorText(err));
        return;
      }
      setBackup(true);
      await sync(false);
      toast.success(t("body.photos.backedUp"));
      return;
    }
    if (!(await ask({ title: t("body.photos.off.title"), body: t("body.photos.off.body"), confirm: t("body.photos.off.confirm"), danger: true }))) return;
    try {
      await stopPhotoBackup();
      setBackup(false);
      reload();
    } catch (err) {
      toast.error(errorText(err));
    }
  };

  const forPose = (photos ?? []).filter((p) => p.pose === pose);

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      await addPhoto(file, today, pose);
      reload();
    } catch {
      toast.error(t("body.photos.unreadable"));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  };

  const remove = async (id: string) => {
    await deletePhoto(id);
    setCompare(null);
    reload();
  };

  const [a, b] = compare ? compare.map((id) => (photos ?? []).find((p) => p.id === id)) : [undefined, undefined];

  return (
    <div className="card space-y-4 p-4">
      <div className="-mx-4 -mt-1 border-b border-line pb-1">
        <Switch
          checked={backup}
          disabled={syncing}
          onChange={(on) => void toggleBackup(on)}
          label={
            <span className="flex items-center gap-2">
              {t("body.photos.backup")} {backup && <CloudCheck size={16} className="text-accent-text" aria-hidden />}
            </span>
          }
          description={
            backup
              ? syncing
                ? t("body.photos.backupOnSyncing")
                : t("body.photos.backupOn")
              : t("body.photos.backupOff")
          }
        />
      </div>
      <p className="text-xs text-dim">{t("body.photos.location")}</p>
      <Segmented label={t("body.photos.pose")} value={pose} onChange={setPose} options={POSES.map((p) => ({ value: p.value, label: t(p.label) }))} />
      <input ref={input} type="file" accept="image/*" capture="environment" className="sr-only" id="photo-input" onChange={(e) => void onFile(e.target.files?.[0])} />
      <label htmlFor="photo-input" className={`btn btn-secondary w-full ${busy ? "pointer-events-none opacity-60" : ""}`}>
        <Camera size={18} /> {t("body.photos.add", { pose: poseWord(pose) })}
      </label>
      {forPose.length > 0 && (
        <>
          <ul className="grid grid-cols-3 gap-2" aria-label={t("body.photos.list", { pose: poseWord(pose) })}>
            {forPose.map((p, i) => (
              <li key={p.id} className="relative">
                <button
                  type="button"
                  className="press block w-full overflow-hidden rounded-md"
                  aria-label={forPose.length > 1 ? t("body.photos.compareBefore", { date: fmtMonthDay(p.date) }) : t("body.photos.compareItself", { date: fmtMonthDay(p.date) })}
                  onClick={() => {
                    const other = forPose[i + 1] ?? forPose[i - 1] ?? p;
                    setSplit(50);
                    const [older, newer] = other.date <= p.date ? [other, p] : [p, other];
                    setCompare([older.id, newer.id]);
                  }}
                >
                  <img src={urls.get(p.id)} alt="" className="aspect-[3/4] w-full object-cover" />
                </button>
                <span className="num pointer-events-none absolute bottom-1 left-1 rounded-md bg-bg/80 px-1.5 text-xs">{fmtMonthDay(p.date)}</span>
              </li>
            ))}
          </ul>
          {forPose.length > 1 && <p className="text-xs text-dim">{t("body.photos.tapHint")}</p>}
        </>
      )}

      <Sheet open={compare !== null} onClose={() => setCompare(null)} title={t("body.photos.compare")} size="full">
        {a && b && (
          <div>
            <div className="flex gap-2">
              {[a, b].map((p, i) => (
                <select
                  key={i}
                  className="input flex-1"
                  aria-label={i === 0 ? t("body.photos.earlier") : t("body.photos.later")}
                  value={p.id}
                  onChange={(e) => setCompare((c) => (c ? ((i === 0 ? [e.target.value, c[1]] : [c[0], e.target.value]) as [string, string]) : c))}
                >
                  {(photos ?? []).filter((x) => x.pose === a.pose).map((x) => (
                    <option key={x.id} value={x.id}>{fmtMonthDay(x.date)}</option>
                  ))}
                </select>
              ))}
            </div>
            <div className="relative mt-3 overflow-hidden rounded-md bg-surface-2">
              <img src={urls.get(b.id)} alt={t("body.photos.alt", { pose: poseWord(b.pose), date: fmtMonthDay(b.date) })} className="block aspect-[3/4] w-full object-cover" />
              <img
                src={urls.get(a.id)}
                alt={t("body.photos.alt", { pose: poseWord(a.pose), date: fmtMonthDay(a.date) })}
                className="absolute inset-0 block aspect-[3/4] w-full object-cover"
                style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }}
              />
              <span className="pointer-events-none absolute inset-y-0 w-0.5 bg-ink/80" style={{ left: `${split}%` }} aria-hidden />
              <span className="num absolute top-2 left-2 rounded-md bg-bg/80 px-1.5 text-xs">{fmtMonthDay(a.date)}</span>
              <span className="num absolute top-2 right-2 rounded-md bg-bg/80 px-1.5 text-xs">{fmtMonthDay(b.date)}</span>
            </div>
            <input type="range" min={0} max={100} value={split} onChange={(e) => setSplit(Number(e.target.value))} className="mt-3 w-full" aria-label={t("body.photos.slider")} />
            <div className="mt-4 flex gap-2">
              {[a, b].map((p) => (
                <button key={p.id} type="button" className="btn btn-ghost btn-sm flex-1 text-dim" onClick={() => void remove(p.id)}>
                  <Trash size={16} /> {t("body.photos.delete", { date: fmtMonthDay(p.date) })}
                </button>
              ))}
            </div>
          </div>
        )}
      </Sheet>
      {confirmSheet}
    </div>
  );
}

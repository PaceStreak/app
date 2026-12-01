import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { saveJournal } from "../components/Mood";
import { Barcode, Image as ImageIcon, NotePencil } from "../components/phosphor";
import { toast } from "../components/toast";
import { Empty, PageHeader, Segmented } from "../components/ui";
import { errorText } from "../lib/api";
import { canDetectBarcodes, detectBarcode } from "../lib/barcode";
import { localToday } from "../lib/dates";
import { addPhoto } from "../lib/photos";
import { useMe } from "../lib/session";
import { t } from "../lib/i18n";

const SHARE_CACHE = "pacestreak-share";
type Pose = "front" | "side" | "back";

/** Whatever was shared into the app from the phone's share sheet. The
 * service worker left it in this device's cache; nothing was uploaded. */
export default function Share() {
  const me = useMe();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const today = localToday(me.profile.timezone);
  const [image, setImage] = useState<Blob | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [pose, setPose] = useState<Pose>("front");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let url: string | null = null;
    void (async () => {
      try {
        const cache = await caches.open(SHARE_CACHE);
        const img = await cache.match("/share-target/image");
        const txt = await cache.match("/share-target/text");
        if (img) {
          const blob = await img.blob();
          url = URL.createObjectURL(blob);
          setImage(blob);
          setPreview(url);
        }
        if (txt) setText(await txt.text());
      } finally {
        setLoaded(true);
      }
    })();
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, []);

  const finish = async (to: string) => {
    try {
      await caches.delete(SHARE_CACHE);
    } catch {
      /* best effort; the next share replaces it anyway */
    }
    navigate(to, { replace: true });
  };

  const scan = async () => {
    if (!image) return;
    setBusy(true);
    try {
      const code = await detectBarcode(image);
      if (!code) toast.error(t("share.inbox.noBarcode"));
      else await finish(`/food?barcode=${code}`);
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const savePhoto = async () => {
    if (!image) return;
    setBusy(true);
    try {
      await addPhoto(image, today, pose);
      toast.success(t("share.inbox.photoSaved"), { body: t("share.inbox.photoSavedBody") });
      await finish("/body");
    } catch (err) {
      toast.error(errorText(err));
      setBusy(false);
    }
  };

  const toJournal = async () => {
    if (!text) return;
    setBusy(true);
    try {
      await saveJournal(today, null, text);
      toast.success(t("share.inbox.journalSaved"));
      await finish("/journal");
    } catch (err) {
      toast.error(errorText(err));
      setBusy(false);
    }
  };

  if (loaded && !image && !text) {
    return (
      <div>
        <PageHeader title={t("share.inbox.title")} back="/" />
        <Empty
          title={params.get("error") ? t("share.inbox.failedTitle") : t("share.inbox.emptyTitle")}
          body={
            params.get("error") === "no-worker"
              ? t("share.inbox.noWorker")
              : t("share.inbox.emptyBody")
          }
        />
      </div>
    );
  }

  return (
    <div>
      <PageHeader title={t("share.inbox.sharedTitle")} back="/" subtitle={t("share.inbox.sharedSubtitle")} />
      {preview && <img src={preview} alt={t("share.inbox.photoAlt")} className="card mt-2 max-h-80 w-full object-contain" />}
      {text && <p className="card mt-2 p-4 whitespace-pre-line">{text}</p>}
      <div className="mt-4 space-y-3">
        {image && canDetectBarcodes && (
          <button type="button" className="btn btn-primary w-full" disabled={busy} onClick={() => void scan()}>
            <Barcode size={18} /> {t("share.inbox.barcode")}
          </button>
        )}
        {image && (
          <div className="card space-y-3 p-4">
            <Segmented label={t("share.inbox.pose")} value={pose} onChange={setPose} options={[{ value: "front", label: t("share.inbox.front") }, { value: "side", label: t("share.inbox.side") }, { value: "back", label: t("share.inbox.back") }]} />
            <button type="button" className="btn w-full" disabled={busy} onClick={() => void savePhoto()}>
              <ImageIcon size={18} /> {t("share.inbox.savePhoto")}
            </button>
          </div>
        )}
        {text && (
          <button type="button" className="btn w-full" disabled={busy} onClick={() => void toJournal()}>
            <NotePencil size={18} /> {t("share.inbox.toJournal")}
          </button>
        )}
        <button type="button" className="btn btn-ghost w-full" onClick={() => void finish("/")}>
          {t("share.inbox.discard")}
        </button>
      </div>
    </div>
  );
}

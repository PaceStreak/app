import { useQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { useConfirm } from "../../components/Confirm";
import { Flag, PaperPlaneRight, Trash } from "../../components/phosphor";
import { FeedCard, ReportSheet, personName } from "../../components/social";
import { toast } from "../../components/toast";
import { Avatar, ErrorState, Loading, PageHeader } from "../../components/ui";
import { api, errorText } from "../../lib/api";
import { timeAgo } from "../../lib/dates";
import { t } from "../../lib/i18n";
import type { FeedEvent, Person } from "../../lib/types";

interface CommentRow {
  id: string;
  body: string;
  created_at: string;
  author: Person;
  can_delete: boolean;
  mine: boolean;
}

export default function EventDetail() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const [confirmSheet, ask] = useConfirm();
  const [report, setReport] = useState<{ type: string; id: string; label: string } | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const event = useQuery({ queryKey: ["event", id], queryFn: () => api<FeedEvent>(`/events/${id}`) });
  const comments = useQuery({ queryKey: ["comments", id], queryFn: () => api<CommentRow[]>(`/events/${id}/comments`) });

  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    try {
      await api(`/events/${id}/comments`, { body: { body: text } });
      setText("");
      await comments.refetch();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const removeComment = async (c: CommentRow) => {
    if (!(await ask({ title: t("social.comment.deleteTitle"), confirm: t("social.comment.delete"), danger: true }))) return;
    try {
      await api(`/comments/${c.id}`, { method: "DELETE" });
      await comments.refetch();
    } catch (err) {
      toast.error(errorText(err));
    }
  };

  const removeEvent = async () => {
    if (!(await ask({ title: t("social.post.removeTitle"), body: t("social.post.removeBody"), confirm: t("social.post.remove"), danger: true }))) return;
    try {
      await api(`/events/${id}`, { method: "DELETE" });
      navigate("/feed", { replace: true });
    } catch (err) {
      toast.error(errorText(err));
    }
  };

  if (event.isError) return <ErrorState error={event.error} onRetry={() => void event.refetch()} />;
  const e = event.data;
  return (
    <div>
      <PageHeader
        title={t("social.profile.activity")}
        back
        action={
          e &&
          (e.mine ? (
            <button type="button" className="btn btn-ghost btn-icon text-dim" aria-label={t("social.post.removeLabel")} onClick={removeEvent}>
              <Trash size={20} />
            </button>
          ) : (
            <button type="button" className="btn btn-ghost btn-icon text-dim" aria-label={t("social.profile.report")} onClick={() => setReport({ type: "event", id, label: t("social.post.reportTarget") })}>
              <Flag size={20} />
            </button>
          ))
        }
      />
      {!e ? (
        <Loading rows={2} />
      ) : (
        <>
          <FeedCard e={e} link={false} />
          {e.kudos_by && e.kudos_by.length > 0 && (
            <p className="mt-3 px-1 text-sm text-dim">
              {t("social.post.kudosFrom")}{" "}
              {e.kudos_by.slice(0, 3).map((p, i) => (
                <span key={p.id}>
                  {i > 0 && ", "}
                  <Link to={`/u/${p.handle}`} className="text-muted hover:underline">
                    {personName(p)}
                  </Link>
                </span>
              ))}
              {e.kudos_by.length > 3 ? ` ${t("social.post.kudosMore", { count: String(e.kudos_by.length - 3) })}` : ""}
            </p>
          )}
          <section className="mt-6">
            <h2 className="mb-3 font-semibold">{t("social.comment.title")}</h2>
            <ul className="space-y-3">
              {(comments.data ?? []).map((c) => (
                <li key={c.id} className="flex gap-3">
                  <Link to={`/u/${c.author.handle}`} aria-label={t("social.comment.profile", { name: personName(c.author) })}>
                    <Avatar name={personName(c.author)} hue={c.author.avatar_hue} size={32} />
                  </Link>
                  <div className="min-w-0 flex-1 rounded-md bg-surface px-3.5 py-2.5">
                    <p className="text-sm">
                      <span className="font-semibold">{personName(c.author)}</span> <span className="text-dim">{timeAgo(c.created_at)}</span>
                    </p>
                    {/* Rendered as text. React escapes it; nothing user-written is ever parsed as markup. */}
                    <p className="mt-0.5 break-words whitespace-pre-wrap">{c.body}</p>
                  </div>
                  <div className="flex flex-col">
                    {c.can_delete && (
                      <button type="button" className="btn btn-ghost btn-icon btn-sm text-dim" aria-label={t("social.comment.deleteLabel")} onClick={() => void removeComment(c)}>
                        <Trash size={16} />
                      </button>
                    )}
                    {!c.mine && (
                      <button type="button" className="btn btn-ghost btn-icon btn-sm text-dim" aria-label={t("social.comment.report")} onClick={() => setReport({ type: "comment", id: c.id, label: t("social.comment.reportTarget") })}>
                        <Flag size={16} />
                      </button>
                    )}
                  </div>
                </li>
              ))}
              {comments.data?.length === 0 && <li className="text-sm text-dim">{t("social.comment.none")}</li>}
            </ul>
            <form onSubmit={send} className="sticky bottom-[calc(84px+env(safe-area-inset-bottom))] mt-5 flex gap-2 lg:bottom-4">
              <input className="input" placeholder={t("social.comment.placeholder")} maxLength={280} value={text} onChange={(ev) => setText(ev.target.value)} aria-label={t("social.comment.label")} />
              <button className="btn btn-primary btn-icon shrink-0" disabled={busy || !text.trim()} aria-label={t("social.comment.send")}>
                <PaperPlaneRight size={18} weight="fill" />
              </button>
            </form>
          </section>
        </>
      )}
      <ReportSheet open={report !== null} target={report} onClose={() => setReport(null)} />
      {confirmSheet}
    </div>
  );
}

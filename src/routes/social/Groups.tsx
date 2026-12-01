import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { CaretRight, Plus, UsersThree } from "../../components/phosphor";
import { Sheet } from "../../components/Sheet";
import { toast } from "../../components/toast";
import { Avatar, Empty, ErrorState, Loading, Segmented } from "../../components/ui";
import { api, errorText } from "../../lib/api";
import { t } from "../../lib/i18n";
import { queryClient } from "../../lib/queries";
import type { Group } from "../../lib/types";
import { SocialGate, SocialHeader } from "./SocialNav";

export default function Groups() {
  const q = useQuery({ queryKey: ["groups"], queryFn: () => { return api<Group[]>("/groups"); } });
  const [sheet, setSheet] = useState<"create" | "join" | null>(null);
  return (
    <div>
      <SocialHeader
        title={t("social.nav.groups")}
        action={
          <button type="button" className="btn btn-ghost btn-icon" aria-label={t("social.groups.add")} onClick={() => setSheet("create")}>
            <Plus size={22} />
          </button>
        }
      />
      <SocialGate>
        {q.isError ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : !q.data ? (
          <Loading />
        ) : q.data.length === 0 ? (
          <Empty
            icon={<UsersThree size={26} />}
            title={t("social.groups.emptyTitle")}
            body={t("social.groups.emptyBody")}
            action={
              <div className="flex gap-2">
                <button type="button" className="btn btn-secondary" onClick={() => setSheet("join")}>{t("social.groups.joinCode")}</button>
                <button type="button" className="btn btn-primary" onClick={() => setSheet("create")}>{t("social.groups.start")}</button>
              </div>
            }
          />
        ) : (
          <>
            <div className="card divide-y divide-line overflow-hidden">
              {q.data.map((g) => (
                <Link key={g.id} to={`/groups/${g.id}`} className="press flex items-center gap-3 px-4 py-3.5 hover:bg-surface-2/60">
                  <Avatar name={g.name} hue={g.avatar_hue} size={44} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{g.name}</span>
                    <span className="block text-sm text-dim">
                      {t("social.groups.members", { count: g.member_count })} · {g.kind === "coaching" ? t("social.groups.coaching") : t("social.groups.crew")}
                    </span>
                  </span>
                  <CaretRight size={16} className="text-dim" />
                </Link>
              ))}
            </div>
            <button type="button" className="btn btn-secondary mt-4 w-full" onClick={() => setSheet("join")}>
              {t("social.groups.joinCode")}
            </button>
          </>
        )}
      </SocialGate>
      <GroupSheet mode={sheet} onClose={() => setSheet(null)} onMode={setSheet} />
    </div>
  );
}

function GroupSheet({ mode, onClose, onMode }: { mode: "create" | "join" | null; onClose: () => void; onMode: (m: "create" | "join") => void }) {
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [kind, setKind] = useState<"crew" | "coaching">("crew");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    try {
      const res =
        mode === "create"
          ? await api<Group>("/groups", { body: { name, description: description || null, kind } })
          : await api<{ id: string }>("/groups/join", { body: { code } });
      await queryClient.invalidateQueries({ queryKey: ["groups"] });
      onClose();
      navigate(`/groups/${res.id}`);
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet
      open={mode !== null}
      onClose={onClose}
      title={mode === "join" ? t("social.groups.joinTitle") : t("social.groups.newTitle")}
      footer={
        <button type="button" className="btn btn-primary w-full" disabled={busy || (mode === "create" ? name.trim().length < 2 : code.trim().length < 4)} onClick={submit}>
          {mode === "join" ? t("social.groups.join") : t("social.groups.create")}
        </button>
      }
    >
      <Segmented label={t("social.groups.createOrJoin")} value={mode ?? "create"} onChange={onMode} options={[{ value: "create", label: t("social.groups.createTab") }, { value: "join", label: t("social.groups.join") }]} />
      {mode === "join" ? (
        <div className="mt-5">
          <label className="field-label" htmlFor="g-code">{t("social.groups.code")}</label>
          <input id="g-code" className="input num tracking-[0.2em] lowercase" value={code} onChange={(e) => setCode(e.target.value.toLowerCase().replace(/[^a-z0-9]/g, ""))} maxLength={16} autoCapitalize="none" placeholder={t("social.groups.codePlaceholder")} />
          <p className="field-hint">{t("social.groups.codeHint")}</p>
        </div>
      ) : (
        <div className="mt-5 space-y-4">
          <div>
            <label className="field-label" htmlFor="g-name">{t("social.groups.name")}</label>
            <input id="g-name" className="input" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder={t("social.groups.namePlaceholder")} />
          </div>
          <div>
            <label className="field-label" htmlFor="g-desc">{t("social.groups.description")}</label>
            <textarea id="g-desc" className="input" value={description} maxLength={280} onChange={(e) => setDescription(e.target.value)} />
          </div>
          <div>
            <p className="field-label">{t("social.groups.kind")}</p>
            <Segmented label={t("social.groups.kind")} value={kind} onChange={setKind} options={[{ value: "crew", label: t("social.groups.crew") }, { value: "coaching", label: t("social.groups.coaching") }]} />
            <p className="field-hint">
              {kind === "crew" ? t("social.groups.crewHint") : t("social.groups.coachingHint")}
            </p>
          </div>
        </div>
      )}
    </Sheet>
  );
}

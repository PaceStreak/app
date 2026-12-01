import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { MagnifyingGlass } from "../../components/phosphor";
import { FollowButton, PersonRow } from "../../components/social";
import { toast } from "../../components/toast";
import { PageHeader, Section, Segmented } from "../../components/ui";
import { api, errorText } from "../../lib/api";
import { t } from "../../lib/i18n";
import { useSession } from "../../lib/session";
import type { Person } from "../../lib/types";
import { SocialGate } from "./SocialNav";

type Tab = "find" | "requests";

export default function People() {
  const [params, setParams] = useSearchParams();
  const tab = (params.get("tab") as Tab) ?? "find";
  const { reloadMe } = useSession();
  const [q, setQ] = useState("");
  const [term, setTerm] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setTerm(q.trim()), 250);
    return () => clearTimeout(timer);
  }, [q]);

  const search = useQuery({ queryKey: ["people-search", term], queryFn: () => { return api<Person[]>(`/people/search?q=${encodeURIComponent(term)}`); }, enabled: term.length > 0 });
  const suggested = useQuery({ queryKey: ["people-suggested"], queryFn: () => { return api<Person[]>("/people/suggested"); } });
  const requests = useQuery({ queryKey: ["follow-requests"], queryFn: () => { return api<(Person & { request_id: string })[]>("/me/follow-requests"); } });

  const answer = async (id: string, decision: "accept" | "decline") => {
    try {
      await api(`/me/follow-requests/${id}/${decision}`, { method: "POST" });
      await requests.refetch();
      void reloadMe();
    } catch (err) {
      toast.error(errorText(err));
    }
  };

  const list = (people: Person[] | undefined) => (
    <div className="card divide-y divide-line overflow-hidden">
      {(people ?? []).map((p) => (
        <PersonRow key={p.id} p={p} right={<FollowButton handle={p.handle} rel={{ following: null, follows_you: null, blocked: false }} onChange={() => void search.refetch()} />} />
      ))}
    </div>
  );

  return (
    <div>
      <PageHeader title={t("social.people.title")} back="/feed" />
      <SocialGate>
        <Segmented
          label={t("social.people.view")}
          value={tab}
          onChange={(v) => setParams(v === "find" ? {} : { tab: v })}
          options={[
            { value: "find", label: t("social.people.find") },
            { value: "requests", label: requests.data?.length ? t("social.people.requestsCount", { count: String(requests.data.length) }) : t("social.people.requests") },
          ]}
        />
        {tab === "find" ? (
          <>
            <div className="relative mt-4">
              <MagnifyingGlass size={18} className="absolute top-1/2 left-4 -translate-y-1/2 text-dim" />
              <input className="input pl-11" placeholder={t("social.people.placeholder")} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t("social.people.search")} autoCapitalize="none" />
            </div>
            {term ? (
              <Section title={t("social.people.results")}>{search.data?.length === 0 ? <p className="text-muted">{t("social.people.noResults")}</p> : list(search.data)}</Section>
            ) : suggested.data && suggested.data.length > 0 ? (
              <Section title={t("social.people.suggested")}>{list(suggested.data)}</Section>
            ) : (
              <p className="mt-6 text-[0.95rem] text-muted">{t("social.people.intro")}</p>
            )}
          </>
        ) : (
          <Section>
            {requests.data?.length === 0 ? (
              <p className="text-muted">{t("social.people.noRequests")}</p>
            ) : (
              <div className="card divide-y divide-line overflow-hidden">
                {(requests.data ?? []).map((p) => (
                  <PersonRow
                    key={p.request_id}
                    p={p}
                    right={
                      <div className="flex gap-2">
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => void answer(p.request_id, "decline")}>
                          {t("social.people.decline")}
                        </button>
                        <button type="button" className="btn btn-primary btn-sm" onClick={() => void answer(p.request_id, "accept")}>
                          {t("social.people.accept")}
                        </button>
                      </div>
                    }
                  />
                ))}
              </div>
            )}
          </Section>
        )}
      </SocialGate>
    </div>
  );
}

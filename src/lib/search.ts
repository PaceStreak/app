import { useQuery } from "@tanstack/react-query";
import { api } from "./api";
import type { SearchResult } from "./types";
import { useDebounced } from "./useDebounced";
import { t } from "./i18n";

/**
 * Search, shared by the /search page and the command palette. It lives here,
 * not in routes/Search.tsx, so the palette (in the main bundle) doesn't pull
 * the whole lazily loaded page in with it.
 */
// Getters, so each label is looked up in the language active when it's shown.
export const SEARCH_KIND: Record<SearchResult["kind"], string> = {
  get habit() {
    return t("palette.kind.habit");
  },
  get habit_note() {
    return t("palette.kind.habitNote");
  },
  get workout() {
    return t("palette.kind.workout");
  },
  get journal() {
    return t("palette.kind.journal");
  },
  get food() {
    return t("palette.kind.food");
  },
  get recipe() {
    return t("palette.kind.recipe");
  },
};

export function useSearch(q: string) {
  const term = useDebounced(q.trim(), 200);
  return useQuery({
    queryKey: ["search", term],
    queryFn: () => api<{ results: SearchResult[] }>(`/search?q=${encodeURIComponent(term)}`),
    enabled: term.length >= 2,
    staleTime: 30_000,
    placeholderData: (previous) => previous,
  });
}

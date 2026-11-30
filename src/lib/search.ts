import { useQuery } from "@tanstack/react-query";
import { api } from "./api";
import type { SearchResult } from "./types";
import { useDebounced } from "./useDebounced";

/**
 * Search, shared by the /search page and the command palette. It lives here,
 * not in routes/Search.tsx, so the palette (in the main bundle) doesn't pull
 * the whole lazily loaded page in with it.
 */
export const SEARCH_KIND: Record<SearchResult["kind"], string> = {
  habit: "Habit",
  habit_note: "Habit note",
  workout: "Session",
  journal: "Journal",
  food: "Food",
  recipe: "Recipe",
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

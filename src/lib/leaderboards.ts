/**
 * The leaderboard scope to ask for: the remembered one, except a `group:<id>` the person is no longer in (they left,
 * it was deleted, another account signed in on this device), which the API answers with 404 on every visit; that
 * falls back to the people they follow. Until the groups have loaded the remembered scope stands.
 */
export function boardScope(stored: string, groups: readonly { id: string }[] | undefined): string {
  if (!stored.startsWith("group:") || groups === undefined) return stored;
  const id = stored.slice(6);
  return groups.some((g) => g.id === id) ? stored : "following";
}

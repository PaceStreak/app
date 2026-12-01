/** A message: plain text, or one text per plural category (Intl.PluralRules: `one`, `other`, ...). */
export type Plural = { one?: string; other: string; zero?: string; two?: string; few?: string; many?: string };
export type Message = string | Plural;

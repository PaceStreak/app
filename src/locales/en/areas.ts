/** Everything but `core`, as one lazily loaded chunk (see index.ts). */
import general from "./general";
import log from "./log";
import progress from "./progress";
import settings from "./settings";
import social from "./social";

export const AREAS = { general, log, progress, settings, social };

export default { ...general, ...log, ...progress, ...settings, ...social };

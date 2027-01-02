// The page's URLs on the local server (/api/studio/<name>, DESIGN.md section 6), shared by api.ts and the readers
// of the answers (normalize.ts), which turn picture references into URLs.
export const BASE = "/api/studio";

const q = (o: Record<string, string>) => Object.entries(o).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");

/** An option's picture of an orchestrator's card (under chat/cards/). */
export const cardPictureUrl = (folder: string, card: string, key: string) => `${BASE}/card_picture?${q({ folder, card, key })}`;

/** A PNG under a job's result/ (a plan picture, a picture of a report or of a job's option). */
export const jobPictureUrl = (folder: string, job: string, path: string) => `${BASE}/job_picture?${q({ folder, job, path })}`;

/** A report's PDF by the id `report_make` gave it: shown in the browser, or with `save` handed over as a download. */
export const reportFileUrl = (id: string, save = false) => `${BASE}/report_file?${q({ id, ...(save ? { save: "1" } : {}) })}`;
/** The picture the report's print page waits for: answered once the page has said it is ready (report/PrintPage.tsx). */
export const reportHoldUrl = (id: string) => `${BASE}/report_hold?${q({ id })}`;

// The page's URLs on the local server (/api/studio/<name>, DESIGN.md section 6), shared by api.ts and the readers
// of the answers (normalize.ts), which turn picture references into URLs.
export const BASE = "/api/studio";

const q = (o: Record<string, string>) => Object.entries(o).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");

/** An option's picture of an orchestrator's card (under chat/cards/). */
export const cardPictureUrl = (folder: string, card: string, key: string) => `${BASE}/card_picture?${q({ folder, card, key })}`;

/** A PNG under a job's result/ (a plan picture, a picture of a report or of a job's option). */
export const jobPictureUrl = (folder: string, job: string, path: string) => `${BASE}/job_picture?${q({ folder, job, path })}`;

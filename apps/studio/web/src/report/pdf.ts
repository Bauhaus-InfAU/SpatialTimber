// The report as a file: the page hands the server what the view shows (the project, its map, the title, the language, the sheets),
// the server lets Edge print the page that draws exactly that (report/PrintPage.tsx) and answers with the file's id.
// Server: stc_studio/report.py.
import { ApiError, api } from "../api";
import type { Lang } from "@spatialtimber/ui/lang";
import { reportFileUrl } from "../studio/urls";
import type { ReportInput, SheetId } from "./model";
import type { SiteState } from "./useSiteData";

export type PrintJob = { lang: Lang; title: string; sheets: SheetId[]; input: ReportInput; site: SiteState };
/** The file made: its id for this server, its name, its size and how long it took. */
export type PdfMade = { id: string; name: string; bytes: number; seconds: number };

/** The file, or why there is none: the server's reason (`no_edge`, `busy`, `timeout`, `not_ready`, `failed`). */
export async function makePdf(folder: string, job: PrintJob): Promise<{ made: PdfMade } | { why: string }> {
  try {
    return { made: await api.reportMake(folder, job) };
  } catch (e) {
    const why = e instanceof ApiError ? e.data.reason : null;
    return { why: typeof why === "string" ? why : "failed" };
  }
}
export const pdfUrl = (id: string, save = false): string => reportFileUrl(id, save);

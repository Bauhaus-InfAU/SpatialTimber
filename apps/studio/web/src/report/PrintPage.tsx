/** @jsxRuntime automatic */
// The two pages of the studio that are not the studio (main.tsx, `?report=`): `print`, the sheets of one report alone, as
// the server's Edge prints them, and `wait`, what stands in a new tab until the PDF is there.
//
// How Edge knows when to print: it prints once the page has loaded, and a page has loaded when its pictures have.
// main.tsx asks the server for one more picture (`report_hold`) as its first act; the server answers it only after this
// page says it is ready (`report_ready`): what to draw read, the sheets drawn, the two type families in, the logos
// decoded. So nothing is guessed by a clock; the server's own time limit ends a page that never gets there, and a file
// printed without this word is thrown away.
import { useEffect, useState } from "react";
import { useTexts } from "@spatialtimber/ui";
import { api } from "../api";
import { REPORT } from "../texts/report";
import { loadServerTexts } from "../texts/server";
import "../styles/report.css";
import { LightTokens } from "./light";
import type { PrintJob } from "./pdf";
import { Sheets } from "./Sheets";

const FACES = ['400 12px "Inter Variable"', '600 12px "Inter Variable"', '400 12px "JetBrains Mono Variable"', '500 12px "JetBrains Mono Variable"'];      // not-text: type faces
/** Once what is on the page is as it will be printed. */
async function settled(): Promise<void> {
  await Promise.all(FACES.map((x) => document.fonts.load(x, "Aä0²")));
  await document.fonts.ready;
  await Promise.all([...document.images].map((i) => i.decode().catch(() => undefined)));
  await new Promise<void>((done) => { requestAnimationFrame(() => requestAnimationFrame(() => done())); setTimeout(done, 500); });
}

function Printed({ id, job }: { id: string; job: PrintJob }) {
  useEffect(() => {
    document.title = job.title;
    document.documentElement.lang = job.lang;
    void settled().then(() => api.reportReady(id));
  }, [job, id]);
  return <main className="rp-print rp-pages"><LightTokens /><Sheets input={job.input} site={job.site} lang={job.lang} title={job.title} ids={job.sheets} /></main>;
}
export function PrintPage({ id }: { id: string }) {
  const [job, setJob] = useState<PrintJob | null>(null);
  useEffect(() => { void api.reportInput(id).then(async (j) => { await loadServerTexts(j.lang); setJob(j); }); }, [id]);
  return job ? <Printed id={id} job={job} /> : null;
}
export function WaitPage() {
  const t = useTexts(REPORT);
  useEffect(() => { document.title = t.waitTitle; }, [t]);
  return <main className="rp-wait"><h1>{t.waitTitle}</h1><p>{t.waitText}</p></main>;
}

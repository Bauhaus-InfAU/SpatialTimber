// Apartment Archive: two screens in the shared frame (AppShell), switched in the header: Explore (the archive as a
// design explorer) and Match an outline (the archive's interiors on an outline the visitor draws).
import { useCallback, useEffect, useMemo, useState } from "react";
import { AppShell, Busy, aptType, num, useEngine, useLang, useTexts } from "@spatialtimber/ui";
import { api } from "./api";
import type { CriteriaSet, Plan, Row } from "./api";
import { ExploreLeft, ExploreRight, ExploreStage, LoadError, OPEN_SET, useExplore } from "./Explore";
import { MatchLeft, MatchRight, MatchStage, useMatch } from "./Match";
import type { PresetKind } from "./Match";
import { archiveHow } from "./how";
import { archiveHowDe } from "./howDe";
import { T, setName, useServerTexts } from "./texts";
import { ARCHIVE_LINKS } from "./links";

type Screen = "explore" | "match";

// Explore's left panel holds the archive's tiles, open and wide enough for three columns; a
// visitor's earlier state of the old folded pool panel is dropped once.
try { if (!localStorage.getItem("spatialtimber.archive.tiles")) { localStorage.setItem("spatialtimber.archive.panel.left2", JSON.stringify({ open: true, width: 400 })); localStorage.setItem("spatialtimber.archive.tiles", "1"); } } catch { /* private mode */ }

/** The panels' opening state: the archive's tiles open and 400 px wide, the rest as ui opens them. */
function openingPanels() {
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith("spatialtimber.archive.panel.")) localStorage.removeItem(k);
    localStorage.setItem("spatialtimber.archive.panel.left2", JSON.stringify({ open: true, width: 400 }));
  } catch { /* private mode */ }
}

export function App() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [sets, setSets] = useState<CriteriaSet[]>([]);
  const [error, setError] = useState<string | null>(null);
  // while the server measures the archive anew (a new furniture set or tools stamp), the rows' measures are null: the
  // page waits and shows how far it is, then opens on the measured rows (never "no interior in range" for a visitor)
  const [measuring, setMeasuring] = useState<number | null>(null);
  const [judging, setJudging] = useState<number | null>(null);
  const load = useCallback(() => {
    setError(null);
    api.interiors().then((d) => {
      const meta = d.meta as { measures?: string; sets?: CriteriaSet[] } | null;
      const state = meta?.measures;
      // no judgement kept for the opening set (after a tools or furniture change, until the criteria are built again):
      // wait as while measuring, never open on 0 plans
      const open = meta?.sets?.find((s) => s.id === OPEN_SET);
      if (open && !open.judged) {
        setMeasuring(null);
        setJudging(d.rows.filter((r) => !r.judged?.includes(OPEN_SET)).length);
        setTimeout(load, 5000);
        return;
      }
      setJudging(null);
      if (state && state !== "ready") {
        fetch("/api/health").then((r) => r.json()).then((h) => setMeasuring(h?.activity?.progress ?? 0)).catch(() => setMeasuring(0));
        setTimeout(load, 5000);
        return;
      }
      setMeasuring(null);
      setSets(meta?.sets ?? []);
      setRows(d.rows);
    }).catch((e) => setError(String(e.message ?? e)));
  }, []);
  useEffect(load, [load]);
  // Start over (ui header): the screens are mounted afresh at the opening state (Explore, no ranges changed, nothing
  // picked, the start outline in Match, its undo history gone); the archive's rows and the server stay as they are
  const [gen, setGen] = useState(0);
  const startOver = useCallback(() => { openingPanels(); history.replaceState(null, "", "#explore"); setGen((g) => g + 1); }, []);
  return <Screens key={gen} rows={rows} sets={sets} error={error} load={load} startOver={startOver} measuring={measuring} judging={judging} />;
}

function Screens({ rows, sets, error, load, startOver, measuring, judging }: { rows: Row[] | null; sets: CriteriaSet[]; error: string | null; load: () => void; startOver: () => void; measuring: number | null; judging: number | null }) {
  const [screen, setScreen] = useState<Screen>(() => (location.hash === "#match" ? "match" : "explore"));
  useEffect(() => { history.replaceState(null, "", screen === "match" ? "#match" : "#explore"); }, [screen]);
  const all = rows ?? [];
  const x = useExplore(all, sets);
  // Match places only plans that meet the project standard, as Layout and Mix (2026-12-20)
  const std = useMemo(() => all.filter((r) => r.meets?.includes(OPEN_SET)), [all]);
  const m = useMatch(std);
  const presets = usePresets(std);
  const searching = m.job?.state === "running" || m.job?.state === "queued";
  const { state } = useEngine(searching);
  const t = useTexts(T), lang = useLang();
  useServerTexts();   // stc's names of the criteria sets, for How it works
  const names = { std: setName(OPEN_SET, lang), stdLong: setName(OPEN_SET, lang, true), bav: setName("bavaria-wfb-2023", lang), bavLong: setName("bavaria-wfb-2023", lang, true) };
  const how = useMemo(() => (lang === "de" ? archiveHowDe : archiveHow)(names), [lang, ...Object.values(names)]); // eslint-disable-line react-hooks/exhaustive-deps

  const switcher = (
    <div className="st-seg st-ar-switch" role="tablist" aria-label={t.screen}>
      <button role="tab" aria-selected={screen === "explore"} className={screen === "explore" ? "active" : ""} onClick={() => setScreen("explore")}>{t.explore}</button>
      <button role="tab" aria-selected={screen === "match"} className={screen === "match" ? "active" : ""} onClick={() => setScreen("match")}>{t.match}</button>
    </div>
  );
  const dirty = screen !== "explore" || x.dirty || m.dirty;
  const shell = { app: "archive", engine: state, headerRight: switcher, links: ARCHIVE_LINKS, how, onStartOver: startOver,
    startOverAsk: dirty ? t.startOverAsk : undefined } as const;

  if (!rows) {
    return (
      <AppShell {...shell} grid={false}>
        {error ? <LoadError error={error} retry={load} /> : judging !== null ? <Busy title={t.judging} sub={t.judgingSub(num(judging, 0, lang))} /> : measuring !== null ? <Busy title={t.measuring} sub={t.measuringSub(`${num(measuring * 100, 0, lang)} %`)} /> : <Busy title={t.reading} sub={t.readingSub} />}
      </AppShell>
    );
  }
  if (screen === "explore") {
    return (
      <AppShell {...shell} grid={false}
        left2Title={t.archive} left2Badge={String(x.inr.length)} left2Width={400} left2={<ExploreLeft x={x} />}
        rightTitle={t.selectedInterior} rightBadge={x.picked ? aptType(x.picked.type, lang) : undefined} right={<ExploreRight rows={all} x={x} />}>
        <ExploreStage rows={all} x={x} />
      </AppShell>
    );
  }
  // both screens keep the archive's plans in the same left panel
  return (
    <AppShell {...shell}
      left2Title={t.archive} left2Badge={String(m.found.length || (m.info?.same_type ?? 0))} left2Width={400} left2={<MatchLeft m={m} />}
      rightTitle={t.selectedMatch} right={<MatchRight m={m} />}>
      <MatchStage m={m} presets={presets} />
    </AppShell>
  );
}

/** The four starting outlines, each the archive's most frequent outline of its kind with one of its
 *  interiors' plans: Rectangle (the 11.25 × 7.50 m one if the archive has it), L-shape (a notch of a quarter or more of
 *  the box), Step (a smaller notch, or more corners), From the studio (an outline of the studio's buildings). */
function usePresets(rows: Row[]) {
  const top = useMemo(() => {
    const by = new Map<string, Row[]>();
    for (const r of rows) if (r.outline) { const l = by.get(r.outline) ?? []; l.push(r); by.set(r.outline, l); }
    const all = [...by.entries()].sort((a, b) => b[1].length - a[1].length);
    const pts = (k: string) => k.split(";").map((q) => q.split(",").map(Number));
    const area = (k: string) => { const p = pts(k); let s = 0; for (let i = 0; i < p.length; i++) { const [x1, y1] = p[i], [x2, y2] = p[(i + 1) % p.length]; s += x1 * y2 - x2 * y1; } return Math.abs(s) / 2; };
    const box = (k: string) => { const p = pts(k), xs = p.map((q) => q[0]), ys = p.map((q) => q[1]); return [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)]; };
    const notch = (k: string) => { const [w, h] = box(k); return 1 - area(k) / (w * h); };
    const used = new Set<string>();
    const pick = (name: PresetKind, ok: (k: string, l: Row[]) => boolean) => {
      const e = all.find(([k, l]) => !used.has(k) && ok(k, l)); if (!e) return null;
      used.add(e[0]);
      const best = [...e[1]].sort((a, b) => (b.furn ?? 0) - (a.furn ?? 0))[0];
      return { key: e[0], n: e[1].length, id: best.id, name, area: area(e[0]), type: best.type };
    };
    const rect = (k: string) => pts(k).length === 4;
    return [
      pick("rect", (k) => rect(k) && Math.abs(box(k)[0] - 11.25) < 0.01 && Math.abs(box(k)[1] - 7.5) < 0.01) ?? pick("rect", rect),
      pick("l", (k) => pts(k).length === 6 && notch(k) >= 0.25),
      pick("step", (k) => (pts(k).length === 6 && notch(k) < 0.25) || pts(k).length === 8),
      pick("studio", (_k, l) => l.some((r) => r.studio)),
    ].filter((t): t is NonNullable<typeof t> => t !== null);
  }, [rows]);
  const [plans, setPlans] = useState<Record<string, Plan>>({});
  useEffect(() => { for (const t of top) if (!plans[t.id]) api.interior(t.id).then((p) => setPlans((m) => ({ ...m, [t.id]: p }))).catch(() => undefined); }, [top]); // eslint-disable-line react-hooks/exhaustive-deps
  return top.filter((t) => plans[t.id]).map((t) => ({ key: t.key, n: t.n, plan: plans[t.id], name: t.name, area: t.area, type: t.type }));
}

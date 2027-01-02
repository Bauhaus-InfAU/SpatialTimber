/** @jsxRuntime automatic */
// The sheets of the design report (A3 landscape, 420 x 297 mm): the site plan, the task and the figures, one sheet per
// storey. One component draws them for the view and for the PDF. Everything on them is taken from the project
// (report/model.ts) and the studio's map data; what is not known yet shows as a dash or a plain sentence. Positions
// are millimetres of the sheet (`at`), the look is styles/report.css.
import type { CSSProperties, ReactNode } from "react";
import { useMemo } from "react";
import { Mark, PROJECT, PartnerLogos, Wordmark, textsIn } from "@spatialtimber/ui";
import type { Lang } from "@spatialtimber/ui/lang";
import { APPS } from "@spatialtimber/ui";
import { cityOfSite, siteById } from "../site/sites";
import { BRIEF } from "../texts/brief";
import { REPORT } from "../texts/report";
import { said } from "../texts/server";
import type { Code } from "../texts/server";
import { TABLE_ROWS, factsOf, splitAddress } from "./model";
import type { Facts, ReportApartment, ReportInput, SheetId, Storey } from "./model";
import { middleOf, storeyScale, StoreyPlan, faceOf } from "./StoreyPlan";
import { dimChains, marginsOf } from "./dims";
import { North, ScaleBar, Section, r3, u } from "./parts";
import { OutlinePlan, SITE_MM, SITE_SCALE, SitePlan, outlineScale } from "./SitePlan";
import type { SiteState } from "./useSiteData";
import type { XY } from "../design/model";

type T = ReturnType<typeof textsIn<typeof REPORT>>;
type Ctx = { input: ReportInput; f: Facts; site: SiteState; lang: Lang; t: T; title: string; ids: readonly SheetId[] };

/** A part of a sheet at its place, in millimetres. */
function At({ x, y, w, h, cls = "", children }: { x: number; y: number; w: number; h?: number; cls?: string; children: ReactNode }) {
  return <div className={`rp-at ${cls}`} style={{ left: u(x), top: u(y), width: u(w), ...(h !== undefined ? { height: u(h) } : {}) }}>{children}</div>;
}

/** The building's own words: its street and numbers, and its city. */
export function placeOf(input: ReportInput, site: SiteState, lang: Lang): { street: string; numbers: string; city: string; line: string } {
  const t = textsIn(REPORT, lang);
  const s = input.building.site;
  const a = splitAddress(s?.address);
  // the site's own name ("Berlin-Pankow") where the building is one of that site's, else the city
  const mine = new Set(s?.buildings ?? []);
  const known = site.state === "ready" && site.addresses.some((x) => x.b && mine.has(x.b));
  const other = s ? cityOfSite(s.id) : "berlin";
  const city = !s ? "" : other !== "berlin" ? textsIn(BRIEF, lang).cityName(other) : known ? siteById(s.id).name.split(",")[0] : siteById(s.id).name.split(/[-,]/)[0];
  const street = a?.street ?? "", numbers = a ? t.numbers(a.numbers) : "";
  return { street, numbers, city, line: [street, numbers].filter(Boolean).join(" ") };
}

/** The credit of the map data as the server words it, each sentence once. */
export function creditOf(site: SiteState, lang: Lang): string {
  if (site.state !== "ready") return "";
  const g = site.ground, parts: string[] = [];
  if (g) for (const [i, text] of g.licence.split("; ").entries()) parts.push(said(text, g.licence_codes?.[i] as Code, lang));
  if (site.area?.licence && !(g?.licence ?? "").includes(site.area.licence)) parts.push(site.area.licence);
  return parts.join("; ").replace(/\(c\)/g, "©");
}

const Foot = ({ c, n, mid, w = 380 }: { c: Ctx; n: number; mid?: string; w?: number }) => (
  <At x={20} y={284.5} w={w} cls="rp-foot">
    <span><Wordmark />{"\u2002"}{APPS.studio.title}</span>
    {mid !== undefined && <span>{mid}</span>}
    <span>{n} / {c.ids.length}</span>
  </At>
);
const middle = (c: Ctx, name: string) => { const p = placeOf(c.input, c.site, c.lang); return [[p.line, p.city.split("-")[0]].filter(Boolean).join(", ") || c.input.project, name].join("\u2002·\u2002"); };

// ── sheet 1 ─────────────────────────────────────────────────────────────────────────────────────────────────────────
function SiteSheet({ c, n }: { c: Ctx; n: number }) {
  const { f, t, lang, input, site } = c;
  const s = input.building.site ?? null;
  const p = placeOf(input, site, lang);
  // the title names the street: under it its numbers; the whole address for one number alone or under another title
  const sub = [/\s/.test(p.numbers) && c.title.includes(p.street) ? p.numbers : p.line, p.city].filter(Boolean).join(", ") || input.project;
  const scale = s ? SITE_SCALE : outlineScale(f);
  const partners = !s || cityOfSite(s.id) !== "munich";
  // a long word of the title stays inside the column
  const word = Math.max(...c.title.split(/\s+/).map((w) => w.length));
  const size = Math.min(10.4, (10.4 * 14) / word, c.title.length > 42 ? 8.4 : 10.4);
  const short = (x: string) => x.replace(/\s\([A-Z][A-Za-z]+\)$/, "");      // the chair's abbreviation
  const outline = useOutline(f, scale, !s);
  return (
    <Sheet c={c} n={n} id="site">
      {s ? <At x={420 - SITE_MM.w} y={0} w={SITE_MM.w} h={SITE_MM.h} cls="rp-map"><SitePlan facts={f} site={s} data={site} lang={lang} /></At>
        : <At x={outline.x} y={outline.y} w={outline.w}><OutlinePlan facts={f} scale={scale} lang={lang} /></At>}
      <At x={20} y={20} w={82} cls="rp-txt">
        <div className="rp-brand"><Mark /><Wordmark /></div>
        <h1 style={{ fontSize: u(size) }}>{c.title}</h1>
        {sub && <p className="rp-sub">{sub}</p>}
        <p className="rp-lead">{t.lead(f.floors, !!s, f.apartments.length || null, f.withInterior === f.apartments.length ? f.living : null)}</p>
        <h3>{t.background}</h3>
        <p>{t.backgroundText}</p>
        <p className="rp-title">{lang === "de" ? PROJECT.titleDe : PROJECT.title}</p>
        {/* a building in Munich: the sheet names no partner beside its address (the project lead's rule); the funding stays */}
        {partners && <h3>{t.partners}</h3>}
        {partners && PROJECT.research.map((r) => { const chair = short(lang === "de" ? r.chairDe ?? r.chair : r.chair); return <p key={r.institution} className="rp-partner"><b>{r.institution}</b><br />{r.lead ? t.partnerLead(chair) : chair}</p>; })}
        {partners && PROJECT.practice.map((r) => <p key={r.name} className="rp-partner"><b>{r.name}</b><br />{lang === "de" ? r.roleDe : r.role}</p>)}
        <div className="rp-demo"><b>{t.demo}</b> {t.demoText}</div>
      </At>
      <At x={20} y={246} w={84} cls="rp-fund">
        <PartnerLogos heading={false} />
        <p lang="de">{PROJECT.fundingDe}</p>
      </At>
      <At x={282} y={276} w={138} h={21} cls={`rp-capbox${s ? "" : " plain"}`}>
        <div className="rp-cap"><span>{s ? t.sitePlan(scale) : t.outlinePlan(scale)}</span><ScaleBar scale={scale} steps={scale === SITE_SCALE ? [0, 10, 20, 40] : undefined} />{s && <North deg={0} size={11} lang={lang} />}</div>
        {s && <p className="rp-src">{site.state === "failed" ? t.noMap : creditOf(site, lang) && t.credit(creditOf(site, lang))}</p>}
      </At>
      <Foot c={c} n={n} w={82} />
    </Sheet>
  );
}
/** Where the outline stands on the first sheet of a building without a site: the middle of the plan's place. */
function useOutline(f: Facts, scale: number, on: boolean): { x: number; y: number; w: number } {
  return useMemo(() => {
    if (!on || !f.box) return { x: 0, y: 0, w: 0 };
    const k = scale / 100, mm = 1000 / scale, m = marginsOf(f.outline, dimChains(f.outline, null, [], faceOf(f.look), k), faceOf(f.look), k);
    const w = (f.box.w + m.left + m.right) * mm, h = (f.box.d + m.top + m.bottom) * mm;
    return { x: 118 + (302 - w) / 2, y: Math.max(20, (272 - h) / 2), w };
  }, [f, scale, on]);
}

// ── sheet 2 ─────────────────────────────────────────────────────────────────────────────────────────────────────────
/** The scales and columns of the small plans: the largest scale at which every storey fits the column. */
const MINI = { w: 84, h: 152, caption: 6.6, gap: 5 };
export function miniFit(f: Facts): { scale: number; cols: number } {
  const n = f.storeys.length;
  for (const scale of [400, 500, 600, 750, 1000, 1250, 1500, 2000])
    for (const cols of [1, 2, 3]) {
      const w = ((f.box!.w + 0.2) * 1000) / scale, h = ((f.box!.d + 0.2) * 1000) / scale;
      if (cols * w + (cols - 1) * 6 <= MINI.w && Math.ceil(n / cols) * (h + MINI.caption + MINI.gap) - MINI.gap <= MINI.h) return { scale, cols };
    }
  return { scale: 2000, cols: 3 };
}
function Mini({ c, s, scale }: { c: Ctx; s: Storey; scale: number }) {
  const { f, t, input } = c;
  const mm = 1000 / scale, b = f.box!, k = scale / 400;
  const d = (r: readonly XY[]) => `M${r.map((p) => `${r3(p[0])} ${r3(p[1])}`).join("L")}Z`;
  return (
    <figure>
      <figcaption>{t.storey(s.floor + 1)}</figcaption>
      <svg className="rp-mini" viewBox={`${r3(b.x0 - 0.1)} ${r3(b.y0 - 0.1)} ${r3(b.w + 0.2)} ${r3(b.d + 0.2)}`} style={{ "--k": k, width: u((b.w + 0.2) * mm), height: u((b.d + 0.2) * mm) } as CSSProperties}>
        <path className="floor" d={f.outline.map(d).join("")} />
        {s.apartments.map((a) => <path key={a.id} className="apt" d={a.rings.map(d).join("")} style={{ "--rp-type": input.colours[a.type] } as CSSProperties} />)}
        {f.cores.map((q) => {
          const xs = q.points.map((p) => p.x), ys = q.points.map((p) => p.y), cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
          return <g key={q.id} className="core"><path d={d(q.points.map((p) => [p.x, p.y] as XY))} /><path className="lift" d={`M${r3(cx - 0.8)} ${r3(cy - 1.1)}h1.6v2.2h-1.6zl1.6 2.2m0-2.2l-1.6 2.2`} /></g>;
        })}
        {s.apartments.map((a) => {
          const [x, y] = middleOf(a.rings), w = Math.max(...a.rings[0].map((p) => p[0])) - Math.min(...a.rings[0].map((p) => p[0]));
          const fs = Math.min(1.05 * k, w / (a.id.length * 0.68));
          return <g key={a.id}><text className="id" x={r3(x)} y={r3(y)} fontSize={r3(fs)}>{a.id}</text>{a.living !== null && fs > 0.6 * k && <text x={r3(x)} y={r3(y + 1.1 * fs)} fontSize={r3(0.86 * fs)}>{t.m2(a.living, 0)}</text>}</g>;
        })}
      </svg>
    </figure>
  );
}

const ROOM_ORDER = ["Living room", "Studio", "Bedroom", "Children", "Kitchen", "Open kitchen", "Bathroom", "WC", "Storage room", "Loggia"];      // not-text: room type ids
const HALL = ["Corridor", "Hall"];      // not-text: room type ids
export function roomWords(a: ReportApartment, t: T): string {
  const types = [...new Set(a.rooms.filter((r) => !HALL.includes(r)))].sort((p, q) => (ROOM_ORDER.indexOf(p) + 1 || 99) - (ROOM_ORDER.indexOf(q) + 1 || 99));
  return t.rooms(types.map((type) => ({ type, n: a.rooms.filter((r) => r === type).length })));
}
function Table({ c, rows, height }: { c: Ctx; rows: readonly ReportApartment[]; height: number }) {
  const { t, input } = c;
  const h = Math.min(8.25, height / Math.max(1, rows.length));
  const size = Math.min(3.05, h * 0.52);
  // the longest list of rooms stays on its line: its column is about 90 mm wide
  const words = new Map(rows.map((a) => [a.id, a.hasInterior ? roomWords(a, t) : ""]));
  const small = Math.min(1, 89 / (Math.max(1, ...[...words.values()].map((w) => w.length)) * size * 0.5));
  return (
    <table style={{ "--rp-row": u(h), "--rp-fs": u(size), fontSize: u(size) } as CSSProperties}>
      <colgroup><col style={{ width: u(12.8) }} /><col style={{ width: u(24) }} /><col style={{ width: u(30) }} /><col /></colgroup>
      <thead><tr><th>{t.colNo}</th><th>{t.colType}</th><th className="r">{t.colArea}</th><th>{t.colRooms}</th></tr></thead>
      <tbody>
        {rows.map((a) => (
          <tr key={a.id}>
            <td className="m">{a.id}</td>
            <td><s style={{ "--rp-type": input.colours[a.type] } as CSSProperties} />{t.type(a.type)}</td>
            <td className="r m">{a.living === null ? "–" : t.number(a.living, 1)}</td>
            <td style={{ fontSize: `${r3(small)}em` }}>{a.hasInterior ? words.get(a.id) : <i>{t.noInterior}</i>}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const Block = ({ h, rows }: { h: string; rows: [string, string | null][] }) => <div><h3>{h}</h3>{rows.map(([a, b]) => <p key={a}><span>{a}</span><b>{b ?? "–"}</b></p>)}</div>;

function FiguresSheet({ c, n }: { c: Ctx; n: number }) {
  const { f, t, input } = c;
  const all = f.withInterior === f.apartments.length && f.withInterior > 0;
  const some = f.apartments.length > 0;
  const perStorey = f.storeys.map((s) => s.apartments.length);
  const rows = f.apartments.slice(0, TABLE_ROWS);
  const mini = some ? miniFit(f) : { scale: 400, cols: 1 };
  const top = Math.max(1, ...f.mix.flatMap((m) => [m.asked, m.drawn ?? 0]));
  const word = t.sheetName("figures");
  const notes = [
    f.timber !== null ? t.noteTimber(f.storeyH, f.look.panel) : some ? (input.walls === "old" ? t.noteWallsOld : input.walls === "skipped" ? t.noteWallsSkipped : t.noteWallsNone) : "",
    some && !all && f.withInterior > 0 ? t.noteCounted(f.withInterior, f.apartments.length) : "", f.loggias ? t.noteLoggias : "", t.noteCosts,
  ].filter(Boolean).join(" ");
  return (
    <Sheet c={c} n={n} id="figures">
      <At x={20} y={20} w={112}><h2 style={{ fontSize: u(Math.min(12, (12 * 17) / word.length)) }}>{word}</h2></At>
      <At x={134} y={20} w={266} cls="rp-figs">
        <div><b>{some ? f.apartments.length : "–"}</b><span>{t.apartmentsWord(f.apartments.length)}</span></div>
        <div><b>{f.living === null ? "–" : t.m2(f.living, 0)}</b><span>{all || !some || !f.withInterior ? t.livingArea : t.livingPart(f.withInterior, f.apartments.length)}</span></div>
        <div><b>{t.m2(f.gross, 0)}</b><span>{t.grossArea}</span></div>
        <div><b>{all ? t.percent((100 * f.living!) / f.gross) : "–"}</b><span>{t.livingShare}</span></div>
      </At>
      <At x={20} y={58} w={92} cls="rp-txt">
        <h3>{t.task}</h3>
        <p>{t.taskText({ floors: input.building.program.floors, w: f.box!.w, d: f.box!.d, shape: f.shape, cores: f.cores.length, types: f.mix.filter((m) => m.asked > 0).map((m) => m.type), onRoof: !!input.building.site })}</p>
        <h3>{t.proposal}</h3>
        <p>{some ? `${t.spread(perStorey)} ${t.verdict({ total: f.apartments.length, withInterior: f.withInterior, failing: f.failing, unchecked: f.unchecked, criteria: input.criteria, old: !input.upToDate.apartments && f.withInterior > 0 })}` : t.noProposal}</p>
        {f.mix.length > 0 && <h3>{t.mix}</h3>}
        {f.mix.length > 0 && <div className="rp-mixh"><i />{t.asked}{some && <><i className="c" />{t.drawn}</>}</div>}
        {f.mix.map((m) => (
          <div key={m.type} className="rp-mix">
            <span>{t.type(m.type)}<small>{t.range(m.min, m.max)}</small></span>
            <i><em style={{ width: `${r3((78 * m.asked) / top)}%` }} />{m.drawn !== null && <em className="d" style={{ width: `${r3((78 * m.drawn) / top)}%`, "--rp-type": input.colours[m.type] } as CSSProperties} />}</i>
            <span className="v">{t.percent(m.asked)}<br /><b>{m.drawn === null ? "–" : t.percent(m.drawn)}</b></span>
          </div>
        ))}
      </At>
      {some && <At x={134} y={58} w={158} cls="rp-tab"><h3>{t.apartments}</h3><Table c={c} rows={rows} height={141} />{f.apartments.length > rows.length && <p className="rp-more">{t.goesOn(f.apartments.length - rows.length)}</p>}</At>}
      {some && (
        <At x={316} y={58} w={MINI.w} cls="rp-minis">
          <h3>{t.inBuilding}<small>1:{mini.scale}</small></h3>
          <div style={{ gridTemplateColumns: `repeat(${mini.cols}, max-content)` }}>{[...f.storeys].reverse().map((s) => <Mini key={s.floor} c={c} s={s} scale={mini.scale} />)}</div>
        </At>
      )}
      <At x={20} y={217} w={380} cls="rp-qs">
        <Block h={t.areas} rows={[[t.qGross, t.m2(f.gross, 0)], [t.qRoof, t.m2(f.footprint, 0)], [t.qFacade, t.m2(f.facade, 0)]]} />
        <Block h={t.walls} rows={[[t.qCarrying, f.carrying === null ? null : t.m(f.carrying)], [t.qLight, f.light === null ? null : t.m(f.light)], [t.qTimber, f.timber === null ? null : t.m3(f.timber)]]} />
        <Block h={t.openings} rows={[[t.qWindows, f.windowCount === null ? null : t.number(f.windowCount, 0)], [t.qWindowLength, f.windowLength === null ? null : t.m(f.windowLength)], [t.qDoors, f.doorCount === null ? null : t.number(f.doorCount, 0)]]} />
        <Block h={t.fittings} rows={[[t.qKitchens, f.kitchens === null ? null : t.number(f.kitchens, 0)], [t.qBaths, f.baths === null ? null : t.number(f.baths, 0)], [t.qStairs, t.number(f.cores.length, 0)]]} />
      </At>
      <At x={20} y={262} w={380} cls="rp-note">{notes}</At>
      <Foot c={c} n={n} mid={middle(c, word)} />
    </Sheet>
  );
}

/** The apartments the table of the second sheet has no room for. */
function ListSheet({ c, n }: { c: Ctx; n: number }) {
  const rest = c.f.apartments.slice(TABLE_ROWS), half = rest.length > 34 ? Math.ceil(rest.length / 2) : rest.length;
  const name = c.t.sheetName("list");
  return (
    <Sheet c={c} n={n} id="list">
      <At x={20} y={20} w={200}><h2>{name}</h2></At>
      {[rest.slice(0, half), rest.slice(half)].filter((r) => r.length).map((r, i) => <At key={i} x={20 + i * 196} y={52} w={184} cls="rp-tab"><Table c={c} rows={r} height={216} /></At>)}
      <Foot c={c} n={n} mid={middle(c, name)} />
    </Sheet>
  );
}

// ── a storey ────────────────────────────────────────────────────────────────────────────────────────────────────────
function StoreySheet({ c, n, s, scale }: { c: Ctx; n: number; s: Storey; scale: number }) {
  const { f, t, lang, input } = c;
  const k = scale / 100, mm = 1000 / scale, face = faceOf(f.look), b = f.box!;
  const m = useMemo(() => marginsOf(f.outline, dimChains(f.outline, s.grid, s.windows, face, k), face, k), [f, s, face, k]);
  const w = (b.w + m.left + m.right) * mm, h = (b.d + m.top + m.bottom) * mm;
  const x = Math.min(Math.max(14, 210 - (b.w / 2 + m.left) * mm), 406 - w), y = 55 + Math.max(0, (167 - h) / 2);
  const p = placeOf(input, c.site, lang);
  const list = s.apartments, cols = list.length > 9 ? 2 : 1, per = Math.ceil((list.length + 1) / cols);
  const row = Math.min(6.9, 50 / per);
  const known = list.filter((a) => a.living !== null);
  const north = input.building.site?.northDeg ?? null;
  const shift = cols > 1 ? 10 : 0;
  const note = [t.planNote, input.walls === "current" ? "" : input.walls === "old" ? t.planOldWalls : input.walls === "skipped" ? t.planSkippedWalls : t.planNoWalls, input.upToDate.floor ? "" : t.planOld].filter(Boolean).join(" ");
  return (
    <Sheet c={c} n={n} id={`storey-${s.floor}`}>
      <At x={20} y={20} w={260}>
        <p className="rp-over">{p.line || input.project}</p>
        <h2>{t.storey(s.floor + 1)}</h2>
        <p className="rp-sub">{t.storeySub(s.floor + 1, f.floors, !!input.building.site)}</p>
      </At>
      <At x={x} y={y} w={w} cls="rp-planbox"><StoreyPlan input={input} facts={f} storey={s} scale={scale} lang={lang} /></At>
      <At x={20} y={229} w={cols > 1 ? 130 : 86} cls="rp-list">
        <div style={{ gridTemplateColumns: `repeat(${cols}, 1fr)`, gridTemplateRows: `repeat(${per}, auto)`, "--rp-row": u(row), fontSize: u(Math.min(3.05, row * 0.5)) } as CSSProperties}>
          {list.map((a, i) => <p key={a.id} className={i % per === 0 ? "first" : ""}><span className="m">{a.id}</span><span>{t.type(a.type)}</span>{a.living === null ? <i>{t.noInterior}</i> : <b>{t.m2(a.living, 1)}</b>}</p>)}
          <p className="sum"><span>{t.sumLiving}</span><span>{known.length && known.length < list.length ? `${known.length} / ${list.length}` : ""}</span><b>{known.length ? t.m2(known.reduce((q, a) => q + a.living!, 0), 1) : "–"}</b></p>
        </div>
      </At>
      {north !== null && <At x={150 + shift} y={241} w={14}><North deg={north} size={13} lang={lang} /></At>}
      <At x={182} y={241} w={110}><ScaleBar scale={scale} /></At>
      <At x={182} y={254} w={140} cls="rp-key">
        {input.walls === "current" && <><i className="k" />{t.keyCarrying}<i className="k light" />{t.keyLight}</>}
        <i className="tri" />{t.keyEntrance}
      </At>
      <At x={182} y={264} w={126} cls="rp-note">{note}</At>
      <At x={338} y={226} w={62} h={55} cls="rp-sec"><Section width={f.depth} base={f.base} storeys={f.floors} storeyH={f.storeyH} at={s.floor} lang={lang} room={{ w: 62, h: 53 }} /></At>
      <Foot c={c} n={n} mid={middle(c, t.storeyPlan(s.floor + 1, scale))} />
    </Sheet>
  );
}

function Sheet({ c, n, id, children }: { c: Ctx; n: number; id: SheetId; children: ReactNode }) {
  return <section className="rp-sheet" id={`rp-${id}`} data-sheet={id} data-theme="light" lang={c.lang} aria-label={c.t.sheetAria(n, c.t.sheetName(id))}>{children}</section>;
}

/** The sheets `ids` of a project, in their order, numbered as they are shown. */
export function Sheets({ input, site, lang, title, ids }: { input: ReportInput; site: SiteState; lang: Lang; title: string; ids: readonly SheetId[] }) {
  const f = useMemo(() => factsOf(input), [input]);
  const scale = useMemo(() => storeyScale(f), [f]);
  const c: Ctx = { input, f, site, lang, t: textsIn(REPORT, lang), title, ids };
  return (
    <>
      {ids.map((id, i) => {
        if (id === "site") return <SiteSheet key={id} c={c} n={i + 1} />;
        if (id === "figures") return <FiguresSheet key={id} c={c} n={i + 1} />;
        if (id === "list") return <ListSheet key={id} c={c} n={i + 1} />;
        const s = f.storeys.find((q) => `storey-${q.floor}` === id);
        return s ? <StoreySheet key={id} c={c} n={i + 1} s={s} scale={scale} /> : null;
      })}
    </>
  );
}

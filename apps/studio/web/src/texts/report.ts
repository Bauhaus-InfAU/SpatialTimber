// The design report's texts, English and German (report/*): the view's own words (its settings, what is missing or
// out of date, the PDF's buttons) and the words of the sheets. The report's language is its own setting, so every
// reader asks this table for a language by name (`textsIn(REPORT, lang)`), never for the one of the page. See
// common.ts for how the texts of the page are laid out.
//
// Names come from ui (the project, its partners, its funders and the acknowledgement: ui/src/project.ts); the rooms'
// names on the plans from ui's `roomLabel`. The German follows ui's glossary: a storey is a "Geschoss", the extension
// an "Aufstockung", a wall that does not carry is "nichttragend", the living area the "Wohnfläche".
import { list, num, pct, plural, roomLabel, texts } from "@spatialtimber/ui/lang";

const ONE_TEN_EN = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const ONE_TEN_DE = ["kein", "ein", "zwei", "drei", "vier", "fünf", "sechs", "sieben", "acht", "neun", "zehn"];
const nEn = (n: number) => ONE_TEN_EN[n] ?? num(n, 0, "en");
const nDe = (n: number) => ONE_TEN_DE[n] ?? num(n, 0, "de");
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const ORD_EN = ["", "First", "Second", "Third", "Fourth", "Fifth", "Sixth", "Seventh", "Eighth", "Ninth", "Tenth"];
const ORD_DE = ["", "Erstes", "Zweites", "Drittes", "Viertes", "Fünftes", "Sechstes", "Siebtes", "Achtes", "Neuntes", "Zehntes"];
const m2En = (v: number) => `${num(v, 0, "en")}\u00a0m²`, m2De = (v: number) => `${num(v, 0, "de")}\u00a0m²`;      // a number keeps its unit at a line's end
/** a side of the building in the task's sentence: one decimal, none for a whole metre */
const side = (v: number, l: "en" | "de") => num(v, Math.abs(v - Math.round(v)) < 0.05 ? 0 : 1, l);
const sides = (w: number, d: number, l: "en" | "de") => [Math.max(w, d), Math.min(w, d)].map((v) => side(v, l));
/** up to six ids by name, more by their number */
const idsEn = (ids: readonly string[]) => (ids.length <= 6 ? list([...ids], "en") : `${ids.length} of them`);
const idsDe = (ids: readonly string[]) => (ids.length <= 6 ? list([...ids], "de") : `${ids.length} davon`);

/** the rooms a type of apartment counts ("3r": 3), or null for a type with a name of its own */
export const roomsOf = (type: string): number | null => { const m = /^(\d+)\s*r$/i.exec(type.trim()); return m ? Number(m[1]) : null; };

export type Verdict = { total: number; withInterior: number; failing: readonly string[]; /** interiors without a check; null: not known */ unchecked: number | null; /** criteria in force; null: not known */ criteria: number | null; old: boolean };
export type TaskFacts = { floors: number; w: number; d: number; shape: "rectangle" | "L" | "other"; cores: number; /** the types asked for */ types: readonly string[]; onRoof: boolean };
type RoomWord = { type: string; n: number };
const ROOMS_EN: Record<string, [string, string]> = { "Living room": ["living", "living rooms"], Studio: ["studio", "studios"], Bedroom: ["bedroom", "bedrooms"], Children: ["child", "children's rooms"], Kitchen: ["kitchen", "kitchens"], "Open kitchen": ["open kitchen", "open kitchens"], Bathroom: ["bath", "baths"], WC: ["WC", "WCs"], Loggia: ["loggia", "loggias"], "Storage room": ["storage", "storage rooms"] };
const ROOMS_DE: Record<string, [string, string]> = { "Living room": ["Wohnen", "Wohnzimmer"], Studio: ["Wohnen und Schlafen", "Wohn- und Schlafräume"], Bedroom: ["Schlafen", "Schlafzimmer"], Children: ["Kind", "Kinderzimmer"], Kitchen: ["Küche", "Küchen"], "Open kitchen": ["offene Küche", "offene Küchen"], Bathroom: ["Bad", "Bäder"], WC: ["WC", "WCs"], Loggia: ["Loggia", "Loggien"], "Storage room": ["Abstellraum", "Abstellräume"] };      // the keys are room type ids

const mixEn = (types: readonly string[]): string => {
  const r = types.map(roomsOf);
  if (!types.length) return "";
  if (r.some((n) => n === null)) return ` and a mix of the apartment types ${list([...types], "en")}`;
  const lo = Math.min(...(r as number[])), hi = Math.max(...(r as number[]));
  return lo === hi ? ` and apartments of ${nEn(lo)} ${plural(lo, "room", "rooms")}` : ` and a mix of apartments from ${nEn(lo)} to ${nEn(hi)} rooms`;
};
const mixDe = (types: readonly string[]): string => {
  const r = types.map(roomsOf);
  if (!types.length) return "";
  if (r.some((n) => n === null)) return ` und einem Mix der Wohnungstypen ${list([...types], "de")}`;
  const lo = Math.min(...(r as number[])), hi = Math.max(...(r as number[]));
  return lo === hi ? ` und Wohnungen mit ${lo === 1 ? "einem Zimmer" : `${nDe(lo)} Zimmern`}` : ` und einem Wohnungsmix von ${lo === 1 ? "einem" : nDe(lo)} bis ${nDe(hi)} Zimmern`;
};

export const REPORT = texts({
  // ── the view: its settings at the right, its list of sheets, its notes ───────────────────────────────────────────
  viewAria: ["Design report", "Entwurfsbericht"],
  sheetsAria: ["Jump to a sheet", "Zu einem Blatt springen"],
  settings: ["Report", "Bericht"],
  title: ["Title", "Titel"],
  titleReset: ["Use the standard title", "Standardtitel verwenden"],
  language: ["Language of the report", "Sprache des Berichts"],
  english: ["English", "Englisch"],
  german: ["German", "Deutsch"],
  include: ["Sheets in the report", "Blätter im Bericht"],
  openPdf: ["Open PDF", "PDF öffnen"],
  downloadPdf: ["Download PDF", "PDF herunterladen"],
  makingPdf: ["Making the PDF …", "PDF wird erstellt …"],
  waitTitle: ["The report is being made", "Der Bericht wird erstellt"],
  waitText: ["The PDF opens here in a few seconds.", "Das PDF öffnet sich hier in wenigen Sekunden."],
  pdfFailed: [(why: string) => `The PDF could not be made: ${why}`, (why: string) => `Das PDF konnte nicht erstellt werden: ${why}`],
  printInstead: ["Print instead", "Stattdessen drucken"],
  blocked: ["The browser did not open a new tab. The PDF is ready:", "Der Browser hat keinen neuen Tab geöffnet. Das PDF ist fertig:"],
  noSheet: ["Pick at least one sheet.", "Bitte mindestens ein Blatt wählen."],
  nothing: ["There is nothing to report yet", "Es gibt noch nichts zu berichten"],
  nothingWhy: ["Draw a building or pick one in the city under Building; the report then shows it, and every step adds to it.", "Zeichnen Sie ein Gebäude oder wählen Sie eines in der Stadt unter „Gebäude“; der Bericht zeigt es dann, und jeder Schritt ergänzt ihn."],
  noteRunning: ["A step is running: the report shows the design as it stands now and follows it.", "Ein Schritt wird berechnet: Der Bericht zeigt den Entwurf, wie er jetzt ist, und folgt ihm."],
  noteNoFloor: ["Floor has not run yet: there are no apartments and no storeys to draw.", "Der Schritt „Geschoss“ wurde noch nicht berechnet: Es gibt noch keine Wohnungen und keine Geschosse zu zeichnen."],
  noteOldFloor: ["Floor is out of date: the building changed since this floor plan was made.", "Der Schritt „Geschoss“ ist veraltet: Das Gebäude wurde seit diesem Grundriss geändert."],
  noteNoInteriors: ["No apartment has an interior yet: the storeys show the apartments' outlines.", "Noch keine Wohnung hat einen Grundriss: Die Geschosse zeigen die Umrisse der Wohnungen."],
  noteSomeInteriors: [(n: number, of: number) => `${n} of ${of} apartments have no interior yet.`, (n: number, of: number) => `${n} von ${of} Wohnungen ${plural(n, "hat", "haben")} noch keinen Grundriss.`],
  noteOldInteriors: ["Apartments is out of date: the outlines changed since the interiors were placed.", "Der Schritt „Wohnungen“ ist veraltet: Die Umrisse wurden geändert, seit die Grundrisse eingesetzt wurden."],
  noteNoWalls: ["Walls has not run yet: the plans show every wall in one tone.", "Der Schritt „Wände“ wurde noch nicht berechnet: Die Grundrisse zeigen alle Wände in einem Ton."],
  noteOldWalls: ["Walls is out of date: the plans show every wall in one tone.", "Der Schritt „Wände“ ist veraltet: Die Grundrisse zeigen alle Wände in einem Ton."],
  noteSkippedWalls: ["Walls is skipped: the outline is too large for the structure model. The plans show every wall in one tone.", "Der Schritt „Wände“ wird übersprungen: Der Umriss ist zu groß für das Tragwerksmodell. Die Grundrisse zeigen alle Wände in einem Ton."],
  noteNoSite: ["The building has no site: the first sheet shows its outline instead of a site plan.", "Das Gebäude hat keinen Standort: Das erste Blatt zeigt seinen Umriss statt eines Lageplans."],
  noteMapLoading: ["The map data is being read.", "Die Kartendaten werden gelesen."],
  noteNoMap: ["The map data could not be read: the site plan shows the extension alone.", "Die Kartendaten konnten nicht gelesen werden: Der Lageplan zeigt nur die Aufstockung."],
  /** why the server made no PDF, by its reason */
  pdfWhy: [
    (why: string) => ({ no_edge: "Microsoft Edge was not found on this computer.", busy: "another report is being made; try again in a moment.", timeout: "it took too long.", not_ready: "the sheets were not drawn in time." } as Record<string, string>)[why] ?? "Microsoft Edge ended without a file.",
    (why: string) => ({ no_edge: "Microsoft Edge wurde auf diesem Rechner nicht gefunden.", busy: "Gerade wird ein anderer Bericht erstellt; bitte gleich noch einmal versuchen.", timeout: "Es hat zu lange gedauert.", not_ready: "Die Blätter wurden nicht rechtzeitig gezeichnet." } as Record<string, string>)[why] ?? "Microsoft Edge hat keine Datei erzeugt.",
  ],

  // ── the sheets ──────────────────────────────────────────────────────────────────────────────────────────────────
  sheetName: [
    (id: string) => (id === "site" ? "Site plan" : id === "figures" ? "Task and proposal" : id === "list" ? "Apartments" : `Storey ${Number(id.slice(7)) + 1}`),
    (id: string) => (id === "site" ? "Lageplan" : id === "figures" ? "Aufgabe und Entwurf" : id === "list" ? "Wohnungen" : `Geschoss ${Number(id.slice(7)) + 1}`),
  ],
  outlineName: ["Outline", "Umriss"],
  sheetAria: [(n: number, name: string) => `Sheet ${n}, ${name}`, (n: number, name: string) => `Blatt ${n}, ${name}`],
  defaultTitle: [(street: string) => `Timber extension${street ? ` ${street}` : ""}`, (street: string) => `Holzaufstockung${street ? ` ${street}` : ""}`],
  /** the numbers of an address as the map's file writes them ("58B to 58G") */
  numbers: [(n: string) => n, (n: string) => n.replace(/(\d\S*) to (\d)/g, "$1 bis $2")],

  // the first sheet
  lead: [
    (n: number, onRoof: boolean, apartments: number | null, living: number | null) =>
      `${cap(nEn(n))} ${onRoof ? "new " : ""}${plural(n, "storey", "storeys")} in timber${onRoof ? " on an existing building" : ""}${apartments ? `: ${apartments} ${plural(apartments, "apartment", "apartments")}${living !== null ? `, ${m2En(living)} of living area` : ""}` : ""}.`,
    (n: number, onRoof: boolean, apartments: number | null, living: number | null) =>
      `${cap(nDe(n))} ${onRoof ? plural(n, "neues ", "neue ") : ""}${plural(n, "Geschoss", "Geschosse")} in Holzbauweise${onRoof ? " auf einem Bestandsgebäude" : ""}${apartments ? `: ${apartments} ${plural(apartments, "Wohnung", "Wohnungen")}${living !== null ? `, ${m2De(living)} Wohnfläche` : ""}` : ""}.`,
  ],
  background: ["Background", "Hintergrund"],
  backgroundText: [
    "SpatialTimber is a research project on building in timber on top of existing housing. It develops tools that draw apartments for such extensions and check their rooms, daylight and structure. This design was made with one of them, the Design Studio.",
    "SpatialTimber ist ein Forschungsprojekt zum Aufstocken bestehender Wohngebäude in Holzbauweise. Es entwickelt Werkzeuge, die Wohnungen für solche Aufstockungen entwerfen und ihre Räume, ihr Tageslicht und ihr Tragwerk prüfen. Dieser Entwurf entstand mit einem davon, dem Design Studio.",
  ],
  partners: ["Partners", "Partner"],
  partnerLead: [(chair: string) => `${chair} (lead)`, (chair: string) => `${chair} (Leitung)`],
  demo: ["For demonstration only.", "Nur zur Demonstration."],
  demoText: [
    "The building is an example. This report does not describe a planned building project; it is neither a building application nor a structural proof.",
    "Das Gebäude ist ein Beispiel. Dieser Bericht beschreibt kein Bauvorhaben und ist weder Bauantrag noch Standsicherheitsnachweis.",
  ],
  sitePlan: [(scale: number) => `Site plan 1:${scale}`, (scale: number) => `Lageplan 1:${scale}`],
  outlinePlan: [(scale: number) => `Outline 1:${scale}`, (scale: number) => `Umriss 1:${scale}`],
  sitePlanAria: [(scale: number) => `Site plan 1:${scale} with the extension on the existing building`, (scale: number) => `Lageplan 1:${scale} mit der Aufstockung auf dem Bestandsgebäude`],
  credit: [(words: string) => `Map data: ${words}`, (words: string) => `Kartendaten: ${words}`],
  noMap: ["The map around the building could not be read.", "Die Karte um das Gebäude konnte nicht gelesen werden."],

  // the second sheet
  apartmentsWord: [(n: number) => plural(n, "apartment", "apartments"), (n: number) => plural(n, "Wohnung", "Wohnungen")],
  livingArea: ["living area", "Wohnfläche"],
  livingPart: [(n: number, of: number) => `living area of ${n} of ${of} apartments`, (n: number, of: number) => `Wohnfläche von ${n} der ${of} Wohnungen`],
  grossArea: ["gross floor area", "Bruttogeschossfläche"],
  livingShare: ["of it is living area", "davon Wohnfläche"],
  task: ["Task", "Aufgabe"],
  taskText: [
    (t: TaskFacts) => {
      const [a, b] = sides(t.w, t.d, "en");
      const size = t.shape === "rectangle" ? `${a} by ${b}\u00a0m` : t.shape === "L" ? `L-shaped within ${a} by ${b}\u00a0m` : `within ${a} by ${b}\u00a0m`;
      const stairs = t.cores ? `, with ${nEn(t.cores)} ${plural(t.cores, "stair", "stairs")}` : "";
      const mix = mixEn(t.types);
      return `${t.onRoof ? `Add ${nEn(t.floors)} ${plural(t.floors, "storey", "storeys")} to the existing roof` : `Design ${nEn(t.floors)} ${plural(t.floors, "storey", "storeys")} in timber`}, ${size}${stairs || !mix ? stairs : ", with"}${stairs ? mix : mix.replace(/^ and/, "")}.`;
    },
    (t: TaskFacts) => {
      const [a, b] = sides(t.w, t.d, "de");
      const size = t.shape === "rectangle" ? `${a} × ${b}\u00a0m` : t.shape === "L" ? `L-förmig, innerhalb von ${a} × ${b}\u00a0m` : `innerhalb von ${a} × ${b}\u00a0m`;
      const stairs = t.cores ? ` mit ${t.cores === 1 ? "einem Treppenhaus" : `${nDe(t.cores)} Treppenhäusern`}` : "";
      const mix = mixDe(t.types);
      return `${cap(nDe(t.floors))} ${plural(t.floors, "Geschoss", "Geschosse")} ${t.onRoof ? "auf dem vorhandenen Dach" : "in Holzbauweise"} (${size})${stairs || (mix ? " mit" : "")}${stairs ? mix : mix.replace(/^ und/, "")}.`;
    },
  ],
  proposal: ["Proposal", "Entwurf"],
  noProposal: ["There is no floor plan yet.", "Es gibt noch keinen Grundriss."],
  /** how the apartments are spread: the same number on every storey, or the numbers from the lowest storey up */
  spread: [
    (per: readonly number[]) => {
      const n = per.reduce((s, x) => s + x, 0), head = `${n} ${plural(n, "apartment", "apartments")}`;
      if (per.length < 2) return `${head} on one storey.`;
      return per.every((x) => x === per[0]) ? `${head}, ${nEn(per[0])} on each storey.` : `${head}: ${list(per.map(String), "en")} on the storeys from the lowest up.`;
    },
    (per: readonly number[]) => {
      const n = per.reduce((s, x) => s + x, 0), head = `${n} ${plural(n, "Wohnung", "Wohnungen")}`;
      if (per.length < 2) return `${head} in einem Geschoss.`;
      return per.every((x) => x === per[0]) ? `${head}, ${per[0] === 1 ? "eine" : nDe(per[0])} je Geschoss.` : `${head}: ${list(per.map(String), "de")} in den Geschossen von unten nach oben.`;
    },
  ],
  /** what the studio's check says of the interiors in use, never more than it knows */
  verdict: [
    (v: Verdict) => {
      const crit = v.criteria !== null ? `the ${v.criteria} criteria in force for the design` : "the criteria in force for the design";
      if (!v.withInterior) return "No apartment has an interior yet.";
      const out: string[] = [];
      const known = v.unchecked === 0;
      const ok = v.withInterior - v.failing.length;
      if (v.old) out.push(`The interiors are from before the last change of the outlines; they are not judged here.`);
      else if (known && !v.failing.length) out.push(v.withInterior === v.total ? (v.total === 1 ? `It meets ${crit}.` : `All of them meet ${crit}.`) : `The ${v.withInterior} with an interior meet ${crit}.`);
      else if (known) out.push(`${ok} of ${v.withInterior === v.total ? v.total : `the ${v.withInterior} with an interior`} meet ${crit}; ${v.failing.length <= 6 ? idsEn(v.failing) : `the other ${v.failing.length}`} ${plural(v.failing.length, "does", "do")} not.`);
      else {
        out.push(v.unchecked === null ? "Whether they meet the criteria has not been read." : `${v.unchecked} ${plural(v.unchecked, "interior is", "interiors are")} not checked against the criteria yet.`);
        if (v.failing.length) out.push(`${cap(idsEn(v.failing))} ${plural(v.failing.length, "does", "do")} not meet them.`);
      }
      const none = v.total - v.withInterior;
      if (none) out.push(`${none} ${plural(none, "apartment has", "apartments have")} no interior yet.`);
      return out.join(" ");
    },
    (v: Verdict) => {
      const crit = v.criteria !== null ? `die ${v.criteria} Kriterien, die für den Entwurf gelten` : "die Kriterien, die für den Entwurf gelten";
      if (!v.withInterior) return "Noch keine Wohnung hat einen Grundriss.";
      const out: string[] = [];
      const known = v.unchecked === 0;
      const ok = v.withInterior - v.failing.length;
      if (v.old) out.push("Die Grundrisse sind älter als die letzte Änderung der Umrisse; sie werden hier nicht bewertet.");
      else if (known && !v.failing.length) out.push(v.withInterior === v.total ? (v.total === 1 ? `Sie erfüllt ${crit}.` : `Alle erfüllen ${crit}.`) : `Die ${v.withInterior} mit Grundriss erfüllen ${crit}.`);
      else if (known) out.push(`${ok} von ${v.withInterior === v.total ? v.total : `${v.withInterior} mit Grundriss`} ${plural(ok, "erfüllt", "erfüllen")} ${crit}; ${v.failing.length <= 6 ? idsDe(v.failing) : `die anderen ${v.failing.length}`} ${plural(v.failing.length, "erfüllt", "erfüllen")} sie nicht.`);
      else {
        out.push(v.unchecked === null ? "Ob sie die Kriterien erfüllen, wurde nicht gelesen." : `${v.unchecked} ${plural(v.unchecked, "Grundriss ist", "Grundrisse sind")} noch nicht gegen die Kriterien geprüft.`);
        if (v.failing.length) out.push(`${cap(idsDe(v.failing))} ${plural(v.failing.length, "erfüllt", "erfüllen")} sie nicht.`);
      }
      const none = v.total - v.withInterior;
      if (none) out.push(`${none} ${plural(none, "Wohnung hat", "Wohnungen haben")} noch keinen Grundriss.`);
      return out.join(" ");
    },
  ],
  mix: ["Mix of apartments", "Wohnungsmix"],
  asked: ["asked", "gewünscht"],
  drawn: ["drawn", "gezeichnet"],
  range: [(lo: number, hi: number) => `${num(lo, 0, "en")} to ${num(hi, 0, "en")} m²`, (lo: number, hi: number) => `${num(lo, 0, "de")} bis ${num(hi, 0, "de")} m²`],
  percent: [(v: number) => pct(v / 100, 0, "en"), (v: number) => pct(v / 100, 0, "de")],
  type: [
    (t: string) => { const n = roomsOf(t); return n === null ? t : `${n} ${plural(n, "room", "rooms")}`; },
    (t: string) => { const n = roomsOf(t); return n === null ? t : `${n} Zimmer`; },
  ],
  apartments: ["Apartments", "Wohnungen"],
  colNo: ["No.", "Nr."],
  colType: ["Type", "Typ"],
  colArea: ["Area, m²", "Fläche, m²"],
  colRooms: ["Rooms besides the hall", "Räume außer dem Flur"],
  rooms: [
    (r: readonly RoomWord[]) => r.map(({ type, n }) => { const w = ROOMS_EN[type] ?? [type, type]; return n === 1 ? w[0] : `${n} ${w[1]}`; }).join(", "),
    (r: readonly RoomWord[]) => r.map(({ type, n }) => { const w = ROOMS_DE[type] ?? [roomLabel(type, type, "de"), roomLabel(type, type, "de")]; return n === 1 ? w[0] : `${n} ${w[1]}`; }).join(", "),
  ],
  noInterior: ["no interior yet", "noch kein Grundriss"],
  goesOn: [(n: number) => `${n} more on the next sheet`, (n: number) => `${n} weitere auf dem nächsten Blatt`],
  inBuilding: ["In the building", "Im Gebäude"],
  storey: [(n: number) => `Storey ${n}`, (n: number) => `Geschoss ${n}`],
  m2: [(v: number, digits: number) => `${num(v, digits, "en")} m²`, (v: number, digits: number) => `${num(v, digits, "de")} m²`],
  m3: [(v: number) => `${num(v, 0, "en")} m³`, (v: number) => `${num(v, 0, "de")} m³`],
  m: [(v: number) => `${num(v, 0, "en")} m`, (v: number) => `${num(v, 0, "de")} m`],
  number: [(v: number, digits: number) => num(v, digits, "en"), (v: number, digits: number) => num(v, digits, "de")],
  areas: ["Areas", "Flächen"],
  qGross: ["Gross floor area", "Bruttogeschossfläche"],
  qRoof: ["Roof", "Dach"],
  qFacade: ["Facade with windows", "Fassade mit Fenstern"],
  walls: ["Walls", "Wände"],
  qCarrying: ["Carrying walls", "Tragende Wände"],
  qLight: ["Light inner walls", "Nichttragende Innenwände"],
  qTimber: ["Timber in carrying walls", "Holz in tragenden Wänden"],
  openings: ["Openings", "Öffnungen"],
  qWindows: ["Windows", "Fenster"],
  qWindowLength: ["Window length", "Fensterlänge"],
  qDoors: ["Doors and entrances", "Türen und Eingänge"],
  fittings: ["Fittings", "Ausstattung"],
  qKitchens: ["Kitchens", "Küchen"],
  qBaths: ["Bathrooms and WCs", "Bäder und WCs"],
  qStairs: ["Stairs with lift", "Treppen mit Aufzug"],
  noteTimber: [
    (h: number, t: number) => `Timber: carrying walls ${num(h, 2, "en")} m high and ${num(t * 100, 0, "en")} cm thick, openings not taken off, without floors and roof. Which walls carry comes from a model’s estimate.`,
    (h: number, t: number) => `Holz: tragende Wände, ${num(h, 2, "de")} m hoch und ${num(t * 100, 0, "de")} cm dick, Öffnungen nicht abgezogen, ohne Decken und Dach. Welche Wände tragen, schätzt ein Modell.`,
  ],
  noteWallsNone: ["Walls: the structure has not been calculated yet.", "Wände: Das Tragwerk wurde noch nicht berechnet."],
  noteWallsOld: ["Walls: the structure was calculated for an earlier state of the design and is left out.", "Wände: Das Tragwerk wurde für einen früheren Stand des Entwurfs berechnet und ist weggelassen."],
  noteWallsSkipped: ["Walls: the outline is too large for the structure model.", "Wände: Der Umriss ist zu groß für das Tragwerksmodell."],
  noteLoggias: ["Loggias are counted here at half their area as living area.", "Loggien sind zur Hälfte als Wohnfläche angesetzt."],
  noteCounted: [(n: number, of: number) => `Openings and fittings are counted in the ${n} of ${of} apartments with an interior.`, (n: number, of: number) => `Öffnungen und Ausstattung sind in den ${n} von ${of} Wohnungen mit Grundriss gezählt.`],
  noteCosts: ["Costs are not included.", "Kosten sind nicht enthalten."],

  // the storey sheets
  storeySub: [
    (n: number, of: number, onRoof: boolean) => (!onRoof ? `${n} of ${of} ${plural(of, "storey", "storeys")}` : of === 1 ? "The new storey, on the existing roof" : `${ORD_EN[n] ?? `${n}.`} new storey${n === 1 ? ", on the existing roof" : n === of ? ", under the new roof" : ""}`),
    (n: number, of: number, onRoof: boolean) => (!onRoof ? `${n} von ${of} ${plural(of, "Geschoss", "Geschossen")}` : of === 1 ? "Das neue Geschoss, auf dem vorhandenen Dach" : `${ORD_DE[n] ?? `${n}.`} neues Geschoss${n === 1 ? ", auf dem vorhandenen Dach" : n === of ? ", unter dem neuen Dach" : ""}`),
  ],
  storeyPlan: [(n: number, scale: number) => `Storey ${n}, 1:${scale}`, (n: number, scale: number) => `Geschoss ${n}, 1:${scale}`],
  storeyAria: [(n: number, scale: number) => `Floor plan of storey ${n}, 1:${scale}`, (n: number, scale: number) => `Grundriss von Geschoss ${n}, 1:${scale}`],
  sumLiving: ["Living area", "Wohnfläche"],
  stairAndLift: ["Stair and lift", "Treppe und Aufzug"],
  stair: ["Stair", "Treppe"],
  keyCarrying: ["carrying wall", "tragende Wand"],
  keyLight: ["light wall", "nichttragende Wand"],
  keyEntrance: ["entrance", "Eingang"],
  planNote: ["Dimensions in metres, below 1 m in centimetres, to the wall axes. Design study for demonstration.", "Maße in Metern, unter 1 m in Zentimetern, auf die Wandachsen bezogen. Entwurfsstudie zur Demonstration."],
  planNoWalls: ["Which walls carry has not been calculated yet.", "Welche Wände tragen, wurde noch nicht berechnet."],
  planOldWalls: ["Which walls carry was calculated for an earlier state of the design and is not shown.", "Welche Wände tragen, wurde für einen früheren Stand des Entwurfs berechnet und ist nicht dargestellt."],
  planSkippedWalls: ["Which walls carry is not calculated: the outline is too large for the structure model.", "Welche Wände tragen, wird nicht berechnet: Der Umriss ist zu groß für das Tragwerksmodell."],
  planOld: ["The building or the outlines changed since this storey was made.", "Das Gebäude oder die Umrisse wurden geändert, seit dieses Geschoss entstand."],
  section: [(scale: number) => `Section 1:${scale}`, (scale: number) => `Schnitt 1:${scale}`],
  north: [(deg: number) => `North, ${Math.round(deg)} degrees clockwise from up`, (deg: number) => `Norden, ${Math.round(deg)} Grad im Uhrzeigersinn von oben`],
  height: [(v: number) => `${v === 0 ? "±" : "+"}${num(v, 2, "en")}`, (v: number) => `${v === 0 ? "±" : "+"}${num(v, 2, "de")}`],
});

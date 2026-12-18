// The header's fit, checked (APP_RULES, "The header never scrolls sideways"). One function for the gallery's check and
// for a tool's own page: open the page with `st-check=header` in its address and AppHeader writes the result into the
// page as JSON (`<script id="st-header-check">`), which `ui/tools/header-check.mjs` reads with a headless browser.

/** What the check found for one header. `ok` holds when nothing scrolls sideways and the funder's logos are whole. */
export type HeaderCheck = {
  ok: boolean; problems: string[];
  /** the header's content width and its width, in CSS px */
  scrollWidth: number; clientWidth: number;
  /** the right edge of the funder's logos and the right edge they must stay inside (the header's, and the window's) */
  logosRight: number; edge: number;
  /** the step of giving way the header stands at (0 to HEADER_FIT_STEPS) */
  fit: number;
  /** the page's own content width and the window's width */
  pageWidth: number; viewport: number;
  lang: string; height: number;
};

/** Checks one header (the first `.st-topline` of the page by default). `page`: the header is the page's own, so the
 *  page itself must not scroll sideways either. */
export function checkHeader(el: HTMLElement | null = document.querySelector<HTMLElement>(".st-header.st-topline"), page = false): HeaderCheck {
  const problems: string[] = [];
  const viewport = document.documentElement.clientWidth, pageWidth = document.documentElement.scrollWidth;
  if (!el) return { ok: false, problems: ["no header"], scrollWidth: 0, clientWidth: 0, logosRight: 0, edge: 0, fit: 0, pageWidth, viewport, lang: document.documentElement.lang, height: 0 };
  const box = el.getBoundingClientRect();
  const edge = Math.min(box.right, viewport);
  if (el.scrollWidth > el.clientWidth + 0.5) problems.push(`the header scrolls: ${el.scrollWidth} > ${el.clientWidth}`);
  const line = el.querySelector<HTMLElement>(".st-topline-line");
  if (line && line.offsetParent !== null && line.clientWidth < line.scrollWidth - 0.5) problems.push("the tool's line is cut");
  const logos = el.querySelector<HTMLElement>(".st-partners-logos");
  let logosRight = 0;
  if (!logos) problems.push("no funder logos");
  else {
    logosRight = logos.getBoundingClientRect().right;
    if (logosRight > edge + 0.5) problems.push(`the logos end at ${Math.round(logosRight)}, past ${Math.round(edge)}`);
    const h = parseFloat(getComputedStyle(logos.parentElement ?? logos).getPropertyValue("--st-logo-h")) || 26;
    for (const img of Array.from(logos.querySelectorAll<HTMLElement>("img, .st-logo-missing"))) {
      const r = img.getBoundingClientRect(), want = img.classList.contains("st-partners-zb") ? h * 0.8 : h;
      if (r.width < 1 || r.height < want - 0.5) problems.push(`a logo is hidden or shrunk: ${Math.round(r.width)} x ${Math.round(r.height)}`);
      else if (r.right > edge + 0.5 || r.left < box.left - 0.5) problems.push("a logo is cut");
    }
  }
  if (page && pageWidth > viewport + 0.5) problems.push(`the page scrolls sideways: ${pageWidth} > ${viewport}`);
  return { ok: problems.length === 0, problems, scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, logosRight: Math.round(logosRight * 10) / 10, edge: Math.round(edge * 10) / 10,
    fit: Number(el.dataset.fit ?? 0), pageWidth, viewport, lang: document.documentElement.lang, height: Math.round(box.height) };
}

/** Writes a check's result into the page for a headless browser to read. */
export function reportCheck(result: unknown): void {
  let s = document.getElementById("st-header-check");
  if (!s) { s = document.createElement("script"); s.id = "st-header-check"; s.setAttribute("type", "application/json"); document.body.appendChild(s); }
  s.textContent = JSON.stringify(result);
}

/** The check's word in the address: `?st-check=header` (a tool's page) or `?st-check=gallery`. */
export function checkWanted(): string | null {
  try { return new URLSearchParams(location.search).get("st-check"); } catch { return null; }
}

/** Waits until fonts are in and the layout has settled. */
export async function settled(ms = 400): Promise<void> {
  try { await document.fonts?.ready; } catch { /* no fonts API */ }
  // two frames, or 50 ms where frames do not run (a headless browser on virtual time)
  await Promise.race([new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(null)))), new Promise((r) => setTimeout(r, 50))]);
  await new Promise((r) => setTimeout(r, ms));
}

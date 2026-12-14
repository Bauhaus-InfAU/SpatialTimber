// Markdown of a research document as safe HTML (AP69, H167): what a research task reports, what the studio agent saves
// and the architect's Markdown uploads open formatted in the research sheet (ui/ResearchSheet.tsx). The text comes from the
// web, so nothing in it may run: the renderer is `marked` (pinned in package.json, GitHub-flavoured: tables, lists,
// strikethrough) with three of its outputs replaced. Raw HTML in the text (a `<script>`, an `<img onerror>`, an
// `<iframe>`) is shown as its letters, never as a tag; a link opens in a new tab only for http, https, mailto or a page
// address, any other (javascript:, data:, vbscript:) is its text alone; a picture is not loaded from the web (a link to
// it with its alt text). Everything else marked escapes itself. `checkHtml` is the test's allow-list of what may come
// out.
import { Marked } from "marked";
import type { Tokens } from "marked";

const ESC: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ESC[c]);

/** The address of a link if it may be followed (http, https, mailto, a page address or an anchor), else null. */
export function safeHref(href: string | null | undefined): string | null {
  if (typeof href !== "string") return null;
  const h = href.trim();
  if (!h) return null;
  // what a browser ignores in a scheme (controls, whitespace, entities' leftovers) cannot hide `javascript:`
  // eslint-disable-next-line no-control-regex
  const bare = h.replace(/[\u0000- \u007f-\u009f]/g, "").toLowerCase();
  const scheme = /^([a-z][a-z0-9+.-]*):/.exec(bare);
  if (scheme) return ["http", "https", "mailto"].includes(scheme[1]) ? h : null;
  if (/^(&|%)/.test(bare) || bare.includes("&#") || bare.startsWith("\\")) return null;
  return h;   // a relative address or an anchor
}

const md = new Marked({
  gfm: true,
  breaks: false,
  async: false,
  renderer: {
    html(t: Tokens.HTML | Tokens.Tag) {
      return "block" in t && t.block ? `<p>${escapeHtml(t.text.trim())}</p>
` : escapeHtml(t.text);
    },
    link(this: { parser: { parseInline: (t: Tokens.Link["tokens"]) => string } }, { href, title, tokens }: Tokens.Link) {
      const inner = this.parser.parseInline(tokens);
      const ok = safeHref(href);
      if (!ok) return inner;
      const t = title ? ` title="${escapeHtml(title)}"` : "";
      const away = ok.startsWith("#") ? "" : ' target="_blank" rel="noopener noreferrer"';   // an anchor stays in the sheet
      return `<a href="${escapeHtml(ok)}"${t}${away}>${inner}</a>`;
    },
    image({ href, text }: Tokens.Image) {
      const ok = safeHref(href);
      const words = `picture${text ? `: ${escapeHtml(text)}` : ""}`;
      return ok ? `<a class="md-pic" href="${escapeHtml(ok)}" target="_blank" rel="noopener noreferrer">${words}</a>` : `<span class="md-pic">${words}</span>`;
    },
  },
});

/** The Markdown as HTML that is safe to put into the page. */
export function renderMarkdown(text: string): string {
  return md.parse(String(text ?? "")) as string;
}

/** Plain text (a .txt, .csv or .json upload) as HTML: its letters, its lines kept. */
export const renderPlain = (text: string) => `<pre class="md-plain">${escapeHtml(String(text ?? ""))}</pre>`;

/** The tags the renderer may put out, and the attributes each may carry. */
export const ALLOWED: Record<string, string[]> = {
  h1: [], h2: [], h3: [], h4: [], h5: [], h6: [], p: [], br: [], hr: [], ul: [], ol: ["start"], li: [], blockquote: [],
  strong: [], em: [], del: [], code: ["class"], pre: ["class"], table: [], thead: [], tbody: [], tr: [], th: ["align"],
  td: ["align"], a: ["href", "title", "target", "rel", "class"], span: ["class"], input: ["checked", "disabled", "type"],
};

/** What in the HTML is outside the allow-list (a tag, an attribute, a javascript: address); empty when all is safe. */
export function checkHtml(html: string): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(/<\/?([a-zA-Z][a-zA-Z0-9-]*)([^>]*)>/g)) {
    const tag = m[1].toLowerCase();
    if (!(tag in ALLOWED)) {
      out.push(`tag <${tag}>`);
      continue;
    }
    for (const a of m[2].matchAll(/([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s"'>]+))?/g)) {
      const name = a[1].toLowerCase();
      if (!ALLOWED[tag].includes(name)) out.push(`attribute ${name} on <${tag}>`);
      if (name === "href" && a[2] && safeHref(a[2].replace(/^["']|["']$/g, "").replace(/&amp;/g, "&")) === null) out.push(`address ${a[2]}`);
    }
  }
  return out;
}

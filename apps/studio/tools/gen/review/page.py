"""G4: the review page (one HTML file) and one PNG per outline card, from `<root>/judged/*.json` and `<root>/summary.json`.

    python page.py --root <g4 folder> [--no-png]

Writes `<root>/page/index.html` (the artifact "Layout generator: review of generated and repaired layouts") and
`<root>/png/<id>.png` (per outline: the first five samples, raw, converted and repaired, the chosen one framed, the broken
lines under each). The cards show the choice at N = 5 (the studio's default of tries); the other N are named on the card.
"""
from __future__ import annotations

import argparse
import html
import json
import re
from pathlib import Path

import planlib as PL

NS = (1, 3, 5, 10)
N_CARD = 5
WAY = {"none": "no repair", "strict": "strict repair", "bold": "bold repair"}
WAY.update({k + "+kitchen": v + ", separate kitchen" for k, v in list(WAY.items())})
ENGINE_WORDS = {"EXACT_VALID": "valid", "COUNT_FALLBACK": "count fallback", "INVALID": "invalid"}
REASONS = None


def esc(s) -> str:
    return html.escape(str(s), quote=True)


def reason_words(code: str | None) -> str:
    global REASONS
    if REASONS is None:
        try:
            from stc.floorplan import generated as GN
            REASONS = GN.REASONS
        except Exception:                                        # noqa: BLE001
            REASONS = {}
    return REASONS.get(code or "", code or "not converted")


def why_words(why: str | None) -> str:
    w = str(why or "")
    w = re.sub(r"^[A-Z0-9_]+(, [A-Z0-9_]+)*: ", "", w)
    w = re.sub(r"^((fail|pass)(, )?)+(: )?", "", w)
    return w.strip()


def line_words(x: dict, line: str, full: bool = True) -> str:
    t = x["titles"].get(line, line.replace("-", " "))
    w = why_words((x.get("_why") or {}).get(line)) if full else ""
    return t + (f": {w}" if w else "")


def status(c: dict) -> str:
    if not c.get("k"):
        return "nothing"
    return "complies" if c["complies"] else "marked"


def shown_plan(s: dict):
    """(plan dict, words) of what a sample shows as its result: the chosen way's plan, else a converted plan of the
    wrong room count, else None."""
    if s.get("pick"):
        return s["modes"][s["pick"]["mode"]]["plan"], None
    for m in ("none", "strict", "bold"):
        e = s["modes"][m]
        if e["ok"]:
            return e["plan"], f"wrong room count: {e.get('count_why')}"
    return None, "not converted: " + reason_words(s["modes"]["none"]["reason"])


def sample_result(s: dict, x: dict) -> tuple[str, str]:
    """(class, words) of one sample's own result."""
    if s.get("pick"):
        p = s["pick"]
        if p["complies"]:
            return "ok", "complies"
        n = len(p["broken"])
        return "mk", f"{n} broken line{'s' if n != 1 else ''}, score {p['score']:g}"
    _p, w = shown_plan(s)
    return "no", w


def load(p: Path) -> dict:
    x = json.loads(p.read_text(encoding="utf-8"))
    x["chosen"] = {int(k): v for k, v in x["chosen"].items()}
    return x


def frame_of(x: dict) -> tuple[int, int]:
    rows = x["brief"]["outline"]["rows"]
    return max(len(r) for r in rows), len(rows)


def prims_of_plan(plan: dict, areas=None) -> dict:
    """Primitives of a plan; every room's area is its clear area inside the walls (`generated_repair.clear_area`, the
    repair's stand-in), the same measure for every plan (the facts' `area_m2` is the gross area of the cells, and their
    letters differ from the plan's when it holds a zone)."""
    return PL.plan_prims(plan["grid"], plan["legend"], plan.get("doors"), None)


def fig(fid: str, svg: str, cap: str, cls: str = "") -> str:
    return f'<figure id="{esc(fid)}" class="{cls}">{svg}<figcaption>{cap}</figcaption></figure>'


def card(x: dict) -> str:
    o = x["outline"]
    oid = o["id"]
    W, H = frame_of(x)
    S = x["samples"]
    c5 = x["chosen"][N_CARD]
    st = status(c5)
    sh = o["shape"]
    head = (f'<header><h3>{esc(oid)}</h3><p class="meta">{esc(o["type"])} · {esc(sh["kind"])} · {sh["bbox_m"][0]:g} x {sh["bbox_m"][1]:g} m'
            f' · {sh["area_m2"]:g} m²{" · mirrored" if sh["mirrored"] else ""}</p>'
            f'<span class="st st-{st}">{ {"complies": "complies", "marked": "marked", "nothing": "nothing of the right room count"}[st]}</span></header>'
            f'<p class="src">From {esc(o["source"])}, apartment {esc(o["apartment"])}.</p>')
    ns = []
    for n in NS:
        c = x["chosen"][n]
        w = "nothing" if not c.get("k") else (f"sample {c['k']}, " + ("complies" if c["complies"] else f"{len(c['broken'])} broken"))
        ns.append(f'<li><b>Best of {n}</b> {esc(w)} <span class="t">GPU {c["gpu_s"]:.0f} s, CPU {c["cpu_s"]:.1f} s</span></li>')
    parts = [head, f'<ul class="ns">{"".join(ns)}</ul>']
    if x.get("_hist"):
        parts.append('<p class="hist t"><b>Chosen with 5 samples, by round:</b> '
                     + " · ".join(f"{esc(r)}: {esc(w)}" for r, w in x["_hist"]) + "</p>")
    m0 = x["samples"][0]["raw"]["margin"] if x["samples"] else 3
    px = round(min(24, max(9, 290 / max(W + 2 * m0, H + 2 * m0))), 1)       # one scale for the card's four main pictures
    p5 = round(min(18, max(7, 240 / max(W, H))), 1)
    pt = round(min(8, 110 / max(W + 2 * m0, H + 2 * m0)), 1)
    # the chosen sample (or, with nothing at N = 5, the first sample) drawn four ways
    k = (c5["k"] or 1) - 1
    s = S[k]
    m = s["raw"]["margin"]
    out_p = PL.outline_prims(x["brief"])
    raw_p = PL.raw_prims(s["raw"], x["brief"]["outline"]["rows"])
    figs = [fig(f"{oid}-out", PL.svg(out_p, px, "none", W, H),
                f"<b>Outline</b> {out_p['area']:g} m², entrance in clay; edges: facade black, core clay, neighbour dashed")]
    figs.append(fig(f"{oid}-raw", PL.svg(raw_p, px, "name", W + 2 * m, H + 2 * m, fs=11),
                    f"<b>Generator, raw</b> sample {k + 1}, engine verdict {esc(ENGINE_WORDS.get(s['engine']['classification'], s['engine']['classification']))}; faded: outside the outline"))
    conv = s["modes"]["none"]
    if conv["ok"]:
        figs.append(fig(f"{oid}-conv", PL.svg(prims_of_plan(conv["plan"], conv.get("areas")), px, "full", W, H),
                        "<b>Converted</b> rooms on the grid, doors inferred, no repair"
                        + ("" if conv.get("count_ok") else f"; wrong room count: {esc(conv.get('count_why'))}")))
    elif conv.get("partial"):
        figs.append(fig(f"{oid}-conv", PL.svg(prims_of_plan(conv["partial"]), px, "full", W, H),
                        f"<b>Converted</b>, rejected: {esc(reason_words(conv['reason']))} (doors found so far drawn)", "bad"))
    else:
        figs.append(fig(f"{oid}-conv", '<div class="none">no plan</div>', f"<b>Converted</b>, rejected: {esc(reason_words(conv['reason']))}", "bad"))
    if s.get("pick"):
        p = s["pick"]
        e = s["modes"][p["mode"]]
        figs.append(fig(f"{oid}-rep", PL.svg(prims_of_plan(e["plan"], p.get("areas")), px, "full", W, H),
                        f"<b>Repaired, chosen</b> {esc(WAY[p['mode']])}" + (", plan unchanged" if p["mode"] != "none" and not e.get("changed") else "")))
    else:
        alt, w = shown_plan(s)
        figs.append(fig(f"{oid}-rep", PL.svg(prims_of_plan(alt), px, "full", W, H) if alt else '<div class="none">no plan</div>',
                        f"<b>Repaired</b> nothing to show: {esc(w)}", "bad"))
    parts.append(f'<div class="row main">{"".join(figs)}</div>')
    # the chosen layout's verdict in words
    if s.get("pick"):
        p = s["pick"]
        x["_why"] = p["why"]
        if p["complies"]:
            verdict = '<p class="ok">Complies with every ticked criterion of its project (plan rules and Furnisher).</p>'
        else:
            verdict = ('<ul class="broken">' + "".join(f"<li>{esc(line_words(x, l))}</li>" for l in p["broken"]) + "</ul>")
        t = s["times"]
        times = (f'GPU {s["gpu_s"]:.1f} s, convert {t["convert"]:.2f} s, repair {t["repair"]:.2f} s, judge {t["judge"]:.2f} s'
                 + (f', Furnisher {t["furnisher"]:.2f} s' if t.get("furnisher") is not None else ", no Furnisher (plan rules failed)"))
        parts.append(f'<div class="verdict"><p><b>Sample {k + 1}</b> seed {esc(s["seed"])} · {esc(WAY[p["mode"]])} · score {p["score"]:g} (lower is better) · {times}</p>{verdict}</div>')
    else:
        parts.append(f'<div class="verdict"><p class="no">None of the first {N_CARD} samples gives the rooms of a {esc(o["type"])}; shown: sample 1 (seed {esc(s["seed"])}).</p></div>')
    # the first five, as the ranking saw them
    five = []
    for j, s2 in enumerate(S[:5]):
        plan, w = shown_plan(s2)
        cls, words = sample_result(s2, x)
        chosen = c5.get("k") == j + 1
        pic = PL.svg(prims_of_plan(plan, (s2.get("pick") or {}).get("areas")), p5, "full", W, H, fs=10) if plan else \
            PL.svg(PL.raw_prims(s2["raw"], x["brief"]["outline"]["rows"]), p5, "name", W + 2 * m, H + 2 * m, fs=10)
        rank = f"rank {s2['rank5']} of the five" if s2.get("rank5") else "not ranked"
        x["_why"] = (s2.get("pick") or {}).get("why")
        bl = ""
        if s2.get("pick") and not s2["pick"]["complies"]:
            bl = '<ul class="bl">' + "".join(f"<li>{esc(line_words(x, l, False))}</li>" for l in s2["pick"]["broken"]) + "</ul>"
        way = f", {WAY[s2['pick']['mode']]}" if s2.get("pick") else ""
        cap = (f'<b>Sample {j + 1}</b>{" · chosen" if chosen else ""} · {esc(rank)}<br><span class="{cls}">{esc(words)}</span>'
               f'<br><span class="t">engine {esc(ENGINE_WORDS.get(s2["engine"]["classification"], "?"))}{esc(way)} · seed {esc(s2["seed"])}</span>{bl}')
        five.append(fig(f"{oid}-s{j + 1}", pic, cap, "five" + (" chosen" if chosen else "")))
    parts.append(f'<h4>The first five samples, as the ranking saw them</h4><div class="row">{"".join(five)}</div>')
    rest = []
    for j, s2 in enumerate(S[5:10], 6):
        plan, w = shown_plan(s2)
        cls, words = sample_result(s2, x)
        pic = PL.svg(prims_of_plan(plan), pt, "none", W, H) if plan else \
            PL.svg(PL.raw_prims(s2["raw"], x["brief"]["outline"]["rows"]), pt, "none", W + 2 * m, H + 2 * m)
        best10 = x["chosen"][10].get("k") == j
        rest.append(fig(f"{oid}-s{j}", pic, f'<b>Sample {j}</b>{" · best of 10" if best10 else ""}<br><span class="{cls}">{esc(words)}</span>', "thumb"))
    if rest:
        parts.append(f'<h4>Samples 6 to 10</h4><div class="row">{"".join(rest)}</div>')
    return f'<article class="card" id="{esc(oid)}" data-type="{esc(o["type"])}" data-st="{st}">{"".join(parts)}</article>'


def bar(n: int, of: int) -> str:
    pc = 0 if not of else round(100 * n / of)
    return f'<div class="bar"><i style="width:{pc}%"></i><span>{n}/{of}</span></div>'


def table(title: str, d: dict, first: str) -> str:
    rows = []
    for k, b in d.items():
        cells = "".join(f"<td>{bar(b[str(n)]['complying'], b['outlines'])}</td><td>{bar(b[str(n)]['right_count'], b['outlines'])}</td>" for n in NS)
        rows.append(f'<tr><th>{esc(k)}</th><td>{b["outlines"]}</td>{cells}<td>{b["5"]["gpu_s_mean"]:.0f} s</td><td>{b["5"]["cpu_s_mean"]:.1f} s</td></tr>')
    hn = "".join(f'<th colspan="2">Best of {n}</th>' for n in NS)
    h2 = "<th>complying</th><th>right rooms</th>" * len(NS)
    return (f'<h3>{esc(title)}</h3><div class="scroll"><table><thead><tr><th rowspan="2">{esc(first)}</th><th rowspan="2">outlines</th>{hn}'
            f'<th colspan="2">per apartment, best of 5</th></tr><tr>{h2}<th>GPU</th><th>CPU</th></tr></thead><tbody>{"".join(rows)}</tbody></table></div>')


CSS = """
:root{color-scheme:light dark;--bg:light-dark(#FAF9F5,#1E1D1A);--ink:light-dark(#141413,#ECE9E1);--gray:light-dark(#6f6c63,#A39F95);
--line:light-dark(rgba(20,20,19,.13),rgba(236,233,225,.15));--clay:light-dark(#D97757,#E0896B);--clay2:light-dark(#9E4A30,#F0A88E);
--ok:light-dark(#4f6a35,#9DB27F);--card:light-dark(#fff,#262522);--sheet:#FFFFFF}
:root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}
*{box-sizing:border-box;min-width:0}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 Inter,system-ui,sans-serif;overflow-x:clip}
.band{padding:clamp(24px,4vw,56px) max(4vw,16px)}
.wrap{max-width:1240px;margin:0 auto}
h1{font-size:clamp(30px,4vw,46px);line-height:1.05;margin:0 0 14px;font-weight:700;letter-spacing:-.01em}
h2{font-size:26px;margin:0 0 10px}h3{font-size:19px;margin:18px 0 8px}h4{font-size:15px;margin:18px 0 6px;color:var(--gray);font-weight:600}
p{max-width:75ch}
.top{border-top:6px solid var(--ink)}
.figs{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;margin:22px 0}
.fig b{display:block;font-size:clamp(34px,5vw,52px);line-height:1;font-weight:700}
.fig.a b{color:var(--clay)}
.fig span{font-size:14px;color:var(--gray)}
.scroll{overflow-x:auto}
table{border-collapse:collapse;font-size:14px;margin:6px 0 18px;min-width:760px}
th,td{padding:6px 8px;border-bottom:1px solid var(--line);text-align:left;vertical-align:middle}
thead th{font-weight:600;color:var(--gray);font-size:13px}
.bar{position:relative;height:20px;background:light-dark(#efece4,#33312D);border-radius:3px;min-width:70px}
.bar i{position:absolute;inset:0 auto 0 0;background:var(--clay);opacity:.75;border-radius:3px}
.bar span{position:relative;padding-left:6px;font-size:13px;font-variant-numeric:tabular-nums}
.filters{position:sticky;top:0;z-index:5;background:var(--bg);border-bottom:1px solid var(--line);padding:10px max(4vw,16px)}
.filters .wrap{display:flex;flex-wrap:wrap;gap:8px 18px;align-items:center}
.seg{display:flex;flex-wrap:wrap;gap:4px}
.seg button{font:inherit;font-size:15px;min-height:40px;padding:6px 12px;border:1px solid var(--line);background:var(--card);color:var(--ink);border-radius:20px;cursor:pointer}
.seg button[aria-pressed=true]{background:var(--ink);color:var(--bg);border-color:var(--ink)}
.seg button:focus-visible{outline:2px solid var(--clay);outline-offset:2px}
#count{color:var(--gray);font-size:14px}
.card{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:16px 18px;margin:18px 0}
.card header{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 14px}
.card h3{margin:0;font-size:22px}
.meta{margin:0;color:var(--gray)}
.src{margin:4px 0 6px;font-size:14px;color:var(--gray)}
.st{font-size:13px;font-weight:600;padding:2px 10px;border-radius:12px}
.st-complies{background:light-dark(#dfe8d3,#3a4a2c);color:var(--ok)}
.st-marked{background:light-dark(#f6dfd5,#4a3027);color:var(--clay2)}
.st-nothing{background:light-dark(#ebe8e0,#3a3834);color:var(--gray)}
.ns{list-style:none;padding:0;margin:6px 0 10px;display:flex;flex-wrap:wrap;gap:4px 18px;font-size:14px}
.t{color:var(--gray);font-size:13px}
.row{display:flex;flex-wrap:wrap;gap:12px;align-items:flex-start}
figure{margin:0;background:var(--sheet);border:1px solid var(--line);border-radius:6px;padding:8px;color:#141413;max-width:100%}
figure svg{display:block;max-width:100%;height:auto;font-family:Inter,system-ui,sans-serif}
figure{flex:0 0 auto}
figcaption{font-size:13px;line-height:1.4;margin-top:6px;max-width:300px}
figure.five{flex:0 1 auto}
figure.five figcaption{max-width:260px}
figure.chosen{outline:3px solid var(--clay);outline-offset:1px}
figure.thumb figcaption{max-width:150px}
figure.bad{background:#fbf7f4}
.none{width:160px;height:90px;display:grid;place-items:center;color:#6f6c63}
.verdict{margin:8px 0 0;font-size:14px}.verdict p{margin:4px 0}
.broken{margin:4px 0;padding-left:20px}.broken li{margin:2px 0}
.broken li::marker{color:var(--clay)}
.bl{margin:4px 0 0;padding-left:16px;color:#4a4842}
.ok{color:#4f6a35;font-weight:600}.mk{color:#9E4A30;font-weight:600}.no{color:#6f6c63;font-weight:600}
.verdict .ok{color:var(--ok)}.verdict .no{color:var(--gray)}
.hide{display:none}
ul.notes li{margin:3px 0}
.rounds{border-top:1px solid var(--line)}
.rnd{border-top:1px solid var(--line);margin-top:14px}
.rcols{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:4px 28px}
.rcols ul{margin:4px 0;padding-left:20px;font-size:15px}.rcols li{margin:3px 0}
.hist{margin:0 0 8px}
@media(max-width:600px){.card{padding:12px}}
"""

JS = """
{const st={type:'all',res:'all'};
const cards=[...document.querySelectorAll('.card')];
function apply(){let n=0;for(const c of cards){const on=(st.type==='all'||c.dataset.type===st.type)&&(st.res==='all'||c.dataset.st===st.res);c.classList.toggle('hide',!on);if(on)n++}
document.getElementById('count').textContent=n+' of '+cards.length+' outlines'}
for(const g of document.querySelectorAll('.seg')){g.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;
for(const x of g.querySelectorAll('button'))x.setAttribute('aria-pressed',x===b?'true':'false');st[g.dataset.k]=b.dataset.v;apply()})}
apply()}
"""


def chosen_words(c: dict) -> str:
    if not c or not c.get("k"):
        return "nothing"
    return f"sample {c['k']}, " + ("complies" if c.get("complies") else f"{len(c.get('broken') or [])} broken")


def rounds_section(root: Path, xs: list) -> str:
    """The review rounds (`<root>/rounds.json`): per round what was seen, what changed, its totals; and per outline the
    layout chosen with 5 samples in each round (set as `_hist` on the cards)."""
    p = root / "rounds.json"
    if not p.exists():
        return ""
    R = json.loads(p.read_text(encoding="utf-8"))
    rows, blocks = [], []
    hist: dict = {}
    for r in R["rounds"]:
        d = Path(r["dir"])
        t = json.loads((d / "summary.json").read_text(encoding="utf-8"))["total"]
        cells = "".join(f"<td>{bar(t[str(n)]['complying'], t['outlines'])}</td><td>{bar(t[str(n)]['right_count'], t['outlines'])}</td>" for n in NS)
        rows.append(f"<tr><th>{esc(r['name'])}</th>{cells}</tr>")
        for q in sorted((d / "judged").glob("*.json")):
            j = json.loads(q.read_text(encoding="utf-8"))
            c = (j.get("chosen") or {}).get(str(N_CARD)) or (j.get("chosen") or {}).get(N_CARD)
            hist.setdefault(j["outline"]["id"], []).append((r["name"], chosen_words(c)))
        saw = "".join(f"<li>{esc(s)}</li>" for s in r.get("saw") or [])
        ch = "".join(f"<li>{esc(s)}</li>" for s in r.get("changes") or [])
        note = f'<p class="t">{esc(r["note"])}</p>' if r.get("note") else ""
        blocks.append(f'<div class="rnd"><h3>{esc(r["name"])}</h3><div class="rcols">'
                      + (f'<div><h4>What the plans showed</h4><ul>{saw}</ul></div>' if saw else "")
                      + f'<div><h4>{"What changed" if saw else "What it is"}</h4><ul>{ch}</ul></div></div>{note}</div>')
    for x in xs:
        x["_hist"] = hist.get(x["outline"]["id"], [])
    hn = "".join(f'<th colspan="2">Best of {n}</th>' for n in NS)
    h2 = "<th>complying</th><th>right rooms</th>" * len(NS)
    table_html = (f'<div class="scroll"><table><thead><tr><th rowspan="2">round</th>{hn}</tr><tr>{h2}</tr></thead>'
                  f'<tbody>{"".join(rows)}</tbody></table></div>')
    rem = "".join(f"<li>{esc(s)}</li>" for s in R.get("remaining") or [])
    return (f'<section class="band rounds"><div class="wrap"><h2>The review rounds</h2><p>{esc(R.get("intro", ""))}</p>{table_html}'
            f'{"".join(blocks)}<h3>What is still wrong</h3><ul class="notes">{rem}</ul></div></section>')


def build(root: Path) -> str:
    sm = json.loads((root / "summary.json").read_text(encoding="utf-8"))
    xs = [load(p) for p in sorted((root / "judged").glob("*.json"))]
    order = {o["id"]: i for i, o in enumerate(json.loads((root / "outlines.json").read_text(encoding="utf-8")))}
    xs.sort(key=lambda x: order.get(x["outline"]["id"], 999))
    rounds_html = rounds_section(root, xs)
    T = sm["total"]
    n_o = T["outlines"]
    g = sm["generate"]
    tm = sm["times_s"]
    figs = [("a", f'{T["5"]["complying"]} of {n_o}', "outlines with a complying layout among the first 5 samples"),
            ("", f'{T["5"]["right_count"]} of {n_o}', "with a layout of the right room count to show (best of 5)"),
            ("", f'{T["10"]["complying"]} of {n_o}', "complying among 10 samples"),
            ("", f'{T["5"]["gpu_s_mean"]:.0f} s', f'GPU per apartment for 5 samples (CPU {T["5"]["cpu_s_mean"]:.1f} s)')]
    fig_html = "".join(f'<div class="fig {c}"><b>{esc(v)}</b><span>{esc(w)}</span></div>' for c, v, w in figs)
    srcs = {"T1": "The architect's project \"test 26-12-12\": the 8 apartments the archive could not fill",
            "FX": "the test building (the 20 apartments of the layout session's sweep)",
            "P2src": "another studio project (6 outlines, for spread: long shallow and large ones)",
            "P3src": "a third studio project (4 outlines, for spread: 3r L shapes, a mirrored 5r)"}
    by_src = {srcs.get(k, k).split(":")[0].split(" (")[0]: v for k, v in sm["by_source"].items()}
    st = sm["stages"]
    head = f"""
<section class="band top"><div class="wrap">
<h1>Layout generator: {T["5"]["complying"]} of {n_o} outlines get a complying layout from 5 samples, {T["5"]["right_count"]} get one to show</h1>
<p>What was tested: {n_o} apartment outlines (1 to 5 rooms; rectangles, L shapes and stepped outlines; mirrored ones) from three studio projects and the test building, each with its project's brief and ticked criteria (Storage room ticked; open kitchen by 1.25 m of shared wall; the largest bedroom "Bedroom", the others "Children's"). For each, the layout generator service gave 10 samples with recorded seeds on {esc((g.get("started") or "")[:10])}. Every sample went through the studio's pipeline as the live loop will run it: conversion to the studio's plan, repair (none, strict, bold; the best kept), the plan rules and ticked criteria, the Furnisher for plans that pass the plan rules, and the ranking. A card below shows per outline the layout the studio would show with 5 tries (its default).</p>
<div class="figs">{fig_html}</div>
<p class="t">Samples: {st.get("samples")}; engine verdict valid {st.get("engine_EXACT_VALID", 0)}, count fallback {st.get("engine_COUNT_FALLBACK", 0)}, invalid {st.get("engine_INVALID", 0)} (not a reason to reject). Converted at least one way: {st.get("converted (any way)", 0)}; right room count: {st.get("right room count", 0)}; passed the plan rules: {st.get("plan rules passed", 0)}; complying: {st.get("complies", 0)}. Chosen way per sample: none {st.get("chosen way: none", 0)}, strict {st.get("chosen way: strict", 0)}, bold {st.get("chosen way: bold", 0)}. GPU {tm["gpu_sample"]["mean"]:.2f} s a sample ({g.get("gpu_s")} s in all, {round((g.get("seconds") or 0) / 60, 1)} min wall clock for the {g.get("results")} samples, the card shared with at most {sm.get("queue_max_jobs")} jobs in the queue). CPU per sample: convert {tm["convert"]["mean"]:.3f} s, repair {tm["repair"]["mean"]:.3f} s, judge {tm["judge"]["mean"]:.3f} s; Furnisher {tm.get("furnisher", {}).get("mean", 0):.2f} s on the {tm.get("furnisher", {}).get("n", 0)} plans that reached it.</p>
{table("By room count", sm["by_type"], "rooms")}
{table("By shape of the outline", sm["by_kind"], "shape")}
{table("By source", by_src, "source")}
<ul class="notes t">
<li>Sources: {"; ".join(esc(v) for v in srcs.values())}.</li>
<li>"Right rooms": one living room (studio in a 1-room apartment), the bedrooms of the type, a kitchen and a bathroom; the ranking shows only such layouts. "Marked": right rooms, but criteria broken; the card lists them.</li>
<li>Areas on the plans: about, inside the walls (cells less half a wall panel on every side); the checker's own figure, quoted in the broken lines, may differ by a few tenths. On the plans: walls black, doors as thin lines in a gap, the entrance in clay, an open kitchen's opening to the living room dashed.</li>
<li>Ids for comments: the card (for example P1-F1-01), its pictures -out, -raw, -conv, -rep, and its samples -s1 to -s10.</li>
</ul>
</div></section>"""
    types = sorted({x["outline"]["type"] for x in xs})
    filt = ('<nav class="filters"><div class="wrap"><div class="seg" data-k="type"><button data-v="all" aria-pressed="true">All rooms</button>'
            + "".join(f'<button data-v="{t}" aria-pressed="false">{t}</button>' for t in types)
            + '</div><div class="seg" data-k="res"><button data-v="all" aria-pressed="true">All results</button>'
            + '<button data-v="complies" aria-pressed="false">Complying</button><button data-v="marked" aria-pressed="false">Marked</button>'
            + '<button data-v="nothing" aria-pressed="false">Nothing</button></div><span id="count"></span></div></nav>')
    cards = "".join(card(x) for x in xs)
    search = ("A review page of floor plans made by a layout generator for apartment outlines: per outline the raw output, the "
              "converted and the repaired plan, the criteria they break, and the other samples. Filter by room count and result; "
              "tables of complying shares by number of tries.")
    return (f'<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'
            f'<title>Layout generator: review of generated and repaired layouts</title><meta name="claude:search" content="{esc(search)}">'
            f'<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&display=swap" rel="stylesheet">'
            f'<style>{CSS}</style></head><body>{head}{rounds_html}{filt}<main class="band" style="padding-top:8px"><div class="wrap">{cards}</div></main>'
            f'<script>{JS}</script></body></html>')


def png(x: dict, path: Path) -> None:
    """One PNG per card: columns = the first five samples; rows = raw, converted, repaired; the chosen one framed."""
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    W, H = frame_of(x)
    S = x["samples"][:5]
    m = S[0]["raw"]["margin"] if S else 3
    c5 = x["chosen"][N_CARD]
    cw = max(3.0, (W + 2 * m) * 0.16)
    ch = max(2.0, (H + 2 * m) * 0.16)
    fig, axs = plt.subplots(4, len(S), figsize=(cw * len(S), ch * 3 + 2.6), squeeze=False,
                            gridspec_kw={"height_ratios": [ch, ch, ch, 2.6]})
    o = x["outline"]
    fig.suptitle(f"{o['id']} · {o['type']} · {o['shape']['kind']} {o['shape']['bbox_m'][0]:g} x {o['shape']['bbox_m'][1]:g} m · "
                 f"best of 5: " + ("nothing of the right room count" if not c5.get("k") else f"sample {c5['k']}, "
                                   + ("complies" if c5["complies"] else f"{len(c5['broken'])} broken")), fontsize=11, x=0.01, ha="left")
    for j, s in enumerate(S):
        PL.draw_mpl(axs[0][j], PL.raw_prims(s["raw"], x["brief"]["outline"]["rows"]), "name", W + 2 * m, H + 2 * m, fs=5.5)
        axs[0][j].set_title(f"sample {j + 1}: raw (engine {ENGINE_WORDS.get(s['engine']['classification'], '?')})", fontsize=8)
        conv = s["modes"]["none"]
        pc = conv.get("plan") or conv.get("partial")
        if pc:
            PL.draw_mpl(axs[1][j], prims_of_plan(pc, conv.get("areas")), "full", W + 2 * m, H + 2 * m, fs=5.5, x0=-m, y0=-m)
        else:
            axs[1][j].axis("off")
        axs[1][j].set_title("converted" + ("" if conv["ok"] else f": {conv['reason']}"), fontsize=8)
        plan, w = shown_plan(s)
        if s.get("pick"):
            PL.draw_mpl(axs[2][j], prims_of_plan(plan, s["pick"].get("areas")), "full", W + 2 * m, H + 2 * m, fs=5.5, x0=-m, y0=-m)
            axs[2][j].set_title(f"chosen way: {WAY[s['pick']['mode']]}", fontsize=8)
        else:
            axs[2][j].axis("off")
            axs[2][j].set_title("no repaired plan", fontsize=8)
        cls, words = sample_result(s, x)
        x["_why"] = (s.get("pick") or {}).get("why")
        lines = [f"rank {s['rank5']} of 5" if s.get("rank5") else "not ranked", words]
        if s.get("pick") and not s["pick"]["complies"]:
            lines += ["- " + line_words(x, l, False) for l in s["pick"]["broken"]]
        lines.append(f"seed {s['seed']}")
        ax = axs[3][j]
        ax.axis("off")
        ax.text(0, 1, "\n".join(_wrap(t, 46) for t in lines), va="top", ha="left", fontsize=7, transform=ax.transAxes,
                color="#9E4A30" if c5.get("k") == j + 1 else "#141413", fontweight="bold" if c5.get("k") == j + 1 else "normal")
        if c5.get("k") == j + 1:
            for r in range(3):
                for sp in axs[r][j].spines.values():
                    sp.set_visible(True)
                axs[r][j].axis("on")
                axs[r][j].set_xticks([])
                axs[r][j].set_yticks([])
                for sp in axs[r][j].spines.values():
                    sp.set_edgecolor("#D97757")
                    sp.set_linewidth(2.5)
    fig.tight_layout(rect=(0, 0, 1, 0.97))
    fig.savefig(path, dpi=110, facecolor="white")
    plt.close(fig)


def _wrap(t: str, n: int) -> str:
    import textwrap
    return "\n".join(textwrap.wrap(t, n)) or t


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--root", required=True)
    ap.add_argument("--no-png", action="store_true")
    a = ap.parse_args(argv)
    root = Path(a.root)
    (root / "page").mkdir(exist_ok=True)
    h = build(root)
    (root / "page" / "index.html").write_text(h, encoding="utf-8")
    print(f"page: {len(h) / 1e6:.2f} MB")
    if not a.no_png:
        (root / "png").mkdir(exist_ok=True)
        for p in sorted((root / "judged").glob("*.json")):
            x = load(p)
            png(x, root / "png" / f"{x['outline']['id']}.png")
        print("png: written")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

"""The `stc brief` commands: `new`, `register`, `show` (T003), `shapes` (T015)."""
from __future__ import annotations

import json
import sys
from pathlib import Path

HOME_HELP = "STC_HOME (default: env STC_HOME, the user config, then the library root)"


def configure(name: str, cp) -> None:
    if name == "show":
        cp.add_argument("brief", help="a registered brief id (e.g. A40-3S) or the path of a brief folder or brief.json")
        cp.add_argument("--home", help=HOME_HELP)
        cp.add_argument("--json", action="store_true", help="machine-readable output")
        cp.set_defaults(func=_show)
    elif name == "register":
        cp.add_argument("path", help="the project's brief folder (with brief.json) or its brief.json")
        cp.add_argument("--id", help="stable id (default: the brief's own id unless it is a content id h-...)")
        cp.add_argument("--version", help="version to register (default: the brief's; a change needs a newer one)")
        cp.add_argument("--home", help=HOME_HELP)
        cp.add_argument("--json", action="store_true", help="machine-readable output")
        cp.set_defaults(func=_register)
    elif name == "shapes":
        cp.add_argument("brief", help="a brief folder (with brief.json and subdivisions.json), a registered id, or the id of a "
                                      "brief derived before")
        cp.add_argument("--version", dest="brief_version", help="brief version (default: the brief's)")
        cp.add_argument("--dry-run", action="store_true", help="derive and report; write nothing into the cache")
        cp.add_argument("--home", help=HOME_HELP)
        cp.add_argument("--json", action="store_true", help="machine-readable output")
        cp.set_defaults(func=_shapes)
    elif name == "new":
        cp.add_argument("--out", required=True, help="folder to write brief.json into (a project folder, not STC_HOME/briefs)")
        src = cp.add_argument_group("from an app export")
        src.add_argument("--from-export", help="a subdivision app export (format apartment-mix-layouts)")
        src.add_argument("--meta", help="the export's .meta.json (default: <export>.meta.json next to it; gives the shares)")
        par = cp.add_argument_group("from parameters")
        par.add_argument("--spec", help="a JSON file with outline, storeys, cores, supports, mix (the options below as keys)")
        par.add_argument("--outline", help="WxD (rectangle at --origin) or a polygon x,y;x,y;... (m)")
        par.add_argument("--origin", default="0,0", help="lower-left corner of a WxD outline (default 0,0); write a value that starts with a minus with =, e.g. --origin=-20,-10 (also for --core and --support)")
        par.add_argument("--storeys", type=int)
        par.add_argument("--core", action="append", default=[], help="x0,y0,x1,y1[:type] or x,y;x,y;...[:type]; repeat per core")
        par.add_argument("--support", action="append", default=[], help="x,y; repeat per support")
        par.add_argument("--mix", help="target shares 30/30/10/20/10 (1r..5r) or 1r=30,2r=30,...")
        par.add_argument("--module", type=float, default=0.625, help="grid module, m (default 0.625)")
        cp.add_argument("--storey-height", type=float, help="storey height, m")
        cp.add_argument("--id", help="id (default: the content id h-<12 hex>)")
        cp.add_argument("--description", default="")
        cp.add_argument("--app", action="store_true",
                        help="run the subdivision app headless on the new brief (pinned local clone only) and write subdivisions.json")
        cp.add_argument("--json", action="store_true", help="machine-readable output")
        cp.set_defaults(func=_new)


def _err(msg: str, code: int = 2) -> int:
    print(f"error: {msg}", file=sys.stderr)
    return code


def _home_or_err(home):
    from .. import config
    h = config.resolve_home(home)
    if h.warning:
        print(f"warning: {h.warning}", file=sys.stderr)
    return h


def _show(a) -> int:
    from .. import config
    from . import store as S
    try:
        if not Path(a.brief).exists():          # a registered id: the home must hold briefs/
            config.require_home(a.home, ("briefs",))
        s = S.summary(a.brief, a.home)
    except (S.BriefError, config.HomeError) as e:
        return _err(str(e))
    print(json.dumps(s, indent=1, ensure_ascii=False) if a.json else S.format_summary(s))
    return 0


def _register(a) -> int:
    from .. import config
    from . import store as S
    try:
        h = _home_or_err(a.home)
        if not h.path.is_dir():
            config.check_home(h, ())
        r = S.register(a.path, brief_id=a.id, version=a.version, home=a.home)
    except (S.BriefError, config.HomeError) as e:
        return _err(str(e))
    if a.json:
        print(json.dumps(r, indent=1, ensure_ascii=False))
    else:
        print(f"{r['status']}: {r['id']} {r['version']} in {r['path']} (content id {r['content_id']})")
    return 0


def _shapes(a) -> int:
    """`stc brief shapes`: the brief's shapes, door walls and shape links (`stc.briefs.shapes`); for B30-3S and A40-3S a
    comparison with the committed archive, nothing written."""
    from .. import config
    from . import shapes as SHP
    from . import store as S
    try:
        config.require_home(a.home, ("archive",))
        r = SHP.run(a.brief, a.brief_version, a.home, dry=a.dry_run)
    except (SHP.ShapesError, S.BriefError, config.HomeError) as e:
        return _err(str(e))
    print(json.dumps(r, indent=1, ensure_ascii=False) if a.json else SHP.format_report(r))
    if r.get("archive") and r["archive"]["links_equal"] != r["archive"]["links_archive"]:
        return 1
    return 0


def _spec_args(a) -> dict:
    """The parameters of `new` from --spec and the options (an option overrides the spec)."""
    from . import new as N
    spec = json.loads(Path(a.spec).read_text(encoding="utf-8")) if a.spec else {}
    origin = [float(v) for v in a.origin.split(",")]
    if spec.get("origin"):
        origin = [float(v) for v in spec["origin"]]
    outline = a.outline or spec.get("outline")
    if outline is None:
        raise N.NewError("no outline (--outline WxD or x,y;x,y;..., or `outline` in --spec)")
    outline = N.parse_outline(outline, origin) if isinstance(outline, str) else [[N._n(x), N._n(y)] for x, y in outline]
    cores = []
    for k, c in enumerate(a.core or spec.get("cores") or [], start=1):
        cores.append(N.parse_core(c, k) if isinstance(c, str) else
                     {"id": c.get("id", f"core-{k}"), "type": c.get("type", "stair-wrap"),
                      "polygon_m": [[N._n(x), N._n(y)] for x, y in c["polygon_m"]]})
    sups = []
    for k, s in enumerate(a.support or spec.get("supports") or [], start=1):
        if isinstance(s, str):
            sups.append(N.parse_support(s, k))
        elif isinstance(s, (list, tuple)):
            sups.append({"id": f"support-{k}", "x_m": N._n(s[0]), "y_m": N._n(s[1])})
        else:
            sups.append({"id": s.get("id", f"support-{k}"), "x_m": N._n(s["x_m"]), "y_m": N._n(s["y_m"])})
    mix = a.mix or spec.get("mix")
    if mix is None:
        raise N.NewError("no mix (--mix 30/30/10/20/10, or `mix` in --spec)")
    shares = N.parse_mix(mix) if isinstance(mix, str) else {k: float(v) for k, v in mix.items()}
    storeys = a.storeys if a.storeys is not None else spec.get("storeys")
    if storeys is None:
        raise N.NewError("no storeys (--storeys N, or `storeys` in --spec)")
    return {"outline": outline, "storeys": int(storeys), "cores": cores, "supports": sups, "shares": shares,
            "types": spec.get("types"), "module": a.module if a.module != 0.625 else float(spec.get("module_m", 0.625)),
            "storey_height_m": a.storey_height if a.storey_height is not None else spec.get("storey_height_m"),
            "description": a.description or spec.get("description", ""), "brief_id": a.id or spec.get("id")}


def _new(a) -> int:
    from .. import config
    from . import new as N
    from . import store as S
    try:
        sub = None
        if a.from_export:
            if a.spec or a.outline or a.core or a.support or a.storeys:
                raise N.NewError("--from-export takes the outline, cores, supports and storeys from the export; "
                                 "do not combine it with --spec, --outline, --core, --support or --storeys")
            doc, sub = N.from_export(a.from_export, shares=N.parse_mix(a.mix) if a.mix else None, meta_path=a.meta,
                                     storey_height_m=a.storey_height, description=a.description, brief_id=a.id)
        else:
            p = _spec_args(a)
            doc = N.build(p["outline"], p["storeys"], p["cores"], p["supports"], p["shares"], storey_height_m=p["storey_height_m"],
                          module=p["module"], types=p["types"], description=p["description"], brief_id=p["brief_id"],
                          provenance={"derived_by": "stc brief new",
                                      "fields": {"*": "command line" + (f" and {Path(a.spec).resolve()}" if a.spec else "")}})
        app_msg = None
        if a.app:
            from . import app as APP
            st = APP.status()
            if not st["ok"]:
                app_msg = f"no subdivisions: {st['message']}"
            else:
                exp = APP.run(N.stub_export(doc), N.runner_shares(doc), Path(a.out) / "app_run", label=doc["id"])
                _doc2, sub = N.from_export(exp, shares=doc["mix"]["target_shares_pct"], brief_id=doc["id"],
                                           storey_height_m=doc.get("storey_height_m"), description=doc.get("description", ""))
                sub["app"]["status"] = st
        written = N.write(a.out, doc, sub)
    except (N.NewError, S.BriefError, config.HomeError, OSError, json.JSONDecodeError) as e:
        return _err(str(e))
    except Exception as e:  # the app run (AppUnavailable, timeouts)
        from . import app as APP
        if isinstance(e, APP.AppUnavailable):
            return _err(str(e), 3)
        raise
    res = {"id": doc["id"], "content_id": S.content_id(doc), "written": written, "subdivisions": len(sub["options"]) if sub else 0}
    if app_msg:
        res["app"] = app_msg
    if a.json:
        print(json.dumps(res, indent=1, ensure_ascii=False))
    else:
        print(f"brief {doc['id']} written to {Path(a.out).resolve()} ({', '.join(Path(w).name for w in written)})")
        if sub:
            print(f"  subdivisions: {len(sub['options'])} app options")
        if app_msg:
            print(f"  {app_msg}", file=sys.stderr)
    return 3 if app_msg else 0

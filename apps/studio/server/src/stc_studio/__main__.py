"""The studio's command line (rebuild R1; before: `stc serve run` and the build command of `stc`).

    python -m stc_studio serve [--port 8765] [--home PATH] [--quiet]
    python -m stc_studio build [--install]
    python -m stc_studio keep-start <folder> ...         (start_state.py: "Start over" makes these projects empty again)
    python -m stc_studio archive-fill fill|adapt|copy|report|stop ...   (archive_fill.py, docs/ARCHIVE_FILL.md)
"""
from __future__ import annotations

import argparse
import sys


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="stc-studio", description="SpatialTimber Design Studio")
    sub = ap.add_subparsers(dest="cmd", metavar="<command>")
    sp = sub.add_parser("serve", help="start the studio's server (127.0.0.1) and print its URL")
    sp.add_argument("--port", type=int, default=8765, help="port on 127.0.0.1 (default 8765; 0 picks a free one)")
    sp.add_argument("--home", help="STC_HOME (default: env STC_HOME, the user config, then the library root)")
    sp.add_argument("--quiet", action="store_true", help="do not log each request")
    bp = sub.add_parser("build", help="build the page into apps/studio/web/dist (served at /)")
    from .cli import configure
    configure("build", bp)
    kp = sub.add_parser("keep-start", help="keep a project nothing was run in as its own start, so Start over makes it empty again")
    kp.add_argument("folder", nargs="+", help="a project folder, or its name in the projects folder")
    fp = sub.add_parser("archive-fill", help="fill or adapt the Apartment Archive with design agents (a throwaway copy of the archive)")
    from . import archive_fill
    archive_fill.add_arguments(fp)
    a = ap.parse_args(argv)
    if a.cmd == "serve":
        from . import app
        return app.run(port=a.port, home_option=a.home, quiet=a.quiet)
    if a.cmd in ("build", "archive-fill"):
        return a.func(a)
    if a.cmd == "keep-start":
        from . import start_state
        for f in a.folder:
            try:
                print(f"kept: {start_state.keep(f)['folder']}")
            except ValueError as e:
                print(f"not kept: {e}", file=sys.stderr)
                return 1
        return 0
    ap.print_help()
    return 2


if __name__ == "__main__":
    sys.exit(main())

"""Where the studio's own files live in the hub (rebuild R1): the page, its build, the apartment mix engine copy.

`apps/studio/server/src/stc_studio/` is this package; the page is `apps/studio/web/` (built into `web/dist/`, served at
`/`); the engine copy is `engines/apartment-mix/` of the hub. `STC_STUDIO_PAGE` and `STC_APARTMENT_MIX`
replace the two folders (a copy elsewhere, a test)."""
from __future__ import annotations

import os
from pathlib import Path

PACKAGE_DIR = Path(__file__).resolve().parent
SERVER_DIR = PACKAGE_DIR.parents[1]          # apps/studio/server
STUDIO_DIR = SERVER_DIR.parent               # apps/studio
HUB_DIR = STUDIO_DIR.parents[1]              # the hub
PAGE_DIR = Path(os.environ.get("STC_STUDIO_PAGE") or (STUDIO_DIR / "web")).resolve()
DIST_DIR = PAGE_DIR / "dist"
ENGINE_DIR = Path(os.environ.get("STC_APARTMENT_MIX") or (HUB_DIR / "engines" / "apartment-mix")).resolve()

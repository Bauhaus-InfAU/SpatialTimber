"""Taken over from the research code: `experiments/E10_interior-generator/scripts/config.py` (sha256 1cb1be445625245b1dc7119603ae63306a2d2386c9f8ad5ef3c055074cc76112).

Rebuild R3 (decision H18): the closure of the names the studio and the archive call, copied byte for byte from the
source lines; only the imports of the other taken-over modules are rewritten (`stc.core`), and the Furnisher
checkout comes from `stc.config` (no machine path). Names: CELL_AREA, ENGINE_CLI, FURNISHER_REPO, GRID, os.
"""

import os

from .. import config as _stc_config

# Furnisher CLI (built bundle; `npm run build` in engine-cli if missing).
# Rebuild R3: the checkout comes from `stc.config.furnisher_repo()` (E10_FURNISHER_REPO, no machine default); without
# it both names are None and `stc.evals.measures.furn.engine` says what to set.
_repo = _stc_config.furnisher_repo()
FURNISHER_REPO = str(_repo) if _repo else None

ENGINE_CLI = os.path.join(FURNISHER_REPO, "furnisher-for-rhino", "engine-cli") if FURNISHER_REPO else None

GRID = 0.625

CELL_AREA = GRID * GRID

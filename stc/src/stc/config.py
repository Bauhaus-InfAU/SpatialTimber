"""Where things live: `STC_HOME` (the folder holding `archive/` and `briefs/`), the library's root and the hub.

Home resolution (decision UO2, `docs/task/DECISIONS.md`), first match wins:

1. the `--home` option of a command;
2. the environment variable `STC_HOME`;
3. the user config file, key `home` (`%APPDATA%\\stc\\config.json` on Windows, `~/.config/stc/config.json` elsewhere,
   `$XDG_CONFIG_HOME/stc/config.json` when that variable is set);
4. the library root of the editable install: the folder above `src/stc/` whose `pyproject.toml` names the project `stc`
   (`<hub>/stc` in the hub).

If none resolves, `HomeError` names the three ways to set it. A home under OneDrive or SharePoint gets a warning (trap
"Synced folders", TASK.md section 9): writes there need the `os.replace` retry of `stc.archive.store`.

`resolve_home` only resolves. `check_home` (used by every command that reads the home, through `stc.cli`) raises a
`HomeError` that names where the home was set when it does not exist or is not an stc home (no `archive/` or `briefs/`
folder where the command needs one).

The research code once vendored under `sources/caadria/` of the old Building Composer clone is own code since rebuild R3
(`stc.core`); since rebuild R5 no code, tool or test default reads the old clone (`library_root` was `clone_root`, kept as
an alias for one round).
"""
from __future__ import annotations

import json
import os
import sys
import tomllib
from dataclasses import dataclass
from pathlib import Path

ENV_HOME = "STC_HOME"
CONFIG_KEY = "home"
SYNCED_MARKERS = ("onedrive", "sharepoint")


class HomeError(RuntimeError):
    """No STC_HOME could be resolved."""


@dataclass(frozen=True)
class Home:
    path: Path
    source: str           # "option", "env", "user-config", "clone-root" (the library root; the value is kept)
    warning: str | None   # set for a synced folder
    config_file: str | None = None   # the user config file, when source is "user-config"

    def describe(self) -> str:
        return {"option": "the option --home", "env": f"the environment variable {ENV_HOME}",
                "user-config": f"the user config file {self.config_file}",
                "clone-root": "the library root (no --home, STC_HOME or user config)"}.get(self.source, self.source)


_PACKAGE_DIR: list = []


def package_dir() -> Path:
    # the package's folder does not move while the process runs: resolved once (H209)
    if not _PACKAGE_DIR:
        _PACKAGE_DIR.append(Path(__file__).resolve().parent)
    return _PACKAGE_DIR[0]


def find_library_root(start: Path | None = None) -> Path | None:
    """The folder above `start` (default: this package) whose pyproject.toml has `[project] name = "stc"`, or None.
    The package's own root is found once per process (H374: read by every zone list, many times per designs read)."""
    if start is None:
        if not _LIBRARY_ROOT:
            _LIBRARY_ROOT.append(_find_library_root(package_dir()))
        return _LIBRARY_ROOT[0]
    return _find_library_root(start)


_LIBRARY_ROOT: list = []


def library_roots() -> list[Path]:
    """The package's library root, then, when that root is in a git worktree (the studio supervisor serves such copies),
    the same folder of the main checkout it belongs to: the places of the files a copy never holds, such as
    `.venv-structure` and `models/` (finding of 2026-12-10 on the served machine: the live copy found neither). Read from the
    worktree's `.git` file, no git run."""
    root = find_library_root()
    if root is None:
        return []
    out = [root]
    g = root / ".git"
    if g.is_file():
        try:
            line = g.read_text(encoding="utf-8").strip()
        except OSError:
            line = ""
        if line.startswith("gitdir:"):
            gd = Path(line[len("gitdir:"):].strip())
            gd = gd if gd.is_absolute() else (root / gd)
            # <main>/.git/worktrees/<name>
            if gd.parent.name == "worktrees" and gd.parent.parent.name == ".git":
                main = gd.parent.parent.parent.resolve()
                if main != root and (main / "pyproject.toml").is_file():
                    out.append(main)
    return out


def _find_library_root(start: Path) -> Path | None:
    p = Path(start).resolve()
    for cand in [p, *p.parents]:
        pp = cand / "pyproject.toml"
        if pp.is_file():
            try:
                with open(pp, "rb") as fh:
                    name = (tomllib.load(fh).get("project") or {}).get("name")
            except (OSError, tomllib.TOMLDecodeError):
                name = None
            if name == "stc":
                return cand
    return None


def library_root() -> Path:
    """The library's root: the folder whose pyproject.toml names the project `stc` (`<hub>/stc` in the hub). It holds
    `deps.lock.json`, `plugin/`, `floorplan-designer/` and `tools/`."""
    root = find_library_root()
    if root is None:
        raise HomeError("the stc package is not inside its library root (no pyproject.toml with name \"stc\" above "
                        f"{package_dir()})")
    return root


# rebuild R5: the old names, kept for one round (callers outside this repository). The code uses the new ones but for two
# files whose bytes are part of stored ids: `evals/measures/furn.py` (in the label of every furn measure) and
# `floorplan/zones.py` (its sha256 is in the tools' stamp, the key of every stored fact); they keep `clone_root`.
clone_root = library_root
find_clone_root = find_library_root
clone_roots = library_roots


ENV_FURNISHER_REPO = "E10_FURNISHER_REPO"


def furnisher_repo() -> Path | None:
    """The Furnisher build of the furniture set `pinned` (the archive's family `furn`, the commit of `deps.lock.json`):
    `E10_FURNISHER_REPO` if set (a checkout, the name the Furnisher wrapper always read), else the hub's copy
    `<hub>/engines/furnisher-d9d6a25` (rebuild R5; it keeps the checkout's layout `furnisher-for-rhino/engine-cli/dist/`),
    else None. The caller checks the CLI's sha256 against the pin."""
    env = (os.environ.get(ENV_FURNISHER_REPO) or "").strip()
    if env:
        return Path(env).expanduser()
    hub = hub_root()
    copy = hub / "engines" / "furnisher-d9d6a25" if hub is not None else None
    return copy if copy is not None and (copy / "manifest.json").is_file() else None


def engine_furnisher_cli(set_name: str) -> Path | None:
    """The hub's copy of a Furnisher build (`<hub>/engines/furnisher/`, its manifest's `set`) for the furniture set
    `set_name`, or None (no hub, another set, or no copy). The caller checks its sha256 against the set's pin."""
    hub = hub_root()
    if hub is None:
        return None
    d = hub / "engines" / "furnisher"
    try:
        man = json.loads((d / "manifest.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    if man.get("set") != set_name:
        return None
    cli = d / "furnisher-cli.cjs"
    return cli if cli.is_file() else None


ENV_SCRATCH = "STC_SCRATCH"

# the hub's tracked folders (its .gitignore): "inside the repository" for the guards of project, home and export folders
HUB_TRACKED = ("apps", "ui", "setup", "docs", "engines", "stc")


def hub_root() -> Path | None:
    """The demonstrator hub that holds this library at `<hub>/stc` (rebuild R1), or None (a clone of its own)."""
    parent = library_root().parent
    return parent if (parent / "setup" / "repos.lock.json").is_file() else None


def repository_root_of(path) -> Path | None:
    """The repository `path` lies inside (or is): the hub (its root or one of its tracked folders; `local/` and the clones
    beside are not the repository) or the library's own clone; None outside both."""
    p = Path(path).resolve()
    hub = hub_root()
    if hub is not None:
        hub = hub.resolve()
        if p == hub or any(p == hub / part or (hub / part) in p.parents for part in HUB_TRACKED):
            return hub
    root = library_root().resolve()
    if p == root or root in p.parents:
        return root
    return None


def scratch_dir() -> Path:
    """Run output and rebuildable caches (gitignored): `STC_SCRATCH`, else `<hub>/local/scratch/stc` in the hub
    (rebuild R1), else `scratch/` of the library root."""
    env = (os.environ.get(ENV_SCRATCH) or "").strip()
    if env:
        return Path(env).expanduser().resolve()
    hub = hub_root()
    if hub is not None:
        return hub / "local" / "scratch" / "stc"
    return library_root() / "scratch"


# ---------------------------------------------------------------- the structure engine and the Berlin map data
# (rebuild R2): every place on this machine the studio reads them from, resolved here; no path into another
# repository is written in the code.

ENV_STRUCTURE_PYTHON = "STC_STRUCTURE_PYTHON"
ENV_SURROGATE_WEIGHTS = "STC_SURROGATE_WEIGHTS"
STRUCTURE_VENV = ".venv-structure"
SURROGATE_WEIGHTS_REL = Path("models") / "fem_surrogate" / "best_model.pth"
ENV_BERLIN_DATA = "STC_BERLIN_DATA"
ENV_MUNICH_DATA = "STC_MUNICH_DATA"


def structure_python(roots: list[Path] | None = None) -> str | None:
    """The Python with torch that runs the structure worker: `STC_STRUCTURE_PYTHON`, else `.venv-structure` of the
    library's root, then of its main checkout (`library_roots`, or `roots`); None when neither names one."""
    env = os.environ.get(ENV_STRUCTURE_PYTHON)
    if env:
        return env
    for root in (library_roots() if roots is None else roots):
        for rel in (("Scripts", "python.exe"), ("bin", "python")):
            p = Path(root) / STRUCTURE_VENV / Path(*rel)
            if p.is_file():
                return str(p)
    return None


def surrogate_weights(roots: list[Path] | None = None) -> Path | None:
    """The structural surrogate's weights: `STC_SURROGATE_WEIGHTS` (None when it names no file), else
    `models/fem_surrogate/best_model.pth` of the library's root, then of its main checkout; None when there is none."""
    env = os.environ.get(ENV_SURROGATE_WEIGHTS)
    if env:
        p = Path(env)
        return p if p.is_file() else None
    for root in (library_roots() if roots is None else roots):
        p = Path(root) / SURROGATE_WEIGHTS_REL
        if p.is_file():
            return p
    return None


BERLIN_PREVIEW_REL = Path("apps") / "studio" / "server" / "data" / "berlin_preview"   # the hub's bundled preview pack
PREVIEW_WORD = "preview"   # STC_BERLIN_DATA=preview: the bundled pack even where the full data is on the computer


def berlin_preview() -> Path | None:
    """The preview pack of the Berlin map data in the hub (2026-12-15, `setup/fetch_berlin.py --preview`): the square
    around the demonstrator's site, frozen and dated in its `PREVIEW.json`; None outside a hub or without the pack."""
    hub = hub_root()
    p = hub / BERLIN_PREVIEW_REL if hub is not None else None
    return p if p is not None and (p / "PREVIEW.json").is_file() else None


def berlin_data() -> Path:
    """The Berlin map data the studio's site reads (`STC_BERLIN_DATA`, else `<hub>/local/data/berlin` when it is there,
    else the hub's preview pack `berlin_preview`, else `data/berlin` beside the library's root):
    `lod2/berlin_full/` (the LoD2 tiles, Geoportal Berlin, dl-de/zero-2.0), `ground/gebaeude.gpkg`,
    `ground/flurstuecke.gpkg` (when present) and `ground/berlin_ground.sqlite` (the cadastre and the local ground
    store), and `cache/` (what the site makes of them: the address index, tiles, the stream and the ground groups). The
    preview pack has the same layout without the zips and the GeoPackages; `STC_BERLIN_DATA=preview` picks it even
    where the full data is there (a check of the pack on a machine that has both)."""
    env = (os.environ.get(ENV_BERLIN_DATA) or "").strip()
    preview = berlin_preview()
    if env.lower() == PREVIEW_WORD:
        if preview is None:
            raise HomeError(f"{ENV_BERLIN_DATA}=preview, but the hub has no preview pack at {BERLIN_PREVIEW_REL}")
        return preview
    if env:
        return Path(env).expanduser().resolve()
    hub = hub_root()
    if hub is not None:
        full = hub / "local" / "data" / "berlin"
        return full if full.is_dir() or preview is None else preview
    return library_root().parent / "data" / "berlin"


def munich_data() -> Path:
    """The Munich map data the studio's site reads, its second city (`STC_MUNICH_DATA`, else `<hub>/local/data/munich`,
    else `data/munich` beside the library's root): `lod2/` (the LoD2 tiles of 1 x 1 km, `LoD2_<te>_<tn>.zip`),
    `ground/munich_ground.sqlite` (the local ground store), `cache/` (the address index, the stream, the ground groups)
    and optionally `city.json` (apps/studio/server/src/stc_studio/cities.py). There is no preview pack: where the folder
    is missing the studio does not offer the city."""
    env = (os.environ.get(ENV_MUNICH_DATA) or "").strip()
    if env:
        return Path(env).expanduser().resolve()
    hub = hub_root()
    if hub is not None:
        return hub / "local" / "data" / "munich"
    return library_root().parent / "data" / "munich"


def user_config_path(env: dict | None = None) -> Path:
    env = os.environ if env is None else env
    if sys.platform.startswith("win"):
        base = env.get("APPDATA")
        if base:
            return Path(base) / "stc" / "config.json"
        return Path.home() / "AppData" / "Roaming" / "stc" / "config.json"
    xdg = env.get("XDG_CONFIG_HOME")
    return (Path(xdg) if xdg else Path.home() / ".config") / "stc" / "config.json"


def synced_warning(path: Path) -> str | None:
    low = [part.lower() for part in Path(path).parts]
    if any(any(m in part for m in SYNCED_MARKERS) for part in low):
        return (f"STC_HOME {path} lies in a OneDrive or SharePoint folder: synced folders can block os.replace (WinError 5); "
                "writes keep a retry, but a home outside synced folders is safer")
    return None


def _read_user_config(path: Path) -> str | None:
    if not path.is_file():
        return None
    try:
        with open(path, encoding="utf-8") as fh:
            doc = json.load(fh)
    except (OSError, json.JSONDecodeError) as e:
        raise HomeError(f"user config {path} cannot be read: {e}") from e
    val = doc.get(CONFIG_KEY) if isinstance(doc, dict) else None
    return val or None


def resolve_home(option: str | os.PathLike | None = None, env: dict | None = None,
                 config_path: Path | None = None, clone: Path | None | bool = True) -> Home:
    """Resolve STC_HOME in the order of decision UO2. `clone=False` disables the library-root fallback (tests);
    `clone=<Path>` replaces it."""
    env = os.environ if env is None else env
    cfg_used = None
    if option:
        p, src = Path(option), "option"
    elif env.get(ENV_HOME):
        p, src = Path(env[ENV_HOME]), "env"
    else:
        cfg = config_path or user_config_path(env)
        val = _read_user_config(cfg)
        if val:
            p, src = Path(val), "user-config"
            cfg_used = str(cfg)
        else:
            root = find_library_root() if clone is True else (clone or None)
            if root is None:
                raise HomeError("STC_HOME is not set. Set it in one of three ways: the option --home PATH, the environment "
                                f"variable {ENV_HOME}, or the key \"{CONFIG_KEY}\" in {cfg}")
            p, src = Path(root), "clone-root"
    p = p.expanduser().resolve()
    return Home(path=p, source=src, warning=synced_warning(p), config_file=cfg_used if src == "user-config" else None)


HOME_PARTS = ("archive", "briefs")


def check_home(home: Home, need: tuple = HOME_PARTS) -> Home:
    """`home` unchanged when it exists and holds the folders in `need`; else a `HomeError` naming where it was set."""
    p = home.path
    if not p.exists():
        raise HomeError(f"STC_HOME {p} does not exist (set by {home.describe()}); point it at a folder holding archive/ and "
                        "briefs/ (the library root holds both)")
    if not p.is_dir():
        raise HomeError(f"STC_HOME {p} is not a folder (set by {home.describe()})")
    missing = [n for n in need if not (p / n).is_dir()]
    if missing:
        raise HomeError(f"STC_HOME {p} is not an stc home: no {' and no '.join(m + '/' for m in missing)} (set by "
                        f"{home.describe()}); an stc home holds archive/ and briefs/ (the library root holds both)")
    return home


def require_home(option: str | os.PathLike | None = None, need: tuple = HOME_PARTS, **kw) -> Home:
    """`resolve_home` then `check_home`."""
    return check_home(resolve_home(option, **kw), need)

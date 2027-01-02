# setup

Everything needed to stand SpatialTimber up on a Windows machine, and to get what is not in git: the Python environments, the model files and the map data.

This page is written for people and for coding agents alike. An agent asked to "set the project up", "get the data" or "get the models" finds every step here; nothing else is needed besides the repository's root `README.md`.

## The short way

1. Clone: `git -c core.autocrlf=false clone https://github.com/Bauhaus-InfAU/SpatialTimber.git`
2. `powershell -ExecutionPolicy Bypass -File setup\bootstrap.ps1` checks the tools, makes the two Python environments `local\envs\stc` and `local\envs\structure`, installs and builds the pages, and takes data from a bundle folder if one is given. It only adds what is missing and never overwrites or deletes. It ends with the machine check. The Layout Generator's own environment `local\envs\ag050` (conda, torch with CUDA) is not automated: follow `docs\installation.md` of the repository `SpatialTimber-Apartment_Generators` at tag v0.5.0.
3. Get the data that is not in git, see "What is not in git and how to get it" below. The Berlin map comes with a preview in the repository; the model files and the archive do not.
4. `powershell -NoProfile -ExecutionPolicy Bypass -File setup\check.ps1` lists what is still missing. It reads only.
5. Start: `setup\buttons\Start SpatialTimber.cmd` (the home page on http://127.0.0.1:8760/), `setup\buttons\Start studio.cmd` (the Design Studio on http://127.0.0.1:8765/).

## What is in this folder

| File | What it does |
|---|---|
| `repos.lock.json` | The one list of what the ensemble is made of: every engine repository with its pinned commit, the run times, and under `data_outside_git` everything that is not in git. |
| `bootstrap.ps1` | Stands the ensemble up: tools check, two Python environments, pages installed and built, data from a bundle folder if one is given with `-Data`. Safe to run again. |
| `check.ps1` | Reads the machine and lists what is missing or wrong. Changes nothing. Exit code 0 means nothing is missing. |
| `env.ps1` | Puts Node 20.11.0 first on the path for this shell: `. setup\env.ps1` before any `npm`, `node` or server command. |
| `fetch_berlin.py` | Gets the Berlin map data from the providers' own servers and builds what the Design Studio reads. See below. |
| `make_bundle.ps1` | On a machine that has the data: copies everything that is not in git into one folder, to carry to another machine and give to `bootstrap.ps1 -Data`. Publishes nothing. |
| `start_launcher.ps1`, `stop_launcher.ps1` | Start and stop the home page and the tools started from it. Stop touches only the process the start recorded. |
| `start_studio.ps1`, `stop_studio.ps1` | Start and stop the Design Studio. |
| `buttons\` | The same commands as files to double-click. |
| `constraints-stc.txt`, `requirements-structure.txt` | The pinned Python packages of the two environments `bootstrap.ps1` makes. |
| `paths.ps1`, `caddy\`, `*_public.ps1`, `web_login.ps1`, `allow_public_firewall.ps1`, `*_v53.ps1` | Optional access from outside the machine and the previous studio version. Not needed to run the tools locally. |

## What is not in git and how to get it

All of it lands under `local\` or `archive\`, which git ignores. Never commit any of it.

### Model files

Both models are public on Hugging Face under the organisation [Bauhaus-InfAU](https://huggingface.co/Bauhaus-InfAU). Each repository's card lists every file with its size and SHA-256; compare after the download.

The command line tool comes with the package `huggingface_hub`: `python -m huggingface_hub.cli.hf download ...`. No account is needed for public files.

| Model | Repository | Goes to |
|---|---|---|
| Structure Check | [Bauhaus-InfAU/SpatialTimber-StructureSurrogate](https://huggingface.co/Bauhaus-InfAU/SpatialTimber-StructureSurrogate), file `best_model.pth` | `local\models\fem_surrogate\best_model.pth` |
| Layout Generator, our three files | [Bauhaus-InfAU/SpatialTimber-LayoutGenerator](https://huggingface.co/Bauhaus-InfAU/SpatialTimber-LayoutGenerator), `final\weights.pt`, `final\initial_adapter.pt`, `count\numeric_initializer.pt` | `local\models\ag\project\` (keeping the two folders) |
| Layout Generator, the base model | [black-forest-labs/FLUX.1-schnell](https://huggingface.co/black-forest-labs/FLUX.1-schnell) at revision `741f7c3ce8b383c54771c7003378a50191e9efe9` | `local\models\ag\FLUX.1-schnell\` |
| Layout Generator, the training adapter | [ostris/FLUX.1-schnell-training-adapter](https://huggingface.co/ostris/FLUX.1-schnell-training-adapter) at revision `2715e8057d640acb4519b99f1d138ed3f1ac227c` | `local\models\ag\FLUX.1-schnell-training-adapter\` |

```
python -m huggingface_hub.cli.hf download Bauhaus-InfAU/SpatialTimber-StructureSurrogate best_model.pth --local-dir local\models\fem_surrogate
python -m huggingface_hub.cli.hf download Bauhaus-InfAU/SpatialTimber-LayoutGenerator --include "final/*" "count/*" --local-dir local\models\ag\project
```

The Layout Generator's engine checks every model file against the checksums in its own `model.json` before it loads, and reads the folder through `local\models\ag\resources.json`. Which files of the base model it needs and how `resources.json` is written is in the engine's own `docs\installation.md` (repository `SpatialTimber-Apartment_Generators` at tag v0.5.0). The base model is about 23 GB.

State of this part: the two project repositories are public and their checksums were read back after the upload. The download commands above have not yet been run on a clean machine.

### Berlin map data

The Design Studio's site step reads a map of Berlin: the 3D building model, the ground (plots, streets, pavements, trees) and the addresses. It comes in two sizes.

**The preview pack, always there.** The repository carries a small frozen copy for the 1 x 1 km square around the demonstrator's site: `apps\studio\server\data\berlin_preview`, about 3.6 MB, with `PREVIEW.json` naming its date, extent, sources and licence. A fresh clone runs the studio on it without any download, and everybody sees the same city whatever the providers change later. On the preview the studio says so where a building is picked, its `/api/health` reports the map data as "preview", an address outside the square is answered with "outside the preview area", and the 3D city ends at the square. It has no OpenStreetMap benches and playgrounds. It is rebuilt only on purpose, with `fetch_berlin.py --preview <empty folder> --data <work folder>`, which never overwrites a pack.

**All of Berlin, an optional download.** About 4.5 GB in `local\data\berlin` (or the folder named by `STC_BERLIN_DATA`). When it is there the studio uses it and the preview is ignored. The project does not republish this data. `fetch_berlin.py` gets it from the providers and builds the rest:

```
local\envs\stc\Scripts\python.exe setup\fetch_berlin.py
```

| Step | Source | Result in the data folder |
|---|---|---|
| `lod2` | the feed https://gdi.berlin.de/data/a_lod2/atom/ of Geoportal Berlin: 925 zipped CityGML tiles of 1 x 1 km | `lod2\berlin_full\LoD2_<e>_<n>.zip`, 1.8 GB |
| `wfs` | eleven layers of the WFS https://gdi.berlin.de/services/wfs/ of Geoportal Berlin, page by page | `raw\wfs\<layer>\page_NNNN.json` |
| `osm` | benches and playgrounds from OpenStreetMap through the Overpass API | `raw\osm.json` |
| `store` | built from `raw\` by the studio's `apps\studio\server\tools\ground_store.py` | `ground\berlin_ground.sqlite`, 1.8 GB |
| `buildings` | built from the WFS layer `alkis_gebaeude:gebaeude` | `ground\gebaeude.gpkg`, 0.3 GB |
| `index` | built by the studio's `tools\site_addresses.py --index` | `cache\addresses.sqlite` |
| `stream` | built by the studio's `tools\site_stream.py --all` | `cache\stream\v1\<e>_<n>.bin`, 0.5 GB |

What to know before running it:

- Whoever sets the project up for someone, person or agent, tells them that they see the preview and offers this download. It is started only when they want it.
- It needs the environment `local\envs\stc` (made by `bootstrap.ps1`) and the network. It is the only thing here that fetches from outside; the running tools never do.
- Every step is resumable and skips what is already there. Stop it and start it again at will. It never overwrites a finished file: to rebuild one, move the old file away first.
- One step or several: `--steps lod2` or `--steps store,buildings,index`. Another folder: `--data <folder>`.
- The whole city takes several hours, most of it in the `wfs` step, because the city's server throttles bursts and the script asks one page at a time with a pause. Do not run several copies at once and do not shorten the pauses.
- `raw\` is only the downloads the store and the GeoPackage are built from. It may be deleted when both are built.
- A test in two minutes: `local\envs\stc\Scripts\python.exe setup\fetch_berlin.py --sample --data local\scratch\berlin_sample` gets 2 x 2 km around the demonstrator's site into a scratch folder. `--sample` refuses to run without `--data`, so a test never lands in the real folder. To see the studio read it, start a second studio on another port with `STC_BERLIN_DATA` set to that folder.
- The data is the providers' state of the day of the download, so buildings and trees differ slightly from an older copy.

Terms of the sources:

- Geoportal Berlin (Senatsverwaltung für Stadtentwicklung, Bauen und Wohnen Berlin): Datenlizenz Deutschland Zero 2.0, https://www.govdata.de/dl-de/zero-2-0. Courtesy credit: Geodaten © Geoportal Berlin.
- OpenStreetMap: © OpenStreetMap contributors, Open Database License 1.0.

State of this part: the sample run was done on 2026-12-15 and passed every step; its tiles were byte-identical to an older full download, its footprints matched that copy to rounding, and the studio's code read the result. The full run over the whole city has not been repeated with this script; the data in use was made the same way, with the scripts this one was written from.

### The archive of designed apartments

`archive\` is its own git repository. Its data is published at https://github.com/Bauhaus-InfAU/SpatialTimber-Apartment-Archive (CC BY 4.0); using a clone of that repository as `archive\` has not been tested yet. The tested way between machines is a git bundle: `make_bundle.ps1` on the machine that has it, `bootstrap.ps1 -Data <folder>` on the new one. Its stored measures (`archive\archive\facts.sqlite`) are rebuilt by `bootstrap.ps1` when the bundle carries none, which takes many minutes. Without the archive the Archive tool and the studio's reuse step have nothing to show; the other tools run.

### Local documents

`local\docs\` holds documents the project may link to but not publish, such as the housing guideline the Furnisher cites. They are never committed and come only with a bundle.

## Rules for changes here

- A new engine version arrives as a new pin in `repos.lock.json` together with the new `manifest.json` of the copy under `engines\`. Engines are never edited in this repository.
- Scripts here only add. A script that deletes or overwrites data does not belong in this folder.
- Start and stop scripts touch only the process they recorded themselves.
- No user paths, machine names, passwords, keys or tokens in any file of this folder.

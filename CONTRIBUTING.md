# Working on the SpatialTimber demonstrator

This repository holds the whole demonstrator: the home page, the Design Studio and the five tools, the shared look and the setup scripts. Everyone in the team can clone it, run it, file issues and propose changes. Every change to `main` goes through a pull request that Martin Bielik approves.

## Get it and run it

1. Needed on the machine: Windows, git, Node 20.11.0 through fnm (`fnm install 20.11.0`), Python 3.12. For the Layout Generator and the Structure Check an NVIDIA graphics card with a current driver.
2. Clone with unchanged line endings: `git -c core.autocrlf=false clone https://github.com/Bauhaus-InfAU/SpatialTimber.git`
3. Stand it up: `powershell -ExecutionPolicy Bypass -File setup\bootstrap.ps1`. With the data bundle (archive, model weights; ask Martin where it is) add `-Data <bundle folder>`, and `-Structure` for the Structure Check's environment. The script only adds what is missing and ends with a check of the machine.
4. Start: `setup\buttons\Start SpatialTimber.cmd`, then http://127.0.0.1:8760/. Stop: `setup\buttons\Stop SpatialTimber.cmd`.
5. `setup\check.ps1` reads the machine and says what is missing. It changes nothing.

Without the data bundle the pages build, but the tools that need the archive or a model do not have their data.

## Give feedback

Open an issue: https://github.com/Bauhaus-InfAU/SpatialTimber/issues/new/choose. There are three forms: something does not work, feedback or request, a fact is wrong or missing. One issue per point. A screenshot with a mark on it helps most.

Issues are read in batches, sorted by tool, and answered in the issue. An issue is closed by the pull request that settles it or with a line saying why it stays as it is.

## Change something

1. Make a branch from the current `main`: `git switch -c <tool>/<short-name>`, for example `furnisher/window-rule`.
2. Stay inside one folder where you can: `apps/<name>/` for a tool, `ui/` for the shared look, `stc/` for the shared Python library, `setup/` for the scripts. The folders under `engines/` are runtime copies of the engines and are not edited here: an engine changes in its own repository and arrives here as a new pin in `setup/repos.lock.json`.
3. Check before you push: `npm run typecheck`, `npm run build`, `npm test --workspaces --if-present`, and the page in the browser.
   If it changes what a visitor sees or does in a tool, check that tool's page in the [User Guide](docs/guide/README.md) and say in the pull request whether it still holds.
4. Push the branch and open a pull request against `main`. Say what changes, where, and how you checked it. Link the issue with `Closes #<number>`.
5. Martin reviews. `main` accepts nothing without his approval, and a new push to the pull request asks for it again.

## What is not in this repository

Model weights, the Berlin map data, the archive of designed apartments and the local documents are not in git. `setup/repos.lock.json` lists them under `data_outside_git`, `setup/README.md` says how to get each of them, and `NOTICE` says which terms apply to what. Never commit model files, data sets, the housing guideline's PDF, passwords or keys.

## Wording

Everything a visitor reads is in English and uses the tools' public names (Design Studio, Archive, Apartment Mix, Layout Generator, Furnisher, Structure Check). People are named on the About panel only.

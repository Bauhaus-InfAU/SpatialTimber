# Patches to Iuliia's app

Empty on purpose: the studio wraps her code instead of patching it. A patch, if ever needed, is a `git apply` file `NNN_<what>.patch` against `apartment-mix-app/`, with a line in `../VENDOR.md` saying why; `stc studio vendor-update` applies the patches in name order to a staged copy before its checks and lists them in `../manifest.json`.

# Start the apps

The tools run on your own computer and open in the browser. Nothing is sent to the internet, with one exception: the chat of the Design Studio.

## On a computer where everything is set up

1. Open the project folder and in it the folder `setup\buttons`.
2. Double-click **Start SpatialTimber**. A small window opens, and after a few seconds the browser shows the home page. If it does not, open http://127.0.0.1:8760/ yourself.
3. On the home page click **Start all**, or click the tile of the one tool you need. A tile that is not running starts with the first click.

The two models start by themselves together with the home page. The layout model needs about a minute until it is loaded; the structure model is ready after a few seconds.

Tip: right-click *Start SpatialTimber* and choose *Send to > Desktop (create shortcut)*. In Windows 11 this entry is under *Show more options*.

## Stop

Double-click **Stop SpatialTimber** in `setup\buttons`. It stops the home page and the tools that were started from it. The Design Studio has its own button, **Stop studio**.

Closing the browser does not stop anything.

## Addresses

Each tool also works on its own, without the home page.

| Tool | Address |
|---|---|
| Home page | http://127.0.0.1:8760/ |
| Design Studio | http://127.0.0.1:8765/ |
| Apartment Archive | http://127.0.0.1:8771/ |
| Apartment Mix | http://127.0.0.1:8772/ |
| Layout Generator | http://127.0.0.1:8773/ |
| Furnisher | http://127.0.0.1:8774/ |
| Structure Check | http://127.0.0.1:8775/ |

These addresses work only on the computer on which the tools run.

## On a new computer

You need Windows, git, Node 20.11.0 and Python 3.12. The steps are in [setup/README.md](../../setup/README.md); allow time for the downloads. Not every tool needs everything:

| Tool | What it needs besides the code |
|---|---|
| Furnisher | nothing more |
| Apartment Mix | for its scores the archive of apartments and the structure model; without them it still divides the floors |
| Apartment Archive | the archive of apartments |
| Structure Check | the structure model (167 MB); it also runs without a graphics card, about 40 times slower |
| Layout Generator | the layout model (the base model alone is about 23 GB) and an NVIDIA graphics card with about 25 GB of free memory |
| Design Studio | the archive of apartments and, for some steps, both models. A small map of Berlin (1 x 1 km) is included; the whole city is an optional download of about 4.5 GB |

`setup\check.ps1` lists what is missing on your computer. It changes nothing.

## When something does not work

| What you see | What to do |
|---|---|
| The browser says that the page cannot be reached | The home page is not running. Double-click *Start SpatialTimber* again; it is safe to do this twice. |
| A tile says *Loading the model* | Wait. The layout model needs about a minute. |
| A tile says *Not available* | Click it to start the tool again. If that does not help, open the tool's line in the control panel on the right: it shows the log. |
| *Running, started elsewhere* | The tool runs, but it was not started from this page. You can use it normally; stop it where it was started. |
| The Layout Generator does not start | Other programs may be using the graphics card. The control panel shows under *Computer* how much of its memory is in use. |
| A tool behaves strangely after an update | Reload the page with Ctrl + F5. |

If you need help, please open an issue with a screenshot: https://github.com/Bauhaus-InfAU/SpatialTimber/issues/new/choose.

Last checked: 2027-01-02.

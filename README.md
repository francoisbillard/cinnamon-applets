# Cinnamon applets

A small collection of applets for the **Cinnamon** desktop (Linux Mint), by François Billard.

Each applet is a folder named after its UUID (for example `jello@fran`): that folder is the applet itself, the one that gets installed. Open it to see the applet's features and its own instructions.

| Applet | What it does |
|---|---|
| [**Jello**](jello@fran/) | A wobbly jelly cube in your panel. Grab it, throw it, shake it, and flip its glass box upside down: gravity always wins. A tribute to the SGI/IRIX jelly cube demo. |
| [**Météo 15 jours**](meteo15@fran/) | A 15-day weather forecast, rain in the next hour and an interactive map of France (Open-Meteo, Météo-France AROME). |
| [**Bourse**](bourse@fran/) | Stock prices in your panel, from ISIN codes or Yahoo tickers. |

[![Jello](jello@fran/screenshot.png)](jello@fran/)

## Installation

Every applet installs the same way: copy its UUID folder into `~/.local/share/cinnamon/applets/`, then add it to your panel.

With git:

```bash
git clone https://github.com/francoisbillard/cinnamon-applets.git
mkdir -p ~/.local/share/cinnamon/applets
cp -r cinnamon-applets/jello@fran ~/.local/share/cinnamon/applets/
```

Without git, in a single command (replace `jello@fran` with the applet you want: `bourse@fran`, `meteo15@fran`):

```bash
APPLET=jello@fran; mkdir -p ~/.local/share/cinnamon/applets && \
curl -L https://github.com/francoisbillard/cinnamon-applets/archive/refs/heads/main.tar.gz \
  | tar xz --strip-components=1 -C ~/.local/share/cinnamon/applets "cinnamon-applets-main/$APPLET"
```

Then right-click your panel, choose **Applets**, select the applet and click **+** (Add to panel).

If the applet does not show up in the list, restart Cinnamon with <kbd>Alt</kbd>+<kbd>F2</kbd>, then type `r` and press <kbd>Enter</kbd>.

## Tools

- `tools/build_meteo_assets.py` regenerates the map of France and the weather icons of `meteo15@fran`. Not needed to use the applet.

## Requirements

- Linux Mint, or any distribution running the Cinnamon desktop.
- The applets are developed and tested on Linux Mint 22.3 with Cinnamon 6.6. Each applet's README lists anything extra it needs.

## Credits

- Created by **François Billard**.
- ✦ **Made with Claude.** These applets were developed with the help of Claude (Anthropic). The author designed, tested and validated them.

## License

To be defined.

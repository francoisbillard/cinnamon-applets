# Cinnamon applets

Four applets for the **Cinnamon** desktop (Linux Mint), by François Billard.

| | Applet | What it does |
|---|---|---|
| 🟩 | [**Jello**](jello@fran/) | A wobbly jelly cube in your panel. Grab it, throw it, shake it, flip its glass box: gravity always wins. A tribute to the SGI/IRIX jelly cube demo. |
| 🌦️ | [**Atlas Meteo**](atlas-meteo@fran/) | 15-day weather on an animated globe: worldwide forecasts, official warnings, rain in the next hour, and clickable maps of every country. In six languages. |
| 🟠 | [**Clinnamon**](clinnamon@fran/) | Your panel changes colour when a Claude Code waits for you, even in a hidden terminal. Also: chat with named system prompts, detachable windows, and your Claude plan usage. In thirteen languages. |
| 📈 | [**Bourse**](bourse@fran/) | Stock prices in your panel, from ISIN codes or Yahoo tickers. Interface in French. |

Each applet is a folder named after its UUID. That folder is the applet itself: it is what gets installed. Open it to see a screenshot, the full feature list and the settings.

## Installation

Copy the applet's folder into `~/.local/share/cinnamon/applets/`, then add it to your panel.

With git:

```bash
git clone https://github.com/francoisbillard/cinnamon-applets.git
mkdir -p ~/.local/share/cinnamon/applets
cp -r cinnamon-applets/jello@fran ~/.local/share/cinnamon/applets/
```

Without git, in a single command (replace `jello@fran` with `atlas-meteo@fran`, `clinnamon@fran` or `bourse@fran`):

```bash
APPLET=jello@fran; mkdir -p ~/.local/share/cinnamon/applets && \
curl -L https://github.com/francoisbillard/cinnamon-applets/archive/refs/heads/main.tar.gz \
  | tar xz --strip-components=1 -C ~/.local/share/cinnamon/applets "cinnamon-applets-main/$APPLET"
```

Then right-click your panel, choose **Applets**, select the applet and click **+** (Add to panel).
If it does not show up in the list, restart Cinnamon with <kbd>Alt</kbd>+<kbd>F2</kbd>, then `r` and <kbd>Enter</kbd>.

## Requirements

Linux Mint, or any distribution running Cinnamon. The applets are developed and tested on Linux Mint 22.3 with Cinnamon 6.6. They need nothing else: no API key, no extra package. The exception is Clinnamon, which works with the Claude Code already installed and signed in on your computer.

## Repository layout

```
bourse@fran/      Bourse applet
jello@fran/       Jello applet
atlas-meteo@fran/ Atlas Meteo applet
clinnamon@fran/   Clinnamon applet
tools/            For development only, not needed to use the applets:
                  build_meteo_assets.py  maps, city lists, icons and logo of Atlas Meteo
                  update_po.py           translations of Atlas Meteo
                  package_spice.py       prepares an applet for the Cinnamon Spices catalogue
```

## Credits

- Created by **François Billard**.
- ✦ **Made with Claude.** These applets were developed with the help of Claude (Anthropic). The author designed, tested and validated them.

## License

MIT — see [LICENSE](LICENSE). Each applet folder also contains a copy, so it stays licensed when installed on its own.

The France map data bundled with Atlas Meteo comes from IGN Admin Express (via france-geojson) and is under Licence Ouverte 2.0 / Etalab.

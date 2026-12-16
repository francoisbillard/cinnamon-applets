# Jello

**A wobbly jelly cube that lives in your Cinnamon panel.**

Jello is a Cinnamon applet that pays tribute to the jelly cube demo of the Silicon Graphics workstations running IRIX. A soft-body object made of jelly bounces around a glass box. You can grab it, throw it, shake it and turn the box upside down, and gravity always pulls it back down.

![Jello popup: a soft jelly cube pulled by one corner inside its glass box, with the controls and settings below](screenshot.png)

The panel shows a tiny live version of the jelly. Click it to open the popup with the full simulation.

---

## Features

- **Real soft-body physics**: a mass-spring lattice with shape matching, so the jelly squishes, wobbles and settles back into shape.
- **Gravity stays fixed in the world.** Tilt or flip the box and the contents fall. The floor and its checkerboard never rotate; only the box does.
- **Seven models**: Cube, Duck, Teddy, Glouglou (a googly-eyed blob), Donut, Teapot (the famous Utah teapot of 3D graphics) and Jellyfish (it swims on its own while the popup is open).
- **Hands-on control**:
  - drag the jelly to grab and throw it;
  - drag the background to tilt the box;
  - right-drag to orbit the camera;
  - scroll to zoom.
- **Actions**:
  - ≋ **Shake** throws the jelly around;
  - ⤓ **Drop** releases it from the top of the box;
  - ❚❚ **Pause** freezes the physics;
  - ⟲ **Straighten** puts the box and the camera back upright;
  - ↻ **Auto-rotate** flips the box over and over, so the jelly keeps tumbling.
- **Neon colors**: green, pink, yellow, orange, electric blue and purple.
- **Camera inset**: a small side view with a wireframe camera that shows how steeply you are looking down.
- **Live icon** (optional): the panel jelly shivers when your CPU is busy and jumps whenever a notification pops up.
- **Easy on resources**:
  - the simulation only runs while the popup is open, or while the panel jelly is settling;
  - once the jelly comes to rest, it falls asleep and uses no CPU at all;
  - drawing skips frames automatically on slow machines.
- **10 languages**: English, 中文, हिन्दी, Español, Français, العربية, বাংলা, Português, Русский and اردو. The language follows your system, or you can pick one in the settings.

## Requirements

- **Linux Mint** with the **Cinnamon** desktop, or any distribution running Cinnamon. Tested on Linux Mint 22.3 with Cinnamon 6.6.9.
- Nothing else. Rendering uses Cairo, which ships with Cinnamon.

## Installation

Jello is part of the [cinnamon-applets](https://github.com/francoisbillard/cinnamon-applets) collection: the applet is the `jello@fran` folder of that repository. Copy that folder into your local applets directory:

```bash
git clone https://github.com/francoisbillard/cinnamon-applets.git
mkdir -p ~/.local/share/cinnamon/applets
cp -r cinnamon-applets/jello@fran ~/.local/share/cinnamon/applets/
```

Without git, a single command downloads and installs it:

```bash
mkdir -p ~/.local/share/cinnamon/applets && \
curl -L https://github.com/francoisbillard/cinnamon-applets/archive/refs/heads/main.tar.gz \
  | tar xz --strip-components=1 -C ~/.local/share/cinnamon/applets 'cinnamon-applets-main/jello@fran'
```

Then add it to your panel:

1. Right-click the panel and choose **Applets**.
2. Find **Jello** in the list, select it, and click **+** (Add to panel).

If Jello does not show up in the list, restart Cinnamon with <kbd>Alt</kbd>+<kbd>F2</kbd>, then type `r` and press <kbd>Enter</kbd>.

### Updating

Pull the latest version, replace the folder, then reload the applet:

```bash
cd cinnamon-applets && git pull
rm -rf ~/.local/share/cinnamon/applets/jello@fran
cp -r jello@fran ~/.local/share/cinnamon/applets/
dbus-send --session --dest=org.Cinnamon.LookingGlass --type=method_call /org/Cinnamon/LookingGlass \
  org.Cinnamon.LookingGlass.ReloadExtension string:'jello@fran' string:'APPLET'
```

Your settings are kept.

### Uninstalling

Remove Jello from the panel, then delete its folder:

```bash
rm -rf ~/.local/share/cinnamon/applets/jello@fran
```

## Usage

Click the jelly in your panel to open the popup.

| Action | Effect |
|---|---|
| Left-drag on the jelly | Grab it; release to throw it |
| Left-drag on the background | Tilt the box |
| Right-drag | Orbit the camera |
| Mouse wheel | Zoom in and out |

Under the view, a single row holds all the controls:

- on the left, the **model** menu (for example **◆ Cube ▾**);
- then the **actions** as icons: ≋ Shake, ⤓ Drop, ❚❚ Pause, ⟲ Straighten and ↻ Auto-rotate (hover an icon to see its name);
- on the right, the **colors**, then **ⓘ**, which slides in the About panel: version, credits and live statistics (particle and triangle counts, drawing time).

### Settings

The settings sit right below, always visible in the popup:

| Setting | What it does |
|---|---|
| Stiffness | From very soft (20) to firm (3000), on a progressive scale |
| Viscosity | 0 wobbles for a long time; 10 is thick and settles quickly |
| Gravity | 0 (floating in space) to 30 |
| Detail | Model finesse, in 20 steps (8 is normal). Finer models look smoother but cost more CPU |
| View | Size of the popup view, from 240 to 900 px |
| Springs | Show the internal springs |
| Wireframe | Draw the jelly as a wireframe |
| Live icon | Panel jelly reacts to CPU load and notifications |
| Camera | Show the camera inset |
| 🌐 Language | Automatic, or one of the 10 languages |
| Defaults | Reset the physics and display settings |

## How it works

Everything is plain GJS (JavaScript for GNOME and Cinnamon) in a single file, `applet.js`. It uses no external library.

- **Models** are described as sums of simple shapes: spheres, cylinders, tori, capsules and boxes.
  - They are voxelized into a lattice of particles linked by springs.
  - Each visible mesh vertex is attached to the eight surrounding particles (trilinear embedding), so the smooth surface follows the jelly as it deforms.
- **Physics** runs at 900 steps per second with semi-implicit Euler integration, combining several mechanisms:
  - **Global and per-cell shape matching** (Müller et al., *Meshless Deformations Based on Shape Matching*, 2005) keeps the jelly from collapsing or turning inside out, even when the box spins fast.
  - **Collisions** are computed in the box's frame, on both the particles and the visible surface, so round and detailed models really touch the walls.
  - **Coulomb friction** lets the jelly slide down steep walls.
  - **Box speed** is capped, so the centrifugal force never shreds the jelly.
- **Rendering** is done with Cairo:
  - a painter's algorithm with a bucket sort by depth;
  - smooth per-vertex lighting, Fresnel transparency and specular highlights;
  - a floor shadow with a colored caustic.
- **No allocation per frame.** The hot paths use preallocated typed arrays. This matters because garbage collection pauses inside Cinnamon would freeze the whole desktop.
- **Sleep mode**: when nothing has moved for a moment, the physics and drawing stop. Any interaction wakes the jelly up.

## Translations

Translations live in `jello@fran/po/`:

- `jello@fran.pot` is the template;
- each language has its own `<code>.po` file.

The applet reads the `.po` files directly, so nothing needs to be compiled.

To add a language:

1. Copy `jello@fran.pot` to `<code>.po`, for example `de.po`, and fill in the `msgstr` lines.
2. Add the language to the `LANGUAGES` list near the top of `applet.js`, with its name written in that language.
3. Add the language to the `language` options in `settings-schema.json`.

Check your file with:

```bash
msgfmt --check --statistics -o /dev/null jello@fran/po/de.po
```

The non-English translations were machine-assisted and have not all been reviewed by native speakers yet. Corrections are very welcome.

## Development

From the root of the repository, after editing the source, copy it again and reload the applet without restarting Cinnamon:

```bash
cd jello@fran && node --check applet.js \
  && rm -rf ~/.local/share/cinnamon/applets/jello@fran \
  && cp -r . ~/.local/share/cinnamon/applets/jello@fran \
  && dbus-send --session --dest=org.Cinnamon.LookingGlass --type=method_call /org/Cinnamon/LookingGlass \
     org.Cinnamon.LookingGlass.ReloadExtension string:'jello@fran' string:'APPLET'
```

- Errors are logged to `~/.xsession-errors`.
- The **Looking Glass** debugger also shows them: <kbd>Alt</kbd>+<kbd>F2</kbd>, then `lg`.

### Folder layout

```
jello@fran/               the applet (this folder is what gets installed)
├── applet.js           physics, models, rendering and user interface
├── stylesheet.css      popup styles
├── settings-schema.json
├── metadata.json
├── icon.png
├── po/                 translations
├── README.md           this file
└── screenshot.png      the picture at the top of this file
```

## Credits

- Created by **François Billard**.
- ✦ **Made with Claude.** This applet was developed with the help of Claude (Anthropic). The author designed, tested and validated it.
- Inspired by the jelly cube demo of the Silicon Graphics workstations running IRIX. This project is an independent tribute and is not affiliated with Silicon Graphics or its successors.

## License

MIT — see [LICENSE](LICENSE).

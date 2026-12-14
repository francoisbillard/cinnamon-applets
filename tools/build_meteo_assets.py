#!/usr/bin/env python3
"""Génère les ressources de l'applet : données de la carte de France et icônes météo SVG.

Usage (depuis la racine du dépôt) : python3 tools/build_meteo_assets.py <regions.geojson>
"""
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APPLET = os.path.join(ROOT, "meteo15@fran")


# --------------------------------------------------------------------------- carte
def build_map(geojson_path):
    data = json.load(open(geojson_path, encoding="utf-8"))
    regions = []
    for feat in data["features"]:
        geom = feat["geometry"]
        polys = geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]]
        rings = []
        for poly in polys:
            ring = poly[0]  # contour extérieur uniquement
            if len(ring) < 6:
                continue
            flat = []
            for lon, lat in ring:
                flat.append(round(lon, 3))
                flat.append(round(lat, 3))
            rings.append(flat)
        regions.append({"code": feat["properties"]["code"], "name": feat["properties"]["nom"], "rings": rings})
    # Source : github.com/gregoiredavid/france-geojson (Licence Ouverte / IGN AdminExpress)
    out = os.path.join(APPLET, "francemap.json")
    with open(out, "w", encoding="utf-8") as f:
        json.dump(regions, f, ensure_ascii=False, separators=(",", ":"))
    print("carte :", out, os.path.getsize(out), "octets")


# --------------------------------------------------------------------------- icônes
DEFS = """
<defs>
  <radialGradient id="sun" cx="0.4" cy="0.35" r="0.75">
    <stop offset="0" stop-color="#FFF3A3"/><stop offset="0.55" stop-color="#FFC531"/><stop offset="1" stop-color="#FF9A1F"/>
  </radialGradient>
  <linearGradient id="moon" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#FFFBE0"/><stop offset="1" stop-color="#D9CF8F"/>
  </linearGradient>
  <linearGradient id="cloudW" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#FFFFFF"/><stop offset="1" stop-color="#CFDCEA"/>
  </linearGradient>
  <linearGradient id="cloudG" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#C9D3DD"/><stop offset="1" stop-color="#8794A3"/>
  </linearGradient>
  <linearGradient id="cloudD" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#9AA5B2"/><stop offset="1" stop-color="#5B6675"/>
  </linearGradient>
  <linearGradient id="drop" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#7FD8FF"/><stop offset="1" stop-color="#2A8DEB"/>
  </linearGradient>
  <linearGradient id="bolt" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#FFE873"/><stop offset="1" stop-color="#FFAA00"/>
  </linearGradient>
  <mask id="crescent">
    <rect x="0" y="0" width="64" height="64" fill="#fff"/>
    <circle cx="44" cy="20" r="14" fill="#000"/>
  </mask>
  <filter id="sh" x="-20%" y="-20%" width="140%" height="140%">
    <feGaussianBlur in="SourceAlpha" stdDeviation="1.2"/>
    <feOffset dx="0" dy="1.2" result="b"/>
    <feComponentTransfer><feFuncA type="linear" slope="0.35"/></feComponentTransfer>
    <feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge>
  </filter>
</defs>
"""


def sun(cx=32, cy=32, s=1.0):
    rays = []
    import math
    for i in range(8):
        a = i * math.pi / 4
        r1, r2 = 17 * s, 24 * s
        rays.append(
            f'<line x1="{cx + r1 * math.cos(a):.2f}" y1="{cy + r1 * math.sin(a):.2f}" '
            f'x2="{cx + r2 * math.cos(a):.2f}" y2="{cy + r2 * math.sin(a):.2f}" '
            f'stroke="#FFC531" stroke-width="{3.4 * s:.2f}" stroke-linecap="round"/>'
        )
    return "<g>" + "".join(rays) + f'<circle cx="{cx}" cy="{cy}" r="{12.5 * s:.2f}" fill="url(#sun)"/></g>'


def moon(cx=32, cy=32, s=1.0):
    return (
        f'<g transform="translate({cx - 32 * s:.2f},{cy - 32 * s:.2f}) scale({s})">'
        '<circle cx="32" cy="32" r="18" fill="url(#moon)" mask="url(#crescent)"/>'
        '<circle cx="24" cy="38" r="2.2" fill="#CFC48A" opacity="0.6"/>'
        '<circle cx="30" cy="45" r="1.5" fill="#CFC48A" opacity="0.6"/></g>'
    )


def cloud(tx=0, ty=0, s=1.0, grad="cloudW"):
    # silhouette de nuage dans une boîte ~ 8..56 x 22..50
    path = (
        "M18 50 H47 A10 10 0 0 0 48.5 30.1 A14 14 0 0 0 22.4 26.6 "
        "A11.5 11.5 0 0 0 18 50 Z"
    )
    return (
        f'<g transform="translate({tx:.2f},{ty:.2f}) scale({s})" filter="url(#sh)">'
        f'<path d="{path}" fill="url(#{grad})"/></g>'
    )


def drops(n=3, heavy=False, y=50):
    out = []
    xs = {2: [26, 38], 3: [22, 32, 42], 4: [19, 28, 37, 46]}[n]
    for i, x in enumerate(xs):
        dy = (i % 2) * 3
        ln = 9 if heavy else 6
        out.append(
            f'<line x1="{x + 2}" y1="{y + dy}" x2="{x - 1}" y2="{y + dy + ln}" stroke="url(#drop)" '
            f'stroke-width="{3.2 if heavy else 2.8}" stroke-linecap="round"/>'
        )
    return "".join(out)


def dots(y=52):
    return "".join(
        f'<circle cx="{x}" cy="{y + (i % 2) * 4}" r="1.9" fill="#5EC4F7"/>' for i, x in enumerate([22, 30, 38, 46])
    )


def flake(x, y, r=4.2):
    import math
    parts = []
    for i in range(3):
        a = i * math.pi / 3
        dx, dy = r * math.cos(a), r * math.sin(a)
        parts.append(
            f'<line x1="{x - dx:.2f}" y1="{y - dy:.2f}" x2="{x + dx:.2f}" y2="{y + dy:.2f}" '
            'stroke="#E8F5FF" stroke-width="1.9" stroke-linecap="round"/>'
        )
    return "<g>" + "".join(parts) + "</g>"


def bolt():
    return '<path d="M33 40 L26 52 H32 L29 62 L41 47 H35 L39 40 Z" fill="url(#bolt)" stroke="#E08A00" stroke-width="0.8" stroke-linejoin="round"/>'


def fog_lines():
    return "".join(
        f'<line x1="{x1}" y1="{y}" x2="{x2}" y2="{y}" stroke="#B5C2CF" stroke-width="3.2" stroke-linecap="round"/>'
        for x1, x2, y in [(14, 44, 49), (20, 52, 55), (12, 40, 61)]
    )


def svg(body):
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">{DEFS}{body}</svg>\n'


ICONS = {
    "clear-day": sun(32, 32, 1.05),
    "clear-night": moon(32, 32, 1.1),
    "partly-day": sun(22, 22, 0.78) + cloud(6, 6, 0.95),
    "partly-night": moon(23, 22, 0.75) + cloud(6, 6, 0.95),
    "cloudy": cloud(-1, -8, 0.8, "cloudG") + cloud(8, 4, 0.9),
    "fog": cloud(2, -8, 0.95, "cloudG") + fog_lines(),
    "drizzle": cloud(2, -10, 0.95, "cloudG") + dots(48),
    "rain": cloud(2, -10, 0.95, "cloudG") + drops(3, False, 46),
    "heavy-rain": cloud(2, -10, 0.95, "cloudD") + drops(4, True, 45),
    "showers-day": sun(20, 18, 0.7) + cloud(6, -4, 0.9) + drops(3, False, 48),
    "showers-night": moon(21, 18, 0.7) + cloud(6, -4, 0.9) + drops(3, False, 48),
    "sleet": cloud(2, -10, 0.95, "cloudG") + flake(21, 52) + '<line x1="34" y1="47" x2="31" y2="54" stroke="url(#drop)" stroke-width="2.8" stroke-linecap="round"/><line x1="30" y1="56" x2="28" y2="61" stroke="url(#drop)" stroke-width="2.8" stroke-linecap="round"/>' + flake(44, 54),
    "snow": cloud(2, -10, 0.95, "cloudG") + flake(22, 50) + flake(34, 55) + flake(46, 50) + flake(28, 60, 3.4) + flake(41, 61, 3.4),
    "thunder": cloud(2, -12, 0.95, "cloudD") + bolt(),
}


def build_icons():
    d = os.path.join(APPLET, "icons")
    os.makedirs(d, exist_ok=True)
    for name, body in ICONS.items():
        with open(os.path.join(d, name + ".svg"), "w") as f:
            f.write(svg(body))
    print("icônes :", len(ICONS), "dans", d)


if __name__ == "__main__":
    if len(sys.argv) > 1:
        build_map(sys.argv[1])
    build_icons()

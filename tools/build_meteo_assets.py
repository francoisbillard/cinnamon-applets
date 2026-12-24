#!/usr/bin/env python3
"""Génère les ressources de l'applet : données de la carte de France et icônes météo SVG.

Usage (depuis la racine du dépôt) :
  python3 tools/build_meteo_assets.py [<regions.geojson> [<ne_50m_admin_0_countries.geojson> <ne_110m_admin_0_countries.geojson> [<ne_10m_populated_places.geojson>
    [<MeteoAlarm_Geocodes.json> <MeteoAlarm_Geocodes-Aliases.csv>]]]]
"""
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APPLET = os.path.join(ROOT, "atlas-meteo@fran")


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


# --------------------------------------------------------------------------- globe
def simplify(pts, tol):
    """Douglas-Peucker itératif sur un contour fermé."""
    if len(pts) < 5:
        return pts
    keep = [False] * len(pts)
    mid = max(range(len(pts)), key=lambda i: (pts[i][0] - pts[0][0]) ** 2 + (pts[i][1] - pts[0][1]) ** 2)
    keep[0] = keep[mid] = keep[-1] = True
    stack = [(0, mid), (mid, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        (ax, ay), (bx, by) = pts[a], pts[b]
        dx, dy = bx - ax, by - ay
        l2 = dx * dx + dy * dy
        best, k = 0, -1
        for i in range(a + 1, b):
            px, py = pts[i][0] - ax, pts[i][1] - ay
            t = max(0, min(1, (px * dx + py * dy) / l2)) if l2 else 0
            d = (px - t * dx) ** 2 + (py - t * dy) ** 2
            if d > best:
                best, k = d, i
        if best > tol * tol:
            keep[k] = True
            stack += [(a, k), (k, b)]
    return [p for p, ok in zip(pts, keep) if ok]


def build_world(path_hi, path_lo):
    """Pays du monde pour le globe : contours fins (hi, 1:50m) et grossiers (lo, 1:110m)."""
    out = {}
    for key, path, tol, digits in (("lo", path_lo, 0.0, 2), ("hi", path_hi, 0.025, 2)):
        for feat in json.load(open(path, encoding="utf-8"))["features"]:
            pr, geom = feat["properties"], feat["geometry"]
            c = out.setdefault(pr["ADM0_A3"], {"code": pr["ADM0_A3"], "name": pr["NAME_FR"] or pr["NAME"],
                                               **({"en": pr["NAME_EN"]} if pr["NAME_EN"] and pr["NAME_EN"] != pr["NAME_FR"] else {}),
                                               "lo": [], "hi": []})
            polys = geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]]
            for poly in polys:
                ring = simplify([p[:2] for p in poly[0]], tol) if tol else poly[0]
                if len(ring) >= 4:
                    c[key].append([round(v, digits) for p in ring[:-1] for v in p[:2]])
    # Source : Natural Earth (domaine public)
    dst = os.path.join(APPLET, "worldmap.json")
    with open(dst, "w", encoding="utf-8") as f:
        json.dump(list(out.values()), f, ensure_ascii=False, separators=(",", ":"))
    n = {k: sum(len(r) // 2 for c in out.values() for r in c[k]) for k in ("lo", "hi")}
    print("globe :", dst, os.path.getsize(dst), "octets,", n, "points")


def build_cities(path):
    """Villes du monde pour le globe : [nom français, lat, lon, code pays, nom anglais s'il diffère], capitales puis population décroissante."""
    props = [f["properties"] for f in json.load(open(path, encoding="utf-8"))["features"]]
    props.sort(key=lambda p: (-(p["ADM0CAP"] or 0), -p["POP_MAX"]))
    fix = {"SSD": "SDS"}  # code différent dans la couche des pays
    rows = [[p["NAME_FR"] or p["NAME"], round(p["LATITUDE"], 3), round(p["LONGITUDE"], 3), fix.get(p["ADM0_A3"], p["ADM0_A3"])]
            + ([p["NAME_EN"]] if p["NAME_EN"] and p["NAME_FR"] and p["NAME_EN"] != p["NAME_FR"] else []) for p in props]
    # Source : Natural Earth (domaine public)
    dst = os.path.join(APPLET, "worldcities.json")
    with open(dst, "w", encoding="utf-8") as f:
        json.dump(rows, f, ensure_ascii=False, separators=(",", ":"))
    print("villes :", dst, os.path.getsize(dst), "octets,", len(rows), "villes")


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


def build_names(countries, places, langs=("de", "es", "it", "pt")):
    """names/<langue>.json : noms de pays (par code) et de villes (par rang dans worldcities.json) qui diffèrent de l'anglais.

    À lancer après build_world et build_cities. Le français est déjà dans worldmap.json et worldcities.json."""
    props = [f["properties"] for f in json.load(open(places, encoding="utf-8"))["features"]]
    props.sort(key=lambda p: (-(p["ADM0CAP"] or 0), -p["POP_MAX"]))          # même ordre que build_cities
    lands = [f["properties"] for f in json.load(open(countries, encoding="utf-8"))["features"]]
    os.makedirs(os.path.join(APPLET, "names"), exist_ok=True)
    for lang in langs:
        key = "NAME_" + lang.upper()
        out = {
            "countries": {p["ADM0_A3"]: p[key] for p in lands if p[key] and p[key] != p["NAME_EN"]},
            "cities": {str(i): p[key] for i, p in enumerate(props) if p[key] and p[key] != (p["NAME_EN"] or p["NAME_FR"] or p["NAME"])},
        }
        dst = os.path.join(APPLET, "names", lang + ".json")
        with open(dst, "w", encoding="utf-8") as f:
            json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
        print("noms :", dst, os.path.getsize(dst), "octets")


def build_alert_zones(geocodes, aliases):
    """Zones d'alerte européennes (EMMA_ID) : [code, [codes équivalents], [contours lon,lat…]].

    L'Allemagne est exclue (alertes DWD interrogées par coordonnées)."""
    import csv
    alias = {}
    with open(aliases, encoding="utf-8") as f:
        for row in csv.DictReader(f):
            alias.setdefault(row["CODE"], []).append(row["ALIAS_CODE"])
    out = []
    for feat in json.load(open(geocodes, encoding="utf-8"))["features"]:
        code, geom = feat["properties"]["code"], feat["geometry"]
        if feat["properties"]["country"] == "DE":
            continue
        polys = geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]]
        rings = []
        for poly in polys:
            ring = simplify([p[:2] for p in poly[0]], 0.012)
            if len(ring) >= 4:
                rings.append([round(v, 2) for p in ring[:-1] for v in p])
        if not rings:  # très petite zone : contour d'origine
            rings = [[round(v, 3) for p in max((q[0] for q in polys), key=len)[:-1] for v in p[:2]]]
        out.append([code, sorted(set(alias.get(code, []))), rings])
    # Source : EUMETNET - MeteoAlarm
    dst = os.path.join(APPLET, "alertzones.json")
    with open(dst, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    print("zones d'alerte :", dst, os.path.getsize(dst), "octets,", len(out), "zones")


# --------------------------------------------------------------------------- logo
def globe_path(cx, cy, r, lon0, lat0):
    """Continents en projection orthographique, d'après worldmap.json (contours grossiers)."""
    import math
    l0, p0 = math.radians(lon0), math.radians(lat0)
    out = []
    for c in json.load(open(os.path.join(APPLET, "worldmap.json"), encoding="utf-8")):
        for ring in c["lo"]:
            pts, seen = [], False
            for i in range(0, len(ring), 2):
                la, p = math.radians(ring[i]) - l0, math.radians(ring[i + 1])
                x = math.cos(p) * math.sin(la)
                y = math.cos(p0) * math.sin(p) - math.sin(p0) * math.cos(p) * math.cos(la)
                if math.sin(p0) * math.sin(p) + math.cos(p0) * math.cos(p) * math.cos(la) < 0:
                    h = math.hypot(x, y) or 1  # face cachée : ramenée sur le bord du disque
                    x, y = x / h, y / h
                else:
                    seen = True
                q = (cx + r * x, cy - r * y)
                if not pts or math.hypot(q[0] - pts[-1][0], q[1] - pts[-1][1]) > 0.7:
                    pts.append(q)
            if seen and len(pts) > 2:
                out.append("M" + "L".join(f"{a:.1f} {b:.1f}" for a, b in pts) + "Z")
    return "".join(out)


def build_logo():
    """Logo « Soleil, Terre et nuage » : icons/logo.svg, et icon.png pour la liste des applets de Cinnamon."""
    import math
    rays = ""
    for i in range(12):
        a = math.pi * i / 6 + 0.13
        rays += (f'<line x1="{168 + 58 * math.cos(a):.1f}" y1="{82 + 58 * math.sin(a):.1f}" '
                 f'x2="{168 + 78 * math.cos(a):.1f}" y2="{82 + 78 * math.sin(a):.1f}"/>')
    land = globe_path(112, 142, 84, 12, 30)
    body = f"""<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
<defs>
<radialGradient id="sun" cx=".4" cy=".35" r=".75"><stop offset="0" stop-color="#fff0a0"/><stop offset=".55" stop-color="#ffc531"/><stop offset="1" stop-color="#ff961f"/></radialGradient>
<radialGradient id="sea" cx=".65" cy=".3" r=".85"><stop offset="0" stop-color="#58b7f2"/><stop offset=".6" stop-color="#1f74c4"/><stop offset="1" stop-color="#0d3a78"/></radialGradient>
<linearGradient id="cloud" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#cfdcea"/></linearGradient>
</defs>
<g transform="translate(-9 8)">
<g stroke="#ffb02e" stroke-width="10" stroke-linecap="round">{rays}</g>
<circle cx="168" cy="82" r="48" fill="url(#sun)"/>
<circle cx="112" cy="142" r="84" fill="url(#sea)"/>
<path d="{land}" fill="#7fd08a"/>
<path d="M118 232H206A30 30 0 0 0 210 172A42 42 0 0 0 130 162A35 35 0 0 0 118 232Z" fill="url(#cloud)" stroke="#12305c" stroke-width="7" stroke-linejoin="round"/>
</g>
</svg>
"""
    dst = os.path.join(APPLET, "icons", "logo.svg")
    with open(dst, "w", encoding="utf-8") as f:
        f.write(body)
    import gi
    gi.require_version("GdkPixbuf", "2.0")
    from gi.repository import GdkPixbuf
    GdkPixbuf.Pixbuf.new_from_file_at_size(dst, 128, 128).savev(os.path.join(APPLET, "icon.png"), "png", [], [])
    print("logo :", dst, os.path.getsize(dst), "octets, et icon.png")


if __name__ == "__main__":
    if len(sys.argv) > 1:
        build_map(sys.argv[1])
    if len(sys.argv) > 3:
        build_world(sys.argv[2], sys.argv[3])
    if len(sys.argv) > 4:
        build_cities(sys.argv[4])
        build_names(sys.argv[2], sys.argv[4])
    if len(sys.argv) > 6:
        build_alert_zones(sys.argv[5], sys.argv[6])
    build_icons()
    build_logo()

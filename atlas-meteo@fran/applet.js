/*
 * Atlas Meteo — applet Cinnamon
 *  - prévisions 15 jours + heure par heure (Open-Meteo, meilleur modèle disponible)
 *  - pluie dans l'heure au quart d'heure (Open-Meteo, modèles Météo-France AROME / AROME-PI)
 *  - carte de France interactive (clic = prévisions du lieu), recherche, favoris
 */

const Applet = imports.ui.applet;
const PopupMenu = imports.ui.popupMenu;
const Settings = imports.ui.settings;
const Main = imports.ui.main;
const St = imports.gi.St;
const Clutter = imports.gi.Clutter;
const Gio = imports.gi.Gio;
const GLib = imports.gi.GLib;
const Pango = imports.gi.Pango;
const PangoCairo = imports.gi.PangoCairo;
const Cairo = imports.cairo;

const { fetchAlerts } = require("./alerts.js");
const { Units } = require("./units.js");
const MetNo = require("./metno.js");
const Http = require("./http.js");
const I18n = require("./i18n.js");
const Report = require("./report.js");
const Files = require("./files.js");
const { THEMES } = require("./themes.js");
const { NEWS, TYPES: NEWS_TYPES } = require("./news.js");
const { _, N_ } = I18n;

const UUID = "atlas-meteo@fran";
const UA = "Cinnamon-Atlas-Meteo/1.4";

/* ======================================================================== */
/*  Référentiels                                                             */
/* ======================================================================== */

const WMO = {
    0: [N_("Clear sky"), "clear"], 1: [N_("Mostly clear"), "partly"], 2: [N_("Partly cloudy"), "partly"],
    3: [N_("Overcast"), "cloudy"], 45: [N_("Fog"), "fog"], 48: [N_("Freezing fog"), "fog"],
    51: [N_("Light drizzle"), "drizzle"], 53: [N_("Drizzle"), "drizzle"], 55: [N_("Heavy drizzle"), "drizzle"],
    56: [N_("Freezing drizzle"), "sleet"], 57: [N_("Heavy freezing drizzle"), "sleet"],
    61: [N_("Light rain"), "rain"], 63: [N_("Moderate rain"), "rain"], 65: [N_("Heavy rain"), "heavy-rain"],
    66: [N_("Freezing rain"), "sleet"], 67: [N_("Heavy freezing rain"), "sleet"],
    71: [N_("Light snow"), "snow"], 73: [N_("Moderate snow"), "snow"], 75: [N_("Heavy snow"), "snow"],
    77: [N_("Snow grains"), "snow"], 80: [N_("Light showers"), "showers"], 81: [N_("Showers"), "showers"],
    82: [N_("Violent showers"), "heavy-rain"], 85: [N_("Snow showers"), "snow"], 86: [N_("Heavy snow showers"), "snow"],
    95: [N_("Thunderstorms"), "thunder"], 96: [N_("Thunderstorms with hail"), "thunder"], 99: [N_("Severe thunderstorms with hail"), "thunder"],
};
// Alertes officielles : couleurs communes aux services européens
const ALERT_LEVELS = {
    2: { name: N_("Yellow warning"), color: "#ffd54f" },
    3: { name: N_("Orange warning"), color: "#ff9d3b" },
    4: { name: N_("Red warning"), color: "#ff5a52" },
};
const ALERT_TYPES = {
    wind: N_("Wind"), snow: N_("Snow and ice"), storm: N_("Thunderstorms"), fog: N_("Fog"), heat: N_("Extreme heat"), cold: N_("Extreme cold"),
    coast: N_("Sea and coast"), fire: N_("Wildfire"), avalanche: N_("Avalanches"), rain: N_("Heavy rainfall"), flood: N_("Flooding"), other: "",
};
// Icônes monochromes du thème du bureau, pour le panneau
const SYMBOLIC = {
    "clear-day": "weather-clear-symbolic", "clear-night": "weather-clear-night-symbolic",
    "partly-day": "weather-few-clouds-symbolic", "partly-night": "weather-few-clouds-night-symbolic",
    cloudy: "weather-overcast-symbolic", fog: "weather-fog-symbolic", drizzle: "weather-showers-scattered-symbolic",
    rain: "weather-showers-symbolic", "heavy-rain": "weather-showers-symbolic", "showers-day": "weather-showers-scattered-symbolic",
    "showers-night": "weather-showers-scattered-symbolic", sleet: "weather-snow-symbolic", snow: "weather-snow-symbolic",
    thunder: "weather-storm-symbolic",
};
const DAY_NIGHT = { clear: 1, partly: 1, showers: 1 };

const JOURS = [N_("Sun"), N_("Mon"), N_("Tue"), N_("Wed"), N_("Thu"), N_("Fri"), N_("Sat")];
const JOURS_LONG = [N_("Sunday"), N_("Monday"), N_("Tuesday"), N_("Wednesday"), N_("Thursday"), N_("Friday"), N_("Saturday")];
const MOIS = [N_("Jan"), N_("Feb"), N_("Mar"), N_("Apr"), N_("May"), N_("Jun"), N_("Jul"), N_("Aug"), N_("Sep"), N_("Oct"), N_("Nov"), N_("Dec")];
const ARROWS = ["↓", "↙", "←", "↖", "↑", "↗", "→", "↘"]; // vent venant du N souffle vers le S
const COMPASS = [N_("N"), N_("NE"), N_("E"), N_("SE"), N_("S"), N_("SW"), N_("W"), N_("NW")];

// Villes affichées sur la carte (region = code région dont la ville colore le fond)
const CITIES = [
    { n: "Paris", lat: 48.8566, lon: 2.3522, region: "11" },
    { n: "Lille", lat: 50.6292, lon: 3.0573, region: "32" },
    { n: "Rouen", lat: 49.4431, lon: 1.0993, region: "28" },
    { n: "Reims", lat: 49.2583, lon: 4.0317 },
    { n: "Strasbourg", lat: 48.5734, lon: 7.7521, region: "44" },
    { n: "Brest", lat: 48.3904, lon: -4.4861 },
    { n: "Rennes", lat: 48.1173, lon: -1.6778, region: "53" },
    { n: "Nantes", lat: 47.2184, lon: -1.5536, region: "52" },
    { n: "Orléans", lat: 47.9030, lon: 1.9093, region: "24" },
    { n: "Dijon", lat: 47.3220, lon: 5.0415, region: "27" },
    { n: "Limoges", lat: 45.8336, lon: 1.2611 },
    { n: "Clermont-Fd", lat: 45.7772, lon: 3.0870 },
    { n: "Lyon", lat: 45.7640, lon: 4.8357, region: "84" },
    { n: "Grenoble", lat: 45.1885, lon: 5.7245 },
    { n: "Bordeaux", lat: 44.8378, lon: -0.5792, region: "75" },
    { n: "Biarritz", lat: 43.4832, lon: -1.5586 },
    { n: "Toulouse", lat: 43.6047, lon: 1.4442, region: "76" },
    { n: "Montpellier", lat: 43.6108, lon: 3.8767 },
    { n: "Perpignan", lat: 42.6887, lon: 2.8948 },
    { n: "Marseille", lat: 43.2965, lon: 5.3698, region: "93" },
    { n: "Nice", lat: 43.7102, lon: 7.2620 },
    { n: "Ajaccio", lat: 41.9192, lon: 8.7386, region: "94" },
];

// Étendue de la carte (Mercator)
const MAP_W = 540, MAP_H = 500;
const BOUNDS = { lonMin: -5.3, lonMax: 9.7, latMin: 41.2, latMax: 51.2 };

/* ======================================================================== */
/*  Utilitaires                                                              */
/* ======================================================================== */

// Journal de Cinnamon, et mémoire des dernières erreurs (sans donnée de lieu) pour « Signaler un problème »
const instances = new Set();
function logErr(text) {
    global.logError(UUID + ": " + text);
    let hide = [];
    for (let a of instances) hide.push(...a._privateTexts());
    Report.remember(Report.clean(text, hide), Date.now());
}

// Pays du globe : « name » en français, « en » s'il diffère en anglais
function localName(c) {
    return I18n.language() === "fr" ? c.name : placeNames().countries[c.code] || c.en || c.name;
}

// Noms de pays et de villes propres à une langue ; chargés avec elle (_applyLanguage)
const namesFile = lang => appletDir + "/names/" + lang + ".json";
const NO_NAMES = { countries: {}, cities: {} };
function placeNames() { return Files.json(namesFile(I18n.language())) || NO_NAMES; }

function wmoInfo(code, isDay) {
    let e = WMO[code] || ["—", "cloudy"];
    let icon = e[1];
    if (DAY_NIGHT[icon]) icon += isDay === 0 ? "-night" : "-day";
    return { desc: _(e[0]), icon: icon };
}

/* Open-Meteo (best_match) peut renvoyer un code de pluie/neige (51-86) avec 0 mm de précipitations :
   le code et la quantité viennent de modèles différents. Sans précipitation, on revient à la nébulosité. */
function cleanCode(code, precip, cloud) {
    if (code === null || code === undefined || precip === null || precip === undefined) return code;
    if (code < 51 || code > 86 || precip >= 0.1) return code;
    if (cloud === null || cloud === undefined) return 3;
    return cloud < 15 ? 0 : cloud < 40 ? 1 : cloud < 75 ? 2 : 3;
}

function cleanCurrent(c) {
    if (c) c.weather_code = cleanCode(c.weather_code, c.precipitation, c.cloud_cover);
    return c;
}

let appletDir = "";                       // dossier de l'applet, fixé au démarrage
let U = new Units({}, "FR", true);      // unités d'affichage, voir _applyUnits

// Région des unités de mesure du système : LC_MEASUREMENT=fr_FR.UTF-8 → « FR »
function measurementRegion() {
    for (let v of ["LC_ALL", "LC_MEASUREMENT", "LANG"]) {
        let m = (GLib.getenv(v) || "").match(/^[a-z]{2,3}_([A-Z]{2})/);
        if (m) return m[1];
    }
    return "";
}

function fmtHour(sec, withMin) { return U.hour(sec, withMin, I18n.language() === "fr" ? "h" : ":"); }

function parseLocal(iso) { // heure locale du lieu → secondes "UTC fictives"
    return Date.parse(iso.length === 10 ? iso + "T00:00Z" : iso + "Z") / 1000;
}

function round(v) { return v === null || v === undefined || isNaN(v) ? "–" : String(Math.round(v)); }

function windDir(deg) {
    let i = Math.round(((deg % 360) + 360) % 360 / 45) % 8;
    return { arrow: ARROWS[i], name: _(COMPASS[i]) };
}

const TEMP_STOPS = [
    [-15, [0.55, 0.40, 1.00]], [-5, [0.36, 0.50, 1.00]], [0, [0.25, 0.65, 1.00]], [6, [0.20, 0.80, 0.85]],
    [12, [0.45, 0.85, 0.50]], [18, [0.95, 0.85, 0.25]], [25, [1.00, 0.58, 0.25]], [32, [0.93, 0.27, 0.27]],
    [40, [0.75, 0.15, 0.45]],
];
function tempColor(t) {
    if (t <= TEMP_STOPS[0][0]) return TEMP_STOPS[0][1];
    for (let i = 1; i < TEMP_STOPS.length; i++) {
        let [t1, c1] = TEMP_STOPS[i];
        if (t <= t1) {
            let [t0, c0] = TEMP_STOPS[i - 1];
            let f = (t - t0) / (t1 - t0);
            return [c0[0] + (c1[0] - c0[0]) * f, c0[1] + (c1[1] - c0[1]) * f, c0[2] + (c1[2] - c0[2]) * f];
        }
    }
    return TEMP_STOPS[TEMP_STOPS.length - 1][1];
}

function rainLevel(mmh) {
    if (mmh < 0.2) return 0;
    if (mmh < 2.5) return 1;
    if (mmh < 7.6) return 2;
    return 3;
}

function roundedRect(cr, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    cr.newSubPath();
    cr.arc(x + w - r, y + r, r, -Math.PI / 2, 0);
    cr.arc(x + w - r, y + h - r, r, 0, Math.PI / 2);
    cr.arc(x + r, y + h - r, r, Math.PI / 2, Math.PI);
    cr.arc(x + r, y + r, r, Math.PI, 1.5 * Math.PI);
    cr.closePath();
}

function drawText(cr, text, x, y, font, rgba, align) {
    let layout = PangoCairo.create_layout(cr);
    layout.set_font_description(Pango.FontDescription.from_string(font));
    layout.set_text(text, -1);
    let [w, h] = layout.get_pixel_size();
    let dx = align === "center" ? -w / 2 : align === "right" ? -w : 0;
    cr.setSourceRGBA(rgba[0], rgba[1], rgba[2], rgba[3] === undefined ? 1 : rgba[3]);
    cr.moveTo(x + dx, y);
    PangoCairo.show_layout(cr, layout);
    return [w, h];
}

// Spline monotone (Fritsch-Carlson) : courbes lisses sans dépassement
function monotonePath(cr, pts, moveFirst) {
    let n = pts.length;
    if (n === 0) return;
    if (moveFirst) cr.moveTo(pts[0][0], pts[0][1]); else cr.lineTo(pts[0][0], pts[0][1]);
    if (n < 3) { for (let i = 1; i < n; i++) cr.lineTo(pts[i][0], pts[i][1]); return; }
    let d = [], m = [];
    for (let i = 0; i < n - 1; i++) d.push((pts[i + 1][1] - pts[i][1]) / (pts[i + 1][0] - pts[i][0]));
    m.push(d[0]);
    for (let i = 1; i < n - 1; i++) m.push(d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2);
    m.push(d[n - 2]);
    for (let i = 0; i < n - 1; i++) {
        if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
        let a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b;
        if (s > 9) { let t = 3 / Math.sqrt(s); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
    }
    for (let i = 0; i < n - 1; i++) {
        let h = pts[i + 1][0] - pts[i][0];
        cr.curveTo(pts[i][0] + h / 3, pts[i][1] + m[i] * h / 3,
            pts[i + 1][0] - h / 3, pts[i + 1][1] - m[i + 1] * h / 3,
            pts[i + 1][0], pts[i + 1][1]);
    }
}

function mercY(lat) { return Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)); }
function invMercY(y) { return (2 * Math.atan(Math.exp(y)) - Math.PI / 2) * 180 / Math.PI; }

function makeProjection(w, h, pad) {
    let x0 = BOUNDS.lonMin * Math.PI / 180, x1 = BOUNDS.lonMax * Math.PI / 180;
    let y0 = mercY(BOUNDS.latMin), y1 = mercY(BOUNDS.latMax);
    let k = Math.min((w - 2 * pad) / (x1 - x0), (h - 2 * pad) / (y1 - y0));
    let ox = (w - k * (x1 - x0)) / 2, oy = (h - k * (y1 - y0)) / 2;
    return {
        fwd: (lon, lat) => [ox + (lon * Math.PI / 180 - x0) * k, oy + (y1 - mercY(lat)) * k],
        inv: (x, y) => [((x - ox) / k + x0) * 180 / Math.PI, invMercY(y1 - (y - oy) / k)],
    };
}

// Indicateur d'activité animé (arc tournant), arrêté automatiquement à la destruction
function makeSpinner(size, rgb) {
    rgb = rgb || [0.31, 0.76, 0.97];
    let area = new St.DrawingArea({ width: size, height: size, y_align: Clutter.ActorAlign.CENTER, x_align: Clutter.ActorAlign.CENTER });
    let angle = 0;
    area.connect("repaint", a => {
        let cr = a.get_context();
        try {
            let [W, H] = a.get_surface_size();
            let lw = Math.max(2, size / 9), r = Math.min(W, H) / 2 - lw;
            cr.setLineWidth(lw);
            cr.setLineCap(Cairo.LineCap.ROUND);
            cr.setSourceRGBA(rgb[0], rgb[1], rgb[2], 0.18);
            cr.arc(W / 2, H / 2, r, 0, 2 * Math.PI);
            cr.stroke();
            cr.setSourceRGBA(rgb[0], rgb[1], rgb[2], 1);
            cr.arc(W / 2, H / 2, r, angle, angle + Math.PI * 1.25);
            cr.stroke();
        } catch (e) { }
        cr.$dispose();
    });
    let id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 33, () => {
        angle = (angle + 0.22) % (2 * Math.PI);
        area.queue_repaint();
        return GLib.SOURCE_CONTINUE;
    });
    area.connect("destroy", () => { if (id) GLib.source_remove(id); id = 0; });
    return area;
}

/* ------------------------------------------------------- lieu de départ */

// Lieu proposé à l'installation (valeurs par défaut de settings-schema.json)
const DEFAULT_LOC = { name: "Paris", lat: 48.8566, lon: 2.3522 };
// Villes de zone.tab dont le nom français diffère
const TZ_FR = {
    London: "Londres", Brussels: "Bruxelles", Lisbon: "Lisbonne", Athens: "Athènes", Vienna: "Vienne", Warsaw: "Varsovie",
    Moscow: "Moscou", Copenhagen: "Copenhague", Bucharest: "Bucarest", Algiers: "Alger", Cairo: "Le Caire", Beirut: "Beyrouth",
    Jerusalem: "Jérusalem", Damascus: "Damas", Tehran: "Téhéran", Singapore: "Singapour", Seoul: "Séoul", Manila: "Manille",
    Mexico_City: "Mexico", Cancun: "Cancún", Sao_Paulo: "São Paulo", Bogota: "Bogota", Havana: "La Havane", Noumea: "Nouméa",
    Reunion: "La Réunion", Dubai: "Dubaï", Zurich: "Zurich", Kiev: "Kiev", Kyiv: "Kiev",
};

// Ville de référence d'un fuseau horaire, lue dans zone.tab (« +4852+00220 » ou « +353916+1394441 »).
// Tout est local : aucune requête, et un VPN n'y change rien.
const ZONE_TAB = "/usr/share/zoneinfo/zone.tab";
function timezones() {        // [{ tz, lat, lon }]
    let out = [];
    let deg = (s, d, mn, sec) => (s === "-" ? -1 : 1) * (+d + mn / 60 + (sec || 0) / 3600);
    for (let line of Files.text(ZONE_TAB).split("\n")) {
        let f = line.split("\t");
        let m = line[0] !== "#" && /^([+-])(\d{2})(\d{2})(\d{2})?([+-])(\d{3})(\d{2})(\d{2})?$/.exec(f[1] || "");
        if (m) out.push({ tz: f[2].trim(), lat: deg(m[1], m[2], m[3], m[4]), lon: deg(m[5], m[6], m[7], m[8]) });
    }
    return out;
}

function locationFromTimezone(tz) {
    let z = timezones().find(q => q.tz === tz);
    if (!z) return null;
    let city = tz.split("/").pop();
    return { name: (I18n.language() === "fr" && TZ_FR[city]) || city.replace(/_/g, " "), lat: z.lat, lon: z.lon };
}

// Décalage horaire (s) d'un lieu, d'après la ville de référence de fuseau la plus proche
function guessOffset(lat, lon) {
    let p = unitVec(lon, lat), best = null, d = -2;
    for (let z of timezones()) {
        let q = dot(p, unitVec(z.lon, z.lat));
        if (q > d) { d = q; best = z; }
    }
    if (!best) return Math.round(lon / 15) * 3600;
    return GLib.DateTime.new_now(GLib.TimeZone.new(best.tz)).get_utc_offset() / 1000000;
}

/* ------------------------------------------------------------------ globe */

const RAD = Math.PI / 180;
function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
function easeOut(t) { return 1 - Math.pow(1 - clamp(t, 0, 1), 3); }
function easeInOut(t) { t = clamp(t, 0, 1); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(2 - 2 * t, 3) / 2; }
function unitVec(lon, lat) {
    let c = Math.cos(lat * RAD);
    return [c * Math.cos(lon * RAD), c * Math.sin(lon * RAD), Math.sin(lat * RAD)];
}
function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function angleBetween(a, b) { return Math.acos(clamp(dot(a, b), -1, 1)); }

// Point du globe où le soleil est au zénith (précision ~1°, suffisante pour l'ombre de la nuit)
function subsolarVec() {
    let d = Date.now() / 86400000 - 10957.5;                       // jours depuis J2000
    let g = (357.529 + 0.98560028 * d) * RAD;
    let l = (280.459 + 0.98564736 * d + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD;
    let e = 23.439 * RAD;
    let ra = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l)) / RAD;
    let gmst = (18.697374558 + 24.06570982441908 * d) * 15;
    return unitVec((ra - gmst) % 360, Math.asin(Math.sin(e) * Math.sin(l)) / RAD);
}

// Villes dont l'étiquette est décalée : point à la position réelle et trait jusqu'à l'étiquette
function paintLeads(cr, leads) {
    for (let [x, y, bx, by] of (leads || [])) {
        cr.setSourceRGBA(1, 1, 1, 0.6);
        cr.setLineWidth(1);
        cr.moveTo(x, y); cr.lineTo(bx, by); cr.stroke();
        cr.setSourceRGBA(1, 1, 1, 0.9);
        cr.arc(x, y, 2.2, 0, 2 * Math.PI); cr.fill();
    }
}

// Repère de visée sous la souris
function paintAim(cr, x, y) {
    cr.setSourceRGBA(0.31, 0.76, 0.97, 0.9);
    cr.setLineWidth(1.5);
    cr.arc(x, y, 7, 0, 2 * Math.PI); cr.stroke();
    cr.moveTo(x - 12, y); cr.lineTo(x - 4, y);
    cr.moveTo(x + 4, y); cr.lineTo(x + 12, y);
    cr.moveTo(x, y - 12); cr.lineTo(x, y - 4);
    cr.moveTo(x, y + 4); cr.lineTo(x, y + 12);
    cr.stroke();
}

// « 35.68° N, 139.69° E »
function coords(lon, lat) {
    return Math.abs(lat).toFixed(2) + "° " + (lat >= 0 ? "N" : "S") + ", " + Math.abs(lon).toFixed(2) + "° " + (lon >= 0 ? _("E") : _("W"));
}

// Globe terrestre en projection orthographique. view = centre (lon, lat) et rayon R en pixels.
class Globe {
    constructor(world, regions, w, h) {
        this.w = w; this.h = h;
        this.view = { lon: 0, lat: 20, R: 30 };
        this.lo = []; this.hi = [];
        world.forEach((c, k) => {
            for (let lod of ["lo", "hi"])
                for (let r of c[lod]) this[lod].push(this._ring(r, k));
        });
        this.world = world;
        // vu de près, la métropole est dessinée avec les contours (plus fins) des régions
        let fra = world.findIndex(c => c.code === "FRA"), near = unitVec(3, 46.5);
        this.close = this.hi.filter(r => !(r.country === fra && angleBetween(r.c, near) < 10 * RAD));
        for (let g of regions) for (let r of g.rings) this.close.push(this._ring(r, fra));
        this.stars = [];
        let seed = 7, rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
        for (let i = 0; i < 110; i++) this.stars.push([rnd() * w, rnd() * h, 0.4 + rnd() * 0.8, 0.15 + rnd() * 0.5]);
    }

    _ring(flat, country) {
        let n = flat.length / 2, v = new Float64Array(n * 3);
        let lo = [2, 2, 2], hi = [-2, -2, -2];
        for (let i = 0; i < n; i++) {
            let p = unitVec(flat[2 * i], flat[2 * i + 1]);
            for (let a = 0; a < 3; a++) {
                v[3 * i + a] = p[a];
                lo[a] = Math.min(lo[a], p[a]); hi[a] = Math.max(hi[a], p[a]);
            }
        }
        let c = [0, 1, 2].map(a => (lo[a] + hi[a]) / 2), len = Math.hypot(c[0], c[1], c[2]) || 1;
        c = c.map(x => x / len);
        let ang = 0;
        for (let i = 0; i < n; i++) ang = Math.max(ang, angleBetween(c, [v[3 * i], v[3 * i + 1], v[3 * i + 2]]));
        return { flat, v, n, c, ang, country };
    }

    // Contour contenant le point, sinon le plus proche à moins de 1,5° (côtes et îlots simplifiés)
    find(lon, lat) {
        let p = unitVec(lon, lat), best = null, bestDot = Math.cos(1.5 * RAD), inside = null;
        for (let r of this.hi) {
            if (angleBetween(p, r.c) > r.ang + 1.5 * RAD) continue;
            let f = r.flat, hit = false;
            for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) {
                if ((f[i + 1] > lat) !== (f[j + 1] > lat) &&
                    lon < (f[j] - f[i]) * (lat - f[i + 1]) / (f[j + 1] - f[i + 1]) + f[i]) hit = !hit;
            }
            // enclaves (Vatican, Lesotho…) : le plus petit contour l'emporte
            if (hit && (!inside || r.ang < inside.ang)) inside = r;
            for (let i = 0; i < r.n; i++) {
                let d = p[0] * r.v[3 * i] + p[1] * r.v[3 * i + 1] + p[2] * r.v[3 * i + 2];
                if (d > bestDot) { bestDot = d; best = r; }
            }
        }
        return inside || best;
    }

    // Cadrage « pays » pour un lieu
    target(lon, lat) {
        let r = this.find(lon, lat);
        if (!r) return { lon, lat, R: 1100, country: -1 };
        let big = r.ang > 24 * RAD;
        let ang = clamp(r.ang, 2.5 * RAD, 24 * RAD);
        let c = big ? [lon, lat] : [Math.atan2(r.c[1], r.c[0]) / RAD, Math.asin(r.c[2]) / RAD];
        return { lon: c[0], lat: c[1], R: 0.42 * this.h / Math.sin(ang), country: r.country };
    }

    _basis() {
        let l = this.view.lon * RAD, p = this.view.lat * RAD;
        return {
            e: [-Math.sin(l), Math.cos(l), 0],
            n: [-Math.sin(p) * Math.cos(l), -Math.sin(p) * Math.sin(l), Math.cos(p)],
            o: [Math.cos(p) * Math.cos(l), Math.cos(p) * Math.sin(l), Math.sin(p)],
        };
    }

    // Trace un contour ; la partie cachée est ramenée sur le bord du disque
    _trace(cr, r, B, close) {
        let skip = this._fast ? 1.8 : 0.8;
        let { e, n, o } = B, R = this.view.R, cx = this.w / 2, cy = this.h / 2, v = r.v;
        let px = 0, py = 0, pen = false;
        for (let i = 0; i < r.n; i++) {
            let a = v[3 * i], b = v[3 * i + 1], c = v[3 * i + 2];
            let x = a * e[0] + b * e[1], y = a * n[0] + b * n[1] + c * n[2];
            if (a * o[0] + b * o[1] + c * o[2] < 0) {
                if (!close) { pen = false; continue; }
                let l = Math.hypot(x, y) || 1; x /= l; y /= l;
            }
            x = cx + R * x; y = cy - R * y;
            if (!pen) { cr.moveTo(x, y); pen = true; }
            else {
                if (Math.abs(x - px) + Math.abs(y - py) < skip) continue;
                cr.lineTo(x, y);
            }
            px = x; py = y;
        }
        if (close && pen) cr.closePath();
    }

    _project(p, B) {
        return [this.w / 2 + this.view.R * dot(p, B.e), this.h / 2 - this.view.R * dot(p, B.n), dot(p, B.o)];
    }

    project(lon, lat) { return this._project(unitVec(lon, lat), this._basis()); }

    // [lon, lat] sous un pixel, ou null hors du globe
    inv(px, py) {
        let x = (px - this.w / 2) / this.view.R, y = (this.h / 2 - py) / this.view.R, z = 1 - x * x - y * y;
        if (z < 0) return null;
        let { e, n, o } = this._basis();
        z = Math.sqrt(z);
        let p = [0, 1, 2].map(i => x * e[i] + y * n[i] + z * o[i]);
        return [Math.atan2(p[1], p[0]) / RAD, Math.asin(clamp(p[2], -1, 1)) / RAD];
    }

    // o.fast : en mouvement, dessin allégé (l'applet tourne dans le processus de Cinnamon)
    // o : { country, pin: [lon, lat], from: [lon, lat], progress, name, pulse, sun }
    paint(cr, o) {
        let W = this.w, H = this.h, R = this.view.R, cx = W / 2, cy = H / 2, B = this._basis();
        this._fast = !!o.fast;
        let fine = R > (o.fast ? 1300 : 700);      // niveau de détail des contours
        if (o.fast) cr.setAntialias(4);            // CAIRO_ANTIALIAS_FAST (absent de l'énumération GJS)
        // pas de clip arrondi/circulaire : il doublerait le coût de chaque remplissage
        cr.setSourceRGBA(0.025, 0.045, 0.09, 1);
        cr.paint();
        let half = Math.hypot(W, H) / 2;
        if (R < half) {
            for (let [x, y, s, a] of this.stars) {
                cr.setSourceRGBA(1, 1, 1, a);
                cr.arc(x, y, s, 0, 2 * Math.PI); cr.fill();
            }
        }
        // atmosphère
        if (R < half * 1.1) {
            let halo = new Cairo.RadialGradient(cx, cy, R * 0.97, cx, cy, R * 1.16);
            halo.addColorStopRGBA(0, 0.35, 0.72, 1, 0.55);
            halo.addColorStopRGBA(0.35, 0.30, 0.62, 1, 0.18);
            halo.addColorStopRGBA(1, 0.30, 0.62, 1, 0);
            cr.setSource(halo);
            cr.arc(cx, cy, R * 1.16, 0, 2 * Math.PI); cr.fill();
        }
        // océan
        let sea = new Cairo.RadialGradient(cx - R * 0.35, cy - R * 0.4, R * 0.05, cx, cy, R);
        sea.addColorStopRGBA(0, 0.16, 0.42, 0.68, 1);
        sea.addColorStopRGBA(0.6, 0.08, 0.25, 0.47, 1);
        sea.addColorStopRGBA(1, 0.04, 0.12, 0.27, 1);
        cr.setSource(sea);
        cr.arc(cx, cy, R, 0, 2 * Math.PI); cr.fill();

        // graticule
        let vis = R > half ? Math.asin(half / R) : Math.PI / 2;
        let step = R > 20000 ? 0.5 : R > 5000 ? 1 : R > 900 ? 5 : 15;
        let line = f => {
            let pen = false;
            for (let k = 0; k <= 48; k++) {
                let [x, y, z] = this._project(f(k / 48), B);
                if (z < 0) { pen = false; continue; }
                if (pen) cr.lineTo(x, y); else cr.moveTo(x, y);
                pen = true;
            }
        };
        let span = Math.min(90, vis / RAD + step), la = this.view.lat, lo = this.view.lon;
        let lonSpan = Math.min(180, span / Math.max(0.15, Math.cos(Math.min(89, Math.abs(la) + span / 2) * RAD)));
        for (let m = Math.ceil((lo - lonSpan) / step) * step; m <= lo + lonSpan; m += step)
            line(t => unitVec(m, clamp(la - span + 2 * span * t, -90, 90)));
        for (let p = Math.ceil(Math.max(-85, la - span) / step) * step; p <= Math.min(85, la + span); p += step)
            line(t => unitVec(lo - lonSpan + 2 * lonSpan * t, p));
        cr.setLineWidth(1);
        cr.setSourceRGBA(1, 1, 1, 0.06);
        cr.stroke();

        // terres : remplissage, pays du lieu, frontières
        let rings = (R > 3500 ? this.close : fine ? this.hi : this.lo).filter(r => r.ang * R > 0.8 && angleBetween(r.c, B.o) < vis + r.ang);
        for (let r of rings) this._trace(cr, r, B, true);
        let land = new Cairo.RadialGradient(cx - R * 0.35, cy - R * 0.4, R * 0.05, cx, cy, R);
        land.addColorStopRGBA(0, 0.40, 0.60, 0.47, 1);
        land.addColorStopRGBA(0.65, 0.25, 0.44, 0.37, 1);
        land.addColorStopRGBA(1, 0.12, 0.25, 0.28, 1);
        cr.setSource(land);
        cr.fill();
        cr.setLineJoin(o.fast ? Cairo.LineJoin.BEVEL : Cairo.LineJoin.ROUND);
        for (let r of rings) this._trace(cr, r, B, false);
        cr.setSourceRGBA(0.85, 0.95, 1, R > 700 ? 0.38 : 0.24);
        cr.setLineWidth(R > 700 ? 1 : 0.7);
        cr.stroke();
        let mine = rings.filter(r => r.country === o.country);
        if (mine.length) {
            for (let r of mine) this._trace(cr, r, B, true);
            cr.setSourceRGBA(0.31, 0.76, 0.97, 0.42);
            cr.fillPreserve();
            cr.setSourceRGBA(0.62, 0.89, 1, 0.95);
            cr.setLineWidth(1.4);
            cr.stroke();
        }

        this._paintNight(cr, o.sun, B, clamp(1.25 - R / 1600, 0.35, 1) * 0.5);

        // trajet depuis le lieu précédent
        let P = unitVec(o.pin[0], o.pin[1]);
        if (o.from && o.progress > 0) {
            let A = unitVec(o.from[0], o.from[1]), w = angleBetween(A, P);
            if (w > 1e-5 && w < 3.1) {
                let pen = false;
                for (let k = 0; k <= 40; k++) {
                    let t = o.progress * k / 40, a = Math.sin((1 - t) * w) / Math.sin(w), b = Math.sin(t * w) / Math.sin(w);
                    let [x, y, z] = this._project([0, 1, 2].map(i => a * A[i] + b * P[i]), B);
                    if (z < 0) { pen = false; continue; }
                    if (pen) cr.lineTo(x, y); else cr.moveTo(x, y);
                    pen = true;
                }
                cr.setSourceRGBA(1, 0.83, 0.31, 0.9);
                cr.setLineWidth(2);
                cr.stroke();
            }
        }
        if (o.from && o.fromName) {                // départ d'un trajet proche
            let [x, y] = this._project(unitVec(o.from[0], o.from[1]), B);
            cr.setSourceRGBA(1, 0.83, 0.31, 1);
            cr.arc(x, y, 5, 0, 2 * Math.PI); cr.fill();
            this._paintTag(cr, o.fromName, x, y, true);
        }

        // repère du lieu
        let [x, y, z] = this._project(P, B);
        if (z > 0.12 && R > 60) {
            let q = (o.pulse || 0) % 1;
            cr.setSourceRGBA(1, 0.42, 0.42, 0.6 * (1 - q));
            cr.setLineWidth(2);
            cr.newSubPath(); cr.arc(x, y, 6 + 16 * q, 0, 2 * Math.PI); cr.stroke();
            cr.setSourceRGBA(1, 1, 1, 1);
            cr.arc(x, y, 6.5, 0, 2 * Math.PI); cr.fill();
            cr.setSourceRGBA(1, 0.36, 0.36, 1);
            cr.arc(x, y, 4.5, 0, 2 * Math.PI); cr.fill();
            if (o.name) this._paintTag(cr, o.name, x, y);
        }
        // coins arrondis du cadre, effacés à la fin
        cr.setFillRule(Cairo.FillRule.EVEN_ODD);
        cr.rectangle(0, 0, W, H);
        roundedRect(cr, 0, 0, W, H, 12);
        cr.setOperator(Cairo.Operator.CLEAR);
        cr.fill();
        cr.setOperator(Cairo.Operator.OVER);
        cr.setFillRule(Cairo.FillRule.WINDING);
    }

    _paintTag(cr, text, x, y, below) {
        let l = PangoCairo.create_layout(cr);
        l.set_font_description(Pango.FontDescription.from_string("Sans Bold 10"));
        l.set_text(text, -1);
        let [w, h] = l.get_pixel_size();
        let bw = w + 18, bh = h + 8;
        let bx = clamp(x - bw / 2, 6, this.w - bw - 6), by = y - bh - 14;
        if (below || by < 6) by = y + 14;
        roundedRect(cr, bx, by, bw, bh, bh / 2);
        cr.setSourceRGBA(0.035, 0.063, 0.118, 0.85);
        cr.fillPreserve();
        cr.setSourceRGBA(1, 1, 1, 0.25);
        cr.setLineWidth(1);
        cr.stroke();
        cr.setSourceRGBA(1, 1, 1, 1);
        cr.moveTo(bx + 9, by + 4);
        PangoCairo.show_layout(cr, l);
    }

    // Hémisphère de nuit : moitié visible du terminateur, refermée par le bord du disque côté nuit
    _paintNight(cr, sun, B, alpha) {
        let s = [dot(sun, B.e), dot(sun, B.n), dot(sun, B.o)];
        let l = Math.hypot(s[0], s[1]);
        if (l < 1e-6) return;
        let R = this.view.R, cx = this.w / 2, cy = this.h / 2;
        let ux = -s[1] / l, uy = s[0] / l;                   // extrémités du terminateur sur le bord
        let nx = -s[0] / l, ny = -s[1] / l;                  // direction de la nuit dans le plan de l'écran
        let N = 40, J = this._fast ? 6 : 14;
        for (let j = 0; j < J; j++) {                        // pénombre progressive
            let k = clamp(s[2] - 0.13 + 0.26 * j / (J - 1), -1, 1);
            for (let i = 0; i <= N; i++) {
                let a = Math.PI * i / N, x = Math.cos(a) * ux + Math.sin(a) * k * nx, y = Math.cos(a) * uy + Math.sin(a) * k * ny;
                if (i === 0) cr.moveTo(cx + R * x, cy - R * y); else cr.lineTo(cx + R * x, cy - R * y);
            }
            for (let i = 0; i <= N; i++) {
                let a = Math.PI * i / N;
                cr.lineTo(cx + R * (-Math.cos(a) * ux + Math.sin(a) * nx), cy - R * (-Math.cos(a) * uy + Math.sin(a) * ny));
            }
            cr.closePath();
            cr.setSourceRGBA(0.01, 0.02, 0.07, alpha * 1.68 / J);
            cr.fill();
        }
    }
}

function label(text, style) { return new St.Label({ text: text, style_class: style || "" }); }

/* ======================================================================== */
/*  Applet                                                                   */
/* ======================================================================== */

let theme = THEMES.night;       // thème de couleurs actif

const VIEW_WIDTHS = [0, 360, 488];      // largeur des vues compacte et moyenne

class AtlasMeteoApplet extends Applet.TextIconApplet {
    constructor(metadata, orientation, panelHeight, instanceId) {
        super(orientation, panelHeight, instanceId);
        this._dir = metadata.path;
        this._meta = metadata;
        this._orientation = orientation;
        this._timers = {};
        this._fc = null;          // prévisions
        this._nc = null;          // pluie dans l'heure
        this._cities = null;      // conditions des villes de la carte
        this._citiesTime = 0;
        this._page = "forecast";
        this._selectedDay = 0;
        this._error = null;
        this._lastRainNotify = 0;
        this._searchSeq = 0;
        this._mapHover = null;
        this._mapBusy = false;
        this._globe = null;       // globe terrestre (chargé à la première ouverture de la carte)
        this._globeTimer = 0;
        this._mapIntro = false;   // jouer l'arrivée du globe au prochain affichage de la carte

        this.settings = new Settings.AppletSettings(this, UUID, instanceId);
        appletDir = this._dir;
        instances.add(this);
        this._langSeq = 0;
        this._ready = this._removed = false;
        this.set_applet_icon_path(this._iconPath("partly-day"));
        this.set_applet_tooltip("Atlas Meteo");
        this._boot(orientation).catch(e => logErr("démarrage " + e + "\n" + e.stack));
    }

    // Suite du démarrage, une fois les fichiers lus en arrière-plan
    async _boot(orientation) {
        this.settings.bind("language", "language", () => { if (this._ready) this._applyLanguage(true); });
        let data = ["francemap", "worldmap", "worldcities", "alertzones"].map(n => this._dir + "/" + n + ".json");
        await Promise.all([this._applyLanguage(false), ...data.concat(ZONE_TAB, Report.SYSTEM_FILES).map(f => Files.load(f))]);
        if (this._removed) return;
        for (let k of ["location-name", "location-sub", "latitude", "longitude", "favorites", "location-state"])
            this.settings.bind(k, k.replace(/-/g, "_"));
        for (let k of ["show-temp", "show-rain-hint", "show-condition", "symbolic-icon"])
            this.settings.bind(k, k.replace(/-/g, "_"), () => this._updatePanel());
        this.settings.bind("rain-notify", "rain_notify");
        this.settings.bind("alert-notify", "alert_notify");
        this.settings.bind("alerts-seen", "alerts_seen");
        this.settings.bind("show-alerts", "show_alerts", () => { this._refreshAlerts(); this._updatePanel(); this._renderIfOpen(); });
        this.settings.bind("globe-animation", "globe_animation");
        this.settings.bind("view-level", "view_level", () => this._renderIfOpen());
        this.settings.bind("color-theme", "color_theme", () => this._applyTheme());
        this.settings.bind("hotkey", "hotkey", () => this._bindHotkey());
        this._bindHotkey();
        for (let k of ["unit-temp", "unit-wind", "unit-pressure", "unit-distance", "clock-format"])
            this.settings.bind(k, k.replace(/-/g, "_"), () => this._applyUnits(true));
        this._desktop = new Gio.Settings({ schema_id: "org.cinnamon.desktop.interface" });
        this._clockId = this._desktop.connect("changed::clock-use-24h", () => this._applyUnits(true));
        this._applyUnits(false);
        this.settings.bind("refresh-minutes", "refresh_minutes", () => this._schedule());
        this.settings.bind("nowcast-minutes", "nowcast_minutes", () => this._schedule());
        this.settings.connect("changed::latitude", () => this._onLocationEdited());
        this.settings.connect("changed::longitude", () => this._onLocationEdited());

        // réglages réinitialisés depuis la fenêtre de configuration : comme une première installation
        this.settings.connect("changed::location-state", () => {
            if (this.location_state !== "new" || this._resetIdle) return;
            this._resetIdle = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => { this._resetIdle = 0; this._onReset(); return GLib.SOURCE_REMOVE; });
        });
        this._initLocation();
        this._firstOpen = this.location_state === "guessed";

        this._session = Http.newSession(UA, 20);

        this._regions = Files.json(this._dir + "/francemap.json") || [];

        this.menuManager = new PopupMenu.PopupMenuManager(this);
        this.menu = new Applet.AppletPopupMenu(this, orientation);
        this.menuManager.addMenu(this.menu);
        this.menu.connect("open-state-changed", (m, open) => this._onMenuToggled(open));

        this._root = new St.BoxLayout({ vertical: true, style_class: "m15-root" });
        // pile : contenu + menu ⋮ superposé
        this._stack = new St.Widget({ layout_manager: new Clutter.BinLayout() });
        this._stack.add_child(this._root);
        this.menu.box.add_child(this._stack);
        this.menu.box.style = "padding: 0;";

        this.set_applet_label(this.show_temp ? "…" : "");

        this._buildUI();
        this._ready = true;
        this._watchNetwork();
        this._refreshAll();
        this._schedule();
    }

    async _applyLanguage(refresh) {
        let seq = ++this._langSeq;
        let found = await I18n.find(this._dir, this.language, Files.load);
        await Files.load(namesFile(found.lang));
        if (seq !== this._langSeq || this._removed) return;
        I18n.use(found);
        if (!refresh) return;
        this._applyUnits(true);
        this._refreshAlerts();         // textes officiels dans la nouvelle langue
        this._worldWx = {};
    }

    _bindHotkey() {
        let id = UUID + "-" + this.instance_id;
        Main.keybindingManager.removeHotKey(id);
        if (this.hotkey && this.hotkey !== "::") Main.keybindingManager.addHotKey(id, this.hotkey, () => this.menu.toggle());
    }

    _applyUnits(refresh) {
        U = new Units({ temp: this.unit_temp, wind: this.unit_wind, pressure: this.unit_pressure,
            distance: this.unit_distance, clock: this.clock_format }, measurementRegion(), this._desktop.get_boolean("clock-use-24h"));
        U.comma = new Intl.NumberFormat(I18n.language()).format(1.1)[1];
        if (!refresh) return;
        this._refreshNowcast();        // son résumé contient des heures déjà mises en forme
        this._updatePanel();
        if (this.menu.isOpen) this._render();
    }

    // Premier lancement : lieu de départ d'après le fuseau horaire. location_state : "new" → "guessed"
    // (à confirmer) → "set" (choisi par l'utilisateur). Un lieu déjà enregistré n'est jamais modifié.
    _initLocation() {
        if (this.location_state !== "new") return;
        let untouched = this.location_name === DEFAULT_LOC.name && !this._favList().length &&
            Math.abs(this.latitude - DEFAULT_LOC.lat) < 1e-3 && Math.abs(this.longitude - DEFAULT_LOC.lon) < 1e-3;
        this.location_state = untouched ? "guessed" : "set";
        if (!untouched) return;
        try {
            let tz = GLib.TimeZone.new_local().get_identifier();
            let loc = tz === "Europe/Paris" ? null : locationFromTimezone(tz);
            if (!loc) return;                              // Paris, ou fuseau sans ville : on garde Paris
            let g = this._loadGlobe(), r = g && g.find(loc.lon, loc.lat);
            this._settingLocation = true;
            this.location_name = loc.name;
            this.location_sub = r ? g.world[r.country].name : "";
            this.latitude = Math.round(loc.lat * 10000) / 10000;
            this.longitude = Math.round(loc.lon * 10000) / 10000;
        } catch (e) { logErr("lieu de départ " + e); }
        this._settingLocation = false;
    }

    /* ---------------------------------------------------------------- réseau */

    // Retour du réseau (coupure, sortie de veille) : actualiser aussitôt ce qui a échoué ou vieilli
    _watchNetwork() {
        this._fails = {};
        this._retryTimers = {};
        let mon = Gio.NetworkMonitor.get_default();
        this._online = mon.get_network_available();
        this._netId = mon.connect("network-changed", (m, available) => {
            let back = available && !this._online;
            this._online = available;
            if (!available) return;
            // le signal arrive en rafale, souvent avant que la connexion soit utilisable
            this._later("net", 3, () => {
                let old = !this._fcTime || Date.now() - this._fcTime > Math.max(5, this.refresh_minutes) * 60000;
                if (back || old || Object.keys(this._fails).length) this._refreshAll();
            });
        });
    }

    _later(key, seconds, fn) {
        if (this._retryTimers[key]) GLib.source_remove(this._retryTimers[key]);
        this._retryTimers[key] = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, seconds, () => {
            delete this._retryTimers[key];
            fn();
            return GLib.SOURCE_REMOVE;
        });
    }

    // Après un échec : nouvel essai à 15 s, 30 s, 1 min, 2 min, 4 min puis toutes les 5 min
    _outcome(key, ok, retry) {
        if (this._removed) return;
        if (ok) {
            delete this._fails[key];
            if (this._retryTimers[key]) GLib.source_remove(this._retryTimers[key]);
            delete this._retryTimers[key];
            return;
        }
        this._fails[key] = (this._fails[key] || 0) + 1;
        this._later(key, Math.min(300, 15 * Math.pow(2, this._fails[key] - 1)), retry);
    }

    _stopNetwork() {
        this._removed = true;
        if (this._netId) Gio.NetworkMonitor.get_default().disconnect(this._netId);
        this._netId = 0;
        for (let k in this._retryTimers) GLib.source_remove(this._retryTimers[k]);
        this._retryTimers = {};
    }

    async _getJSON(url) {
        return JSON.parse(await this._getText(url));
    }

    _getText(url) { return Http.getText(this._session, url); }

    _forecastURL() {
        let p = [
            "latitude=" + this.latitude.toFixed(4), "longitude=" + this.longitude.toFixed(4),
            "timezone=auto", "forecast_days=16", "wind_speed_unit=kmh",
            "current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m",
            "hourly=temperature_2m,precipitation_probability,precipitation,weather_code,is_day,uv_index,visibility,cloud_cover",
            "daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max,wind_gusts_10m_max,wind_direction_10m_dominant,sunrise,sunset,uv_index_max",
        ];
        return "https://api.open-meteo.com/v1/forecast?" + p.join("&");
    }

    _nowcastURL(model) {
        let p = [
            "latitude=" + this.latitude.toFixed(4), "longitude=" + this.longitude.toFixed(4),
            "timezone=auto", "minutely_15=precipitation,snowfall",
            "past_minutely_15=1", "forecast_minutely_15=10",
        ];
        if (model) p.push("models=" + model);
        return "https://api.open-meteo.com/v1/forecast?" + p.join("&");
    }

    _locKey() { return this.latitude + "," + this.longitude; }

    async _refreshForecast() {
        let key = this._locKey();      // réponse ignorée si le lieu a changé entre-temps
        try {
            let data = await this._getJSON(this._forecastURL());
            if (key !== this._locKey()) return;
            cleanCurrent(data.current);
            if (data.hourly && data.hourly.weather_code)
                data.hourly.weather_code = data.hourly.weather_code.map((c, k) =>
                    cleanCode(c, data.hourly.precipitation[k], data.hourly.cloud_cover ? data.hourly.cloud_cover[k] : null));
            this._fc = data;
            this._fcKey = key;
            this._offset = data.utc_offset_seconds;
            this._switching = false;
            this._fcTime = Date.now();
            this._error = null;
            this._outcome("fc", true);
        } catch (e) {
            if (key !== this._locKey()) return;
            logErr("prévisions " + e);
            this._outcome("fc", false, () => this._refreshForecast());
            let mine = this._fc && this._fcKey === key;
            if (!mine || Date.now() - this._fcTime > 45 * 60000) {
                let backup = await this._backupForecast(key);
                if (key !== this._locKey()) return;
                // la source principale a pu répondre entre-temps
                if (backup && !(this._fcKey === key && this._fc && Date.now() - this._fcTime < 60000)) {
                    this._fc = backup;
                    this._fcTime = Date.now();
                    this._fcKey = key;
                }
                mine = this._fc && this._fcKey === key;
            }
            this._error = mine ? null : _("Could not get the forecast ({error}).", { error: e.message });
            if (!mine) this._fc = null;
            this._switching = false;
        }
        this._updatePanel();
        this._renderIfOpen();
    }

    /* Pluie dans l'heure : seulement là où un modèle calcule vraiment au quart d'heure. Ailleurs, l'API
       interpole des données horaires : on affiche alors « non disponible » plutôt qu'une fausse précision. */
    async _fetchNowcast() {
        let count = d => { let p = d && d.minutely_15 && d.minutely_15.precipitation; return p ? p.filter(v => v !== null).length : 0; };
        // null = lieu hors du domaine du modèle (HTTP 400) ; les autres erreurs remontent
        let get = m => this._getJSON(this._nowcastURL(m)).catch(e => { if (/HTTP 400/.test(e.message)) return null; throw e; });
        let b = BOUNDS, metro = this.longitude > b.lonMin && this.longitude < b.lonMax && this.latitude > b.latMin && this.latitude < b.latMax;

        // France et pays voisins : AROME, avec AROME HD 1,3 km en contre-expertise (les deux en parallèle)
        let [data, hd] = await Promise.all([
            get("meteofrance_seamless"),
            metro ? get("meteofrance_arome_france_hd").catch(() => null) : get("meteofrance_arome_france_hd"),
        ]);
        let hasHd = count(hd) >= 6;
        if (count(data) >= 6 && (hasHd || metro)) {
            data._check = hasHd ? hd.minutely_15 : null;
            data._source = "Météo-France AROME" + (hasHd ? " + AROME HD" : "");
            return data;
        }
        // Europe centrale : ICON-D2 (DWD) ; États-Unis et sud du Canada : HRRR (NOAA)
        let [icon, hrrr] = await Promise.all([get("icon_d2"), get("ncep_hrrr_conus")]);
        if (count(icon) >= 6) { icon._source = "DWD ICON-D2"; return icon; }
        if (count(hrrr) >= 6) { hrrr._source = "NOAA HRRR"; return hrrr; }
        return null;
    }

    async _refreshNowcast() {
        let key = this._locKey();
        let none = why => ({ slots: [], summary: _("Not available"), unavailable: why, raining: false, startAt: null, level: 0 });
        try {
            let data = await this._fetchNowcast();
            if (key !== this._locKey()) return;
            this._outcome("nc", true);
            this._nc = data ? this._analyseNowcast(data) : none(
                _("No 15-minute model covers this place. This forecast exists for France and its neighbours, Central Europe, the United States and southern Canada. Hourly precipitation is still shown below."));
            if (!this._nc.slots.length && !this._nc.unavailable) this._nc = none(_("The model returned no data for the coming hour."));
        } catch (e) {
            if (key !== this._locKey()) return;
            logErr("pluie dans l'heure " + e);
            this._outcome("nc", false, () => this._refreshNowcast());
            this._nc = none(_("Service temporarily unreachable. Retrying automatically in a moment."));
        }
        this._updatePanel();
        this._maybeNotifyRain();
        this._renderIfOpen();
    }

    async _refreshCities(force) {
        if (!force && this._cities && Date.now() - this._citiesTime < 20 * 60 * 1000) return;
        try {
            let url = "https://api.open-meteo.com/v1/forecast?latitude=" + CITIES.map(c => c.lat).join(",") +
                "&longitude=" + CITIES.map(c => c.lon).join(",") +
                "&current=temperature_2m,weather_code,is_day,precipitation,cloud_cover&timezone=auto";
            let data = await this._getJSON(url);
            if (!Array.isArray(data)) data = [data];
            this._cities = data.map(d => cleanCurrent(d.current));
            this._citiesTime = Date.now();
            if (this._page === "map") this._renderMapBadges();
            if (this._mapArea) this._mapArea.queue_repaint();
        } catch (e) { logErr("villes " + e); }
    }

    /* Indice de confiance : dispersion des 51 scénarios de l'ensemble ECMWF (IFS 0,25°).
       - températures : écart-type des max et min entre scénarios
       - pluie : accord des scénarios sur « pluie ≥ 1 mm » ou non
       Indice 1 (très incertain) à 5 (très fiable), comme l'échelle de Météo-France. */
    // Prévisions de secours ; null si elles échouent aussi
    async _backupForecast(key) {
        let lat = this.latitude, lon = this.longitude;
        try {
            let off = this._fcKey === key && this._offset !== undefined ? this._offset : guessOffset(lat, lon);
            return MetNo.convert(await this._getJSON(MetNo.url(lat, lon)), lat, lon, off, Date.now() / 1000);
        } catch (e) {
            logErr("secours MET Norway " + e);
            return null;
        }
    }

    async _refreshEnsemble() {
        let key = this._locKey();
        try {
            let url = "https://ensemble-api.open-meteo.com/v1/ensemble?latitude=" + this.latitude.toFixed(4) +
                "&longitude=" + this.longitude.toFixed(4) + "&models=ecmwf_ifs025&forecast_days=16&timezone=auto" +
                "&daily=temperature_2m_max,temperature_2m_min,precipitation_sum";
            let data = await this._getJSON(url);
            if (key !== this._locKey()) return;
            this._ens = this._analyseEnsemble(data.daily);
            this._outcome("ens", true);
        } catch (e) {
            if (key !== this._locKey()) return;
            logErr("ensemble " + e);
            this._outcome("ens", false, () => this._refreshEnsemble());
            this._ens = null;
        }
        this._renderIfOpen();
    }

    _analyseEnsemble(daily) {
        let res = {};
        let keys = Object.keys(daily);
        let series = prefix => keys.filter(k => k === prefix || k.startsWith(prefix + "_member"));
        let kMax = series("temperature_2m_max"), kMin = series("temperature_2m_min"), kPr = series("precipitation_sum");
        let pct = (arr, q) => { let a = arr.slice().sort((x, y) => x - y); let i = (a.length - 1) * q, lo = Math.floor(i); return a[lo] + (a[Math.ceil(i)] - a[lo]) * (i - lo); };
        let sd = arr => { let m = arr.reduce((x, y) => x + y, 0) / arr.length; return Math.sqrt(arr.reduce((x, y) => x + (y - m) * (y - m), 0) / arr.length); };
        daily.time.forEach((day, i) => {
            let tx = kMax.map(k => daily[k][i]).filter(v => v !== null && v !== undefined);
            let tn = kMin.map(k => daily[k][i]).filter(v => v !== null && v !== undefined);
            let pr = kPr.map(k => daily[k][i]).filter(v => v !== null && v !== undefined);
            if (tx.length < 10 || tn.length < 10) return;
            let spread = (sd(tx) + sd(tn)) / 2;
            let tScore = Math.max(0, Math.min(1, 1 - (spread - 0.6) / 2.8));
            let pRain = pr.length ? pr.filter(v => v >= 1).length / pr.length : 0;
            let pScore = pr.length ? Math.abs(2 * pRain - 1) : tScore;
            let score = 0.55 * tScore + 0.45 * pScore;
            res[day] = {
                index: Math.max(1, Math.min(5, 1 + Math.round(score * 4))),
                members: tx.length, pRain: pRain,
                tmax: [pct(tx, 0.1), pct(tx, 0.9)], tmin: [pct(tn, 0.1), pct(tn, 0.9)],
                rain: pr.length ? [pct(pr, 0.1), pct(pr, 0.9)] : null,
            };
        });
        return res;
    }

    _refreshAll() {
        this._refreshEnsemble();
        this._refreshForecast();
        this._refreshNowcast();
        this._refreshAlerts();
    }

    /* ---------------------------------------------------------------- alertes officielles */

    // this._alerts : undefined = en cours, null = pas de source pour ce pays, "error", sinon liste
    async _refreshAlerts() {
        let key = this._locKey();
        if (this._alertsKey !== key) { this._alerts = undefined; this._alertsKey = key; }
        if (!this.show_alerts) { this._outcome("al", true); return; }
        try {
            let g = this._loadGlobe(), r = g && g.find(this.longitude, this.latitude);
            let list = await fetchAlerts({
                country: r ? g.world[r.country].code : "", lon: this.longitude, lat: this.latitude, lang: I18n.language(),
                text: url => this._getText(url), zones: () => Files.json(this._dir + "/alertzones.json"),
            });
            if (key !== this._locKey()) return;
            this._alerts = list;
            this._outcome("al", true);
            this._maybeNotifyAlerts();
        } catch (e) {
            if (key !== this._locKey()) return;
            logErr("alertes " + e);
            this._outcome("al", false, () => this._refreshAlerts());
            // une alerte déjà connue reste affichée jusqu'à son terme
            if (!Array.isArray(this._alerts) || !this._alerts.length) this._alerts = "error";
        }
        this._updatePanel();
        if (this._page === "alerts" && this.menu.isOpen) this._render();
        else this._renderIfOpen();
    }

    _activeAlerts() {
        let now = Date.now() / 1000;
        return this.show_alerts && Array.isArray(this._alerts) && this._alertsKey === this._locKey()
            ? this._alerts.filter(a => !a.end || a.end > now) : [];
    }

    // Une seule notification par alerte orange ou rouge, y compris après un redémarrage
    _maybeNotifyAlerts() {
        if (!this.alert_notify || this.menu.isOpen) return;
        let seen = this.alerts_seen || [];
        let fresh = this._activeAlerts().filter(a => a.level >= 3 && !seen.includes(a.id));
        if (!fresh.length) return;
        this.alerts_seen = seen.concat(fresh.map(a => a.id)).slice(-40);
        let a = fresh[0];
        try {
            Main.notify("⚠ " + this.location_name + " – " + _(ALERT_LEVELS[a.level].name),
                fresh.map(f => f.title + " (" + this._alertPeriod(f) + ")").join("\n"));
        } catch (e) { logErr("" + e + "\n" + e.stack); }
    }

    _alertPeriod(a) {
        let now = Date.now() / 1000, off = this._fc ? this._fc.utc_offset_seconds || 0 : 0;
        let today = Math.floor((now + off) / 86400);
        let at = t => {
            let d = new Date((t + off) * 1000), day = Math.floor((t + off) / 86400) - today;
            let h = fmtHour(t + off, true);
            return (day === 0 ? "" : day === 1 ? _("tomorrow") + " " : _(JOURS[d.getUTCDay()]) + " " + d.getUTCDate() + " ") + h;
        };
        if (!a.end) return a.start && a.start > now ? _("from {time}", { time: at(a.start) }) : _("ongoing");
        return a.start && a.start > now ? at(a.start) + " → " + at(a.end) : _("ongoing, until {time}", { time: at(a.end) });
    }

    _alertChip(level, size) {
        let box = new St.Bin({ style_class: "m15-alert-chip", y_align: Clutter.ActorAlign.CENTER,
            style: "background-color: " + ALERT_LEVELS[level].color + "; width: " + size + "px; height: " + size + "px;" });
        box.set_child(new St.Icon({ icon_name: "dialog-warning-symbolic", icon_size: Math.round(size * 0.58), style: "color: #10192a;" }));
        return box;
    }

    // Bandeau au-dessus des prévisions : la plus grave, et le nombre des autres
    _buildAlertBanner(list) {
        let a = list[0], lv = ALERT_LEVELS[a.level];
        let row = new St.BoxLayout({ style: "spacing: 12px;", x_expand: true });
        row.add_child(this._alertChip(a.level, 26));
        let title = label(a.title, "m15-alert-title");
        title.y_align = Clutter.ActorAlign.CENTER;
        title.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        row.add_child(title);
        let when = label(this._alertPeriod(a), "m15-alert-when");
        when.y_align = Clutter.ActorAlign.CENTER;
        when.visible = this._level() === 3;
        row.add_child(when);
        row.add_child(new St.Widget({ x_expand: true }));
        let more = label((list.length > 1 ? _("+ {n} more", { n: list.length - 1 }) + " · " : "") + _("Details") + " ›", "m15-alert-more");
        more.y_align = Clutter.ActorAlign.CENTER;
        row.add_child(more);
        let b = new St.Button({ child: row, style_class: "m15-alert-banner", track_hover: true, x_expand: true, x_fill: true,
            style: "border-color: " + lv.color + ";" });
        b.connect("clicked", () => { this._page = "alerts"; this._render(); });
        return b;
    }

    // Une ligne discrète quand il n'y a rien à signaler ou rien de disponible
    _alertStatus() {
        if (!this.show_alerts || this._activeAlerts().length) return null;
        if (this._alerts === undefined) return _("Official warnings: loading…");
        if (this._alerts === null) return _("Official warnings: not available for this country");
        if (this._alerts === "error") return _("Official warnings: not available, retrying in a moment");
        return _("Official warnings: none in force");
    }

    _renderAlertsPage() {
        let list = this._activeAlerts();
        let wrap = new St.BoxLayout({ vertical: true, style: "width: " + this._pageWidth() + "px; spacing: 12px;" });
        wrap.add_child(label((_("Official warnings") + " — " + this.location_name).toUpperCase(), "m15-card-title"));
        if (!list.length) wrap.add_child(label(this._alertStatus() || _("Warnings are turned off in the settings."), "m15-doc-text"));
        let col = new St.BoxLayout({ vertical: true, style: "spacing: 12px; padding-right: 12px;" });
        for (let a of list) {
            let card = this._card(null);
            let head = new St.BoxLayout({ style: "spacing: 12px;" });
            head.add_child(this._alertChip(a.level, 34));
            let t = new St.BoxLayout({ vertical: true, y_align: Clutter.ActorAlign.CENTER });
            t.add_child(label(a.title, "m15-alert-title"));
            t.add_child(label([_(ALERT_LEVELS[a.level].name), ALERT_TYPES[a.type] && _(ALERT_TYPES[a.type]), a.area, this._alertPeriod(a)].filter(x => x).join(" · "), "m15-alert-when"));
            head.add_child(t);
            card.add_child(head);
            // texte officiel : toujours affiché en entier
            let full = t => {
                let l = this._para(t);
                l.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
                l.clutter_text.single_line_mode = false;
                l.style = "width: " + (this._pageWidth() - 70) + "px;";
                return l;
            };
            if (a.text) card.add_child(full(a.text));
            if (a.advice) {
                card.add_child(label(_("ADVICE"), "m15-card-title"));
                card.add_child(full(a.advice));
            }
            let foot = new St.BoxLayout({ style: "spacing: 14px;" });
            let src = label(_("Source: {name}", { name: (a.sender && a.sender !== a.source ? a.sender + ", via " : "") + a.source }), "m15-rain-source");
            src.y_align = Clutter.ActorAlign.CENTER;
            foot.add_child(src);
            if (/^https?:\/\//.test(a.url)) foot.add_child(this._link(_("Official website ↗"), a.url));
            card.add_child(foot);
            col.add_child(card);
        }
        let scroll = new St.ScrollView({ hscrollbar_policy: St.PolicyType.NEVER, vscrollbar_policy: St.PolicyType.AUTOMATIC,
            style: "max-height: " + clamp(this._pageHeight() - 80, 240, 560) + "px;", x_expand: true });
        scroll.add_actor(col);
        if (list.length) wrap.add_child(scroll);
        wrap.add_child(label(_("Warnings come from national weather services and may arrive late: in case of danger, follow the instructions of the authorities."), "m15-rain-note"));
        this._body.add_child(wrap);
    }

    _schedule() {
        for (let k in this._timers) GLib.source_remove(this._timers[k]);
        this._timers = {};
        this._timers.fc = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, Math.max(5, this.refresh_minutes) * 60, () => {
            this._refreshForecast(); this._refreshEnsemble(); this._refreshAlerts(); return GLib.SOURCE_CONTINUE;
        });
        this._timers.nc = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, Math.max(5, this.nowcast_minutes) * 60, () => {
            this._refreshNowcast(); return GLib.SOURCE_CONTINUE;
        });
    }

    /* --------------------------------------------------------- pluie dans l'heure */

    /* Filtre anti fausses alertes :
       - une trace isolée (0,1 mm sur un seul quart d'heure, soit la plus petite valeur
         publiée) n'est pas comptée comme de la pluie ;
       - si AROME HD est disponible, il doit aussi voir de la pluie dans le quart d'heure
         ou ses voisins (tolérance de ±15 min sur le timing).
       Les quarts d'heure écartés restent signalés comme « possibles ». */
    _analyseNowcast(data) {
        let m = data.minutely_15;
        let nowLocal = Date.now() / 1000 + data.utc_offset_seconds;
        let val = (arr, i) => (arr && i >= 0 && i < arr.length && arr[i] !== null && arr[i] !== undefined) ? arr[i] : null;
        let hdAt = {};
        if (data._check) data._check.time.forEach((t, i) => { hdAt[t] = val(data._check.precipitation, i); });
        let hdNear = i => {
            let best = null;
            for (let j = i - 1; j <= i + 1; j++) {
                let v = j >= 0 && j < m.time.length ? hdAt[m.time[j]] : undefined;
                if (v !== null && v !== undefined) best = Math.max(best === null ? 0 : best, v);
            }
            return best;                                // null = pas de contre-expertise possible
        };
        let slots = [];
        for (let i = 0; i < m.time.length; i++) {
            let end = parseLocal(m.time[i]);            // valeur = cumul des 15 min précédentes
            if (end <= nowLocal) continue;
            let mm = val(m.precipitation, i);
            if (mm === null) continue;
            let snow = m.snowfall ? (m.snowfall[i] || 0) : 0;
            let nb = Math.max(val(m.precipitation, i - 1) || 0, val(m.precipitation, i + 1) || 0);
            let notTrace = mm >= 0.15 || (mm >= 0.05 && nb >= 0.05);
            let hd = hdNear(i);
            let agreed = hd === null || hd >= 0.05;
            let ok = notTrace && agreed;
            let hdOwn = hdAt[m.time[i]];
            slots.push({
                start: end - 900, end: end, raw: mm * 4,
                mmh: ok ? mm * 4 : 0,
                possible: !ok && (mm >= 0.05 || (hdOwn !== null && hdOwn !== undefined && hdOwn >= 0.15)),
                snow: snow > 0 && snow * 10 >= mm * 0.5,
            });
            if (end >= nowLocal + 3600) break;          // l'heure qui vient suffit
        }
        let res = { slots: slots, now: nowLocal, source: data._source, summary: "", raining: false, startAt: null, level: 0 };
        if (!slots.length) { res.summary = _("Data unavailable"); return res; }

        let wet = s => rainLevel(s.mmh) > 0;
        // « Pluie faible », « Neige modérée »… puis la phrase complète
        let words = (slot, level) => _((slot && slot.snow ? ["", N_("Light snow"), N_("Moderate snow"), N_("Heavy snow")]
            : ["", N_("Light rain"), N_("Moderate rain"), N_("Heavy rain")])[level]);
        let lvlOf = list => Math.max(0, ...list.map(x => rainLevel(x.mmh)));
        res.level = lvlOf(slots);

        if (wet(slots[0])) {
            res.raining = true;
            let stop = slots.findIndex(x => !wet(x));
            if (stop === -1) res.summary = _("{rain} for the whole hour", { rain: words(slots[0], res.level) });
            else res.summary = _("{rain}, ending around {time}", { rain: words(slots[0], lvlOf(slots.slice(0, stop))), time: fmtHour(slots[stop].start, true) });
        } else {
            let first = slots.findIndex(wet);
            if (first === -1) {
                res.summary = _("No rain expected in the next hour");
                let poss = slots.find(x => x.possible);
                if (poss) res.summary += " · " + _(poss.raw > 0.5 ? N_("shower possible around {time}") : N_("drizzle possible around {time}"),
                    { time: fmtHour(Math.max(poss.start, nowLocal), true) });
            }
            else {
                let t = Math.max(slots[first].start, nowLocal);
                res.startAt = t;
                res.summary = _("{rain} from {time}", { rain: words(slots[first], lvlOf(slots.slice(first))), time: fmtHour(t, true) });
            }
        }
        return res;
    }

    // Intensité (mm/h) interpolée linéairement entre les milieux des quarts d'heure
    _rainAt(t) {
        let sl = this._nc.slots;
        let mids = sl.map(x => [(x.start + x.end) / 2, x.mmh]);
        if (t <= mids[0][0]) return mids[0][1];
        for (let i = 1; i < mids.length; i++) {
            if (t <= mids[i][0]) {
                let f = (t - mids[i - 1][0]) / (mids[i][0] - mids[i - 1][0]);
                return mids[i - 1][1] + (mids[i][1] - mids[i - 1][1]) * f;
            }
        }
        return mids[mids.length - 1][1];
    }

    _maybeNotifyRain() {
        let nc = this._nc;
        if (!this.rain_notify || !nc || nc.raining || !nc.startAt) return;
        if (nc.startAt > nc.now + 3600) return;
        if (Date.now() - this._lastRainNotify < 90 * 60 * 1000) return;
        this._lastRainNotify = Date.now();
        try { Main.notify("☂ " + this.location_name, nc.summary); } catch (e) { logErr("" + e + "\n" + e.stack); }
    }

    /* ---------------------------------------------------------------- panneau */

    _iconPath(name) { return this._dir + "/icons/" + name + ".svg"; }
    _gicon(name) { return new Gio.FileIcon({ file: Gio.File.new_for_path(this._iconPath(name)) }); }
    // Info-bulle discrète au survol, dans la fenêtre de l'applet : elle suit sa vie et ne gêne pas les clics
    _addTip(actor, text) {
        actor.reactive = true;
        actor.connect("enter-event", () => {
            this._hideTip();
            this._tipFor = actor;
            this._tipTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 350, () => { this._tipTimer = 0; this._showTip(actor, text); return GLib.SOURCE_REMOVE; });
            return Clutter.EVENT_PROPAGATE;
        });
        let hide = () => { if (this._tipFor === actor) this._hideTip(); return Clutter.EVENT_PROPAGATE; };
        for (let s of ["leave-event", "button-press-event", "scroll-event"]) actor.connect(s, hide);
        actor.connect("destroy", () => { if (this._tipFor === actor) this._hideTip(); });
        return actor;
    }

    _showTip(actor, text) {
        let tip = this._tip, s = global.ui_scale;
        tip.text = text;
        tip.show();
        this._stack.set_child_above_sibling(tip, null);
        tip.ensure_style();
        tip.clutter_text.queue_relayout();
        let [, w] = tip.get_preferred_width(-1), [, h] = tip.get_preferred_height(w);
        let [sx, sy] = this._stack.get_transformed_position(), [ax, ay] = actor.get_transformed_position();
        let [aw, ah] = actor.get_transformed_size();
        let y = ay - sy - h - 6 * s;                                    // au-dessus de l'icône, sinon en dessous
        if (y < 4 * s) y = ay - sy + ah + 6 * s;
        tip.translation_x = Math.round(clamp(ax - sx + aw / 2 - w / 2, 6 * s, Math.max(6 * s, this._stack.width - w - 6 * s)));
        tip.translation_y = Math.round(y);
    }

    _hideTip() {
        if (this._tipTimer) GLib.source_remove(this._tipTimer);
        this._tipTimer = 0;
        this._tipFor = null;
        if (this._tip) this._tip.hide();
    }

    _icon(name, style, size) {
        let p = { gicon: this._gicon(name), style_class: style || "" };
        if (size) p.icon_size = size;
        return new St.Icon(p);
    }

    _isVertical() {
        return this._orientation === St.Side.LEFT || this._orientation === St.Side.RIGHT;
    }

    _updatePanel() {
        if (this._removed) return;
        let fc = this._fc;
        if (!fc || !fc.current) {
            this.set_applet_label(this.show_temp && !this._isVertical() ? "–" : "");
            this.set_applet_tooltip(this._error || "Atlas Meteo");
            return;
        }
        let c = fc.current;
        let info = wmoInfo(c.weather_code, c.is_day);
        if (this.symbolic_icon) this.set_applet_icon_symbolic_name(SYMBOLIC[info.icon] || "weather-overcast-symbolic");
        else this.set_applet_icon_path(this._iconPath(info.icon));
        let txt = this.show_temp ? U.t(c.temperature_2m) + "°" : "";
        if (this.show_condition) txt += (txt ? " " : "") + info.desc;
        let nc = this._nc;
        if (this.show_rain_hint && nc && nc.slots.length) {
            if (nc.raining) txt += (txt ? " " : "") + "☔";
            else if (nc.startAt && nc.startAt < nc.now + 3600) txt += (txt ? " " : "") + "☂ " + fmtHour(nc.startAt, true);
        }
        let alerts = this._activeAlerts();
        if (alerts.length && alerts[0].level >= 3) txt = "⚠" + (txt ? " " + txt : "");
        this.set_applet_label(this._isVertical() ? "" : txt);
        let tip = this.location_name + " — " + info.desc + ", " + U.t(c.temperature_2m) + " " + U.tUnit;
        for (let a of alerts.slice(0, 3)) tip += "\n⚠ " + a.title + " (" + this._alertPeriod(a) + ")";
        if (nc && nc.summary) tip += "\n" + (nc.unavailable ? _("Rain in the next hour: not available") : nc.summary);
        this.set_applet_tooltip(tip);
    }

    on_orientation_changed(orientation) {
        this._orientation = orientation;
        if (this._ready) this._updatePanel();
    }

    on_applet_clicked() {
        if (!this._ready) return;
        this.menu.toggle();
    }

    on_applet_removed_from_panel() {
        instances.delete(this);
        this._removed = true;
        if (!this._ready) { this.settings.finalize(); return; }
        this._session.abort();
        this._hideTip();
        for (let id of [this._resetIdle, this._focusIdle, this._sizeIdle]) if (id) GLib.source_remove(id);
        this._resetIdle = this._focusIdle = this._sizeIdle = 0;
        if (this._badgeTimer) GLib.source_remove(this._badgeTimer);
        this._badgeTimer = 0;
        for (let k in this._timers) GLib.source_remove(this._timers[k]);
        this._timers = {};
        this._stopNetwork();
        Main.keybindingManager.removeHotKey(UUID + "-" + this.instance_id);
        this._desktop.disconnect(this._clockId);
        this._stopGlobe();
        if (this._searchTimer) GLib.source_remove(this._searchTimer);
        this._searchTimer = 0;
        // sans cela, la fenêtre ouverte resterait à l'écran et garderait le clavier
        if (this.menu.isOpen) this.menu.close(false);
        this.menu.destroy();
        this._results = null;
        this.settings.finalize();
    }

    _onMenuToggled(open) {
        if (!open) { this._hideTip(); this._sizeDrag = 0; this._stopGlobe(); this._favOpen = false; this._moreOpen = false; this._themeOpen = false; this._switching = false; return; }
        if (!this._fcTime || Date.now() - this._fcTime > 10 * 60 * 1000) this._refreshForecast();
        if (this._firstOpen) this._page = "map";        // première ouverture : globe et recherche
        this._firstOpen = false;
        this._mapIntro = this._page === "map";
        this._render();
    }

    _onReset() {
        if (this.location_state !== "new") return;
        this._initLocation();
        this._firstOpen = this.location_state === "guessed";
        this._fc = null; this._nc = null; this._ens = null;
        this._refreshAll();
        this._renderIfOpen();
    }

    _onLocationEdited() {
        if (this._settingLocation || this.location_state === "new") return;   // "new" : voir _onReset
        this.location_state = "set";
        this._fc = null; this._nc = null; this._ens = null;
        this._refreshAll();
    }

    // stay : rester sur la page de la carte et y faire voler le globe jusqu'au lieu
    _setLocation(name, sub, lat, lon, stay) {
        let from = [this.longitude, this.latitude, this.location_name];
        this.location_state = "set";
        this._firstOpen = false;
        this._settingLocation = true;
        this.location_name = name;
        this.location_sub = sub || "";
        this.latitude = Math.round(lat * 10000) / 10000;
        this.longitude = Math.round(lon * 10000) / 10000;
        this._settingLocation = false;
        if (stay && this.menu.isOpen && this._page === "map" && this._globeArea) {
            this._fc = null; this._nc = null; this._ens = null; this._fcTime = 0;
            this._error = null;
            this._selectedDay = 0;
            this._renderHeader();
            this._renderFavPanel();
            this._renderPlaceCard();
            this._renderMapBadges();
            this._flyTo(this._placeView(), this._tripStart(from));
            this._refreshAll();
            return;
        }
        // Si les prévisions sont déjà affichées, on garde l'ancien contenu (atténué) jusqu'à
        // l'arrivée des nouvelles données : sinon le menu rétrécit puis se ré-agrandit.
        // (les anciennes données restent en mémoire pour que les graphes puissent se redessiner)
        this._switching = this.menu.isOpen && this._page === "forecast" && !!this._fc;
        if (!this._switching) { this._fc = null; this._nc = null; this._ens = null; }
        this._error = null;
        this._selectedDay = 0;
        this._page = "forecast";
        this._render();
        this._refreshAll();
    }

    /* ---------------------------------------------------------------- interface */

    _buildUI() {
        // En-tête
        let header = new St.BoxLayout({ style_class: "m15-header" });
        // logo, nom de l'applet et version, à gauche du lieu
        let logo = this._icon("logo", "", 38);
        logo.y_align = Clutter.ActorAlign.START;
        header.add_child(logo);
        this._logo = logo;
        let brand = new St.BoxLayout({ vertical: true, style_class: "m15-brand", y_align: Clutter.ActorAlign.START });
        this._brandLabels = [label(this._meta.name || "Atlas Meteo", "m15-brand-name"), label("v" + (this._meta.version || "1.0"), "m15-brand-version")];
        brand.add_child(this._brandLabels[0]);
        let news = new St.BoxLayout();              // aligne le numéro à gauche
        news.add_child(this._newsButton(this._brandLabels[1]));
        brand.add_child(news);
        header.add_child(brand);
        this._brand = brand;
        this._locIcon = new St.Icon({ icon_name: "mark-location-symbolic", style_class: "m15-loc-icon", y_align: Clutter.ActorAlign.START });
        header.add_child(this._locIcon);
        let titles = new St.BoxLayout({ vertical: true });
        this._locName = label("", "m15-loc-name");
        this._locSub = label("", "m15-loc-sub");
        // nom du lieu + étoile pour l'ajouter / le retirer des favoris
        let nameRow = new St.BoxLayout({ style: "spacing: 6px;" });
        this._locName.clutter_text.ellipsize = Pango.EllipsizeMode.NONE; // sinon le nom est écrasé
        nameRow.add_child(this._locName);
        let starIcon = new St.Icon({ icon_name: "non-starred-symbolic", style_class: "m15-star-icon" });
        this._starBtn = new St.Button({ child: starIcon, style_class: "m15-star-btn", track_hover: true, y_align: Clutter.ActorAlign.CENTER });
        this._starBtn._icon = starIcon;
        this._starBtn.connect("clicked", () => this._toggleFavorite());
        nameRow.add_child(this._starBtn);
        titles.add_child(nameRow);
        titles.add_child(this._locSub);
        header.add_child(titles);
        header.add_child(new St.Widget({ x_expand: true }));   // espace flexible
        this._mapBtn = this._headerButton("mark-location-symbolic", _("Map & places"), () => {
            this._page = this._page === "forecast" ? "map" : "forecast";
            this._mapIntro = this._page === "map";
            this._moreOpen = false;
            this._favOpen = false;
            this._render();
        });
        this._refreshBtn = this._headerButton("view-refresh-symbolic", null, () => {
            this._refreshAll();
            if (this._page === "map") {
                this._refreshCities(true);
                this._worldWx = {};
                if (this._globeDest && !this._atFrance) this._loadWorldWx(this._globeDest);
            }
        });
        this._favBtn = this._headerButton("starred-symbolic", _("Favourites"), () => this._toggleFavPanel());
        // menu discret « ⋮ » : à propos, documentation, paramètres
        this._moreBtn = new St.Button({
            child: new St.Icon({ icon_name: "view-more-symbolic", style_class: "m15-more-icon" }),
            style_class: "m15-more-btn", track_hover: true, y_align: Clutter.ActorAlign.START,
        });
        this._moreBtn.connect("clicked", () => {
            this._moreOpen = !this._moreOpen;
            this._themeOpen = false;
            this._renderThemeMenu();
            if (this._moreOpen && this._favOpen) this._toggleFavPanel(false);
            this._renderMoreMenu();
        });
        for (let b of [this._favBtn, this._mapBtn, this._refreshBtn, this._moreBtn]) header.add_child(b);
        this._root.add_child(header);

        this._moreOpen = false;
        this._moreMenu = new St.BoxLayout({
            vertical: true, style_class: "m15-moremenu", visible: false,
            x_align: Clutter.ActorAlign.END, y_align: Clutter.ActorAlign.START, x_expand: true, y_expand: true,
        });
        // positionné sous le bouton ⋮ (les marges ne sont pas respectées par BinLayout ici)
        this._moreMenu.translation_y = 60;
        this._moreMenu.translation_x = -16;
        this._stack.add_child(this._moreMenu);

        // Sélecteur rapide des favoris : menu déroulant sous le bouton « Favoris »
        this._favOpen = false;
        this._favWx = {};
        this._favPanel = new St.BoxLayout({
            vertical: true, style_class: "m15-moremenu m15-favmenu", visible: false,
            x_align: Clutter.ActorAlign.START, y_align: Clutter.ActorAlign.START, x_expand: true, y_expand: true,
        });
        this._favPanel.translation_y = 60;
        this._stack.add_child(this._favPanel);

        this._tip = new St.Label({ style_class: "m15-tip", visible: false, x_align: Clutter.ActorAlign.START, y_align: Clutter.ActorAlign.START, x_expand: true, y_expand: true });
        this._stack.add_child(this._tip);

        this._body = new St.BoxLayout({ vertical: true });
        // sur un petit écran, la page défile entre l'en-tête et le pied (voir _fitScreen)
        this._scroll = new St.ScrollView({ hscrollbar_policy: St.PolicyType.NEVER, vscrollbar_policy: St.PolicyType.NEVER });
        this._scroll.add_actor(this._body);
        this._root.add_child(this._scroll);

        let foot = new St.BoxLayout({ style: "spacing: 8px;" });
        this._footer = label("", "m15-footer");
        this._footer.y_align = Clutter.ActorAlign.CENTER;
        foot.add_child(this._footer);
        foot.add_child(new St.Widget({ x_expand: true }));
        this._buildSizeSlider(foot);
        this._root.add_child(foot);
    }

    _headerButton(iconName, text, cb) {
        let box = new St.BoxLayout({ style_class: "m15-hbtn-box", style: "spacing: 6px;" });
        let icon = new St.Icon({ icon_name: iconName, style_class: "m15-hbtn-icon", y_align: Clutter.ActorAlign.CENTER });
        box.add_child(icon);
        let lbl = null;
        if (text) { lbl = label(text, "m15-hbtn-label"); lbl.y_align = Clutter.ActorAlign.CENTER; box.add_child(lbl); }
        let btn = new St.Button({ child: box, style_class: "m15-hbtn", y_align: Clutter.ActorAlign.START, track_hover: true });
        btn._icon = icon; btn._label = lbl;
        btn.connect("clicked", cb);
        return btn;
    }

    // Dans une rangée horizontale imbriquée, St attribue parfois une largeur ~0 aux libellés
    // (requête largeur-pour-hauteur) : on impose leur largeur naturelle en min-width.
    _fitLabel(lbl, max) {
        lbl.style = null;
        lbl.ensure_style();
        lbl.clutter_text.queue_relayout();      // Cinnamon 6.0 garde sinon la largeur d'avant le style
        let [, nat] = lbl.get_preferred_width(-1);
        lbl.style = max && nat / global.ui_scale > max ? "width: " + max + "px;" : "min-width: " + Math.ceil(nat) + "px;";
    }

    _renderIfOpen() {
        if (!this.menu.isOpen) return;
        if (this._page !== "forecast") {     // ne pas perdre la saisie en cours / pages statiques
            this._renderHeader();
            this._renderPlaceCard();
            if (this._page === "map" && this._fc !== this._badgeFc) { this._renderMapBadges(); this._renderGlobeBadges(); }
            if (this._mapArea) this._mapArea.queue_repaint();
            return;
        }
        this._render();
    }

    _render() {
        try {
            this._hideTip();
            this._renderHeader();
            this._renderFavPanel();
            this._renderMoreMenu();
            this._renderThemeMenu();
            if (this._switching && this._page === "forecast") {
                this._body.opacity = 110;           // changement de lieu en cours
                this._body.reactive = false;
                return;
            }
            this._switching = false;
            this._body.opacity = 255;
            this._body.reactive = true;
            // rendre le focus clavier au menu avant de détruire un champ focalisé
            if (this.menu.isOpen) global.stage.set_key_focus(this.menu.actor);
            this._entry = null;
            this._results = null;      // une recherche en attente ne doit plus toucher à la liste détruite
            this._body.destroy_all_children();
            this._mapArea = null;
            this._mapFrame = null;
            this._badges = [];
            this._globeArea = null;
            this._globeBadges = [];
            this._placeCard = null;
            if (this._page === "map") this._renderMapPage();
            else if (this._page === "about") this._renderAboutPage();
            else if (this._page === "doc") this._renderDocPage();
            else if (this._page === "news") this._renderNewsPage();
            else if (this._page === "alerts") this._renderAlertsPage();
            else if (this._page === "report") this._renderReportPage();
            else this._renderForecastPage();
            this._fitScreen();
        } catch (e) {
            logErr("rendu " + e + "\n" + e.stack);
        }
    }

    _renderHeader() {
        let level = this._level();
        this._brand.visible = level === 3 && this._pageWidth() >= 1000;       // sur un écran étroit, le logo suffit
        this._logo.visible = this._locIcon.visible = level === 3;
        this._starBtn.visible = this._refreshBtn.visible = level > 1;
        this._favBtn._label.visible = this._mapBtn._label.visible = level === 3;
        this._sizeName.visible = this._sizeArea.visible = this._page === "forecast";
        this._showSize();
        for (let l of this._brandLabels) this._fitLabel(l);
        this._locName.text = this.location_name || "";
        // vues compactes : le nom et le sous-titre ne doivent pas élargir la fenêtre
        let max = [0, 216, 220, 0][level];
        this._locName.clutter_text.ellipsize = max ? Pango.EllipsizeMode.END : Pango.EllipsizeMode.NONE;
        this._fitLabel(this._locName, max);
        let sub = this.location_sub ? this.location_sub + " · " : "";
        sub += Math.abs(this.latitude).toFixed(2) + "°" + (this.latitude >= 0 ? "N" : "S") + " " +
            Math.abs(this.longitude).toFixed(2) + "°" + (this.longitude >= 0 ? _("E") : _("W"));
        if (this._fc && this._fc.elevation !== undefined) sub += " · " + U.altitude(this._fc.elevation);
        if (level < 3) sub = this.location_sub || "";
        this._locSub.text = sub;
        this._fitLabel(this._locSub, max && (level === 2 ? max + 34 : max));

        let fav = this._isFavorite();
        this._starBtn._icon.icon_name = fav ? "starred-symbolic" : "non-starred-symbolic";
        if (fav) this._starBtn._icon.add_style_class_name("m15-star-on");
        else this._starBtn._icon.remove_style_class_name("m15-star-on");

        let nFav = this._favList().length;
        this._favBtn._label.text = _("Favourites") + (nFav ? " (" + nFav + ")" : "") + (this._favOpen ? "  ▴" : "  ▾");
        this._fitLabel(this._favBtn._label);
        if (this._favOpen) this._favBtn.add_style_class_name("m15-hbtn-on");
        else this._favBtn.remove_style_class_name("m15-hbtn-on");

        let back = this._page !== "forecast";
        this._mapBtn._icon.icon_name = back ? "go-previous-symbolic" : "mark-location-symbolic";
        this._mapBtn._label.text = back ? _("Forecast") : _("Map & places");
        this._fitLabel(this._mapBtn._label);

        let f = this._fc && this._fc.source === "metno"
            ? _("Backup: MET Norway, Open-Meteo is not responding (today = rest of the day)")
            : _("Data: Open-Meteo.com (Météo-France, ECMWF, DWD… models)");
        if (level < 3) f = this._fc && this._fc.source === "metno" ? "MET Norway" : "Open-Meteo.com";
        if (this._fcTime) {
            let d = new Date(this._fcTime);
            f += " · " + _("Updated at {time}", { time: fmtHour(d.getHours() * 3600 + d.getMinutes() * 60, true) });
        }
        this._footer.text = f;
        this._fitLabel(this._footer);
    }

    /* ------------------------------------------------------------ page prévisions */

    // Hauteur disponible pour une page, en pixels CSS
    _pageHeight() {
        let m = Main.layoutManager.findMonitorForActor(this.actor), panels = 0;
        for (let p of Main.panelManager.getPanelsInMonitor(m.index))
            if (p.panelPosition <= 1) panels += p.height;           // panneaux du haut et du bas
        return Math.floor((m.height - panels) / global.ui_scale) - 125;
    }

    // Largeur d'une page, en pixels CSS : 1050, ou moins sur un écran étroit
    _pageWidth() {
        let m = Main.layoutManager.findMonitorForActor(this.actor);
        return clamp(Math.floor(m.width / global.ui_scale) - 70, 560, 1050);
    }

    // Deux colonnes, l'une sous l'autre sur un écran étroit
    _columns(w1, w2) {
        let w = this._pageWidth(), narrow = w < w1 + w2 + 14;
        let cols = new St.BoxLayout({ style_class: "m15-columns", vertical: narrow });
        let pair = [w1, w2].map(x => new St.BoxLayout({ vertical: true, style_class: "m15-col", style: "width: " + (narrow ? w : x) + "px;" }));
        for (let c of pair) cols.add_child(c);
        return [cols, ...pair];
    }

    _fitScreen() {
        let max = this._pageHeight(), [, w] = this._body.get_preferred_width(-1);
        let [, nat] = this._body.get_preferred_height(w);       // à la largeur réelle : les textes sur plusieurs lignes comptent
        let small = nat / global.ui_scale > max;
        this._scroll.vscrollbar_policy = small ? St.PolicyType.AUTOMATIC : St.PolicyType.NEVER;
        this._scroll.style = small ? "height: " + max + "px;" : null;
        this._body.style = small ? "padding-right: 14px;" : null;
    }

    _renderForecastPage() {
        let fc = this._fc;
        if (!fc || !fc.daily) {
            let box = new St.BoxLayout({ vertical: true, style: "spacing: 14px; padding: 60px 0;", x_align: Clutter.ActorAlign.CENTER });
            if (!this._error) box.add_child(makeSpinner(40));
            let msg = label(this._error || _("Loading the forecast for {place}…", { place: this.location_name }), "m15-message" + (this._error ? " m15-error" : ""));
            msg.style = "padding: 0;";
            msg.x_align = Clutter.ActorAlign.CENTER;
            box.add_child(msg);
            this._body.add_child(box);
            return;
        }
        let level = this._level(), cols, left, right;
        if (level === 3) [cols, left, right] = this._columns(480, 556);
        else cols = left = new St.BoxLayout({ vertical: true, style_class: "m15-col", style: "width: " + VIEW_WIDTHS[level] + "px;" });
        let alerts = this._activeAlerts();
        if (alerts.length) {
            let wrap = new St.BoxLayout({ vertical: true, style: "spacing: 12px;" + (level < 3 ? " width: " + VIEW_WIDTHS[level] + "px;" : "") });
            wrap.add_child(this._buildAlertBanner(alerts));
            wrap.add_child(cols);
            this._body.add_child(wrap);
        } else this._body.add_child(cols);

        left.add_child(this._buildCurrentCard(level === 1));
        left.add_child(this._buildRainCard(level < 3));
        if (level > 1) left.add_child(this._buildHourlyCard());
        if (level < 3) left.add_child(this._buildDayStrip(level === 1 ? 5 : 7, level > 1));
        else right.add_child(this._buildDailyCard());
    }

    /* ------------------------------------------------- taille de la fenêtre */

    // 1 compact, 2 moyen, 3 complet. Seules les prévisions existent en plus petit.
    _level() {
        return this._page === "forecast" ? clamp(Math.round(this.view_level) || 3, 1, 3) : 3;
    }

    _setLevel(n) {
        n = clamp(n, 1, 3);
        if (n === this._level()) return;
        this.view_level = n;
        if (n === 1) this._selectedDay = 0;        // pas de détail heure par heure dans cette vue
        this._favOpen = this._moreOpen = this._themeOpen = false;
        this._render();
    }

    // Petit curseur à trois crans, discret, en bas à droite ; le nom de la vue apparaît au survol
    _buildSizeSlider(foot) {
        this._sizeBox = new St.BoxLayout({ style: "spacing: 7px;" });
        let name = label("", "m15-footer");
        name.y_align = Clutter.ActorAlign.CENTER;
        name.opacity = 0;
        this._sizeName = name;
        let area = new St.DrawingArea({ width: 72 * global.ui_scale, height: 20 * global.ui_scale, reactive: true, y_align: Clutter.ActorAlign.CENTER });
        let hover = false;
        let show = () => {
            name.opacity = hover ? 255 : 0;
            area.queue_repaint();
        };
        // La vue change au relâchement du bouton : la fenêtre se redimensionne et peut se déplacer, et Cinnamon
        // ferme un menu quand le bouton est relâché en dehors.
        this._sizeDrag = 0;
        let notch = ev => {
            let [ax] = area.get_transformed_position(), [x] = ev.get_coords();
            return clamp(1 + Math.floor((x - ax) / area.width * 3), 1, 3);
        };
        area.connect("repaint", a => this._paintSizeSlider(a, hover || this._sizeDrag));
        area.connect("enter-event", () => { hover = true; show(); return Clutter.EVENT_PROPAGATE; });
        area.connect("leave-event", () => { hover = false; if (!this._sizeDrag) show(); return Clutter.EVENT_PROPAGATE; });
        area.connect("button-press-event", (a, ev) => { this._sizeDrag = notch(ev); this._showSize(); return Clutter.EVENT_STOP; });
        this.menu.actor.connect("captured-event", (a, ev) => {
            if (!this._sizeDrag) return Clutter.EVENT_PROPAGATE;
            let type = ev.type();
            if (type === Clutter.EventType.MOTION) { this._sizeDrag = notch(ev); this._showSize(); }
            else if (type === Clutter.EventType.BUTTON_RELEASE) {
                let n = notch(ev);
                this._sizeDrag = 0;
                show();
                if (this._sizeIdle) GLib.source_remove(this._sizeIdle);
                this._sizeIdle = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => { this._sizeIdle = 0; this._setLevel(n); return GLib.SOURCE_REMOVE; });
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        });
        area.connect("scroll-event", (a, ev) => {
            let d = ev.get_scroll_direction();
            if (d === Clutter.ScrollDirection.UP) this._setLevel(this._level() + 1);
            else if (d === Clutter.ScrollDirection.DOWN) this._setLevel(this._level() - 1);
            show();
            return Clutter.EVENT_STOP;
        });
        this._sizeArea = area;
        this._sizeBox.add_child(name);
        this._sizeBox.add_child(this._buildThemeButton());
        this._sizeBox.add_child(area);
        foot.add_child(this._sizeBox);
    }

    _showSize() {
        this._sizeName.text = [_("Compact"), _("Medium"), _("Full")][(this._sizeDrag || this._level()) - 1];
        this._sizeArea.queue_repaint();
    }

    /* --------------------------------------------------- thème de couleurs */

    // Icône palette à côté du curseur, et son menu déroulant
    _buildThemeButton() {
        let icon = new St.Icon({ gicon: new Gio.FileIcon({ file: Gio.File.new_for_path(this._dir + "/icons/palette.svg") }), style_class: "m15-theme-icon" });
        let btn = new St.Button({ child: icon, style_class: "m15-theme-btn", track_hover: true, y_align: Clutter.ActorAlign.CENTER });
        btn.connect("clicked", () => {
            let open = !this._themeOpen;
            if (this._favOpen) this._toggleFavPanel(false);
            if (this._moreOpen) { this._moreOpen = false; this._renderMoreMenu(); }
            this._themeOpen = open;
            this._renderThemeMenu();
        });
        this._themeMenu = new St.BoxLayout({
            vertical: true, style_class: "m15-moremenu m15-thememenu", visible: false,
            x_align: Clutter.ActorAlign.END, y_align: Clutter.ActorAlign.END, x_expand: true, y_expand: true,
        });
        this._themeMenu.translation_x = -16;
        this._themeMenu.translation_y = -36;
        this._stack.add_child(this._themeMenu);
        this._themeOpen = false;
        this._applyTheme();
        return btn;
    }

    _renderThemeMenu() {
        let m = this._themeMenu;
        m.destroy_all_children();
        m.visible = this._themeOpen;
        if (!m.visible) return;
        this._stack.set_child_above_sibling(m, null);
        for (let id in THEMES) {
            let t = THEMES[id], box = new St.BoxLayout({ style: "spacing: 10px;", x_expand: true });
            box.add_child(new St.Widget({ y_align: Clutter.ActorAlign.CENTER, style: "width: 16px; height: 16px; border-radius: 10px; border: 2px solid " + t.accent +
                "; background-gradient-direction: vertical; background-gradient-start: " + t.top + "; background-gradient-end: " + t.bottom + ";" }));
            let l = label(_(t.name), "m15-moremenu-label");
            l.y_align = Clutter.ActorAlign.CENTER;
            box.add_child(l);
            box.add_child(new St.Widget({ x_expand: true }));
            if (t === theme) box.add_child(new St.Icon({ icon_name: "object-select-symbolic", style_class: "m15-theme-check", y_align: Clutter.ActorAlign.CENTER }));
            let b = new St.Button({ child: box, style_class: "m15-moremenu-item", track_hover: true, x_expand: true, x_fill: true });
            b.connect("clicked", () => { this._themeOpen = false; this.color_theme = id; this._applyTheme(); });
            m.add_child(b);
            this._fitLabel(l);
        }
    }

    _applyTheme() {
        let id = THEMES[this.color_theme] ? this.color_theme : "night";
        theme = THEMES[id];
        if (!this._stack) return;
        this._stack.style_class = "m15-t-" + id;
        if (!this._ready || !this.menu.isOpen) return;
        if (this._page === "forecast") this._render();      // les courbes sont à redessiner
        this._renderThemeMenu();
    }

    _paintSizeSlider(area, hover) {
        let cr = area.get_context();
        try {
            let [W, H] = area.get_surface_size(), s = global.ui_scale, y = H / 2, at = i => W * (i + 0.5) / 3;
            let sel = (this._sizeDrag || this._level()) - 1;
            cr.setLineCap(Cairo.LineCap.ROUND);
            cr.setLineWidth(4 * s);
            cr.setSourceRGBA(...theme.ink, 0.16);
            cr.moveTo(at(0), y); cr.lineTo(at(2), y); cr.stroke();
            if (sel) {                                      // partie remplie, du bleu au jaune soleil
                let g = new Cairo.LinearGradient(at(0), 0, at(sel), 0);
                g.addColorStopRGBA(0, 0.31, 0.76, 0.97, 1);
                g.addColorStopRGBA(1, 1, 0.72, 0.16, 1);
                cr.setSource(g);
                cr.moveTo(at(0), y); cr.lineTo(at(sel), y); cr.stroke();
            }
            for (let i = sel + 1; i < 3; i++) {
                cr.setSourceRGBA(...theme.ink, 0.6);
                cr.arc(at(i), y, 2.5 * s, 0, 2 * Math.PI); cr.fill();
            }
            // bouton : un soleil avec son halo
            let halo = new Cairo.RadialGradient(at(sel), y, 4 * s, at(sel), y, 10 * s);
            halo.addColorStopRGBA(0, 1, 0.68, 0.1, hover ? 0.75 : 0.5);
            halo.addColorStopRGBA(1, 1, 0.68, 0.1, 0);
            cr.setSource(halo);
            cr.arc(at(sel), y, 10 * s, 0, 2 * Math.PI); cr.fill();
            let sun = new Cairo.RadialGradient(at(sel) - 2 * s, y - 2 * s, 0, at(sel), y, 7 * s);
            sun.addColorStopRGBA(0, 1, 0.93, 0.5, 1);
            sun.addColorStopRGBA(1, 1, 0.6, 0.05, 1);
            cr.setSource(sun);
            cr.arc(at(sel), y, (hover ? 7 : 6) * s, 0, 2 * Math.PI); cr.fill();
        } catch (e) { logErr("curseur " + e); }
        cr.$dispose();
    }

    // Prochains jours en une rangée (vues compacte et moyenne)
    _buildDayStrip(n, clickable) {
        let d = this._fc.daily, card = this._card(null);
        let row = new St.BoxLayout();
        let w = Math.floor((VIEW_WIDTHS[this._level()] - 30) / n);
        for (let i = 0; i < Math.min(n, d.time.length); i++) {
            let date = new Date(parseLocal(d.time[i]) * 1000), wk = date.getUTCDay() % 6 === 0;
            let col = new St.BoxLayout({ vertical: true, style: "spacing: 3px; padding: 4px 0; width: " + w + "px;" });
            let add = c => { c.x_align = Clutter.ActorAlign.CENTER; col.add_child(c); };
            add(label(i === 0 ? _("Today") : _(JOURS[date.getUTCDay()]) + " " + date.getUTCDate(), "m15-strip-day" + (wk && i ? " m15-day-weekend" : "")));
            let day = wmoInfo(this._dayCode(i), 1);
            add(this._addTip(this._icon(day.icon, "", 28), day.desc));
            add(label(U.t(d.temperature_2m_max[i]) + "°", "m15-strip-max"));
            add(label(U.t(d.temperature_2m_min[i]) + "°", "m15-strip-min"));
            let mm = d.precipitation_sum[i];
            add(label(mm === null || mm === undefined ? _("n/a") : mm >= 0.1 ? U.r(mm) + " " + U.rUnit : "—", mm >= 0.1 ? "m15-strip-rain" : "m15-strip-min"));
            if (!clickable) { row.add_child(col); continue; }
            let btn = new St.Button({ child: col, style_class: "m15-day-btn", style: "padding: 0;", track_hover: true });
            if (i === this._selectedDay) btn.add_style_class_name("m15-day-selected");
            btn.connect("clicked", () => { this._selectedDay = this._selectedDay === i ? 0 : i; this._render(); });
            row.add_child(btn);
        }
        card.add_child(row);
        return card;
    }

    _card(title, accent) {
        let card = new St.BoxLayout({ vertical: true, style_class: "m15-card" });
        if (title) {
            let t = label(title.toUpperCase(), "m15-card-title" + (accent ? " m15-card-title-accent" : ""));
            card.add_child(t);
            card._title = t;
        }
        return card;
    }

    _hourIndex() {
        let fc = this._fc;
        let nowLocal = Date.now() / 1000 + fc.utc_offset_seconds;
        let times = fc.hourly.time;
        for (let i = 0; i < times.length; i++) {
            let t = parseLocal(times[i]);
            if (t <= nowLocal && nowLocal < t + 3600) return i;
        }
        return 0;
    }

    _buildCurrentCard(compact) {
        let fc = this._fc, c = fc.current, d = fc.daily, h = fc.hourly;
        let info = wmoInfo(c.weather_code, c.is_day);
        let ok = v => v !== null && v !== undefined && !isNaN(v);
        let card = this._card(null);
        let row = new St.BoxLayout({ style_class: "m15-now" });

        row.add_child(this._addTip(this._icon(info.icon, "", 86), info.desc));
        let mid = new St.BoxLayout({ vertical: true, y_align: Clutter.ActorAlign.CENTER, style: "min-width: 138px;" });
        mid.add_child(label(U.t(c.temperature_2m) + "°", "m15-now-temp"));
        let desc = label(info.desc, "m15-now-desc");
        if (info.desc.length > 16) desc.style = "font-size: 12px;";     // « Partiellement nuageux » en entier
        if (info.desc.length > 22) {                                    // « Starker gefrierender Regen » : sur deux lignes
            desc.style = "font-size: 12px; width: 146px;";
            desc.clutter_text.line_wrap = true;
        }
        desc.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
        mid.add_child(desc);
        mid.add_child(label((ok(c.apparent_temperature) ? _("Feels like {t}", { t: U.t(c.apparent_temperature) + "°" }) + " · " : "") +
            U.t(d.temperature_2m_min[0]) + "° / " + U.t(d.temperature_2m_max[0]) + "°", "m15-now-feel"));
        row.add_child(mid);
        if (compact) { card.add_child(row); return card; }

        let hi = this._hourIndex();
        let wd = windDir(c.wind_direction_10m);
        let uv = h.uv_index ? h.uv_index[hi] : null;
        let vis = h.visibility ? h.visibility[hi] : null;
        let or = (v, text) => ok(v) ? text : _("Not available");
        let details = [
            [_("Wind"), !ok(c.wind_speed_10m) ? _("Not available") : wd.arrow + " " + U.wu(c.wind_speed_10m) + " " + wd.name],
            [_("Gusts"), or(c.wind_gusts_10m, U.wu(c.wind_gusts_10m))],
            [_("Humidity"), or(c.relative_humidity_2m, round(c.relative_humidity_2m) + " %")],
            [_("Pressure"), !ok(c.pressure_msl) ? _("Not available") : U.p(c.pressure_msl)],
            [_("UV index"), or(uv, round(uv) + " (max " + round(d.uv_index_max[0]) + ")")],
            [_("Visibility"), !ok(vis) ? _("Not available") : U.visibility(vis)],
            // nuit ou jour polaire : pas d'heure (Open-Meteo renvoie alors deux fois 0 h)
            [_("Sunrise"), d.sunrise[0] && d.sunrise[0] !== d.sunset[0] ? fmtHour(parseLocal(d.sunrise[0]), true) : "—"],
            [_("Sunset"), d.sunset[0] && d.sunrise[0] !== d.sunset[0] ? fmtHour(parseLocal(d.sunset[0]), true) : "—"],
        ];
        let grid = new St.BoxLayout({ vertical: true, style_class: "m15-details", x_expand: true, y_align: Clutter.ActorAlign.CENTER });
        for (let i = 0; i < details.length; i += 2) {
            let r = new St.BoxLayout({ style_class: "m15-detail-row" });
            for (let j = i; j < i + 2; j++) {
                let cell = new St.BoxLayout({ vertical: true, style_class: "m15-detail" });
                cell.add_child(label(details[j][0], "m15-detail-k"));
                cell.add_child(label(details[j][1], "m15-detail-v"));
                r.add_child(cell);
            }
            grid.add_child(r);
        }
        row.add_child(grid);
        card.add_child(row);
        let status = this._alertStatus();
        if (status) card.add_child(label(status, "m15-rain-source"));
        return card;
    }

    _buildRainCard(short) {
        let nc = this._nc;
        // vues compactes : la phrase se suffit à elle-même, sauf « Non disponible »
        let card = this._card(short && nc && !nc.unavailable ? null : _("Rain in the next hour"), true);
        let summary = label(nc ? nc.summary : _("Loading…"), "m15-rain-summary");
        if (nc && nc.slots.length) summary.add_style_class_name(nc.raining || nc.startAt ? "m15-rain-wet" : "m15-rain-dry");
        summary.clutter_text.line_wrap = true;
        card.add_child(summary);
        if (nc && nc.unavailable) {
            summary.add_style_class_name("m15-rain-none");
            if (short) return card;
            card.add_child(this._para(nc.unavailable, "m15-rain-note"));
            return card;
        }
        // vues compactes : la courbe seulement s'il y a de la pluie à montrer
        if (short && (this._level() === 1 || !nc || !(nc.raining || nc.startAt))) return card;

        let area = new St.DrawingArea({ width: 450, height: 112 });
        area.connect("repaint", a => this._paintRain(a));
        card.add_child(area);
        let src = label(_("Next hour, in 5-minute steps") + " · " + (nc && nc.source ? nc.source : "Open-Meteo"), "m15-rain-source");
        card.add_child(src);
        return card;
    }

    _paintRain(area) {
        let cr = area.get_context();
        try {
            let [W, H] = area.get_surface_size();
            let nc = this._nc;
            let L = 4, R = W - 58, T = 6, B = H - 36; // zone du graphe
            let BAND = B + 6, BAND_H = 9;             // bandeau 12 × 5 min
            let span = 3600;
            let maxR = 12;
            let yOf = mmh => B - (B - T) * Math.sqrt(Math.min(mmh, maxR) / maxR);

            // lignes de niveau
            let levels = [[0.2, _("light")], [2.5, _("moderate")], [7.6, _("heavy")]];
            cr.setLineWidth(1);
            for (let [v, name] of levels) {
                let y = Math.round(yOf(v)) + 0.5;
                cr.setSourceRGBA(...theme.ink, 0.10);
                cr.setDash([3, 4], 0);
                cr.moveTo(L, y); cr.lineTo(R, y); cr.stroke();
                cr.setDash([], 0);
                drawText(cr, name, R + 6, y - 7, "Sans 8", [...theme.muted, 1]);
            }
            cr.setSourceRGBA(...theme.ink, 0.25);
            cr.moveTo(L, B + 0.5); cr.lineTo(R, B + 0.5); cr.stroke();

            if (nc && nc.slots.length) {
                let t0 = nc.now;
                let xOf = t => L + (R - L) * Math.max(0, Math.min(1, (t - t0) / span));

                // repères tous les quarts d'heure
                for (let k = 0; k <= 4; k++) {
                    let x = L + (R - L) * k / 4;
                    let txt = k === 0 ? _("Now") : fmtHour(t0 + k * 900, true);
                    drawText(cr, txt, x, BAND + BAND_H + 3, "Sans 8", [...theme.muted, 1], k === 0 ? "left" : k === 4 ? "right" : "center");
                    if (k > 0 && k < 4) {
                        cr.setSourceRGBA(...theme.ink, 0.06);
                        cr.moveTo(Math.round(x) + 0.5, T); cr.lineTo(Math.round(x) + 0.5, B); cr.stroke();
                    }
                }

                // courbe d'intensité sur l'heure (points toutes les 5 min, interpolés)
                let pts = [];
                for (let m = 0; m <= 60; m += 5) pts.push([xOf(t0 + m * 60), yOf(this._rainAt(t0 + m * 60))]);
                let any = nc.slots.some(x => x.start < t0 + span && x.mmh >= 0.2);
                if (any) {
                    let g = new Cairo.LinearGradient(0, T, 0, B);
                    g.addColorStopRGBA(0, 0.55, 0.35, 1.0, 0.95);
                    g.addColorStopRGBA(0.45, 0.16, 0.45, 0.95, 0.9);
                    g.addColorStopRGBA(1, 0.31, 0.76, 0.97, 0.55);
                    cr.moveTo(pts[0][0], B);
                    monotonePath(cr, pts, false);
                    cr.lineTo(pts[pts.length - 1][0], B);
                    cr.closePath();
                    cr.setSource(g);
                    cr.fill();
                    cr.setSourceRGBA(0.6, 0.85, 1, 1);
                    cr.setLineWidth(2);
                    monotonePath(cr, pts, true);
                    cr.stroke();
                } else {
                    cr.setSourceRGBA(0.6, 0.9, 0.66, 0.85);
                    cr.setLineWidth(2);
                    cr.moveTo(L, B - 1); cr.lineTo(R, B - 1); cr.stroke();
                }

                // bandeau façon « pluie dans l'heure » : 12 cases de 5 minutes
                const COLORS = [[...theme.ink, 0.08], [0.55, 0.82, 1, 1], [0.2, 0.5, 0.95, 1], [0.35, 0.2, 0.75, 1]];
                let cw = (R - L) / 12;
                for (let k = 0; k < 12; k++) {
                    let tk = t0 + (k * 5 + 2.5) * 60;
                    let c = COLORS[rainLevel(this._rainAt(tk))];
                    if (c === COLORS[0] && nc.slots.some(x => x.possible && tk >= x.start && tk < x.end))
                        c = [0.55, 0.82, 1, 0.42];       // pluie possible mais non confirmée
                    cr.setSourceRGBA(c[0], c[1], c[2], c[3]);
                    roundedRect(cr, L + k * cw + 1, BAND, cw - 2, BAND_H, 2.5);
                    cr.fill();
                }
            } else {
                drawText(cr, _("Waiting for data…"), (L + R) / 2, (T + B) / 2 - 8, "Sans 9", [...theme.muted, 1], "center");
            }
        } catch (e) {
            logErr("graphe pluie " + e);
        }
        cr.$dispose();
    }

    _hourlyRange() {
        // indices horaires à afficher : 24 h glissantes ou journée sélectionnée (pas de 2 h)
        let fc = this._fc;
        let start;
        if (this._selectedDay === 0) start = this._hourIndex();
        else start = fc.hourly.time.indexOf(fc.daily.time[this._selectedDay] + "T00:00");
        if (start < 0) start = 0;
        let idx = [];
        for (let i = start; i < fc.hourly.time.length && idx.length < 12; i += 2) idx.push(i);
        return idx;
    }

    _buildHourlyCard() {
        let fc = this._fc;
        let title;
        if (this._selectedDay === 0) title = _("Next 24 hours");
        else {
            let d = new Date(parseLocal(fc.daily.time[this._selectedDay]) * 1000);
            title = _(JOURS_LONG[d.getUTCDay()]) + " " + d.getUTCDate() + " " + _(MOIS[d.getUTCMonth()]) + " · " + _("hour by hour");
        }
        let card = this._card(title, this._selectedDay !== 0);
        let conf = this._ens ? this._ens[fc.daily.time[this._selectedDay]] : null;
        if (conf) {
            let line = new St.BoxLayout({ vertical: true, style: "spacing: 1px;" });
            let c = this._confidenceColor(conf.index);
            let [head, txt] = this._confidenceText(conf);
            let badge = label(head, "m15-conf-badge");
            badge.style = "color: rgb(" + c.map(v => Math.round(v * (theme.light ? 125 : 255))).join(",") + ");";
            line.add_child(badge);
            let det = label(txt, "m15-conf-detail");
            det.clutter_text.line_wrap = true;
            if (this._level() === 3) line.add_child(det);
            card.add_child(line);
        }
        let idx = this._hourlyRange();
        this._hourIdx = idx;

        let top = new St.BoxLayout({ style: "spacing: 0;" });
        idx.forEach((i, k) => {
            let col = new St.BoxLayout({ vertical: true, style_class: "m15-hour-col" });
            let isNow = this._selectedDay === 0 && k === 0;
            let t = label(isNow ? _("Now") : fmtHour(parseLocal(fc.hourly.time[i])), "m15-hour-time" + (isNow ? " m15-hour-now" : ""));
            t.x_align = Clutter.ActorAlign.CENTER;
            col.add_child(t);
            // colonne « Maint. » : mêmes conditions que la carte actuelle (current), pas le code horaire prévu
            let info = isNow && fc.current
                ? wmoInfo(fc.current.weather_code, fc.current.is_day)
                : wmoInfo(fc.hourly.weather_code[i], fc.hourly.is_day[i]);
            let ic = this._addTip(this._icon(info.icon, "m15-hour-icon"), info.desc);
            ic.x_align = Clutter.ActorAlign.CENTER;
            col.add_child(ic);
            top.add_child(col);
        });
        card.add_child(top);

        let area = new St.DrawingArea({ width: 37 * 12, height: 86 });
        area.connect("repaint", a => this._paintHourly(a));
        card.add_child(area);
        return card;
    }

    _paintHourly(area) {
        let cr = area.get_context();
        try {
            let [W, H] = area.get_surface_size();
            let fc = this._fc, idx = this._hourIdx || [];
            if (!idx.length) { cr.$dispose(); return; }
            let cw = 37;
            let temps = idx.map((i, k) => (k === 0 && this._selectedDay === 0 && fc.current) ? fc.current.temperature_2m : fc.hourly.temperature_2m[i]);
            let tmin = Math.min(...temps), tmax = Math.max(...temps);
            if (tmax - tmin < 4) { let m = (tmax + tmin) / 2; tmin = m - 2; tmax = m + 2; }
            let T = 18, B = 46;
            let yOf = t => B - (B - T) * (t - tmin) / (tmax - tmin);
            let pts = idx.map((i, k) => [k * cw + cw / 2, yOf(temps[k])]);

            // barres de précipitations (zone basse)
            let PB = H - 14, PT = 54;
            idx.forEach((i, k) => {
                // cumul sur 2 h
                let mm = (fc.hourly.precipitation[i] || 0) + (fc.hourly.precipitation[i + 1] || 0);
                let prob = Math.max(fc.hourly.precipitation_probability[i] || 0, fc.hourly.precipitation_probability[i + 1] || 0);
                let x = k * cw + cw / 2;
                if (mm > 0.05) {
                    let h = Math.max(2, (PB - PT) * Math.min(1, Math.sqrt(mm / 8)));
                    cr.setSourceRGBA(0.31, 0.76, 0.97, 0.35 + 0.5 * Math.min(1, prob / 100));
                    roundedRect(cr, x - 8, PB - h, 16, h, 3);
                    cr.fill();
                }
                let txt = prob >= 10 ? prob + "%" : "";
                if (mm >= 0.5) txt = U.r(mm);
                if (txt) drawText(cr, txt, x, PB + 1, "Sans 7.5", [...theme.rain, prob >= 10 || mm >= 0.5 ? 1 : 0.6], "center");
            });

            // aire sous la courbe de température
            let g = new Cairo.LinearGradient(0, T, 0, B + 6);
            let ca = tempColor(tmax), cb = tempColor(tmin);
            g.addColorStopRGBA(0, ca[0], ca[1], ca[2], 0.35);
            g.addColorStopRGBA(1, cb[0], cb[1], cb[2], 0.0);
            cr.moveTo(pts[0][0], B + 6);
            monotonePath(cr, pts, false);
            cr.lineTo(pts[pts.length - 1][0], B + 6);
            cr.closePath();
            cr.setSource(g);
            cr.fill();

            // courbe colorée selon la température
            let lg = new Cairo.LinearGradient(0, T, 0, B);
            lg.addColorStopRGBA(0, ca[0], ca[1], ca[2], 1);
            lg.addColorStopRGBA(1, cb[0], cb[1], cb[2], 1);
            cr.setSource(lg);
            cr.setLineWidth(2.2);
            monotonePath(cr, pts, true);
            cr.stroke();

            pts.forEach((p, k) => {
                let c = tempColor(temps[k]);
                cr.setSourceRGBA(c[0], c[1], c[2], 1);
                cr.arc(p[0], p[1], 2.6, 0, 2 * Math.PI);
                cr.fill();
                drawText(cr, U.t(temps[k]) + "°", p[0], p[1] - 17, "Sans Bold 8.5", [...theme.ink, 0.95], "center");
            });
        } catch (e) {
            logErr("graphe horaire " + e);
        }
        cr.$dispose();
    }

    _buildDailyCard() {
        let fc = this._fc, d = fc.daily;
        let n = Math.min(16, d.time.length);
        let card = this._card(_("15-day forecast"));
        let gmin = Infinity, gmax = -Infinity;
        for (let i = 0; i < n; i++) {
            if (d.temperature_2m_min[i] !== null) gmin = Math.min(gmin, d.temperature_2m_min[i]);
            if (d.temperature_2m_max[i] !== null) gmax = Math.max(gmax, d.temperature_2m_max[i]);
        }
        let list = new St.BoxLayout({ vertical: true, style_class: "m15-days" });
        let hdr = new St.BoxLayout({ style_class: "m15-day-row m15-day-hdr" });
        hdr.add_child(label("", "m15-day-name"));
        let day = label(_("Day"), "m15-day-hdr-day");
        day.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;          // « Giorno » en entier
        if (day.text.length > 5) day.style = "font-size: 8px;";
        hdr.add_child(day);
        let night = label(_("Night"), "m15-day-hdr-night");
        night.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
        hdr.add_child(night);
        list.add_child(hdr);
        for (let i = 0; i < n; i++) {
            if (d.weather_code[i] === null && d.temperature_2m_max[i] === null) continue;
            list.add_child(this._buildDayRow(i, gmin, gmax));
        }
        card.add_child(list);
        let leg = label("▮ " + _("Confidence index (1 to 5): agreement between the 51 scenarios of the ECMWF ensemble (grey: n/a)."), "m15-legend");
        leg.clutter_text.line_wrap = true;
        card.add_child(leg);
        card.add_child(label(_("Click a day for its hour-by-hour details."), "m15-legend"));
        return card;
    }

    /* Temps « représentatif » d'une journée (et de la nuit suivante). Le weather_code journalier d'Open-Meteo est le
       pire code des 24 h, nuit comprise : une nuit couverte suivie d'une journée de grand soleil
       donne « Couvert ». On calcule donc séparément sur les heures de jour et de nuit :
       - phénomène (pluie, neige, orage, brouillard) sur ≥ 2 h de jour → le plus marquant ;
       - une seule heure de pluie / neige / orage → averse (icône soleil + pluie) ;
       - sinon couverture nuageuse moyenne des heures de jour (codes 0 à 3). */
    _dayCode(i) { return this._periodCode(i, false); }

    // Nuit qui suit la journée i : du coucher du soleil au lever du lendemain.
    _nightCode(i) { return this._periodCode(i, true); }

    _periodCode(i, night) {
        let d = this._fc.daily, h = this._fc.hourly;
        let fallback = night ? null : d.weather_code[i];
        if (!h || !h.weather_code) return fallback;
        let codes = [];
        for (let k = 0; k < h.time.length; k++) {
            let t = h.time[k];
            let hour = parseInt(t.slice(11, 13));
            let ok;
            if (!night) ok = t.startsWith(d.time[i]);
            else ok = (t.startsWith(d.time[i]) && hour >= 12) || (i + 1 < d.time.length && t.startsWith(d.time[i + 1]) && hour < 12);
            if (!ok) continue;
            let c = h.weather_code[k];
            if (c === null || c === undefined) continue;
            let isDay = h.is_day && h.is_day[k] !== null && h.is_day[k] !== undefined ? h.is_day[k] === 1 : (hour >= 8 && hour <= 17);
            if (isDay !== !night) continue;
            codes.push(c);
        }
        if (codes.length < 3) return fallback;
        let sig = codes.filter(c => c >= 45);
        if (sig.length >= 2) return Math.max(...sig);
        if (sig.length === 1) {
            let c = sig[0];
            if (c >= 95) return 95;
            if ((c >= 71 && c <= 77) || c === 85 || c === 86) return 85;
            if (c >= 51) return 80;
        }
        let clouds = codes.filter(c => c <= 3);
        let m = clouds.reduce((x, y) => x + y, 0) / Math.max(1, clouds.length);
        return m < 0.5 ? 0 : m < 1.5 ? 1 : m < 2.5 ? 2 : 3;
    }

    _buildDayRow(i, gmin, gmax) {
        let fc = this._fc, d = fc.daily;
        let date = new Date(parseLocal(d.time[i]) * 1000);
        let row = new St.BoxLayout({ style_class: "m15-day-row" });

        let nameBox = new St.BoxLayout({ vertical: false, style_class: "m15-day-name", y_align: Clutter.ActorAlign.CENTER });
        let dn = i === 0 ? _("Today") : i === 1 ? _("Tomorrow") : _(JOURS[date.getUTCDay()]) + " " + date.getUTCDate();
        let dl = label(dn, "");
        let wk = date.getUTCDay() === 0 || date.getUTCDay() === 6;
        if (wk && i > 1) dl.add_style_class_name("m15-day-weekend");
        nameBox.add_child(dl);
        if (i > 1) {
            let ml = label(" " + _(MOIS[date.getUTCMonth()]), "m15-day-date");
            ml.y_align = Clutter.ActorAlign.CENTER;
            nameBox.add_child(ml);
        }
        row.add_child(nameBox);

        let info = wmoInfo(this._dayCode(i), 1);
        let ic = this._addTip(this._icon(info.icon, "m15-day-icon"), _("Day") + " · " + info.desc);
        ic.y_align = Clutter.ActorAlign.CENTER;
        row.add_child(ic);
        let nc = this._nightCode(i);
        let nic = nc === null ? new St.Widget({ style_class: "m15-night-icon" })
            : this._addTip(this._icon(wmoInfo(nc, 0).icon, "m15-night-icon"), _("Night") + " · " + wmoInfo(nc, 0).desc);
        nic.y_align = Clutter.ActorAlign.CENTER;
        nic.opacity = 205;
        row.add_child(nic);

        let mm = d.precipitation_sum[i];
        let ptxt = mm === null || mm === undefined ? _("n/a") : mm >= 0.1 ? "💧 " + U.r(mm) + " " + U.rUnit : "";
        let pl = label(ptxt || "—", "m15-day-precip" + (ptxt ? "" : " m15-day-precip-none"));
        pl.y_align = Clutter.ActorAlign.CENTER;
        row.add_child(pl);

        let lmin = label(U.t(d.temperature_2m_min[i]) + "°", "m15-day-min");
        lmin.y_align = Clutter.ActorAlign.CENTER;
        row.add_child(lmin);

        let bar = new St.DrawingArea({ width: 84, height: 10, y_align: Clutter.ActorAlign.CENTER });
        let tnow = i === 0 && fc.current ? fc.current.temperature_2m : null;
        let tmin = d.temperature_2m_min[i], tmax = d.temperature_2m_max[i];
        bar.connect("repaint", a => {
            let cr = a.get_context();
            try {
                let [W, H] = a.get_surface_size();
                cr.setSourceRGBA(...theme.ink, 0.08);
                roundedRect(cr, 0, 2, W, H - 4, 3);
                cr.fill();
                if (tmin !== null && tmax !== null && gmax > gmin) {
                    let x0 = W * (tmin - gmin) / (gmax - gmin), x1 = W * (tmax - gmin) / (gmax - gmin);
                    if (x1 - x0 < 6) { let m = (x0 + x1) / 2; x0 = m - 3; x1 = m + 3; }
                    let g = new Cairo.LinearGradient(x0, 0, x1, 0);
                    let c0 = tempColor(tmin), c1 = tempColor(tmax);
                    g.addColorStopRGBA(0, c0[0], c0[1], c0[2], 1);
                    g.addColorStopRGBA(1, c1[0], c1[1], c1[2], 1);
                    cr.setSource(g);
                    roundedRect(cr, x0, 2, x1 - x0, H - 4, 3);
                    cr.fill();
                    if (tnow !== null) {
                        let xn = Math.max(4, Math.min(W - 4, W * (tnow - gmin) / (gmax - gmin)));
                        cr.setSourceRGBA(0.05, 0.08, 0.15, 1);
                        cr.arc(xn, H / 2, 4.5, 0, 2 * Math.PI); cr.fill();
                        cr.setSourceRGBA(1, 1, 1, 1);
                        cr.arc(xn, H / 2, 3, 0, 2 * Math.PI); cr.fill();
                    }
                }
            } catch (e) { logErr("" + e + "\n" + e.stack); }
            cr.$dispose();
        });
        row.add_child(bar);

        let lmax = label(U.t(tmax) + "°", "m15-day-max");
        lmax.y_align = Clutter.ActorAlign.CENTER;
        row.add_child(lmax);

        row.add_child(this._confidenceWidget(this._ens ? this._ens[d.time[i]] : null));

        let wd = windDir(d.wind_direction_10m_dominant[i] || 0);
        let gust = d.wind_gusts_10m_max[i];
        let wl = label(d.wind_speed_10m_max[i] === null ? _("n/a") : wd.arrow + " " + (gust >= 60 ? U.w(d.wind_speed_10m_max[i]) + " ▲" + U.w(gust) : U.wu(d.wind_speed_10m_max[i])),
            "m15-day-wind" + (gust >= 60 ? " m15-day-wind-strong" : ""));
        wl.y_align = Clutter.ActorAlign.CENTER;
        row.add_child(wl);

        let btn = new St.Button({ child: row, style_class: "m15-day-btn", track_hover: true });
        if (i === this._selectedDay) btn.add_style_class_name("m15-day-selected");
        btn.connect("clicked", () => {
            this._selectedDay = (this._selectedDay === i && i !== 0) ? 0 : i;
            this._render();
        });
        return btn;
    }

    _confidenceColor(idx) {
        return [null, [0.94, 0.33, 0.31], [1.0, 0.6, 0.25], [1.0, 0.84, 0.3], [0.55, 0.85, 0.4], [0.3, 0.85, 0.55]][idx];
    }

    // Petit indicateur en barres croissantes (1 à 5)
    _confidenceWidget(conf) {
        let area = new St.DrawingArea({ width: 30, height: 14, y_align: Clutter.ActorAlign.CENTER, style_class: "m15-day-conf" });
        area.connect("repaint", a => {
            let cr = a.get_context();
            try {
                let [W, H] = a.get_surface_size();
                let c = conf ? this._confidenceColor(conf.index) : null;
                for (let k = 0; k < 5; k++) {
                    let h = 4 + k * 2.4, x = k * 6, y = H - h;
                    if (c && k < conf.index) cr.setSourceRGBA(...c.map(v => v * (theme.light ? 0.72 : 1)), 1);
                    else cr.setSourceRGBA(...theme.ink, 0.12);
                    roundedRect(cr, x, y, 4, h, 1.2);
                    cr.fill();
                }
            } catch (e) { logErr("" + e + "\n" + e.stack); }
            cr.$dispose();
        });
        return this._addTip(area, conf ? this._confidenceText(conf).join("\n") : _("Confidence index") + " · " + _("Not available"));
    }

    // [« Confiance 4/5 · bonne », détail des scénarios]
    _confidenceText(conf) {
        let t = v => U.t(v) + "°";
        return [_("Confidence {n}/5", { n: conf.index }) + " · " + ["", _("very low"), _("low"), _("fair"), _("good"), _("very good")][conf.index],
            _("Across scenarios: high {a} to {b}, low {c} to {d} · rain in {p}% of cases", {
                a: t(conf.tmax[0]), b: t(conf.tmax[1]), c: t(conf.tmin[0]), d: t(conf.tmin[1]), p: Math.round(conf.pRain * 100) })];
    }

    /* ------------------------------------------------- menu ⋮, à propos, doc */

    _renderMoreMenu() {
        let m = this._moreMenu;
        m.destroy_all_children();
        m.visible = this._moreOpen;
        if (this._moreOpen) this._moreBtn.add_style_class_name("m15-more-on");
        else this._moreBtn.remove_style_class_name("m15-more-on");
        if (!this._moreOpen) return;
        let item = (icon, text, cb) => {
            let box = new St.BoxLayout({ style: "spacing: 10px;", x_expand: true, x_align: Clutter.ActorAlign.START });
            box.add_child(new St.Icon({ icon_name: icon, style_class: "m15-moremenu-icon", y_align: Clutter.ActorAlign.CENTER }));
            let l = label(text, "m15-moremenu-label");
            l.y_align = Clutter.ActorAlign.CENTER;
            box.add_child(l);
            let b = new St.Button({ child: box, style_class: "m15-moremenu-item", track_hover: true, x_expand: true, x_fill: true });
            b.connect("clicked", () => { this._moreOpen = false; this._favOpen = false; cb(); });
            m.add_child(b);
            this._fitLabel(l);
        };
        item("help-about-symbolic", _("About"), () => { this._page = "about"; this._render(); });
        item("help-contents-symbolic", _("Data sources & help"), () => { this._page = "doc"; this._render(); });
        item("dialog-warning-symbolic", _("Report a problem"), () => { this._page = "report"; this._render(); });
        item("preferences-system-symbolic", _("Applet settings"), () => { this.menu.close(false); this.configureApplet(); });
    }

    _openURL(url) {
        try { Gio.AppInfo.launch_default_for_uri(url, null); } catch (e) { logErr(String(e)); }
        this.menu.close(false);
    }

    _link(text, url) {
        let b = new St.Button({ label: text, style_class: "m15-link", track_hover: true, x_align: Clutter.ActorAlign.START });
        b.connect("clicked", () => this._openURL(url));
        return b;
    }

    _para(text, style) {
        let l = label(text, style || "m15-doc-text");
        l.clutter_text.line_wrap = true;
        l.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;    // un long paragraphe n'est jamais coupé par « … »
        return l;
    }

    // Un bloc de documentation : titre + paragraphes (+ lien éventuel)
    _docBlock(title, paras, link) {
        let card = this._card(title, true);
        for (let t of paras) card.add_child(this._para(t));
        if (link) {
            let row = new St.BoxLayout();          // aligne le lien à gauche
            row.add_child(this._link(link[0], link[1]));
            row.add_child(new St.Widget({ x_expand: true }));
            card.add_child(row);
        }
        return card;
    }

    _newsButton(child) {
        let b = new St.Button({ child, style_class: "m15-news-btn", track_hover: true });
        b.connect("clicked", () => { this._page = "news"; this._favOpen = this._moreOpen = false; this._render(); });
        return b;
    }

    // Notes de version (clic sur le numéro de version) : la dernière en grand, les autres en dessous
    _renderNewsPage() {
        let width = Math.min(800, this._pageWidth());
        let wrap = new St.BoxLayout({ vertical: true, style: "width: " + width + "px; spacing: 12px;" });
        let center = l => { l.y_align = Clutter.ActorAlign.CENTER; return l; };
        let noteList = (notes, w) => {
            let list = new St.BoxLayout({ vertical: true, style: "spacing: 7px;" });
            for (let [type, text] of notes) {
                let row = new St.BoxLayout({ style: "spacing: 12px;" });
                let name = label(_(NEWS_TYPES[type]).toUpperCase());
                name.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
                let tag = new St.Bin({ child: name, style_class: "m15-news-tag m15-news-" + type });
                let side = new St.BoxLayout({ vertical: true });        // garde l'étiquette sur une ligne
                side.add_child(tag);
                row.add_child(side);
                let t = this._para(_(text), "m15-news-text");
                t.style = "width: " + (w - 104) + "px;";
                row.add_child(t);
                list.add_child(row);
            }
            return list;
        };
        let date = d => new Date(d + "T12:00:00Z").toLocaleDateString(I18n.language(), { year: "numeric", month: "long", day: "numeric" });

        let [last, ...older] = NEWS;
        let hero = new St.BoxLayout({ vertical: true, style_class: "m15-news-hero" });
        let top = new St.BoxLayout({ style: "spacing: 16px;" });
        top.add_child(center(this._icon("logo", "", 58)));
        let head = center(new St.BoxLayout({ vertical: true, style: "spacing: 1px;" }));
        let line = new St.BoxLayout({ style: "spacing: 10px;" });
        line.add_child(center(label("Atlas Meteo " + this._meta.version, "m15-news-title")));
        line.add_child(center(label(_("Latest version").toUpperCase(), "m15-news-badge")));
        head.add_child(line);
        head.add_child(label(_(last.title) + " · " + date(last.date), "m15-news-date"));
        top.add_child(head);
        hero.add_child(top);
        hero.add_child(noteList(last.notes, width - 44));
        wrap.add_child(hero);

        let card = this._card(_("Previous versions"));
        card.style = "padding: 14px 20px 18px 20px; spacing: 14px;";
        older.forEach((r, i) => {
            if (i) card.add_child(new St.Widget({ style_class: "m15-news-sep" }));
            let row = new St.BoxLayout();
            let left = new St.BoxLayout({ vertical: true, style: "width: 150px;" });
            left.add_child(label(r.version, "m15-news-version"));
            left.add_child(label(date(r.date), "m15-news-date"));
            row.add_child(left);
            let right = new St.BoxLayout({ vertical: true, style: "spacing: 8px;" });
            right.add_child(label(_(r.title), "m15-news-sub"));
            right.add_child(noteList(r.notes, width - 192));
            row.add_child(right);
            card.add_child(row);
        });
        wrap.add_child(card);
        this._body.add_child(wrap);
    }

    _renderAboutPage() {
        let wrap = new St.BoxLayout({ vertical: true, style: "width: " + this._pageWidth() + "px; spacing: 14px;" });
        let card = new St.BoxLayout({ style_class: "m15-card", style: "spacing: 22px; padding: 22px 26px;" });
        card.add_child(this._icon("logo", "", 120));
        let info = new St.BoxLayout({ vertical: true, style: "spacing: 6px; width: " + (this._pageWidth() - 200) + "px;", y_align: Clutter.ActorAlign.CENTER });
        info.add_child(label(this._meta.name || "Atlas Meteo", "m15-about-title"));
        let version = label(_("Version {v} · Cinnamon applet", { v: this._meta.version || "1.0" }) + " · " + UUID, "m15-about-version");
        info.add_child(version);
        info.add_child(label(_("By {name}", { name: "François Billard" }) + " · Made with Claude", "m15-about-author"));
        info.add_child(label(_("15-day forecast worldwide, rain in the next hour, confidence index, animated globe and clickable maps of every country."), "m15-doc-text m15-about-desc"));
        info.add_child(label(_("No API key or account: only the coordinates of the places shown and the text of your searches are sent to the data services."), "m15-doc-text m15-about-desc"));
        for (let l of info.get_children()) {
            l.clutter_text.line_wrap = true;
            l.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
        }
        let link = new St.BoxLayout();              // aligne le lien à gauche
        link.add_child(this._newsButton(label(_("Release notes") + " ›", "m15-link-label")));
        info.insert_child_above(link, version);
        card.add_child(info);
        wrap.add_child(card);

        let [cols, c1, c2] = this._columns(518, 518);
        c1.add_child(this._docBlock(_("Data credits"), [
            _("Weather data: Open-Meteo.com, licensed under CC BY 4.0."),
            _("Backup forecast: MET Norway (CC BY 4.0)."),
            _("Numerical models: Météo-France (AROME, ARPEGE), ECMWF (IFS and ENS ensemble), DWD (ICON), NOAA (GFS)."),
            _("Warnings: EUMETNET – MeteoAlarm (CC BY 4.0), DWD via Bright Sky, National Weather Service."),
            _("Geography: French region outlines from IGN Admin Express via france-geojson, API Découpage administratif (geo.api.gouv.fr): Licence Ouverte 2.0 / Etalab. World countries and cities: Natural Earth (public domain). Place search: GeoNames (CC BY 4.0)."),
        ], ["open-meteo.com ↗", "https://open-meteo.com/"]));
        c2.add_child(this._docBlock(_("Design"), [
            _("Weather icons drawn specially for the applet (SVG). Interface and charts rendered with St and Cairo."),
            _("Forecasts are provided for information only. In dangerous situations, check your national weather service (Météo-France in France)."),
        ], ["vigilance.meteofrance.fr ↗", "https://vigilance.meteofrance.fr/"]));
        wrap.add_child(cols);
        this._body.add_child(wrap);
    }

    // Textes à ne jamais faire figurer dans un signalement
    _privateTexts() {
        let out = [this.location_name, this.location_sub];
        for (let f of this._favList()) out.push(f.name, f.sub);
        try { if (this._entry) out.push(this._entry.get_text()); } catch (e) { }
        for (let t of out.slice()) if (t) out.push(...String(t).split(/\s*[,·]\s*/));
        return out.filter(t => t);
    }

    _reportDetails() {
        let m = Main.layoutManager.findMonitorForActor(this.actor), on = v => v ? "on" : "off";
        return Report.details([
            ["Atlas Meteo", this._meta.version],
            ["Cinnamon", imports.misc.config.PACKAGE_VERSION + " (" + (GLib.getenv("XDG_SESSION_TYPE") || "?") + ")"],
            ["Language", I18n.language() + (this.language === "auto" ? " (automatic)" : "")],
            ["Units", [U.temp, U.wind, U.pressure, U.distance, U.h24 ? "24h" : "12h"].join(", ")],
            ["Screen", m.width + "x" + m.height + ", scale " + global.ui_scale],
            ["Weather source", !this._fc ? "none" : this._fc.source === "metno" ? "MET Norway (backup)" : "Open-Meteo"],
            ["Globe animation", on(this.globe_animation) + (this._globeMs ? ", " + Math.round(this._globeMs) + " ms per frame" : "")],
        ], this._privateTexts(), Date.now());
    }

    _renderReportPage() {
        let text = this._reportDetails();
        let wrap = new St.BoxLayout({ vertical: true, style: "width: " + Math.min(760, this._pageWidth()) + "px; spacing: 12px;" });
        let card = this._card(_("Report a problem"), true);
        for (let t of [
            _("The button below opens a pre-filled form on GitHub in your browser. The applet sends nothing itself: describe the problem, check the text, then submit it. A GitHub account is needed."),
            _("Reports are public. Your places, favourites and searches are not included. Check that the problem has not already been reported."),
        ]) card.add_child(this._para(t));
        wrap.add_child(card);

        let box = this._card(_("Technical information included"));
        box.add_child(this._para(text, "m15-report-text"));
        wrap.add_child(box);

        let row = new St.BoxLayout({ style: "spacing: 10px;" });
        let button = (name, cb) => {
            let b = new St.Button({ label: name, style_class: "m15-place-btn", style: "padding-left: 18px; padding-right: 18px;", track_hover: true });
            b.connect("clicked", () => cb(b));
            row.add_child(b);
        };
        button(_("Open on GitHub"), () => this._openURL(Report.issueUrl(text)));
        button(_("Copy the information"), b => {
            St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, text);
            b.label = _("Copied ✓");
        });
        button(_("Problems already reported"), () => this._openURL(Report.ISSUES));
        wrap.add_child(row);
        this._body.add_child(wrap);
    }

    _renderDocPage() {
        let [cols, c1, c2] = this._columns(518, 518);
        this._body.add_child(cols);

        c1.add_child(label(_("DATA SOURCES"), "m15-card-title"));
        c1.add_child(this._docBlock(_("15-day and hourly forecast"), [
            _("Open-Meteo Forecast API, “best match” mode: it automatically combines the most accurate models for the place. In France: AROME (1.3 km grid, ~2 days) and ARPEGE from Météo-France for the short term, then ICON (DWD), IFS (ECMWF) and GFS (NOAA) beyond."),
            _("The Day and Night icons are computed from the hourly forecast, because the daily code provided by the source keeps the worst weather of the 24 hours, night included."),
            _("Updated every {n} min (adjustable). If Open-Meteo does not respond, the applet shows the backup forecast from MET Norway (about 9 days), flagged at the bottom of the window, and keeps retrying on its own.", { n: this.refresh_minutes }),
        ]));
        c1.add_child(this._docBlock(_("Rain in the next hour"), [
            _("Météo-France AROME / AROME-PI models (nowcasting) via Open-Meteo, completed outside France by ICON-D2 (DWD, Central Europe) and HRRR (NOAA, United States and southern Canada), in 15-minute steps over the coming hour (strip of 12 interpolated 5-minute cells). Each value is the total of the quarter hour, converted to an intensity (mm/h). Thresholds: light < 2.5 mm/h, moderate < 7.6 mm/h, heavy above. To limit false alarms, an isolated trace (0.1 mm in a single quarter hour) is ignored and, where AROME HD (1.3 km) is available, rain is only announced if it also predicts some within ±15 min; otherwise the summary says “drizzle / shower possible” and the cells of the strip stay pale. These are model forecasts, not a radar extrapolation like RainToday: less accurate in the very short term."),
            _("This is a model forecast, not a radar animation: a very local shower can be off by a few kilometres or minutes. Where no model computes 15-minute steps, the applet shows “Not available”. Updated every {n} min.", { n: this.nowcast_minutes }),
        ]));
        c1.add_child(this._docBlock(_("Confidence index"), [
            _("Open-Meteo Ensemble API, ECMWF IFS ENS model (0.25°): 51 scenarios computed from slightly different starting conditions, over 15 days. The more they agree, the more reliable the forecast."),
            _("Score = 55% agreement on temperatures (standard deviation of highs and lows between scenarios) + 45% agreement on rain (share of scenarios with 1 mm or more, 50/50 = uncertain). Scaled from 1 to 5."),
        ]));
        c1.add_child(this._docBlock(_("Official warnings"), [
            _("Europe: MeteoAlarm (EUMETNET), which brings together the national services, including Météo-France warnings by département. Germany: DWD via Bright Sky. United States: National Weather Service. Elsewhere, the applet shows “not available”. A “⚠” appears in the panel from the orange level."),
        ]));
        c1.add_child(this._docBlock(_("Map and search"), [
            _("City temperatures: Open-Meteo. French town under the click: geo.api.gouv.fr. Search by name: Open-Meteo geocoding (GeoNames); by French postcode: geo.api.gouv.fr. Outlines: IGN via france-geojson (regions), Natural Earth (globe and world cities)."),
            _("Outside France, the place under the click is named after the nearest city in a list bundled with the applet, without any online request."),
        ]));

        c2.add_child(label(_("HOW TO READ THE APPLET"), "m15-card-title"));
        c2.add_child(this._docBlock(_("Panel"), [
            _("Current icon and temperature. “☂ 14:25”: rain expected at that time within the coming hour; “☔”: it is raining. A notification can warn you that rain is coming (adjustable)."),
        ]));
        c2.add_child(this._docBlock(_("Window size"), [
            _("The small slider at the bottom right of the forecast sets the window size: compact, medium or full."),
            _("The palette next to the slider changes the colour theme, on every page."),
            _("Hover over a weather icon or the confidence bars to see what they mean. In the full window, click the version number under the applet's name to read the release notes."),
        ]));
        c2.add_child(this._docBlock(_("15-day list"), [
            _("Two icons: the day (sunrise → sunset) and, smaller, the following night (sunset → next sunrise). 💧 total precipitation expected over 24 h."),
            _("Temperature bar: position of the low and high relative to the whole 15 days, coloured by temperature; the white dot shows the current temperature."),
            _("▮▮▮▮▮ confidence index (green = reliable, orange/red = uncertain, grey = not available)."),
            _("Wind: the arrow shows where the wind is going (↗ = south-westerly wind). Orange ▲: gusts of {speed} or more.", { speed: U.wu(60) }),
            _("Click a day for its hourly details, the scenario ranges and the share of rainy scenarios."),
        ]));
        c2.add_child(this._docBlock(_("Places and favourites"), [
            _("“Map & places”: click anywhere on the map, on a city, or search: the globe flies to the chosen place, then “See the forecast” shows its detailed weather. Click the globe to skip the animation. ☆ next to the name adds the place to your favourites; “Favourites” lists them with their weather, ✕ removes one."),
        ]));
    }

    /* ------------------------------------------------------------------ carte */

    _renderMapPage() {
        let cols = new St.BoxLayout({ style_class: "m15-columns", vertical: this._pageWidth() < MAP_W + 344 });
        this._body.add_child(cols);

        // --- carte
        let left = new St.BoxLayout({ vertical: true, style: "spacing: 6px;" });
        let frame = new St.Widget({ layout_manager: new Clutter.FixedLayout(), style_class: "m15-map-frame", width: MAP_W, height: MAP_H, reactive: false });
        this._proj = makeProjection(MAP_W, MAP_H, 14);
        let area = new St.DrawingArea({ width: MAP_W, height: MAP_H, reactive: true });
        area.connect("repaint", a => this._paintMap(a));
        area.connect("motion-event", (a, ev) => {
            let [sx, sy] = ev.get_coords();
            let [ok, x, y] = a.transform_stage_point(sx, sy);
            if (ok) { this._mapHover = [x, y]; this._updateMapHint(); a.queue_repaint(); }
            return Clutter.EVENT_PROPAGATE;
        });
        area.connect("leave-event", a => { this._mapHover = null; this._updateMapHint(); a.queue_repaint(); return Clutter.EVENT_PROPAGATE; });
        area.connect("button-release-event", (a, ev) => {
            let [sx, sy] = ev.get_coords();
            let [ok, x, y] = a.transform_stage_point(sx, sy);
            if (ok) this._pickOnMap(x, y);
            return Clutter.EVENT_STOP;
        });
        // globe au fond ; la carte de France (et ses villes) apparaît par-dessus en fondu
        let globe = this._loadGlobe();
        let garea = new St.DrawingArea({ width: MAP_W, height: MAP_H, reactive: true });
        garea.connect("repaint", a => this._paintGlobe(a));
        garea.connect("button-release-event", (a, ev) => {
            let [sx, sy] = ev.get_coords();
            let [ok, x, y] = a.transform_stage_point(sx, sy);
            if (this._flight) this._endFlight();
            else if (ok) this._pickOnMap(x, y);
            return Clutter.EVENT_STOP;
        });
        garea.connect("motion-event", (a, ev) => {
            let [sx, sy] = ev.get_coords();
            let [ok, x, y] = a.transform_stage_point(sx, sy);
            if (ok) this._hoverGlobe(x, y);
            return Clutter.EVENT_PROPAGATE;
        });
        garea.connect("leave-event", () => { this._hoverGlobe(); return Clutter.EVENT_PROPAGATE; });
        garea.connect("destroy", () => this._stopGlobe());
        frame.add_child(garea);
        this._globeArea = globe ? garea : null;
        // repère sous la souris : petit calque à part, pour ne pas redessiner le globe à chaque mouvement
        let aim = new St.DrawingArea({ width: 28, height: 28, reactive: false, visible: false });
        aim.connect("repaint", a => {
            let cr = a.get_context();
            cr.translate(14, 14);
            paintAim(cr, 0, 0);
            cr.$dispose();
        });
        frame.add_child(aim);
        this._globeAim = aim;
        let layer = new St.Widget({ layout_manager: new Clutter.FixedLayout(), width: MAP_W, height: MAP_H });
        layer.add_child(area);
        frame.add_child(layer);
        this._mapArea = area;
        this._mapFrame = layer;
        this._viewBtn = new St.Button({ label: "", style_class: "m15-view-btn", track_hover: true, visible: false });
        this._viewBtn.connect("clicked", () => this._flyTo(this._atFrance ? this._placeView() : this._franceView(), null));
        this._viewBtn.set_position(12, 12);
        frame.add_child(this._viewBtn);
        left.add_child(frame);
        this._mapHint = label("", "m15-map-hint");
        left.add_child(this._mapHint);
        this._updateMapHint();
        cols.add_child(left);

        // --- panneau latéral : recherche + favoris
        let side = new St.BoxLayout({ vertical: true, style_class: "m15-side" });
        this._placeCard = new St.BoxLayout({ vertical: true, style_class: "m15-place" });
        side.add_child(this._placeCard);
        this._renderPlaceCard();
        side.add_child(label(_("SEARCH FOR A PLACE"), "m15-card-title"));
        let entry = new St.Entry({ style_class: "m15-entry", hint_text: _("City, town, French postcode…"), can_focus: true, track_hover: true });
        side.add_child(entry);
        this._entry = entry;
        this._results = new St.BoxLayout({ vertical: true, style_class: "m15-list" });
        side.add_child(this._results);
        entry.clutter_text.connect("text-changed", () => this._onSearchChanged(entry.get_text()));
        entry.clutter_text.connect("activate", () => {
            if (this._searchResults && this._searchResults.length) this._chooseResult(this._searchResults[0]);
        });

        side.add_child(label(_("FAVOURITES"), "m15-card-title"));
        let favs = new St.BoxLayout({ vertical: true, style_class: "m15-list" });
        let list = this._favList();
        if (!list.length) {
            let e = label(_("No favourites yet. Click ☆ next to the name to add the place shown."), "m15-empty");
            e.clutter_text.line_wrap = true;
            favs.add_child(e);
        }
        for (let f of list) favs.add_child(this._placeItem(f, true));
        side.add_child(favs);
        cols.add_child(side);

        this._renderMapBadges();
        this._refreshCities(false);
        if (this._globeArea) {
            this._flight = null;
            if (this._mapIntro && this.globe_animation) this._flyIntro();
            else this._arrive(this._placeView());
        }
        if (this._mapIntro || !this._origin) this._origin = [this.longitude, this.latitude, this.location_name];
        this._mapIntro = false;
        // Jamais de focus sur un champ non affiché : détruit ensuite, il laisserait à la scène une référence morte,
        // et Cinnamon planterait à l'ouverture suivante du menu.
        if (this._focusIdle) GLib.source_remove(this._focusIdle);
        this._focusIdle = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            this._focusIdle = 0;
            if (this.menu.isOpen && this._entry === entry && entry.mapped) global.stage.set_key_focus(entry);
            return GLib.SOURCE_REMOVE;
        });
    }

    _updateMapHint() {
        if (!this._mapHint) return;
        if (this._globeArea && !this._atFrance) {
            let h = this._globeHover, c = h && this._countryAt(h[0], h[1]);
            this._mapHint.text = this._flight ? _("Click the globe to skip the animation.")
                : this._mapBusy ? _("Looking up the town…")
                : h ? _("Click for the forecast at this point") + " · " + (c ? localName(c) + " · " : "") + coords(h[0], h[1])
                : _("Click anywhere on the map, or on a city, to see its forecast.");
            return;
        }
        if (this._mapBusy) { this._mapHint.text = _("Looking up the town…"); return; }
        if (this._mapHover) {
            let [lon, lat] = this._proj.inv(this._mapHover[0], this._mapHover[1]);
            this._mapHint.text = _("Click for the forecast at this point") + " · " + coords(lon, lat);
        } else this._mapHint.text = _("Click anywhere on the map, or on a city, to see its forecast.");
    }

    /* ------------------------------------------------------------------ globe */

    _hoverGlobe(x, y) {
        let p = x !== undefined && !this._flight && !this._mapBusy ? this._globe.inv(x, y) : null;
        this._globeHover = p;
        this._globeAim.visible = !!p;
        if (p) this._globeAim.set_position(Math.round(x) - 14, Math.round(y) - 14);
        this._updateMapHint();
    }

    _countryAt(lon, lat) {
        let r = this._globe.find(lon, lat);
        return r ? this._globe.world[r.country] : null;
    }

    // Nom d'un point hors des communes françaises : ville du monde la plus proche, sans aucune requête
    _nameAt(lon, lat) {
        let p = unitVec(lon, lat), best = -1, d = -2, cities = this._loadCities();
        for (let i = 0; i < cities.length; i++) {
            let q = dot(p, unitVec(cities[i][2], cities[i][1]));
            if (q > d) { d = q; best = i; }
        }
        let km = Math.acos(clamp(d, -1, 1)) * 6371, c = this._globe && this._countryAt(lon, lat);
        let city = best >= 0 && km < 150 ? this._cityName(best) : null;
        return {
            name: !city ? coords(lon, lat) : km < 12 ? city : _("Near {place}", { place: city }),
            sub: c ? localName(c) : "",
        };
    }

    _loadCities() {
        if (!this._worldCities) this._worldCities = Files.json(this._dir + "/worldcities.json") || [];
        return this._worldCities;
    }

    _cityName(i) {
        let [fr, , , , en] = this._worldCities[i];
        return I18n.language() === "fr" ? fr : placeNames().cities[i] || en || fr;
    }

    _loadGlobe() {
        if (this._globe) return this._globe;
        try {
            this._globe = new Globe(Files.json(this._dir + "/worldmap.json"), this._regions, MAP_W, MAP_H);
        } catch (e) { logErr("globe " + e); }
        return this._globe;
    }

    // Même centre et même échelle que la carte de France : le fondu entre les deux est invisible
    _franceView() {
        let P = makeProjection(MAP_W, MAP_H, 14);
        let [lon, lat] = P.inv(MAP_W / 2, MAP_H / 2);
        let k = (P.fwd(1, 0)[0] - P.fwd(0, 0)[0]) / RAD;
        return { lon, lat, R: k / Math.cos(lat * RAD), france: true, country: this._globe.world.findIndex(c => c.code === "FRA") };
    }

    // Cadrage du lieu affiché : carte de France en métropole, sinon son pays sur le globe
    _placeView() {
        let t = this._globe.target(this.longitude, this.latitude), c = this._globe.world[t.country];
        let b = BOUNDS, metro = this.longitude > b.lonMin && this.longitude < b.lonMax && this.latitude > b.latMin && this.latitude < b.latMax;
        return c && c.code === "FRA" && metro ? this._franceView() : t;
    }

    _setLayer(op) {       // opacité de la carte de France au-dessus du globe
        if (!this._mapFrame) return;
        this._mapFrame.opacity = Math.round(255 * clamp(op, 0, 1));
        this._mapFrame.visible = op > 0;
    }

    _stopGlobe() {
        if (this._globeTimer) GLib.source_remove(this._globeTimer);
        this._globeTimer = 0;
    }

    _flyIntro() {
        let d = this._placeView(), R0 = MAP_H * 0.41;
        this._startFlight(d, null, 3000, u => {
            let a = easeOut(u / 0.42), b = easeInOut((u - 0.42) / 0.58);
            return {
                lon: d.lon - 170 * (1 - easeOut(u)),
                lat: 12 + (d.lat - 12) * easeInOut(u),
                R: Math.exp(Math.log(14) + Math.log(R0 / 14) * a + Math.log(d.R / R0) * b),
            };
        });
    }

    // Départ du trajet : la ville affichée à l'ouverture de la carte (this._origin), pas le dernier résultat
    // cliqué ; sauf pour revenir à cette ville. direct : le globe est déjà posé sur le point de départ.
    _tripStart(prev) {
        let same = (a, b) => Math.abs(a[0] - b[0]) < 1e-3 && Math.abs(a[1] - b[1]) < 1e-3;
        let o = this._origin, from = !o || same(o, [this.longitude, this.latitude]) ? prev : o;
        let r = [from[0], from[1], from[2]];
        r.direct = same(from, prev) && !this._flight;
        return r;
    }

    // Vol du cadrage courant vers d : recul d'autant plus grand que la distance est longue
    _flyTo(d, from) {
        if (!this.globe_animation) { this._arrive(d); return; }
        let s = Object.assign({}, this._globe.view);
        let dist = angleBetween(unitVec(s.lon, s.lat), unitVec(d.lon, d.lat));
        if (from) dist = Math.max(dist, angleBetween(unitVec(from[0], from[1]), unitVec(this.longitude, this.latitude)));
        let wrap = x => ((x % 360) + 540) % 360 - 180;
        let gap = from ? angleBetween(unitVec(from[0], from[1]), unitVec(this.longitude, this.latitude)) : 0;
        let isNear = gap < 25 * RAD;
        if (gap > 1e-4 && (isNear || !from.direct)) {
            // Lieux proches, ou globe posé ailleurs qu'au départ : cadrer d'abord tout le trajet, le tracer, puis aller au lieu
            let A = unitVec(from[0], from[1]), Z = unitVec(this.longitude, this.latitude);
            let M = gap > 3 ? Z : [0, 1, 2].map(i => A[i] + Z[i]), len = Math.hypot(M[0], M[1], M[2]);
            let m = {
                lon: Math.atan2(M[1], M[0]) / RAD, lat: Math.asin(M[2] / len) / RAD,
                R: isNear ? Math.min(100000, 250 / gap) : 0.41 * MAP_H / Math.sin(clamp(gap * 0.75, 20 * RAD, Math.PI / 2)),
            };
            // e = 0 : cadrage v, e = 1 : trajet entier
            let move = (v, e) => {
                let away = angleBetween(unitVec(v.lon, v.lat), unitVec(m.lon, m.lat));
                let r = Math.log(v.R) + Math.log(m.R / v.R) * e, k = 1 - e;
                if (away < 25 * RAD) k *= Math.min(1, v.R / Math.exp(r));   // le trajet reste dans le cadre pendant le zoom
                else r -= Math.max(0, Math.log(v.R * m.R) / 2 - Math.log(0.41 * MAP_H / Math.sin(Math.min(Math.PI / 2, away * 0.75)))) * Math.pow(Math.sin(Math.PI * e), 2);
                return { lon: m.lon + wrap(v.lon - m.lon) * k, lat: m.lat + (v.lat - m.lat) * k, R: Math.exp(r) };
            };
            this._startFlight(d, from, isNear ? 3600 : 4200, u => u < 0.6 ? move(s, easeInOut(u / 0.32)) : move(d, 1 - easeInOut((u - 0.7) / 0.3)),
                u => easeInOut((u - 0.26) / 0.26));
            return;
        }
        let dlon = wrap(d.lon - s.lon);
        let l0 = Math.log(s.R), l1 = Math.log(d.R);
        let far = Math.log(0.41 * MAP_H / Math.sin(clamp(dist * 0.75, 20 * RAD, Math.PI / 2)));
        let dip = Math.max(0, (l0 + l1) / 2 - far);
        this._startFlight(d, from, 1500 + 1100 * Math.min(1, dist / 1.5), u => {
            let e = easeInOut(u), w = Math.sin(Math.PI * u);
            return { lon: s.lon + dlon * e, lat: s.lat + (d.lat - s.lat) * e, R: Math.exp(l0 + (l1 - l0) * e - dip * w * w) };
        });
    }

    _startFlight(d, from, ms, path, trace) {     // trace : avancement du tracé (trajet proche)
        this._stopGlobe();
        let t0 = GLib.get_monotonic_time() / 1000, op0 = this._atFrance && !this._mapIntro ? 1 : 0;
        this._globeDest = d;
        this._loadWorldWx(d);
        this._flight = { from, progress: 0, pulse: 0, u: 0, near: !!trace };
        this._atFrance = false;
        this._mapHover = null;
        this._hoverGlobe();
        this._viewBtn.hide();
        this._renderGlobeBadges();              // en vol : retirée
        this._globeArea.show();
        this._updateMapHint();
        let step = () => {
            let t = GLib.get_monotonic_time() / 1000 - t0, u = Math.min(1, t / ms);
            this._globe.view = path(u);
            this._flight.u = u;
            this._flight.progress = (trace || easeInOut)(u);
            this._flight.pulse = t / 1100;
            let fade = d.france ? (t - ms) / 350 : (t >= ms ? 1 : 0);
            this._setLayer(Math.max(op0 * (1 - t / 250), d.france ? fade : 0));
            this._globeArea.queue_repaint();
            return fade < 1;
        };
        step();
        this._globeTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 20, () => {
            try {
                if (step()) return GLib.SOURCE_CONTINUE;
                this._globeTimer = 0;
                this._arrive(d);
            } catch (e) {
                this._globeTimer = 0;
                logErr("animation du globe " + e);
            }
            return GLib.SOURCE_REMOVE;
        });
    }

    _endFlight() { if (this._flight) this._arrive(this._globeDest); }

    // État final, sans animation
    _arrive(d) {
        this._stopGlobe();
        this._flight = null;
        this._globeDest = d;
        this._loadWorldWx(d);
        this._globe.view = { lon: d.lon, lat: d.lat, R: d.R };
        this._atFrance = !!d.france;
        this._setLayer(d.france ? 1 : 0);
        this._globeArea.visible = !d.france;
        this._globeArea.queue_repaint();
        let abroad = !this._placeView().france;
        this._viewBtn.label = d.france ? _("Back to {place}", { place: this.location_name }) : _("Map of France");
        this._viewBtn.visible = !d.france || abroad;
        this._renderGlobeBadges();
        this._updateMapHint();
    }

    _paintGlobe(area) {
        let cr = area.get_context(), t0 = GLib.get_monotonic_time();
        try {
            let f = this._flight, d = this._globeDest;
            let tags = f && f.near && f.u > 0.22 && f.u < 0.8;      // noms des deux villes pendant le tracé
            if (d) this._globe.paint(cr, {
                fast: !!f, country: d.country, pin: [this.longitude, this.latitude], sun: subsolarVec(),
                from: f && f.from, progress: f ? f.progress : 1, pulse: f ? f.pulse : 0.35,
                fromName: tags ? f.from[2] : null,
                name: tags || (!d.france && f && f.u > 0.8) ? this.location_name : null,
            });
            if (!f) paintLeads(cr, this._globeLeads);
            else {                                                  // temps moyen de dessin, pour les signalements
                let ms = (GLib.get_monotonic_time() - t0) / 1000;
                this._globeMs = this._globeMs ? this._globeMs * 0.9 + ms * 0.1 : ms;
            }
        } catch (e) { logErr("globe " + e); }
        cr.$dispose();
    }

    // Lieu affiché : météo du moment et accès aux prévisions
    _renderPlaceCard() {
        let card = this._placeCard;
        if (!card) return;
        card.destroy_all_children();
        let cur = this._fc && this._fc.current;
        let row = new St.BoxLayout({ style: "spacing: 10px;" });
        if (cur) row.add_child(this._icon(wmoInfo(cur.weather_code, cur.is_day).icon, "m15-place-icon"));
        else if (!this._error) row.add_child(makeSpinner(26));
        let names = new St.BoxLayout({ vertical: true, y_align: Clutter.ActorAlign.CENTER });
        let n = label(this.location_name || "", "m15-place-name");
        names.add_child(n);
        names.add_child(label(cur ? wmoInfo(cur.weather_code, cur.is_day).desc : this._error ? _("Weather not available") : _("Loading…"), "m15-item-sub"));
        row.add_child(names);
        row.add_child(new St.Widget({ x_expand: true }));
        if (cur) {
            let t = label(U.t(cur.temperature_2m) + "°", "m15-place-temp");
            t.y_align = Clutter.ActorAlign.CENTER;
            row.add_child(t);
        }
        card.add_child(row);
        if (this.location_state === "guessed")
            card.add_child(this._para(_("Place guessed from your time zone. Search for your city below."), "m15-place-hint"));
        let btn = new St.Button({ label: _("See the forecast"), style_class: "m15-place-btn", track_hover: true, x_expand: true });
        btn.connect("clicked", () => { this._page = "forecast"; this._render(); });
        card.add_child(btn);
    }

    _regionTemps() {
        let rt = {};
        if (!this._cities) return rt;
        CITIES.forEach((c, k) => { if (c.region && this._cities[k]) rt[c.region] = this._cities[k].temperature_2m; });
        return rt;
    }

    _paintMap(area) {
        let cr = area.get_context();
        try {
            let [W, H] = area.get_surface_size();
            let P = this._proj;
            let bg = new Cairo.RadialGradient(W * 0.5, H * 0.45, 20, W * 0.5, H * 0.5, W * 0.75);
            bg.addColorStopRGBA(0, 0.10, 0.17, 0.30, 1);
            bg.addColorStopRGBA(1, 0.04, 0.07, 0.13, 1);
            cr.setSource(bg);
            roundedRect(cr, 0, 0, W, H, 12);
            cr.fill();

            // graticule
            cr.setLineWidth(1);
            cr.setSourceRGBA(1, 1, 1, 0.04);
            for (let lon = -4; lon <= 9; lon += 2) {
                let [x] = P.fwd(lon, 45);
                cr.moveTo(Math.round(x) + 0.5, 0); cr.lineTo(Math.round(x) + 0.5, H);
            }
            for (let lat = 42; lat <= 51; lat += 1) {
                let [, y] = P.fwd(0, lat);
                cr.moveTo(0, Math.round(y) + 0.5); cr.lineTo(W, Math.round(y) + 0.5);
            }
            cr.stroke();

            let rt = this._regionTemps();
            let trace = rings => {
                for (let ring of rings) {
                    for (let j = 0; j < ring.length; j += 2) {
                        let [x, y] = P.fwd(ring[j], ring[j + 1]);
                        if (j === 0) cr.moveTo(x, y); else cr.lineTo(x, y);
                    }
                    cr.closePath();
                }
            };
            // ombre portée
            cr.save();
            cr.translate(0, 3);
            for (let r of this._regions) trace(r.rings);
            cr.setSourceRGBA(0, 0, 0, 0.35);
            cr.fill();
            cr.restore();
            // remplissage par région (teinte = température de la capitale régionale)
            for (let r of this._regions) {
                trace(r.rings);
                let t = rt[r.code];
                if (t !== undefined) {
                    let c = tempColor(t);
                    cr.setSourceRGBA(c[0] * 0.55 + 0.08, c[1] * 0.55 + 0.1, c[2] * 0.55 + 0.16, 1);
                } else cr.setSourceRGBA(0.20, 0.28, 0.40, 1);
                cr.fill();
            }
            cr.setLineJoin(Cairo.LineJoin.ROUND);
            for (let r of this._regions) trace(r.rings);
            cr.setSourceRGBA(1, 1, 1, 0.38);
            cr.setLineWidth(1);
            cr.stroke();

            paintLeads(cr, this._leads);
            // lieu sélectionné
            let [px, py] = P.fwd(this.longitude, this.latitude);
            if (px > 0 && px < W && py > 0 && py < H) {
                cr.setSourceRGBA(1, 0.42, 0.42, 0.25);
                cr.arc(px, py, 13, 0, 2 * Math.PI); cr.fill();
                cr.setSourceRGBA(1, 1, 1, 1);
                cr.arc(px, py, 6.5, 0, 2 * Math.PI); cr.fill();
                cr.setSourceRGBA(1, 0.36, 0.36, 1);
                cr.arc(px, py, 4.5, 0, 2 * Math.PI); cr.fill();
            }
            // curseur
            if (this._mapHover) {
                paintAim(cr, this._mapHover[0], this._mapHover[1]);
            }
            // légende des températures
            let lx = 14, ly = H - 22, lw = 150;
            let lg = new Cairo.LinearGradient(lx, 0, lx + lw, 0);
            for (let t = -5; t <= 35; t += 5) {
                let c = tempColor(t);
                lg.addColorStopRGBA((t + 5) / 40, c[0] * 0.55 + 0.08, c[1] * 0.55 + 0.1, c[2] * 0.55 + 0.16, 1);
            }
            cr.setSource(lg);
            roundedRect(cr, lx, ly, lw, 6, 3);
            cr.fill();
            drawText(cr, U.t(-5) + "°", lx, ly - 14, "Sans 7.5", [0.7, 0.78, 0.88, 1]);
            drawText(cr, U.t(35) + "°", lx + lw, ly - 14, "Sans 7.5", [0.7, 0.78, 0.88, 1], "right");
            drawText(cr, _("Current temperature"), lx + lw / 2, ly - 14, "Sans 7.5", [0.7, 0.78, 0.88, 1], "center");
        } catch (e) {
            logErr("carte " + e);
        }
        cr.$dispose();
    }

    // Étiquette météo d'une ville : icône, température, nom
    _makeBadge(name, cur, active) {
        let box = new St.BoxLayout({ vertical: true });
        let line = new St.BoxLayout({ style: "spacing: 1px;" });
        if (cur) {
            line.add_child(this._icon(wmoInfo(cur.weather_code, cur.is_day).icon, "m15-badge-icon"));
            let t = label(U.t(cur.temperature_2m) + "°", "m15-badge-temp");
            t.y_align = Clutter.ActorAlign.CENTER;
            line.add_child(t);
        } else {
            line.add_child(label("•", "m15-badge-temp"));
        }
        line.x_align = Clutter.ActorAlign.CENTER;
        box.add_child(line);
        let nl = label(name, "m15-badge-name");
        nl.x_align = Clutter.ActorAlign.CENTER;
        box.add_child(nl);
        let btn = new St.Button({ child: box, style_class: "m15-badge", track_hover: true });
        if (active) btn.add_style_class_name("m15-badge-active");
        if (cur) this._addTip(btn, wmoInfo(cur.weather_code, cur.is_day).desc);
        btn.connect("notify::hover", () => { if (btn.hover) this._checkBadgeHover(); });
        return btn;
    }

    // Une étiquette qui se déplace sous la souris immobile (la fenêtre change de taille) ne reçoit pas de sortie et
    // resterait surlignée : l'état est revérifié une fois la fenêtre en place.
    _checkBadgeHover() {
        if (this._badgeTimer) return;
        this._badgeTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 150, () => {
            this._badgeTimer = 0;
            for (let b of (this._badges || []).concat(this._globeBadges || [])) if (b.hover) b.sync_hover();
            return GLib.SOURCE_REMOVE;
        });
    }

    // Place une étiquette au plus près de (x, y) sans toucher les zones de taken ([x, y, l, h]).
    // offPin : ne pas recouvrir le repère du lieu. Renvoie false si aucune place n'est libre à proximité.
    _placeBadge(btn, x, y, taken, offPin, reach) {
        let [, w] = btn.get_preferred_width(-1);
        let [, h] = btn.get_preferred_height(w);
        w = Math.ceil(w); h = Math.ceil(h);
        let c = offPin ? [] : [[0, 0]], gap = 2;
        if (offPin) c.push([0, -h / 2 - 11], [0, h / 2 + 11], [w / 2 + 11, 0], [-w / 2 - 11, 0]);
        for (let r = 6; r <= (reach || 84); r += 6)
            for (let k = 0; k < 16; k++) c.push([r * Math.cos(k * Math.PI / 8), r * Math.sin(k * Math.PI / 8)]);
        for (let [dx, dy] of c) {
            let bx = Math.round(clamp(x + dx - w / 2, 2, MAP_W - w - 2)), by = Math.round(clamp(y + dy - h / 2, 2, MAP_H - h - 2));
            if (taken.some(t => bx < t[0] + t[2] + gap && t[0] < bx + w + gap && by < t[1] + t[3] + gap && t[1] < by + h + gap)) continue;
            btn.set_position(bx, by);
            taken.push([bx, by, w, h]);
            return true;
        }
        return false;
    }

    _renderMapBadges() {
        if (!this._mapFrame) return;
        for (let b of (this._badges || [])) b.destroy();
        this._badges = [];
        this._leads = [];
        this._badgeFc = this._fc;
        // zones réservées : légende, bouton « Revenir à… »
        let taken = [[8, MAP_H - 40, 164, 34]];
        let [px, py] = this._proj.fwd(this.longitude, this.latitude);
        let here = px > 0 && px < MAP_W && py > 0 && py < MAP_H;
        let abroad = this._globeArea && !this._placeView().france;
        if (abroad) { here = false; taken.push([8, 8, 220, 36]); }
        let isHere = c => Math.abs(c.lat - this.latitude) < 0.02 && Math.abs(c.lon - this.longitude) < 0.02;

        // le lieu choisi est placé en premier, puis les villes
        let items = CITIES.map((c, k) => ({
            n: c.n, x: c.lon, y: c.lat, cur: this._cities ? this._cities[k] : null, active: here && isHere(c),
            go: () => this._setLocation(c.n === "Clermont-Fd" ? "Clermont-Ferrand" : c.n, "France", c.lat, c.lon),
        }));
        if (here) {
            taken.push([px - 7, py - 7, 14, 14]);
            let k = items.findIndex(i => i.active);
            let it = k >= 0 ? items.splice(k, 1)[0] : {
                n: this.location_name, active: true, go: () => { this._page = "forecast"; this._render(); },
            };
            it.x = this.longitude; it.y = this.latitude;
            if (this._fc && this._fc.current) it.cur = this._fc.current;
            items.unshift(it);
        }
        for (let it of items) {
            let [x, y] = this._proj.fwd(it.x, it.y);
            let btn = this._makeBadge(it.n, it.cur, it.active);
            btn.connect("clicked", it.go);
            this._mapFrame.add_child(btn);
            if (!this._placeBadge(btn, x, y, taken, it.active)) { btn.destroy(); continue; }
            this._badges.push(btn);
            let [bx, by, w, h] = taken[taken.length - 1];
            // étiquette décalée : trait jusqu'à la position réelle de la ville
            if (!it.active && (x < bx || x > bx + w || y < by || y > by + h))
                this._leads.push([x, y, clamp(x, bx, bx + w), clamp(y, by, by + h)]);
        }
        if (this._mapArea) this._mapArea.queue_repaint();
    }

    // À l'étranger : étiquettes météo du lieu choisi et des grandes villes, posées sur le globe à l'arrivée
    _renderGlobeBadges() {
        for (let b of (this._globeBadges || [])) b.destroy();
        this._globeBadges = [];
        this._globeLeads = [];
        let d = this._globeDest;
        if (!this._globeArea || this._flight || this._atFrance || !d) return;
        let [px, py] = this._globe.project(this.longitude, this.latitude);
        let taken = [[8, 8, 130, 36], [px - 7, py - 7, 14, 14]];
        let add = (name, cur, x, y, active, go) => {
            let btn = this._makeBadge(name, cur, active);
            btn.connect("clicked", go);
            this._globeArea.get_parent().add_child(btn);
            if (!this._placeBadge(btn, x, y, taken, active, active ? 84 : 36)) { btn.destroy(); return; }
            this._globeBadges.push(btn);
            let [bx, by, w, h] = taken[taken.length - 1];
            if (!active && (x < bx || x > bx + w || y < by || y > by + h))
                this._globeLeads.push([x, y, clamp(x, bx, bx + w), clamp(y, by, by + h)]);
        };
        add(this.location_name, this._fc && this._fc.current, px, py, true, () => { this._page = "forecast"; this._render(); });
        let wx = this._worldWx && this._worldWx[this._viewKey(d)];
        for (let c of (wx && wx.cities || [])) {
            let [x, y] = this._globe.project(c.lon, c.lat);
            if (Math.hypot(x - px, y - py) < 45) continue;             // déjà représentée par le lieu choisi
            add(c.name, c.cur, x, y, false, () => this._setLocation(c.name, c.sub, c.lat, c.lon));
        }
        this._globeArea.queue_repaint();
    }

    _viewKey(d) { return [d.lon.toFixed(1), d.lat.toFixed(1), Math.round(d.R)].join(","); }

    // Villes à montrer dans le cadrage d : celles du pays d'abord (capitale, puis population), espacées,
    // complétées par quelques voisines.
    _citiesInView(d) {
        this._loadCities();
        let g = this._globe, saved = g.view, out = [];
        let code = d.country >= 0 ? g.world[d.country].code : null, names = {};
        for (let c of g.world) names[c.code] = localName(c);
        g.view = { lon: d.lon, lat: d.lat, R: d.R };
        let pick = (own, max) => {
            for (let i = 0; i < this._worldCities.length; i++) {
                let [, lat, lon, cc] = this._worldCities[i];
                if (out.length >= max) return;
                if ((cc === code) !== own) continue;
                let [x, y, z] = g.project(lon, lat);
                if (z <= 0 || x < 22 || x > MAP_W - 22 || y < 20 || y > MAP_H - 20) continue;
                if (out.some(o => Math.abs(o.x - x) < 66 && Math.abs(o.y - y) < 44)) continue;
                out.push({ name: this._cityName(i), lat, lon, sub: names[cc] || "", x, y });
            }
        };
        pick(true, 14);
        pick(false, Math.min(18, out.length + 8));
        g.view = saved;
        return out;
    }

    // Une seule requête pour toutes les villes du cadrage, lancée dès le départ du vol ; gardée 20 min
    async _loadWorldWx(d) {
        if (d.france) return;
        let key = this._viewKey(d), all = this._worldWx = this._worldWx || {};
        if (all[key] && Date.now() - all[key].time < 20 * 60 * 1000) return;
        let entry = all[key] = { time: Date.now(), cities: null };
        try {
            let list = this._citiesInView(d);
            if (!list.length) return;
            let data = await this._getJSON("https://api.open-meteo.com/v1/forecast?latitude=" + list.map(c => c.lat).join(",") +
                "&longitude=" + list.map(c => c.lon).join(",") + "&current=temperature_2m,weather_code,is_day,precipitation,cloud_cover&timezone=auto");
            if (!Array.isArray(data)) data = [data];
            list.forEach((c, k) => { c.cur = data[k] ? cleanCurrent(data[k].current) : null; });
            entry.cities = list.filter(c => c.cur);
            if (this._globeDest && this._page === "map" && this._viewKey(this._globeDest) === key) this._renderGlobeBadges();
        } catch (e) {
            delete all[key];
            logErr("villes du globe " + e);
        }
    }

    async _pickOnMap(x, y) {
        if (this._mapBusy) return;
        let onGlobe = this._globeArea && !this._atFrance;
        let point = onGlobe ? this._globe.inv(x, y) : this._proj.inv(x, y);
        if (!point) return;                     // à côté du globe
        let [lon, lat] = point;
        let country = this._globe && this._countryAt(lon, lat);
        if (country && country.code !== "FRA") {        // nom trouvé sur place, aucune requête
            let n = this._nameAt(lon, lat);
            this._setLocation(n.name, n.sub, lat, lon);
            return;
        }
        this._mapBusy = true;
        if (onGlobe) this._globeAim.hide();
        else this._mapHover = [x, y];
        this._updateMapHint();
        // spinner à l'endroit cliqué pendant la recherche de la commune
        let parent = onGlobe ? this._globeArea.get_parent() : this._mapFrame;
        if (parent) {
            let sp = makeSpinner(30, [1, 1, 1]);
            let halo = new St.Bin({ child: sp, style_class: "m15-map-spinner" });
            parent.add_child(halo);
            halo.set_position(Math.round(x - 21), Math.round(y - 21));
        }
        let name = null, sub = "";
        try {
            let data = await this._getJSON("https://geo.api.gouv.fr/communes?lat=" + lat.toFixed(5) + "&lon=" + lon.toFixed(5) +
                "&fields=nom,codesPostaux,departement,region&format=json");
            if (Array.isArray(data) && data.length) {
                let c = data[0];
                name = c.nom;
                let parts = [];
                if (c.codesPostaux && c.codesPostaux.length) parts.push(c.codesPostaux[0]);
                if (c.departement) parts.push(c.departement.nom);
                sub = parts.join(" · ");
            }
        } catch (e) { logErr("géocodage inverse " + e); }
        this._mapBusy = false;
        if (!name) {
            let n = this._nameAt(lon, lat);
            name = n.name;
            sub = n.sub;
        }
        this._setLocation(name, sub, lat, lon);
    }

    /* ------------------------------------------------------------- recherche */

    _onSearchChanged(text) {
        if (this._searchTimer) GLib.source_remove(this._searchTimer);
        if (text.trim().length >= 2) this._showSearching(text.trim());   // retour visuel immédiat
        this._searchTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 350, () => {
            this._searchTimer = 0;
            this._doSearch(text.trim());
            return GLib.SOURCE_REMOVE;
        });
    }

    _showSearching(q) {
        if (!this._results) return;
        this._results.destroy_all_children();
        let row = new St.BoxLayout({ style_class: "m15-searching" });
        row.add_child(makeSpinner(18));
        let l = label(_("Searching for “{q}”…", { q }), "m15-searching-label");
        l.y_align = Clutter.ActorAlign.CENTER;
        row.add_child(l);
        this._results.add_child(row);
        this._fitLabel(l);
    }

    async _doSearch(q) {
        let seq = ++this._searchSeq;
        if (!this._results) return;
        if (q.length < 2) { this._results.destroy_all_children(); this._searchResults = []; return; }
        this._showSearching(q);
        let results = [];
        try {
            let isCP = /^\d{5}$/.test(q);
            if (isCP) {
                let data = await this._getJSON("https://geo.api.gouv.fr/communes?codePostal=" + q + "&fields=nom,centre,departement&format=json");
                results = data.filter(c => c.centre).map(c => ({
                    name: c.nom, sub: q + (c.departement ? " · " + c.departement.nom : ""),
                    lat: c.centre.coordinates[1], lon: c.centre.coordinates[0],
                }));
            } else {
                let data = await this._getJSON("https://geocoding-api.open-meteo.com/v1/search?count=8&language=" + I18n.language() + "&format=json&name=" + encodeURIComponent(q));
                results = (data.results || []).map(r => ({
                    name: r.name,
                    sub: [r.admin2 && r.admin2 !== r.name ? r.admin2 : null, r.admin1, r.country].filter(Boolean).join(", "),
                    lat: r.latitude, lon: r.longitude, cc: r.country_code,
                }));
                // villes françaises en premier
                results.sort((a, b) => (b.cc === "FR") - (a.cc === "FR"));
            }
        } catch (e) { logErr("recherche " + e); }
        if (seq !== this._searchSeq || !this._results || this._page !== "map") return;
        this._searchResults = results;
        this._results.destroy_all_children();
        if (!results.length) this._results.add_child(label(_("No results for “{q}”", { q }), "m15-empty"));
        for (let r of results) this._results.add_child(this._placeItem(r, false));
    }

    _chooseResult(r) { this._setLocation(r.name, r.sub, r.lat, r.lon, true); }

    _placeItem(p, isFav) {
        let row = new St.BoxLayout({ style_class: "m15-item-row", style: "spacing: 8px;", x_expand: true, x_align: Clutter.ActorAlign.START });
        row.add_child(new St.Icon({ icon_name: isFav ? "starred-symbolic" : "mark-location-symbolic", style_class: isFav ? "m15-item-star" : "m15-item-icon", y_align: Clutter.ActorAlign.CENTER }));
        let t = new St.BoxLayout({ vertical: true, x_expand: true });
        t.add_child(label(p.name, "m15-item-name"));
        if (p.sub) t.add_child(label(p.sub, "m15-item-sub"));
        row.add_child(t);
        let btn = new St.Button({ child: row, style_class: "m15-item", track_hover: true, x_expand: true, x_fill: true });
        btn.connect("clicked", () => this._chooseResult(p));
        if (!isFav) return btn;
        let wrap = new St.BoxLayout({ style: "spacing: 4px;" });
        wrap.add_child(btn);
        let del = new St.Button({ label: "✕", style_class: "m15-item-del", track_hover: true, y_align: Clutter.ActorAlign.CENTER });
        del.connect("clicked", () => this._removeFavorite(p));
        wrap.add_child(del);
        return wrap;
    }

    /* --------------------------------------------------------------- favoris */

    _favList() { return Array.isArray(this.favorites) ? this.favorites : []; }

    _isFavorite() {
        return this._favList().some(f => Math.abs(f.lat - this.latitude) < 1e-3 && Math.abs(f.lon - this.longitude) < 1e-3);
    }

    _sameFav(a, b) { return Math.abs(a.lat - b.lat) < 1e-3 && Math.abs(a.lon - b.lon) < 1e-3; }

    _removeFavorite(p) {
        this.favorites = this._favList().filter(f => !this._sameFav(f, p));
        if (this._page === "map") this._render();
        else { this._renderHeader(); this._renderFavPanel(); }
    }

    _toggleFavPanel(force) {
        this._favOpen = force === undefined ? !this._favOpen : force;
        this._themeOpen = false;
        this._renderThemeMenu();
        if (this._favOpen && this._moreOpen) { this._moreOpen = false; this._renderMoreMenu(); }
        this._renderHeader();
        this._renderFavPanel();
        if (this._favOpen) this._refreshFavWeather();
    }

    async _refreshFavWeather() {
        let list = this._favList();
        if (!list.length) return;
        let key = list.map(f => f.lat + "," + f.lon).join(";");
        if (key === this._favWxKey && Date.now() - this._favWxTime < 10 * 60 * 1000) return;
        try {
            let data = await this._getJSON("https://api.open-meteo.com/v1/forecast?latitude=" + list.map(f => f.lat).join(",") +
                "&longitude=" + list.map(f => f.lon).join(",") + "&current=temperature_2m,weather_code,is_day,precipitation,cloud_cover&timezone=auto");
            if (!Array.isArray(data)) data = [data];
            this._favWx = {};
            list.forEach((f, k) => { if (data[k]) this._favWx[f.lat + "," + f.lon] = cleanCurrent(data[k].current); });
            this._favWxKey = key;
            this._favWxTime = Date.now();
            if (this._favOpen) this._renderFavPanel();
        } catch (e) { logErr("météo des favoris " + e); }
    }

    _renderFavPanel() {
        let panel = this._favPanel;
        panel.destroy_all_children();
        panel.visible = this._favOpen;
        if (!this._favOpen) return;

        // aligner le menu sur le bord gauche du bouton « Favoris »
        let [bx] = this._favBtn.get_transformed_position();
        let [sx] = this._stack.get_transformed_position();
        let small = this._level() < 3;             // fenêtre étroite : calé à droite, comme le menu ⋮
        panel.x_align = small ? Clutter.ActorAlign.END : Clutter.ActorAlign.START;
        panel.translation_x = small ? -16 : Math.max(0, Math.round(bx - sx));
        panel.style = small ? "width: 320px;" : null;

        let list = this._favList();
        if (!list.length) {
            let e = this._para(_("No favourites yet.\nClick ☆ next to the place name to add it."), "m15-empty");
            e.style = "padding: 8px 10px; width: 260px;";
            panel.add_child(e);
        }
        for (let f of list) {
            let active = this._sameFav(f, { lat: this.latitude, lon: this.longitude });
            let row = new St.BoxLayout({ style_class: "m15-favmenu-row" + (active ? " m15-favmenu-active" : "") });

            let inner = new St.BoxLayout({ style: "spacing: 10px;", x_expand: true });
            let wx = this._favWx[f.lat + "," + f.lon];
            if (wx) inner.add_child(this._addTip(this._icon(wmoInfo(wx.weather_code, wx.is_day).icon, "m15-chip-icon"), wmoInfo(wx.weather_code, wx.is_day).desc));
            else inner.add_child(new St.Icon({ icon_name: "starred-symbolic", style_class: "m15-item-star", y_align: Clutter.ActorAlign.CENTER }));
            let names = new St.BoxLayout({ vertical: true, y_align: Clutter.ActorAlign.CENTER, x_expand: true });
            let n = label(f.name, "m15-chip-name");
            names.add_child(n);
            let sb = null;
            if (f.sub) { sb = label(f.sub, "m15-chip-sub"); names.add_child(sb); }
            inner.add_child(names);
            let t = label(wx ? U.t(wx.temperature_2m) + "°" : "", "m15-chip-temp");
            t.y_align = Clutter.ActorAlign.CENTER;
            inner.add_child(t);

            let main = new St.Button({ child: inner, style_class: "m15-favmenu-item", track_hover: true, x_expand: true, x_fill: true });
            main.connect("clicked", () => {
                this._favOpen = false;
                this._setLocation(f.name, f.sub, f.lat, f.lon, true);
            });
            row.add_child(main);

            let del = new St.Button({ label: "✕", style_class: "m15-chip-del", track_hover: true, y_align: Clutter.ActorAlign.CENTER });
            del.connect("clicked", () => this._removeFavorite(f));
            row.add_child(del);
            panel.add_child(row);
            this._fitLabel(n, small && 170); if (sb) this._fitLabel(sb, small && 170); this._fitLabel(t);
        }

        // ajouter / retirer le lieu affiché
        panel.add_child(new St.Widget({ style_class: "m15-favmenu-sep" }));
        let fav = this._isFavorite();
        let box = new St.BoxLayout({ style: "spacing: 10px;", x_expand: true, x_align: Clutter.ActorAlign.START });
        box.add_child(new St.Icon({ icon_name: fav ? "non-starred-symbolic" : "starred-symbolic", style_class: "m15-moremenu-icon", y_align: Clutter.ActorAlign.CENTER }));
        let l = label(fav ? _("Remove “{place}” from favourites", { place: this.location_name })
            : _("Add “{place}” to favourites", { place: this.location_name }), "m15-moremenu-label");
        l.y_align = Clutter.ActorAlign.CENTER;
        box.add_child(l);
        let add = new St.Button({ child: box, style_class: "m15-moremenu-item", track_hover: true, x_expand: true, x_fill: true });
        add.connect("clicked", () => this._toggleFavorite());
        panel.add_child(add);
        this._fitLabel(l, small && 240);
    }

    _toggleFavorite() {
        let list = this._favList();
        if (this._isFavorite())
            list = list.filter(f => !(Math.abs(f.lat - this.latitude) < 1e-3 && Math.abs(f.lon - this.longitude) < 1e-3));
        else
            list = list.concat([{ name: this.location_name, sub: this.location_sub, lat: this.latitude, lon: this.longitude }]);
        this.favorites = list;
        this._render();
    }
}

function main(metadata, orientation, panelHeight, instanceId) {
    return new AtlasMeteoApplet(metadata, orientation, panelHeight, instanceId);
}

/*
 * Météo 15 jours — applet Cinnamon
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
const Soup = imports.gi.Soup;
const Pango = imports.gi.Pango;
const PangoCairo = imports.gi.PangoCairo;
const Cairo = imports.cairo;

const UUID = "meteo15@fran";
const UA = "Cinnamon-Meteo15-Applet/1.0";

/* ======================================================================== */
/*  Référentiels                                                             */
/* ======================================================================== */

const WMO = {
    0: ["Ciel dégagé", "clear"], 1: ["Peu nuageux", "partly"], 2: ["Partiellement nuageux", "partly"],
    3: ["Couvert", "cloudy"], 45: ["Brouillard", "fog"], 48: ["Brouillard givrant", "fog"],
    51: ["Bruine légère", "drizzle"], 53: ["Bruine", "drizzle"], 55: ["Bruine dense", "drizzle"],
    56: ["Bruine verglaçante", "sleet"], 57: ["Bruine verglaçante dense", "sleet"],
    61: ["Pluie faible", "rain"], 63: ["Pluie modérée", "rain"], 65: ["Pluie forte", "heavy-rain"],
    66: ["Pluie verglaçante", "sleet"], 67: ["Pluie verglaçante forte", "sleet"],
    71: ["Neige faible", "snow"], 73: ["Neige modérée", "snow"], 75: ["Neige forte", "snow"],
    77: ["Grains de neige", "snow"], 80: ["Averses faibles", "showers"], 81: ["Averses", "showers"],
    82: ["Averses violentes", "heavy-rain"], 85: ["Averses de neige", "snow"], 86: ["Fortes averses de neige", "snow"],
    95: ["Orages", "thunder"], 96: ["Orages avec grêle", "thunder"], 99: ["Orages violents avec grêle", "thunder"],
};
const DAY_NIGHT = { clear: 1, partly: 1, showers: 1 };

const JOURS = ["Dim.", "Lun.", "Mar.", "Mer.", "Jeu.", "Ven.", "Sam."];
const JOURS_LONG = ["Dimanche", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"];
const MOIS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
const ARROWS = ["↓", "↙", "←", "↖", "↑", "↗", "→", "↘"]; // vent venant du N souffle vers le S
const COMPASS = ["N", "NE", "E", "SE", "S", "SO", "O", "NO"];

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

function wmoInfo(code, isDay) {
    let e = WMO[code] || ["—", "cloudy"];
    let icon = e[1];
    if (DAY_NIGHT[icon]) icon += isDay === 0 ? "-night" : "-day";
    return { desc: e[0], icon: icon };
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

function fmtHour(sec, withMin) {
    let d = new Date(sec * 1000);
    let h = d.getUTCHours(), m = d.getUTCMinutes();
    return withMin ? h + "h" + (m < 10 ? "0" : "") + m : h + "h";
}

function parseLocal(iso) { // heure locale du lieu → secondes "UTC fictives"
    return Date.parse(iso.length === 10 ? iso + "T00:00Z" : iso + "Z") / 1000;
}

function round(v) { return v === null || v === undefined || isNaN(v) ? "–" : String(Math.round(v)); }

function windDir(deg) {
    let i = Math.round(((deg % 360) + 360) % 360 / 45) % 8;
    return { arrow: ARROWS[i], name: COMPASS[i] };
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
const RAIN_WORDS = ["", "faible", "modérée", "forte"];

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

function label(text, style) { return new St.Label({ text: text, style_class: style || "" }); }

/* ======================================================================== */
/*  Applet                                                                   */
/* ======================================================================== */

class Meteo15Applet extends Applet.TextIconApplet {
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

        this.settings = new Settings.AppletSettings(this, UUID, instanceId);
        for (let k of ["location-name", "location-sub", "latitude", "longitude", "favorites"])
            this.settings.bind(k, k.replace(/-/g, "_"));
        for (let k of ["show-temp", "show-rain-hint"])
            this.settings.bind(k, k.replace(/-/g, "_"), () => this._updatePanel());
        this.settings.bind("rain-notify", "rain_notify");
        this.settings.bind("refresh-minutes", "refresh_minutes", () => this._schedule());
        this.settings.bind("nowcast-minutes", "nowcast_minutes", () => this._schedule());
        this.settings.connect("changed::latitude", () => this._onLocationEdited());
        this.settings.connect("changed::longitude", () => this._onLocationEdited());

        this._session = new Soup.Session({ user_agent: UA, timeout: 20 });

        try {
            let [ok, bytes] = GLib.file_get_contents(this._dir + "/francemap.json");
            this._regions = JSON.parse(new TextDecoder().decode(bytes));
        } catch (e) {
            global.logError(UUID + ": carte introuvable " + e);
            this._regions = [];
        }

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

        this.set_applet_icon_path(this._iconPath("partly-day"));
        this.set_applet_label(this.show_temp ? "…" : "");
        this.set_applet_tooltip("Météo 15 jours");

        this._buildUI();
        this._refreshAll();
        this._schedule();
    }

    /* ---------------------------------------------------------------- réseau */

    _getJSON(url) {
        return new Promise((resolve, reject) => {
            let msg = Soup.Message.new("GET", url);
            if (!msg) { reject(new Error("URL invalide")); return; }
            this._session.send_and_read_async(msg, GLib.PRIORITY_DEFAULT, null, (s, res) => {
                try {
                    let bytes = s.send_and_read_finish(res);
                    let status = msg.get_status();
                    if (status !== 200) throw new Error("HTTP " + status);
                    resolve(JSON.parse(new TextDecoder().decode(bytes.get_data())));
                } catch (e) { reject(e); }
            });
        });
    }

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

    async _refreshForecast() {
        try {
            let data = await this._getJSON(this._forecastURL());
            cleanCurrent(data.current);
            if (data.hourly && data.hourly.weather_code)
                data.hourly.weather_code = data.hourly.weather_code.map((c, k) =>
                    cleanCode(c, data.hourly.precipitation[k], data.hourly.cloud_cover ? data.hourly.cloud_cover[k] : null));
            this._fc = data;
            this._switching = false;
            this._fcTime = Date.now();
            this._error = null;
        } catch (e) {
            global.logError(UUID + ": prévisions " + e);
            this._error = "Impossible de récupérer les prévisions (" + e.message + ").";
            if (this._switching) { this._fc = null; this._switching = false; }
        }
        this._updatePanel();
        this._renderIfOpen();
    }

    async _refreshNowcast() {
        try {
            let count = d => { let p = d && d.minutely_15 && d.minutely_15.precipitation; return p ? p.filter(v => v !== null).length : 0; };
            // modèle principal + AROME HD 1,3 km en contre-expertise (les deux en parallèle)
            let [data, hd] = await Promise.all([
                this._getJSON(this._nowcastURL("meteofrance_seamless")),
                this._getJSON(this._nowcastURL("meteofrance_arome_france_hd")).catch(() => null),
            ]);
            if (count(data) >= 6) data._source = "Météo-France AROME";
            else { data = await this._getJSON(this._nowcastURL(null)); data._source = "Open-Meteo"; hd = null; }
            if (count(hd) >= 6) data._check = hd.minutely_15;
            else data._check = null;
            if (data._check) data._source = "Météo-France AROME + AROME HD";
            this._nc = this._analyseNowcast(data);
        } catch (e) {
            global.logError(UUID + ": pluie dans l'heure " + e);
            this._nc = null;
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
        } catch (e) { global.logError(UUID + ": villes " + e); }
    }

    /* Indice de confiance : dispersion des 51 scénarios de l'ensemble ECMWF (IFS 0,25°).
       - températures : écart-type des max et min entre scénarios
       - pluie : accord des scénarios sur « pluie ≥ 1 mm » ou non
       Indice 1 (très incertain) à 5 (très fiable), comme l'échelle de Météo-France. */
    async _refreshEnsemble() {
        try {
            let url = "https://ensemble-api.open-meteo.com/v1/ensemble?latitude=" + this.latitude.toFixed(4) +
                "&longitude=" + this.longitude.toFixed(4) + "&models=ecmwf_ifs025&forecast_days=16&timezone=auto" +
                "&daily=temperature_2m_max,temperature_2m_min,precipitation_sum";
            let data = await this._getJSON(url);
            this._ens = this._analyseEnsemble(data.daily);
        } catch (e) {
            global.logError(UUID + ": ensemble " + e);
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
    }

    _schedule() {
        for (let k in this._timers) GLib.source_remove(this._timers[k]);
        this._timers = {};
        this._timers.fc = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, Math.max(5, this.refresh_minutes) * 60, () => {
            this._refreshForecast(); this._refreshEnsemble(); return GLib.SOURCE_CONTINUE;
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
        if (!slots.length) { res.summary = "Données indisponibles"; return res; }

        let wet = s => rainLevel(s.mmh) > 0;
        let noun = s => (s && s.snow) ? "Neige" : "Pluie";
        let lvlOf = list => Math.max(0, ...list.map(x => rainLevel(x.mmh)));
        res.level = lvlOf(slots);

        if (wet(slots[0])) {
            res.raining = true;
            let stop = slots.findIndex(x => !wet(x));
            if (stop === -1) res.summary = noun(slots[0]) + " " + RAIN_WORDS[res.level] + " pendant toute l'heure";
            else res.summary = noun(slots[0]) + " " + RAIN_WORDS[lvlOf(slots.slice(0, stop))] + ", fin vers " + fmtHour(slots[stop].start, true);
        } else {
            let first = slots.findIndex(wet);
            if (first === -1) {
                res.summary = "Pas de pluie prévue dans l'heure";
                let poss = slots.find(x => x.possible);
                if (poss) res.summary += " · " + (poss.raw > 0.5 ? "averse" : "bruine") + " possible vers " + fmtHour(Math.max(poss.start, nowLocal), true);
            }
            else {
                let t = Math.max(slots[first].start, nowLocal);
                res.startAt = t;
                res.summary = noun(slots[first]) + " " + RAIN_WORDS[lvlOf(slots.slice(first))] + " à partir de " + fmtHour(t, true);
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
        try { Main.notify("☂ " + this.location_name, nc.summary); } catch (e) { global.logError(e); }
    }

    /* ---------------------------------------------------------------- panneau */

    _iconPath(name) { return this._dir + "/icons/" + name + ".svg"; }
    _gicon(name) { return new Gio.FileIcon({ file: Gio.File.new_for_path(this._iconPath(name)) }); }
    _icon(name, style, size) {
        let p = { gicon: this._gicon(name), style_class: style || "" };
        if (size) p.icon_size = size;
        return new St.Icon(p);
    }

    _isVertical() {
        return this._orientation === St.Side.LEFT || this._orientation === St.Side.RIGHT;
    }

    _updatePanel() {
        let fc = this._fc;
        if (!fc || !fc.current) {
            this.set_applet_label(this.show_temp && !this._isVertical() ? "–" : "");
            this.set_applet_tooltip(this._error || "Météo 15 jours");
            return;
        }
        let c = fc.current;
        let info = wmoInfo(c.weather_code, c.is_day);
        this.set_applet_icon_path(this._iconPath(info.icon));
        let txt = this.show_temp ? round(c.temperature_2m) + "°" : "";
        let nc = this._nc;
        if (this.show_rain_hint && nc && nc.slots.length) {
            if (nc.raining) txt += (txt ? " " : "") + "☔";
            else if (nc.startAt && nc.startAt < nc.now + 3600) txt += (txt ? " " : "") + "☂ " + fmtHour(nc.startAt, true);
        }
        this.set_applet_label(this._isVertical() ? "" : txt);
        let tip = this.location_name + " — " + info.desc + ", " + round(c.temperature_2m) + " °C";
        if (nc && nc.summary) tip += "\n" + nc.summary;
        this.set_applet_tooltip(tip);
    }

    on_orientation_changed(orientation) {
        this._orientation = orientation;
        this._updatePanel();
    }

    on_applet_clicked() {
        this.menu.toggle();
    }

    on_applet_removed_from_panel() {
        for (let k in this._timers) GLib.source_remove(this._timers[k]);
        this._timers = {};
        if (this._searchTimer) GLib.source_remove(this._searchTimer);
        this._searchTimer = 0;
        this.settings.finalize();
    }

    _onMenuToggled(open) {
        if (!open) { this._favOpen = false; this._moreOpen = false; this._switching = false; return; }
        if (!this._fcTime || Date.now() - this._fcTime > 10 * 60 * 1000) this._refreshForecast();
        this._render();
    }

    _onLocationEdited() {
        if (this._settingLocation) return;
        this._fc = null; this._nc = null; this._ens = null;
        this._refreshAll();
    }

    _setLocation(name, sub, lat, lon) {
        this._settingLocation = true;
        this.location_name = name;
        this.location_sub = sub || "";
        this.latitude = Math.round(lat * 10000) / 10000;
        this.longitude = Math.round(lon * 10000) / 10000;
        this._settingLocation = false;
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
        header.add_child(new St.Icon({ icon_name: "mark-location-symbolic", style_class: "m15-loc-icon", y_align: Clutter.ActorAlign.START }));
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
        this._mapBtn = this._headerButton("mark-location-symbolic", "Carte & lieux", () => {
            this._page = this._page === "forecast" ? "map" : "forecast";
            this._moreOpen = false;
            this._favOpen = false;
            this._render();
        });
        this._refreshBtn = this._headerButton("view-refresh-symbolic", null, () => {
            this._refreshAll();
            if (this._page === "map") this._refreshCities(true);
        });
        this._favBtn = this._headerButton("starred-symbolic", "Favoris", () => this._toggleFavPanel());
        // menu discret « ⋮ » : à propos, documentation, paramètres
        this._moreBtn = new St.Button({
            child: new St.Icon({ icon_name: "view-more-symbolic", style_class: "m15-more-icon" }),
            style_class: "m15-more-btn", track_hover: true, y_align: Clutter.ActorAlign.START,
        });
        this._moreBtn.connect("clicked", () => {
            this._moreOpen = !this._moreOpen;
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

        this._body = new St.BoxLayout({ vertical: true });
        this._root.add_child(this._body);

        this._footer = label("", "m15-footer");
        this._root.add_child(this._footer);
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
    _fitLabel(lbl) {
        lbl.style = null;
        let [, nat] = lbl.get_preferred_width(-1);
        lbl.style = "min-width: " + Math.ceil(nat) + "px;";
    }

    _renderIfOpen() {
        if (!this.menu.isOpen) return;
        if (this._page !== "forecast") {     // ne pas perdre la saisie en cours / pages statiques
            this._renderHeader();
            if (this._mapArea) this._mapArea.queue_repaint();
            return;
        }
        this._render();
    }

    _render() {
        try {
            this._renderHeader();
            this._renderFavPanel();
            this._renderMoreMenu();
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
            this._body.destroy_all_children();
            this._mapArea = null;
            if (this._page === "map") this._renderMapPage();
            else if (this._page === "about") this._renderAboutPage();
            else if (this._page === "doc") this._renderDocPage();
            else this._renderForecastPage();
        } catch (e) {
            global.logError(UUID + ": rendu " + e + "\n" + e.stack);
        }
    }

    _renderHeader() {
        this._locName.text = this.location_name || "";
        this._fitLabel(this._locName);
        let sub = this.location_sub ? this.location_sub + " · " : "";
        sub += Math.abs(this.latitude).toFixed(2) + "°" + (this.latitude >= 0 ? "N" : "S") + " " +
            Math.abs(this.longitude).toFixed(2) + "°" + (this.longitude >= 0 ? "E" : "O");
        if (this._fc && this._fc.elevation !== undefined) sub += " · " + Math.round(this._fc.elevation) + " m";
        this._locSub.text = sub;
        this._fitLabel(this._locSub);

        let fav = this._isFavorite();
        this._starBtn._icon.icon_name = fav ? "starred-symbolic" : "non-starred-symbolic";
        if (fav) this._starBtn._icon.add_style_class_name("m15-star-on");
        else this._starBtn._icon.remove_style_class_name("m15-star-on");

        let nFav = this._favList().length;
        this._favBtn._label.text = "Favoris" + (nFav ? " (" + nFav + ")" : "") + (this._favOpen ? "  ▴" : "  ▾");
        this._fitLabel(this._favBtn._label);
        if (this._favOpen) this._favBtn.add_style_class_name("m15-hbtn-on");
        else this._favBtn.remove_style_class_name("m15-hbtn-on");

        let back = this._page !== "forecast";
        this._mapBtn._icon.icon_name = back ? "go-previous-symbolic" : "mark-location-symbolic";
        this._mapBtn._label.text = back ? "Prévisions" : "Carte & lieux";
        this._fitLabel(this._mapBtn._label);

        let f = "Données Open-Meteo.com (modèles Météo-France, ECMWF, DWD…)";
        if (this._fcTime) {
            let d = new Date(this._fcTime);
            f += " · Mis à jour à " + d.getHours() + "h" + String(d.getMinutes()).padStart(2, "0");
        }
        this._footer.text = f;
    }

    /* ------------------------------------------------------------ page prévisions */

    _renderForecastPage() {
        let fc = this._fc;
        if (!fc || !fc.daily) {
            let box = new St.BoxLayout({ vertical: true, style: "spacing: 14px; padding: 60px 0;", x_align: Clutter.ActorAlign.CENTER });
            if (!this._error) box.add_child(makeSpinner(40));
            let msg = label(this._error || "Chargement des prévisions pour " + this.location_name + "…", "m15-message" + (this._error ? " m15-error" : ""));
            msg.style = "padding: 0;";
            msg.x_align = Clutter.ActorAlign.CENTER;
            box.add_child(msg);
            this._body.add_child(box);
            return;
        }
        let cols = new St.BoxLayout({ style_class: "m15-columns" });
        let left = new St.BoxLayout({ vertical: true, style_class: "m15-col", style: "width: 480px;" });
        let right = new St.BoxLayout({ vertical: true, style_class: "m15-col", style: "width: 556px;" });
        cols.add_child(left);
        cols.add_child(right);
        this._body.add_child(cols);

        left.add_child(this._buildCurrentCard());
        left.add_child(this._buildRainCard());
        left.add_child(this._buildHourlyCard());
        right.add_child(this._buildDailyCard());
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

    _buildCurrentCard() {
        let fc = this._fc, c = fc.current, d = fc.daily, h = fc.hourly;
        let info = wmoInfo(c.weather_code, c.is_day);
        let card = this._card(null);
        let row = new St.BoxLayout({ style_class: "m15-now" });

        row.add_child(this._icon(info.icon, "", 86));
        let mid = new St.BoxLayout({ vertical: true, y_align: Clutter.ActorAlign.CENTER, style: "min-width: 138px;" });
        mid.add_child(label(round(c.temperature_2m) + "°", "m15-now-temp"));
        mid.add_child(label(info.desc, "m15-now-desc"));
        mid.add_child(label("Ressenti " + round(c.apparent_temperature) + "° · " +
            round(d.temperature_2m_min[0]) + "° / " + round(d.temperature_2m_max[0]) + "°", "m15-now-feel"));
        row.add_child(mid);

        let hi = this._hourIndex();
        let wd = windDir(c.wind_direction_10m);
        let uv = h.uv_index ? h.uv_index[hi] : null;
        let vis = h.visibility ? h.visibility[hi] : null;
        let details = [
            ["Vent", wd.arrow + " " + round(c.wind_speed_10m) + " km/h " + wd.name],
            ["Rafales", round(c.wind_gusts_10m) + " km/h"],
            ["Humidité", round(c.relative_humidity_2m) + " %"],
            ["Pression", round(c.pressure_msl) + " hPa"],
            ["Indice UV", uv === null ? "–" : String(Math.round(uv)) + " (max " + round(d.uv_index_max[0]) + ")"],
            ["Visibilité", vis === null || vis === undefined ? "–" : (vis >= 10000 ? "> 10 km" : (vis / 1000).toFixed(1).replace(".", ",") + " km")],
            ["Lever", fmtHour(parseLocal(d.sunrise[0]), true)],
            ["Coucher", fmtHour(parseLocal(d.sunset[0]), true)],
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
        return card;
    }

    _buildRainCard() {
        let card = this._card("Pluie dans l'heure", true);
        let nc = this._nc;
        let summary = label(nc ? nc.summary : "Chargement…", "m15-rain-summary");
        if (nc && nc.slots.length) summary.add_style_class_name(nc.raining || nc.startAt ? "m15-rain-wet" : "m15-rain-dry");
        card.add_child(summary);

        let area = new St.DrawingArea({ width: 450, height: 112 });
        area.connect("repaint", a => this._paintRain(a));
        card.add_child(area);
        let src = label("Prochaine heure, par tranches de 5 min · " + (nc && nc.source ? nc.source : "Open-Meteo"), "m15-rain-source");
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
            let levels = [[0.2, "faible"], [2.5, "modérée"], [7.6, "forte"]];
            cr.setLineWidth(1);
            for (let [v, name] of levels) {
                let y = Math.round(yOf(v)) + 0.5;
                cr.setSourceRGBA(1, 1, 1, 0.10);
                cr.setDash([3, 4], 0);
                cr.moveTo(L, y); cr.lineTo(R, y); cr.stroke();
                cr.setDash([], 0);
                drawText(cr, name, R + 6, y - 7, "Sans 8", [0.56, 0.64, 0.75, 1]);
            }
            cr.setSourceRGBA(1, 1, 1, 0.25);
            cr.moveTo(L, B + 0.5); cr.lineTo(R, B + 0.5); cr.stroke();

            if (nc && nc.slots.length) {
                let t0 = nc.now;
                let xOf = t => L + (R - L) * Math.max(0, Math.min(1, (t - t0) / span));

                // repères tous les quarts d'heure
                for (let k = 0; k <= 4; k++) {
                    let x = L + (R - L) * k / 4;
                    let txt = k === 0 ? "Maint." : fmtHour(t0 + k * 900, true);
                    drawText(cr, txt, x, BAND + BAND_H + 3, "Sans 8", [0.56, 0.64, 0.75, 1], k === 0 ? "left" : k === 4 ? "right" : "center");
                    if (k > 0 && k < 4) {
                        cr.setSourceRGBA(1, 1, 1, 0.06);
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
                const COLORS = [[1, 1, 1, 0.08], [0.55, 0.82, 1, 1], [0.2, 0.5, 0.95, 1], [0.35, 0.2, 0.75, 1]];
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
                drawText(cr, "En attente des données…", (L + R) / 2, (T + B) / 2 - 8, "Sans 9", [0.56, 0.64, 0.75, 1], "center");
            }
        } catch (e) {
            global.logError(UUID + ": graphe pluie " + e);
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
        if (this._selectedDay === 0) title = "Prochaines 24 heures";
        else {
            let d = new Date(parseLocal(fc.daily.time[this._selectedDay]) * 1000);
            title = JOURS_LONG[d.getUTCDay()] + " " + d.getUTCDate() + " " + MOIS[d.getUTCMonth()] + " · heure par heure";
        }
        let card = this._card(title, this._selectedDay !== 0);
        let conf = this._ens ? this._ens[fc.daily.time[this._selectedDay]] : null;
        if (conf) {
            let line = new St.BoxLayout({ vertical: true, style: "spacing: 1px;" });
            let c = this._confidenceColor(conf.index);
            let badge = label("Confiance " + conf.index + "/5 · " + ["", "très faible", "faible", "moyenne", "bonne", "très bonne"][conf.index], "m15-conf-badge");
            badge.style = "color: rgb(" + c.map(v => Math.round(v * 255)).join(",") + ");";
            line.add_child(badge);
            let fr = v => Math.round(v) + "°";
            let txt = "Selon les scénarios : max " + fr(conf.tmax[0]) + " à " + fr(conf.tmax[1]) + ", min " + fr(conf.tmin[0]) + " à " + fr(conf.tmin[1]) +
                " · pluie dans " + Math.round(conf.pRain * 100) + " % des cas";
            let det = label(txt, "m15-conf-detail");
            det.clutter_text.line_wrap = true;
            line.add_child(det);
            card.add_child(line);
        }
        let idx = this._hourlyRange();
        this._hourIdx = idx;

        let top = new St.BoxLayout({ style: "spacing: 0;" });
        idx.forEach((i, k) => {
            let col = new St.BoxLayout({ vertical: true, style_class: "m15-hour-col" });
            let isNow = this._selectedDay === 0 && k === 0;
            let t = label(isNow ? "Maint." : fmtHour(parseLocal(fc.hourly.time[i])), "m15-hour-time" + (isNow ? " m15-hour-now" : ""));
            t.x_align = Clutter.ActorAlign.CENTER;
            col.add_child(t);
            // colonne « Maint. » : mêmes conditions que la carte actuelle (current), pas le code horaire prévu
            let info = isNow && fc.current
                ? wmoInfo(fc.current.weather_code, fc.current.is_day)
                : wmoInfo(fc.hourly.weather_code[i], fc.hourly.is_day[i]);
            let ic = this._icon(info.icon, "m15-hour-icon");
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
                if (mm >= 0.5) txt = (mm < 10 ? mm.toFixed(1).replace(".", ",") : Math.round(mm)) + "";
                if (txt) drawText(cr, txt, x, PB + 1, "Sans 7.5", [0.44, 0.82, 1, prob >= 10 || mm >= 0.5 ? 1 : 0.6], "center");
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
                drawText(cr, round(temps[k]) + "°", p[0], p[1] - 17, "Sans Bold 8.5", [1, 1, 1, 0.95], "center");
            });
        } catch (e) {
            global.logError(UUID + ": graphe horaire " + e);
        }
        cr.$dispose();
    }

    _buildDailyCard() {
        let fc = this._fc, d = fc.daily;
        let n = Math.min(16, d.time.length);
        let card = this._card("Prévisions sur 15 jours");
        let gmin = Infinity, gmax = -Infinity;
        for (let i = 0; i < n; i++) {
            if (d.temperature_2m_min[i] !== null) gmin = Math.min(gmin, d.temperature_2m_min[i]);
            if (d.temperature_2m_max[i] !== null) gmax = Math.max(gmax, d.temperature_2m_max[i]);
        }
        let list = new St.BoxLayout({ vertical: true, style_class: "m15-days" });
        let hdr = new St.BoxLayout({ style_class: "m15-day-row m15-day-hdr" });
        hdr.add_child(label("", "m15-day-name"));
        hdr.add_child(label("Jour", "m15-day-hdr-day"));
        hdr.add_child(label("Nuit", "m15-day-hdr-night"));
        list.add_child(hdr);
        for (let i = 0; i < n; i++) {
            if (d.weather_code[i] === null && d.temperature_2m_max[i] === null) continue;
            list.add_child(this._buildDayRow(i, gmin, gmax));
        }
        card.add_child(list);
        let leg = label("▮ Indice de confiance (1 à 5) : accord entre les 51 scénarios du modèle d'ensemble ECMWF (gris : non disponible). " +
            "Cliquez sur un jour pour son détail heure par heure.", "m15-legend");
        leg.clutter_text.line_wrap = true;
        card.add_child(leg);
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
        let dn = i === 0 ? "Aujourd'hui" : i === 1 ? "Demain" : JOURS[date.getUTCDay()] + " " + date.getUTCDate();
        let dl = label(dn, "");
        let wk = date.getUTCDay() === 0 || date.getUTCDay() === 6;
        if (wk && i > 1) dl.add_style_class_name("m15-day-weekend");
        nameBox.add_child(dl);
        if (i > 1) {
            let ml = label(" " + MOIS[date.getUTCMonth()], "m15-day-date");
            ml.y_align = Clutter.ActorAlign.CENTER;
            nameBox.add_child(ml);
        }
        row.add_child(nameBox);

        let info = wmoInfo(this._dayCode(i), 1);
        let ic = this._icon(info.icon, "m15-day-icon");
        ic.y_align = Clutter.ActorAlign.CENTER;
        row.add_child(ic);
        let nc = this._nightCode(i);
        let nic = nc === null ? new St.Widget({ style_class: "m15-night-icon" })
            : this._icon(wmoInfo(nc, 0).icon, "m15-night-icon");
        nic.y_align = Clutter.ActorAlign.CENTER;
        nic.opacity = 205;
        row.add_child(nic);

        let mm = d.precipitation_sum[i] || 0;
        let ptxt = mm >= 0.1 ? "💧 " + (mm < 10 ? mm.toFixed(1).replace(".", ",") : Math.round(mm)) + " mm" : "";
        let pl = label(ptxt || "—", "m15-day-precip" + (ptxt ? "" : " m15-day-precip-none"));
        pl.y_align = Clutter.ActorAlign.CENTER;
        row.add_child(pl);

        let lmin = label(round(d.temperature_2m_min[i]) + "°", "m15-day-min");
        lmin.y_align = Clutter.ActorAlign.CENTER;
        row.add_child(lmin);

        let bar = new St.DrawingArea({ width: 84, height: 10, y_align: Clutter.ActorAlign.CENTER });
        let tnow = i === 0 && fc.current ? fc.current.temperature_2m : null;
        let tmin = d.temperature_2m_min[i], tmax = d.temperature_2m_max[i];
        bar.connect("repaint", a => {
            let cr = a.get_context();
            try {
                let [W, H] = a.get_surface_size();
                cr.setSourceRGBA(1, 1, 1, 0.08);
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
            } catch (e) { global.logError(e); }
            cr.$dispose();
        });
        row.add_child(bar);

        let lmax = label(round(tmax) + "°", "m15-day-max");
        lmax.y_align = Clutter.ActorAlign.CENTER;
        row.add_child(lmax);

        row.add_child(this._confidenceWidget(this._ens ? this._ens[d.time[i]] : null));

        let wd = windDir(d.wind_direction_10m_dominant[i] || 0);
        let gust = d.wind_gusts_10m_max[i];
        let wl = label(wd.arrow + " " + round(d.wind_speed_10m_max[i]) + (gust >= 60 ? " ▲" + round(gust) : " km/h"),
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
                    if (c && k < conf.index) cr.setSourceRGBA(c[0], c[1], c[2], 1);
                    else cr.setSourceRGBA(1, 1, 1, 0.12);
                    roundedRect(cr, x, y, 4, h, 1.2);
                    cr.fill();
                }
            } catch (e) { global.logError(e); }
            cr.$dispose();
        });
        return area;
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
        item("help-about-symbolic", "À propos", () => { this._page = "about"; this._render(); });
        item("help-contents-symbolic", "Sources des données & aide", () => { this._page = "doc"; this._render(); });
        item("preferences-system-symbolic", "Paramètres de l'applet", () => { this.menu.close(false); this.configureApplet(); });
    }

    _openURL(url) {
        try { Gio.AppInfo.launch_default_for_uri(url, null); } catch (e) { global.logError(UUID + ": " + e); }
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

    _renderAboutPage() {
        let wrap = new St.BoxLayout({ vertical: true, style: "width: 1050px; spacing: 14px;" });
        let card = new St.BoxLayout({ style_class: "m15-card", style: "spacing: 22px; padding: 22px 26px;" });
        card.add_child(this._icon("partly-day", "", 110));
        let info = new St.BoxLayout({ vertical: true, style: "spacing: 6px;", x_expand: true, y_align: Clutter.ActorAlign.CENTER });
        info.add_child(label(this._meta.name || "Météo 15 jours", "m15-about-title"));
        info.add_child(label("Version " + (this._meta.version || "1.0") + " · applet Cinnamon · " + UUID, "m15-about-version"));
        // deux lignes courtes : le retour à la ligne automatique n'est pas fiable dans une rangée horizontale
        info.add_child(label("Prévisions sur 15 jours, pluie dans l'heure au quart d'heure, indice de confiance et carte de France interactive.", "m15-doc-text m15-about-desc"));
        info.add_child(label("Aucune clé d'API ni compte : seules les coordonnées du lieu affiché sont envoyées aux services de données.", "m15-doc-text m15-about-desc"));
        for (let l of info.get_children()) this._fitLabel(l);
        card.add_child(info);
        wrap.add_child(card);

        let cols = new St.BoxLayout({ style_class: "m15-columns" });
        let c1 = new St.BoxLayout({ vertical: true, style_class: "m15-col", x_expand: true });
        let c2 = new St.BoxLayout({ vertical: true, style_class: "m15-col", x_expand: true });
        c1.add_child(this._docBlock("Crédits des données", [
            "Données météo : Open-Meteo.com, sous licence CC BY 4.0.",
            "Modèles numériques : Météo-France (AROME, ARPEGE), ECMWF (IFS et ensemble ENS), DWD (ICON), NOAA (GFS).",
            "Géographie : contours des régions IGN Admin Express via france-geojson, API Découpage administratif (geo.api.gouv.fr) : Licence Ouverte 2.0 / Etalab. Recherche de lieux : GeoNames (CC BY 4.0).",
        ], ["open-meteo.com ↗", "https://open-meteo.com/"]));
        c2.add_child(this._docBlock("Conception", [
            "Icônes météo dessinées spécialement pour l'applet (SVG). Interface et graphiques rendus avec St et Cairo.",
            "Les prévisions sont fournies à titre indicatif. Pour les situations dangereuses, consultez la vigilance officielle de Météo-France.",
        ], ["vigilance.meteofrance.fr ↗", "https://vigilance.meteofrance.fr/"]));
        cols.add_child(c1);
        cols.add_child(c2);
        wrap.add_child(cols);
        this._body.add_child(wrap);
    }

    _renderDocPage() {
        let cols = new St.BoxLayout({ style_class: "m15-columns", style: "width: 1050px;" });
        let c1 = new St.BoxLayout({ vertical: true, style_class: "m15-col", x_expand: true });
        let c2 = new St.BoxLayout({ vertical: true, style_class: "m15-col", x_expand: true });
        cols.add_child(c1);
        cols.add_child(c2);
        this._body.add_child(cols);

        c1.add_child(label("SOURCES DES DONNÉES", "m15-card-title"));
        c1.add_child(this._docBlock("Prévisions 15 jours et heure par heure", [
            "API Forecast d'Open-Meteo, mode « meilleur modèle » : il combine automatiquement les modèles les plus précis pour le lieu. En France : AROME (maille 1,3 km, ~2 jours) et ARPEGE de Météo-France à courte échéance, puis ICON (DWD), IFS (ECMWF) et GFS (NOAA) au-delà.",
            "Les icônes Jour et Nuit sont calculées à partir des prévisions heure par heure, car le code journalier fourni par la source retient le pire temps des 24 h, nuit comprise.",
            "Actualisation toutes les " + this.refresh_minutes + " min (réglable).",
        ]));
        c1.add_child(this._docBlock("Pluie dans l'heure", [
            "Modèles Météo-France AROME / AROME-PI (prévision immédiate) via Open-Meteo, au pas de 15 minutes sur l'heure qui vient (bandeau de 12 cases de 5 min interpolées). Chaque valeur est le cumul du quart d'heure, converti en intensité (mm/h). Seuils : faible < 2,5 mm/h, modérée < 7,6 mm/h, forte au-delà. Pour limiter les fausses alertes, une trace isolée (0,1 mm sur un seul quart d'heure) n'est pas comptée, et la pluie n'est annoncée que si le modèle AROME HD (1,3 km) en prévoit aussi à ±15 min ; sinon le résumé indique « bruine / averse possible » et les cases du bandeau restent pâles. Ce sont des prévisions de modèle, pas une extrapolation radar comme RainToday : moins précises à très court terme.",
            "C'est une prévision de modèle, pas une animation du radar : une averse très localisée peut être décalée de quelques kilomètres ou minutes. Hors de France, l'applet bascule sur le modèle global d'Open-Meteo. Actualisation toutes les " + this.nowcast_minutes + " min.",
        ]));
        c1.add_child(this._docBlock("Indice de confiance", [
            "API Ensemble d'Open-Meteo, modèle ECMWF IFS ENS (0,25°) : 51 scénarios calculés avec des conditions de départ légèrement différentes, sur 15 jours. Plus ils concordent, plus la prévision est fiable.",
            "Score = 55 % accord sur les températures (écart-type des max et min entre scénarios) + 45 % accord sur la pluie (part de scénarios à 1 mm ou plus, 50/50 = incertain). Ramené sur une échelle de 1 à 5.",
        ]));
        c1.add_child(this._docBlock("Carte et recherche", [
            "Températures des villes : Open-Meteo. Commune sous le clic : geo.api.gouv.fr. Recherche par nom : géocodage Open-Meteo (GeoNames) ; par code postal : geo.api.gouv.fr. Contours : IGN via france-geojson.",
        ]));

        c2.add_child(label("COMMENT LIRE L'APPLET", "m15-card-title"));
        c2.add_child(this._docBlock("Panneau", [
            "Icône et température actuelles. « ☂ 14h25 » : pluie attendue à cette heure dans l'heure qui vient ; « ☔ » : il pleut. Une notification peut prévenir de l'arrivée de la pluie (réglable).",
        ]));
        c2.add_child(this._docBlock("Liste des 15 jours", [
            "Deux icônes : la journée (lever → coucher du soleil) et, plus petite, la nuit qui suit (coucher → lever du lendemain). 💧 cumul de précipitations prévu sur les 24 h.",
            "Barre de températures : position du min et du max par rapport à l'ensemble des 15 jours, couleur selon la température ; le point blanc indique la température actuelle.",
            "▮▮▮▮▮ indice de confiance (vert = fiable, orange/rouge = incertain, gris = non disponible).",
            "Vent : la flèche indique où va le vent (↗ = vent de sud-ouest). ▲ en orange : rafales de 60 km/h ou plus.",
            "Cliquez sur un jour pour son détail heure par heure, les fourchettes des scénarios et la part de scénarios pluvieux.",
        ]));
        c2.add_child(this._docBlock("Lieux et favoris", [
            "« Carte & lieux » : cliquez n'importe où sur la carte, sur une ville, ou faites une recherche. ☆ à côté du nom ajoute le lieu aux favoris ; « Favoris » les affiche avec leur météo, ✕ pour en retirer un.",
        ]));
    }

    /* ------------------------------------------------------------------ carte */

    _renderMapPage() {
        let cols = new St.BoxLayout({ style_class: "m15-columns" });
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
        frame.add_child(area);
        this._mapArea = area;
        this._mapFrame = frame;
        left.add_child(frame);
        this._mapHint = label("", "m15-map-hint");
        left.add_child(this._mapHint);
        this._updateMapHint();
        cols.add_child(left);

        // --- panneau latéral : recherche + favoris
        let side = new St.BoxLayout({ vertical: true, style_class: "m15-side" });
        side.add_child(label("RECHERCHER UN LIEU", "m15-card-title"));
        let entry = new St.Entry({ style_class: "m15-entry", hint_text: "Ville, commune, code postal…", can_focus: true, track_hover: true });
        side.add_child(entry);
        this._entry = entry;
        this._results = new St.BoxLayout({ vertical: true, style_class: "m15-list" });
        side.add_child(this._results);
        entry.clutter_text.connect("text-changed", () => this._onSearchChanged(entry.get_text()));
        entry.clutter_text.connect("activate", () => {
            if (this._searchResults && this._searchResults.length) this._chooseResult(this._searchResults[0]);
        });

        side.add_child(label("FAVORIS", "m15-card-title"));
        let favs = new St.BoxLayout({ vertical: true, style_class: "m15-list" });
        let list = this._favList();
        if (!list.length) {
            let e = label("Aucun favori pour l'instant. Cliquez sur ☆ à côté du nom pour ajouter le lieu affiché.", "m15-empty");
            e.clutter_text.line_wrap = true;
            favs.add_child(e);
        }
        for (let f of list) favs.add_child(this._placeItem(f, true));
        side.add_child(favs);
        cols.add_child(side);

        this._renderMapBadges();
        this._refreshCities(false);
        GLib.idle_add(GLib.PRIORITY_DEFAULT, () => { try { global.stage.set_key_focus(entry); } catch (e) { } return GLib.SOURCE_REMOVE; });
    }

    _updateMapHint() {
        if (!this._mapHint) return;
        if (this._mapBusy) { this._mapHint.text = "Recherche de la commune…"; return; }
        if (this._mapHover) {
            let [lon, lat] = this._proj.inv(this._mapHover[0], this._mapHover[1]);
            this._mapHint.text = "Cliquez pour les prévisions de ce point · " + lat.toFixed(2) + "° N, " + lon.toFixed(2) + "° " + (lon >= 0 ? "E" : "O");
        } else this._mapHint.text = "Cliquez n'importe où sur la carte, ou sur une ville, pour afficher ses prévisions.";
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
                let [hx, hy] = this._mapHover;
                cr.setSourceRGBA(0.31, 0.76, 0.97, 0.9);
                cr.setLineWidth(1.5);
                cr.arc(hx, hy, 7, 0, 2 * Math.PI); cr.stroke();
                cr.moveTo(hx - 12, hy); cr.lineTo(hx - 4, hy);
                cr.moveTo(hx + 4, hy); cr.lineTo(hx + 12, hy);
                cr.moveTo(hx, hy - 12); cr.lineTo(hx, hy - 4);
                cr.moveTo(hx, hy + 4); cr.lineTo(hx, hy + 12);
                cr.stroke();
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
            drawText(cr, "-5°", lx, ly - 14, "Sans 7.5", [0.7, 0.78, 0.88, 1]);
            drawText(cr, "35°", lx + lw, ly - 14, "Sans 7.5", [0.7, 0.78, 0.88, 1], "right");
            drawText(cr, "Température actuelle", lx + lw / 2, ly - 14, "Sans 7.5", [0.7, 0.78, 0.88, 1], "center");
        } catch (e) {
            global.logError(UUID + ": carte " + e);
        }
        cr.$dispose();
    }

    _renderMapBadges() {
        if (!this._mapFrame) return;
        for (let b of (this._badges || [])) b.destroy();
        this._badges = [];
        CITIES.forEach((c, k) => {
            let cur = this._cities ? this._cities[k] : null;
            let box = new St.BoxLayout({ vertical: true });
            let line = new St.BoxLayout({ style: "spacing: 1px;" });
            if (cur) {
                line.add_child(this._icon(wmoInfo(cur.weather_code, cur.is_day).icon, "m15-badge-icon"));
                let t = label(round(cur.temperature_2m) + "°", "m15-badge-temp");
                t.y_align = Clutter.ActorAlign.CENTER;
                line.add_child(t);
            } else {
                line.add_child(label("•", "m15-badge-temp"));
            }
            line.x_align = Clutter.ActorAlign.CENTER;
            box.add_child(line);
            let nl = label(c.n, "m15-badge-name");
            nl.x_align = Clutter.ActorAlign.CENTER;
            box.add_child(nl);
            let btn = new St.Button({ child: box, style_class: "m15-badge", track_hover: true });
            if (Math.abs(c.lat - this.latitude) < 0.02 && Math.abs(c.lon - this.longitude) < 0.02) btn.add_style_class_name("m15-badge-active");
            btn.connect("clicked", () => this._setLocation(c.n === "Clermont-Fd" ? "Clermont-Ferrand" : c.n, "France", c.lat, c.lon));
            this._mapFrame.add_child(btn);
            let [x, y] = this._proj.fwd(c.lon, c.lat);
            let [, nat_w] = btn.get_preferred_width(-1);
            let [, nat_h] = btn.get_preferred_height(nat_w);
            btn.set_position(Math.round(Math.max(2, Math.min(MAP_W - nat_w - 2, x - nat_w / 2))),
                Math.round(Math.max(2, Math.min(MAP_H - nat_h - 2, y - nat_h / 2))));
            this._badges.push(btn);
        });
    }

    async _pickOnMap(x, y) {
        if (this._mapBusy) return;
        let [lon, lat] = this._proj.inv(x, y);
        this._mapBusy = true;
        this._mapHover = [x, y];
        this._updateMapHint();
        // spinner à l'endroit cliqué pendant la recherche de la commune
        if (this._mapFrame) {
            let sp = makeSpinner(30, [1, 1, 1]);
            let halo = new St.Bin({ child: sp, style_class: "m15-map-spinner" });
            this._mapFrame.add_child(halo);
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
        } catch (e) { global.logError(UUID + ": géocodage inverse " + e); }
        this._mapBusy = false;
        if (!name) {
            name = "Point " + lat.toFixed(2) + "° N, " + Math.abs(lon).toFixed(2) + "° " + (lon >= 0 ? "E" : "O");
            sub = "Hors commune française";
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
        let l = label("Recherche de « " + q + " »…", "m15-searching-label");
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
                let data = await this._getJSON("https://geocoding-api.open-meteo.com/v1/search?count=8&language=fr&format=json&name=" + encodeURIComponent(q));
                results = (data.results || []).map(r => ({
                    name: r.name,
                    sub: [r.admin2 && r.admin2 !== r.name ? r.admin2 : null, r.admin1, r.country].filter(Boolean).join(", "),
                    lat: r.latitude, lon: r.longitude, cc: r.country_code,
                }));
                // villes françaises en premier
                results.sort((a, b) => (b.cc === "FR") - (a.cc === "FR"));
            }
        } catch (e) { global.logError(UUID + ": recherche " + e); }
        if (seq !== this._searchSeq || !this._results || this._page !== "map") return;
        this._searchResults = results;
        this._results.destroy_all_children();
        if (!results.length) this._results.add_child(label("Aucun résultat pour « " + q + " »", "m15-empty"));
        for (let r of results) this._results.add_child(this._placeItem(r, false));
    }

    _chooseResult(r) { this._setLocation(r.name, r.sub, r.lat, r.lon); }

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
        } catch (e) { global.logError(UUID + ": météo des favoris " + e); }
    }

    _renderFavPanel() {
        let panel = this._favPanel;
        panel.destroy_all_children();
        panel.visible = this._favOpen;
        if (!this._favOpen) return;

        // aligner le menu sur le bord gauche du bouton « Favoris »
        let [bx] = this._favBtn.get_transformed_position();
        let [sx] = this._stack.get_transformed_position();
        panel.translation_x = Math.max(0, Math.round(bx - sx));

        let list = this._favList();
        if (!list.length) {
            let e = this._para("Aucun favori pour l'instant.\nCliquez sur ☆ à côté du nom du lieu pour l'ajouter.", "m15-empty");
            e.style = "padding: 8px 10px; width: 260px;";
            panel.add_child(e);
        }
        for (let f of list) {
            let active = this._sameFav(f, { lat: this.latitude, lon: this.longitude });
            let row = new St.BoxLayout({ style_class: "m15-favmenu-row" + (active ? " m15-favmenu-active" : "") });

            let inner = new St.BoxLayout({ style: "spacing: 10px;", x_expand: true });
            let wx = this._favWx[f.lat + "," + f.lon];
            if (wx) inner.add_child(this._icon(wmoInfo(wx.weather_code, wx.is_day).icon, "m15-chip-icon"));
            else inner.add_child(new St.Icon({ icon_name: "starred-symbolic", style_class: "m15-item-star", y_align: Clutter.ActorAlign.CENTER }));
            let names = new St.BoxLayout({ vertical: true, y_align: Clutter.ActorAlign.CENTER, x_expand: true });
            let n = label(f.name, "m15-chip-name");
            names.add_child(n);
            let sb = null;
            if (f.sub) { sb = label(f.sub, "m15-chip-sub"); names.add_child(sb); }
            inner.add_child(names);
            let t = label(wx ? round(wx.temperature_2m) + "°" : "", "m15-chip-temp");
            t.y_align = Clutter.ActorAlign.CENTER;
            inner.add_child(t);

            let main = new St.Button({ child: inner, style_class: "m15-favmenu-item", track_hover: true, x_expand: true, x_fill: true });
            main.connect("clicked", () => {
                this._favOpen = false;
                this._setLocation(f.name, f.sub, f.lat, f.lon);
            });
            row.add_child(main);

            let del = new St.Button({ label: "✕", style_class: "m15-chip-del", track_hover: true, y_align: Clutter.ActorAlign.CENTER });
            del.connect("clicked", () => this._removeFavorite(f));
            row.add_child(del);
            panel.add_child(row);
            this._fitLabel(n); if (sb) this._fitLabel(sb); this._fitLabel(t);
        }

        // ajouter / retirer le lieu affiché
        panel.add_child(new St.Widget({ style_class: "m15-favmenu-sep" }));
        let fav = this._isFavorite();
        let box = new St.BoxLayout({ style: "spacing: 10px;", x_expand: true, x_align: Clutter.ActorAlign.START });
        box.add_child(new St.Icon({ icon_name: fav ? "non-starred-symbolic" : "starred-symbolic", style_class: "m15-moremenu-icon", y_align: Clutter.ActorAlign.CENTER }));
        let l = label((fav ? "Retirer « " : "Ajouter « ") + this.location_name + (fav ? " » des favoris" : " » aux favoris"), "m15-moremenu-label");
        l.y_align = Clutter.ActorAlign.CENTER;
        box.add_child(l);
        let add = new St.Button({ child: box, style_class: "m15-moremenu-item", track_hover: true, x_expand: true, x_fill: true });
        add.connect("clicked", () => this._toggleFavorite());
        panel.add_child(add);
        this._fitLabel(l);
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
    return new Meteo15Applet(metadata, orientation, panelHeight, instanceId);
}

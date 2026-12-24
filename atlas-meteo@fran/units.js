/*
 * Atlas Meteo — unités et format de l'heure.
 * Les données restent en °C, km/h, hPa, mm et mètres ; la conversion se fait à l'affichage.
 */

const WIND = {        // [facteur depuis km/h, libellé]
    kmh: [1, "km/h"], mph: [0.621371, "mph"], ms: [1 / 3.6, "m/s"], kn: [0.539957, "kn"],
};
const BEAUFORT = [1, 6, 12, 20, 29, 39, 50, 62, 75, 89, 103, 118];      // km/h, limite haute des forces 0 à 11
const PRESSURE = { hpa: [1, "hPa", 0], inhg: [0.02953, "inHg", 2], mmhg: [0.750062, "mmHg", 0] };

const ok = v => v !== null && v !== undefined && !isNaN(v);

class Units {
    // prefs : { temp, wind, pressure, distance, clock }, « auto » par défaut ; region : « FR », « US »… ; clock24 : réglage du bureau
    constructor(prefs, region, clock24) {
        let pick = (v, auto) => !v || v === "auto" ? auto : v;
        let us = ["US", "LR", "PR", "GU", "VI", "AS", "MP"].includes(region), uk = region === "GB";
        this.temp = pick(prefs.temp, us || ["BS", "BZ", "KY", "PW", "FM", "MH"].includes(region) ? "f" : "c");
        this.wind = pick(prefs.wind, us || uk ? "mph" : "kmh");
        this.pressure = pick(prefs.pressure, us ? "inhg" : "hpa");
        this.distance = pick(prefs.distance, us ? "imperial" : uk ? "uk" : "metric");
        this.h24 = pick(prefs.clock, clock24 ? "24" : "12") === "24";
        this.comma = ".";
    }

    _dec(v, n) { return v.toFixed(n).replace(".", this.comma); }

    // « 12 » ; « – » si inconnue
    t(c) {
        if (!ok(c)) return "–";
        return String(Math.round(this.temp === "f" ? c * 1.8 + 32 : c) || 0);       // « || 0 » : pas de « -0 »
    }
    get tUnit() { return this.temp === "f" ? "°F" : "°C"; }

    // vent : nombre seul, ou avec l'unité
    w(kmh) {
        if (!ok(kmh)) return "–";
        if (this.wind === "bft") {
            let f = BEAUFORT.findIndex(max => kmh < max);
            return String(f < 0 ? 12 : f);
        }
        return String(Math.round(kmh * WIND[this.wind][0]));
    }
    wu(kmh) { return this.wind === "bft" ? this.w(kmh) + " Bft" : this.w(kmh) + " " + WIND[this.wind][1]; }

    p(hpa) {
        let [f, unit, n] = PRESSURE[this.pressure];
        return this._dec(hpa * f, n) + " " + unit;
    }

    // précipitations : nombre seul, puis unité
    r(mm) {
        if (this.distance === "imperial") return mm > 0 && mm < 0.127 ? "<" + this._dec(0.01, 2) : this._dec(mm / 25.4, mm < 254 ? 2 : 1);     // jamais « 0.00 » s'il pleut
        return mm < 10 ? this._dec(mm, 1) : String(Math.round(mm));
    }
    get rUnit() { return this.distance === "imperial" ? "in" : "mm"; }

    visibility(m) {
        if (this.distance === "metric") return m >= 10000 ? "> 10 km" : this._dec(m / 1000, 1) + " km";
        let mi = m / 1609.344;
        return mi >= 6 ? "> 6 mi" : this._dec(mi, 1) + " mi";
    }
    altitude(m) { return this.distance === "imperial" ? Math.round(m * 3.28084) + " ft" : Math.round(m) + " m"; }

    // sec : heure locale du lieu, en secondes « UTC » ; sep24 : « h » en français, « : » ailleurs
    hour(sec, withMin, sep24) {
        let d = new Date(sec * 1000), h = d.getUTCHours(), m = d.getUTCMinutes(), mm = (m < 10 ? "0" : "") + m;
        if (this.h24) return withMin ? h + sep24 + mm : h + "h";
        return (h % 12 || 12) + (withMin ? ":" + mm : "") + (h < 12 ? " AM" : " PM");
    }
}

var exports_ = { Units };
if (typeof module !== "undefined") module.exports = exports_;

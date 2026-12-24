/*
 * Atlas Meteo — alertes météo officielles, sans clé :
 *  - Europe : flux Atom MeteoAlarm (EUMETNET, CC BY 4.0), zones décrites dans alertzones.json ou par polygone
 *  - Allemagne : DWD via Bright Sky ; États-Unis : National Weather Service
 *
 * Une alerte : { id, level (2 jaune, 3 orange, 4 rouge), type, title, area, start, end, text, advice, sender, url }
 */

const FEEDS = "https://feeds.meteoalarm.org/feeds/meteoalarm-legacy-atom-";
// pays (ISO A3) → [flux, préfixes des codes de zone]
const EUROPE = {
    AND: ["andorra"], AUT: ["austria", "AT"], BEL: ["belgium", "BE"], BIH: ["bosnia-herzegovina", "BA"],
    BGR: ["bulgaria", "BG"], HRV: ["croatia", "HR"], CYP: ["cyprus", "CY"], CZE: ["czechia", "CZ"],
    DNK: ["denmark", "DK"], EST: ["estonia"], FIN: ["finland", "FI"], FRA: ["france", "FR"], GRC: ["greece", "GR"],
    HUN: ["hungary", "HU"], ISL: ["iceland", "IS"], IRL: ["ireland", "IE", "EI"], ISR: ["israel"], ITA: ["italy", "IT"],
    LVA: ["latvia", "LV"], LTU: ["lithuania", "LT"], LUX: ["luxembourg"], MLT: ["malta", "MT"],
    MDA: ["moldova", "MD"], MNE: ["montenegro", "ME"], NLD: ["netherlands", "NL"], NOR: ["norway"], POL: ["poland", "PL"],
    PRT: ["portugal", "PT"], MKD: ["republic-of-north-macedonia", "MK"], ROU: ["romania", "RO"], SRB: ["serbia", "RS"],
    SVK: ["slovakia", "SK"], SVN: ["slovenia", "SI"], ESP: ["spain", "ES"], SWE: ["sweden"], CHE: ["switzerland"],
    UKR: ["ukraine"], GBR: ["united-kingdom"],
};
const US = ["USA", "PRI", "VIR", "GUM", "ASM", "MNP"];

// numéro « awareness_type » de MeteoAlarm → type d'alerte
const TYPES = {
    1: "wind", 2: "snow", 3: "storm", 4: "fog", 5: "heat", 6: "cold", 7: "coast", 8: "fire",
    9: "avalanche", 10: "rain", 11: "flood", 12: "flood", 13: "flood",
};
const WORDS = [
    [/avalanche/i, "avalanche"], [/fire|red flag/i, "fire"], [/coast|surf|tsunami|rip current|marine|gale|sturmflut/i, "coast"],
    [/snow|ice|winter|blizzard|freezing rain|schnee|glätte|glatteis|frostregen/i, "snow"],
    [/thunder|tornado|gewitter|hurricane|tropical/i, "storm"], [/flood|hochwasser/i, "flood"], [/fog|nebel/i, "fog"],
    [/heat|hitze|high.?temp/i, "heat"], [/cold|freeze|frost|chill|low.?temp/i, "cold"], [/wind|sturm|orkan|böen/i, "wind"],
    [/rain|regen/i, "rain"],
];

function guessType(text) {
    for (let [re, type] of WORDS) if (re.test(text)) return type;
    return "other";
}

function decode(s) {
    return s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
        .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'")
        .replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCodePoint(parseInt(h, 16)))
        .replace(/&#(\d+);/g, (m, d) => String.fromCodePoint(parseInt(d, 10)))
        .replace(/&amp;/g, "&").trim();
}

// Contenu de la première balise (préfixe d'espace de noms facultatif)
function tag(xml, name) {
    let m = xml.match(new RegExp("<(?:cap:)?" + name + "(?:\\s[^>]*)?>([\\s\\S]*?)</(?:cap:)?" + name + ">"));
    return m ? decode(m[1]) : "";
}

function blocks(xml, name) {
    return xml.split(new RegExp("<(?:cap:)?" + name + "[\\s>]")).slice(1).map(b => b.split(new RegExp("</(?:cap:)?" + name + ">"))[0]);
}

function values(xml) {        // [[valueName, value], …] des <geocode> ou <parameter>
    let out = [], re = /<(?:cap:)?valueName>([^<]*)<\/(?:cap:)?valueName>\s*<(?:cap:)?value>([^<]*)<\/(?:cap:)?value>/g, m;
    while ((m = re.exec(xml))) out.push([decode(m[1]), decode(m[2])]);
    return out;
}

// contour à plat ; ix/iy : position de x et y dans chaque couple
function inRing(f, x, y, ix, iy) {
    let hit = false;
    for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2)
        if ((f[i + iy] > y) !== (f[j + iy] > y) &&
            x < (f[j + ix] - f[i + ix]) * (y - f[i + iy]) / (f[j + iy] - f[i + iy]) + f[i + ix]) hit = !hit;
    return hit;
}

function ringDistance(f, x, y) {      // en degrés de latitude
    let k = Math.cos(y * Math.PI / 180), best = Infinity;
    for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) {
        let ax = (f[j] - x) * k, ay = f[j + 1] - y, dx = (f[i] - f[j]) * k, dy = f[i + 1] - f[j + 1];
        let l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l)) : 0;
        best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
    }
    return best;
}

// Codes des zones contenant le point ; à défaut (côte simplifiée) la zone la plus proche à moins de 15 km
function zoneCodes(zones, prefixes, lon, lat) {
    let own = zones.filter(z => prefixes.includes(z[0].slice(0, 2)));
    let hit = own.filter(z => z[2].some(r => inRing(r, lon, lat, 0, 1)));
    if (!hit.length) {
        let best = 0.135, near = null;
        for (let z of own) for (let r of z[2]) {
            let d = ringDistance(r, lon, lat);
            if (d < best) { best = d; near = z; }
        }
        if (near) hit = [near];
    }
    let codes = new Set();
    for (let z of hit) { codes.add(z[0]); z[1].forEach(c => codes.add(c)); }
    return codes;
}

function time(s) {
    let t = Date.parse(s);
    return isNaN(t) ? null : t / 1000;
}

function severityLevel(s) {
    return { minor: 2, moderate: 2, severe: 3, extreme: 4 }[(s || "").toLowerCase()] || 2;
}

// <info> dans la langue voulue, sinon en anglais, sinon la première
function pickInfo(infos, lang) {
    let by = l => infos.find(i => tag(i, "language").toLowerCase().startsWith(l));
    return by(lang) || by("en") || infos[0];
}

function capAlert(entry, cap, codes, lang) {
    let onset = time(tag(entry, "onset")) || time(tag(entry, "effective"));
    let area = tag(entry, "areaDesc");
    let infos = blocks(cap, "info");
    let param = (i, n) => { let v = values(i).find(q => q[0] === n); return v ? v[1] : ""; };
    // un message regroupe parfois plusieurs périodes et zones : garder celles de cette entrée
    let same = infos.filter(i => (time(tag(i, "onset")) || time(tag(i, "effective"))) === onset &&
        (tag(i, "expires") === "" || time(tag(i, "expires")) === time(tag(entry, "expires"))));
    if (same.length) infos = same;
    let mine = infos.filter(i => values(i).some(q => codes.has(q[1])));
    if (mine.length) infos = mine;
    let i = pickInfo(infos, lang) || "";
    let own = blocks(i, "area").find(a => values(a).some(q => codes.has(q[1])));
    return {
        level: parseInt(param(i, "awareness_level"), 10) || entryLevel(entry),
        type: TYPES[parseInt(param(i, "awareness_type"), 10)] || guessType(tag(entry, "event") + " " + tag(entry, "title")),
        title: tag(i, "headline") || tag(i, "event"),
        area: (own && tag(own, "areaDesc")) || area,
        text: tag(i, "description"), advice: tag(i, "instruction"),
        sender: tag(i, "senderName"), url: tag(i, "web"),
    };
}

function entryLevel(entry) {
    let m = tag(entry, "title").match(/^(Yellow|Orange|Red|Green)/i);
    return m ? { green: 1, yellow: 2, orange: 3, red: 4 }[m[1].toLowerCase()] : severityLevel(tag(entry, "severity"));
}

async function europe(ctx, feed, prefixes) {
    let codes = prefixes.length ? zoneCodes(ctx.zones(), prefixes, ctx.lon, ctx.lat) : new Set();
    let xml = await ctx.text(FEEDS + feed);
    let now = Date.now() / 1000, seen = {}, hits = [];
    for (let e of blocks(xml, "entry")) {
        if (!values(e).some(q => codes.has(q[1]))) {
            let inside = (e.match(/<(?:cap:)?polygon>[^<]*/g) || []).some(p =>
                inRing(p.slice(p.indexOf(">") + 1).trim().split(/[\s,]+/).map(Number), ctx.lon, ctx.lat, 1, 0));
            if (!inside) continue;
        }
        let end = time(tag(e, "expires"));
        if ((end && end <= now) || /cancel/i.test(tag(e, "message_type")) || !/^actual$/i.test(tag(e, "status") || "Actual")) continue;
        if (entryLevel(e) < 2) continue;
        let key = [tag(e, "event"), tag(e, "onset"), tag(e, "expires")].join("|");
        if (seen[key]) continue;
        seen[key] = true;
        hits.push(e);
    }
    // territoire hors des zones décrites (outre-mer…) : on ne sait pas, plutôt que « aucune alerte »
    if (!hits.length && prefixes.length && !codes.size) return null;
    hits.sort((a, b) => entryLevel(b) - entryLevel(a) || time(tag(a, "onset")) - time(tag(b, "onset")));
    let caps = {};
    return Promise.all(hits.slice(0, 8).map(async e => {
        let m = e.match(/type="application\/cap\+xml"[^>]*href="([^"]+)"/), href = m ? decode(m[1]) : "";
        let cap = "";
        // le détail est facultatif : sans lui, l'alerte reste affichée avec les données du flux
        if (/^https:\/\/feeds\.meteoalarm\.org\//.test(href))
            cap = await (caps[href] = caps[href] || ctx.text(href).catch(() => ""));
        let a = capAlert(e, cap, codes, ctx.lang);
        a.id = tag(e, "identifier") + "|" + tag(e, "onset");
        a.title = a.title || tag(e, "event");
        a.start = time(tag(e, "onset")) || time(tag(e, "effective"));
        a.end = time(tag(e, "expires"));
        a.source = "MeteoAlarm";
        return a;
    }));
}

async function germany(ctx) {
    let data = JSON.parse(await ctx.text("https://api.brightsky.dev/alerts?lat=" + ctx.lat.toFixed(4) + "&lon=" + ctx.lon.toFixed(4)));
    let l = ctx.lang === "de" ? "_de" : "_en", loc = data.location || {};
    return (data.alerts || []).map(a => ({
        id: a.alert_id, level: { minor: 2, moderate: 3, severe: 4, extreme: 4 }[a.severity] || 2,
        type: guessType(a.event_en + " " + a.event_de), title: a["headline" + l] || a.headline_de,
        area: loc.name || loc.district || "", start: time(a.onset || a.effective), end: time(a.expires),
        text: a["description" + l] || a.description_de || "", advice: a["instruction" + l] || "",
        sender: "Deutscher Wetterdienst", url: "https://www.dwd.de/", source: "DWD / Bright Sky",
    }));
}

async function unitedStates(ctx) {
    let data = JSON.parse(await ctx.text("https://api.weather.gov/alerts/active?point=" + ctx.lat.toFixed(4) + "," + ctx.lon.toFixed(4)));
    let unwrap = s => (s || "").replace(/([^\n])\n(?!\n|\*)/g, "$1 ");
    return (data.features || []).map(f => f.properties).filter(p => p.status === "Actual" && p.messageType !== "Cancel").map(p => ({
        id: p.id, level: severityLevel(p.severity), type: guessType(p.event), title: p.event, area: "",
        start: time(p.onset || p.effective), end: time(p.ends || p.expires), text: unwrap(p.description), advice: unwrap(p.instruction),
        sender: p.senderName, url: "https://www.weather.gov/", source: "National Weather Service",
    }));
}

/* ctx : { country (ISO A3), lon, lat, lang ("fr"), text(url) → Promise<string>, zones() → alertzones.json }
 * Renvoie null si aucune source officielle ne couvre le pays, sinon la liste triée (la plus grave d'abord). */
async function fetchAlerts(ctx) {
    let list;
    if (ctx.country === "DEU") list = await germany(ctx);
    else if (US.includes(ctx.country)) list = await unitedStates(ctx);
    else if (EUROPE[ctx.country]) list = await europe(ctx, EUROPE[ctx.country][0], EUROPE[ctx.country].slice(1));
    else return null;
    if (!list) return null;
    let now = Date.now() / 1000, out = [];
    list = list.filter(a => a.level >= 2 && (!a.end || a.end > now)).sort((a, b) => (a.start || 0) - (b.start || 0));
    for (let a of list) {          // périodes qui se suivent (un jour après l'autre) : une seule alerte
        let prev = out.find(o => o.level === a.level && o.type === a.type && o.title === a.title && o.text === a.text &&
            o.end && a.start && a.start <= o.end + 60);
        if (prev) prev.end = Math.max(prev.end, a.end || 0);
        else out.push(a);
    }
    return out.sort((a, b) => b.level - a.level || (a.start || 0) - (b.start || 0));
}

var exports_ = { fetchAlerts, zoneCodes, EUROPE };      // « var » : accessible aussi hors de Cinnamon (tests)
if (typeof module !== "undefined") module.exports = exports_;

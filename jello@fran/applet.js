/*
 * Jello — applet Cinnamon
 * Un cube de gélatine (réseau masses-ressorts) qui rebondit dans une boîte,
 * clin d'œil aux démos des stations de travail Unix des années 90.
 *  - le panneau montre le cube en miniature
 *  - clic : popup avec la simulation ; glisser l'objet = l'attraper / le lancer,
 *    glisser le fond = tourner la boîte, clic droit = tourner la caméra, molette = zoom
 */

const Applet = imports.ui.applet;
const PopupMenu = imports.ui.popupMenu;
const Slider = imports.ui.slider;
const Main = imports.ui.main;
const ByteArray = imports.byteArray;
const Settings = imports.ui.settings;
const Tooltips = imports.ui.tooltips;
const St = imports.gi.St;
const Clutter = imports.gi.Clutter;
const GLib = imports.gi.GLib;
const Cairo = imports.cairo;
const Pango = imports.gi.Pango;

const UUID = "jello@fran";

/* ---------------------------------------------------------------- traductions
 * Textes sources en anglais, entourés de _() ; traductions dans po/<langue>.po.
 * On lit nous-mêmes le .po livré avec l'applet : pas besoin de le compiler en .mo
 * (installation par simple copie), et la langue peut être forcée dans les réglages.
 * « auto » suit la langue de Cinnamon (LANGUAGE / LANG).
 */
let TR = {};
function _(s) { return TR[s] || s; }
// _("… %s … %s", a, b) : remplace les %s dans l'ordre
function _f(s, ...args) { let i = 0; return _(s).replace(/%s/g, () => args[i++]); }

function parsePo(text) {
    let map = {}, id = null, str = null, cur = null, fuzzy = false;
    let unq = q => q.replace(/\\(.)/g, (m, c) => c == "n" ? "\n" : c == "t" ? "\t" : c);
    let flush = () => { if (id && str && !fuzzy) map[id] = str; id = str = cur = null; fuzzy = false; };
    for (let line of text.split("\n")) {
        line = line.trim();
        if (line.startsWith("#,") && line.includes("fuzzy")) { flush(); fuzzy = true; continue; }
        if (line.startsWith("#") || !line) { if (!line && str !== null) flush(); continue; }
        let m = line.match(/^(msgid|msgstr)\s+"(.*)"$/);
        if (m) {
            if (m[1] == "msgid") { if (str !== null) flush(); id = unq(m[2]); cur = "id"; }
            else { str = unq(m[2]); cur = "str"; }
            continue;
        }
        m = line.match(/^"(.*)"$/);
        if (m) { if (cur == "id") id += unq(m[1]); else if (cur == "str") str += unq(m[1]); }
    }
    flush();
    return map;
}

// charge po/<langue>.po ; lang = "auto", "en", "fr"… Rend le code de la langue chargée.
function loadLanguage(dir, lang) {
    TR = {};
    let names = lang && lang != "auto" ? [lang] : GLib.get_language_names();
    for (let n of names) {
        let code = n.replace(/\..*$/, "").replace(/@.*$/, "");
        if (code == "C" || code == "POSIX") continue;
        if (code == "en" || code.startsWith("en_")) return "en";            // langue source
        for (let c of [code, code.split("_")[0]]) {
            try {
                let [ok, bytes] = GLib.file_get_contents(dir + "/po/" + c + ".po");
                if (ok) { TR = parsePo(ByteArray.toString(bytes)); return c; }
            } catch (e) {}
        }
    }
    return "en";
}

/* ======================================================================== */
/*  Simulation                                                              */
/* ======================================================================== */

const B = 3.2, TOP = 2 * B;
const BOXB = B;
const RATE = 900;             // pas de simulation par seconde
const FOV = 0.8;
const H_CUBE = 0.4;           // pas de grille de référence (cube) pour la rigidité
const SHAPE_K = 200;          // force du rappel de forme global (pour une rigidité de 1000)
const CELL_K = 600;           // force du rappel de forme de chaque cellule
const BOX_MAX_SPEED = 3.5;     // vitesse de rotation maximale de la boîte (rad/s)

function norm(a) { let l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
const LIGHT = norm([0.35, 1, 0.5]);
const BC = [0, B, 0];                       // centre de la boîte
const GY = -2.8;                            // sol fixe du monde, sous la boîte (qui tourne sans le toucher)
const AUTO_SPEED = 0.9;       // ancienne vitesse continue (rad/s), gardée pour comparaison dans les tests
const AUTO_DRIFT = 0.15;      // lente dérive pendant les pauses (rad/s), pour que la boîte ne soit jamais figée
const AUTO_PEAK = 3.0;        // vitesse de pointe d'une bascule (rad/s), sous BOX_MAX_SPEED
// axe de la rotation automatique : il se promène lentement sur toute la sphère
// (longitude qui tourne, latitude qui oscille de -70° à +70°), la boîte bascule donc dans tous les sens
function autoAxis(t) {
    let th = 0.37 * t, ph = 1.2 * Math.sin(0.21 * t);
    return [Math.cos(ph) * Math.cos(th), Math.sin(ph), Math.cos(ph) * Math.sin(th)];
}

// Rotation auto par à-coups : une pause (l'objet se pose), puis une bascule franche d'un quart ou d'un
// demi-tour autour d'un axe horizontal tiré au hasard : le sol devient paroi ou plafond, et l'objet tombe.
// Les axes horizontaux successifs, appliqués à une boîte déjà tournée, finissent par couvrir toutes les orientations.
// Rend l'angle (rad) à tourner pendant el autour de st.axis (axe monde), ou de autoAxis pendant les pauses.
function autoStep(st, el) {
    st.t += el;
    if (st.phase == "hold") {
        if (st.t >= st.T) {
            let a = Math.random() * 2 * Math.PI;
            st.axis = [Math.cos(a), (Math.random() - 0.5) * 0.4, Math.sin(a)];
            let n = Math.hypot(st.axis[0], st.axis[1], st.axis[2]);
            st.axis = st.axis.map(v => v / n);
            st.A = (Math.random() < 0.6 ? Math.PI : Math.PI / 2 * (0.85 + 0.35 * Math.random())) * (Math.random() < 0.5 ? -1 : 1);
            st.T = Math.PI * Math.abs(st.A) / (2 * AUTO_PEAK);   // profil en sinus : pointe = AUTO_PEAK
            st.phase = "flip"; st.t = 0;
        } else {
            st.axis = autoAxis(st.clock = (st.clock || 0) + el);
            return AUTO_DRIFT * el;
        }
    }
    // bascule : vitesse en demi-sinus, démarrage et arrêt en douceur ; l'intégrale vaut exactement A
    let t0 = Math.max(0, st.t - el), t1 = Math.min(st.T, st.t);
    let da = st.A / 2 * (Math.cos(Math.PI * t0 / st.T) - Math.cos(Math.PI * t1 / st.T));
    if (st.t >= st.T) { st.phase = "hold"; st.t = 0; st.T = 1.6 + 1.2 * Math.random(); }
    return da;
}

/* quaternions [x, y, z, w] */
const qmul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
                        a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const qaxis = (ax, an) => { let s = Math.sin(an / 2); return [ax[0] * s, ax[1] * s, ax[2] * s, Math.cos(an / 2)]; };
const qnorm = q => { let l = Math.hypot(q[0], q[1], q[2], q[3]) || 1; return q.map(v => v / l); };
const qconj = q => [-q[0], -q[1], -q[2], q[3]];
const qlerp = (a, b, t) => { let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3], s = d < 0 ? -1 : 1; return qnorm([0, 1, 2, 3].map(i => a[i] * (1 - t) + b[i] * s * t)); };
// matrice 3×3 (ligne par ligne) : repère de la boîte -> monde
const qmat = ([x, y, z, w]) => [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w),
                                2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w),
                                2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)];
// interpolation + matrice, écrite dans out (sans allocation : appelée ~1000 fois/s)
function qlerpMatInto(out, a, b, t) {
    let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3], s = d < 0 ? -t : t, u = 1 - t;
    let x = a[0] * u + b[0] * s, y = a[1] * u + b[1] * s, z = a[2] * u + b[2] * s, w = a[3] * u + b[3] * s;
    let l = Math.sqrt(x * x + y * y + z * z + w * w) || 1; x /= l; y /= l; z /= l; w /= l;
    out[0] = 1 - 2 * (y * y + z * z); out[1] = 2 * (x * y - z * w); out[2] = 2 * (x * z + y * w);
    out[3] = 2 * (x * y + z * w); out[4] = 1 - 2 * (x * x + z * z); out[5] = 2 * (y * z - x * w);
    out[6] = 2 * (x * z - y * w); out[7] = 2 * (y * z + x * w); out[8] = 1 - 2 * (x * x + y * y);
}
// vitesse angulaire (monde) qui fait passer de prev à cur en dt
function qomega(prev, cur, dt) {
    let d = qmul(cur, qconj(prev));
    if (d[3] < 0) d = d.map(v => -v);
    let s = Math.hypot(d[0], d[1], d[2]);
    if (s < 1e-9 || dt <= 0) return [0, 0, 0];
    let k = Math.min(2 * Math.atan2(s, d[3]) / dt, 15) / s;
    return [d[0] * k, d[1] * k, d[2] * k];
}

/* ======================================================================== */
/*  Modèles : assemblages de formes simples                                 */
/*  main : prend la couleur choisie · opaque : yeux… · deco : détail qui    */
/*  suit le mouvement sans compter dans la gélatine                         */
/* ======================================================================== */

const opt = (b, o) => Object.assign(b, o || {});
const S = (p, s, c, o) => opt({ g: "sphere", p, s: Array.isArray(s) ? s : [s, s, s], c }, o);
const CY = (p, a, c, o) => opt({ g: "cyl", p, a, c }, o);        // a = [rayon haut, rayon bas, hauteur]
const TO = (p, a, c, o) => opt({ g: "torus", p, a, c }, o);      // a = [R, r, arc]
const CA = (p, a, c, o) => opt({ g: "capsule", p, a, c }, o);    // a = [rayon, longueur]
const BX = (p, a, c, o) => opt({ g: "box", p, a, c }, o);        // a = [lx, ly, lz]
const DO = (p, s, c, o) => opt({ g: "dome", p, s, c }, o);       // demi-ellipsoïde (y ≥ 0), s = demi-axes
const BLACK = 0x111111, WHITE = 0xffffff;

function donutParts() {
    let p = [TO([0, -0.08, 0], [0.72, 0.4, Math.PI * 2], 0xe0a35c, { r: [Math.PI / 2, 0, 0] }),
             TO([0, 0.04, 0], [0.72, 0.38, Math.PI * 2], 0, { main: 1, r: [Math.PI / 2, 0, 0] })];
    let cols = [0xffffff, 0x3cc8ff, 0xffe14a, 0x7dff6a, 0xff4a4a], seed = 7;
    let rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 22; i++) {
        let a = rnd() * Math.PI * 2, d = (rnd() - 0.5) * 0.5, R = 0.72 + d, y = 0.04 + Math.sqrt(Math.max(0, 0.38 * 0.38 - d * d));
        p.push(CA([R * Math.cos(a), y, R * Math.sin(a)], [0.03, 0.1], cols[i % cols.length], { opaque: 1, deco: 1, r: [Math.PI / 2, 0, rnd() * 3] }));
    }
    return p;
}

// barre (capsule) de a à b : la capsule est le long de y, on la penche vers b - a
function ROD(a, b, rad, c, o) {
    let d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], len = Math.hypot(d[0], d[1], d[2]);
    d = d.map(v => v / len);
    return CA([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], [rad, len], c,
              opt({ r: [Math.atan2(d[2], d[1]), 0, -Math.asin(d[0])] }, o));
}

// Méduse : cloche en dôme bordée d'un bourrelet, quatre anneaux roses visibles par transparence,
// quatre bras buccaux et huit tentacules très mous (soft) qui pendent et traînent derrière elle.
// bell : partie qui pulse et pousse pour nager ; thin : chaîne de cellules garantie le long de l'axe.
function meduseParts() {
    let p = [DO([0, 0.1, 0], [0.86, 0.78, 0.86], 0, { main: 1, bell: 1 }),
             TO([0, 0.12, 0], [0.8, 0.1, Math.PI * 2], 0, { main: 1, bell: 1, r: [Math.PI / 2, 0, 0] })];
    for (let k = 0; k < 4; k++) {   // gonades en fer à cheval, la signature des méduses
        let a = Math.PI / 4 + k * Math.PI / 2;
        p.push(TO([0.27 * Math.cos(a), 0.42, 0.27 * Math.sin(a)], [0.16, 0.05, Math.PI * 1.6], 0xff3df2,
                  { opaque: 1, deco: 1, r: [Math.PI / 2, 0, a + Math.PI * 0.7] }));
    }
    p.push(S([-0.22, 0.56, 0.66], 0.075, BLACK, { opaque: 1, deco: 1 }), S([0.22, 0.56, 0.66], 0.075, BLACK, { opaque: 1, deco: 1 }));
    // bras buccaux : courts, un peu plus fermes que les tentacules
    for (let k = 0; k < 4; k++) {
        let a = k * Math.PI / 4 * 2 + Math.PI / 4, c = Math.cos(a), sn = Math.sin(a);
        p.push(ROD([0.14 * c, 0.12, 0.14 * sn], [0.24 * c, -0.5, 0.24 * sn], 0.09, 0, { main: 1, soft: 0.3, thin: 1, taper: 0.4 }));
    }
    // tentacules : longs et fins, sous le bord de la cloche ; la physique les courbe
    for (let k = 0; k < 8; k++) {
        let a = k * Math.PI / 4 + Math.PI / 8, c = Math.cos(a), sn = Math.sin(a);
        p.push(ROD([0.7 * c, 0.08, 0.7 * sn], [0.62 * c, -1.18, 0.62 * sn], 0.05, 0, { main: 1, soft: 0.05, thin: 1, taper: 0.6 }));
    }
    return p;
}

// Pikachu : corps et tête ronds, grandes oreilles pointues à bouts noirs, joues rouges,
// yeux noirs, queue en zigzag (plusieurs capsules).
function pikachuParts() {
    let p = [
        // corps
        S([0, -0.28, 0], [0.72, 0.78, 0.62], 0, { main: 1 }),
        // tête
        S([0, 0.52, 0.05], 0.52, 0, { main: 1 }),
        // oreilles (capsules inclinées)
        CA([-0.32, 1.05, 0], [0.11, 0.58], 0, { main: 1, r: [0, 0, 0.45] }),
        CA([0.32, 1.05, 0], [0.11, 0.58], 0, { main: 1, r: [0, 0, -0.45] }),
        // bouts d'oreilles noirs
        S([-0.42, 1.42, 0], 0.13, BLACK, { opaque: 1 }),
        S([0.42, 1.42, 0], 0.13, BLACK, { opaque: 1 }),
        // yeux
        S([-0.18, 0.60, 0.42], 0.09, BLACK, { opaque: 1, deco: 1 }),
        S([0.18, 0.60, 0.42], 0.09, BLACK, { opaque: 1, deco: 1 }),
        // joues rouges
        S([-0.38, 0.42, 0.32], 0.14, 0xff3333, { opaque: 1, deco: 1 }),
        S([0.38, 0.42, 0.32], 0.14, 0xff3333, { opaque: 1, deco: 1 }),
        // nez
        S([0, 0.48, 0.48], 0.035, BLACK, { opaque: 1, deco: 1 }),
        // bras
        S([-0.58, -0.05, 0.12], [0.18, 0.26, 0.16], 0, { main: 1, r: [0, 0, 0.55] }),
        S([0.58, -0.05, 0.12], [0.18, 0.26, 0.16], 0, { main: 1, r: [0, 0, -0.55] }),
        // pieds
        S([-0.28, -0.92, 0.12], [0.24, 0.16, 0.28], 0, { main: 1 }),
        S([0.28, -0.92, 0.12], [0.24, 0.16, 0.28], 0, { main: 1 }),
        // queue en zigzag (éclair)
        ROD([0.25, -0.15, -0.48], [0.65, 0.25, -0.58], 0.075, 0, { main: 1 }),
        ROD([0.65, 0.25, -0.58], [0.35, 0.55, -0.68], 0.075, 0, { main: 1 }),
        ROD([0.35, 0.55, -0.68], [0.85, 0.88, -0.72], 0.07, 0, { main: 1 }),
    ];
    return p;
}


const MODELS = [
    { id: "cube", name: "Cube", color: 0x39ff14, R: 1, h: 1 / 3, scale: 1.5, parts: [BX([0, 0, 0], [2, 2, 2], 0, { main: 1, seg: 12 })] },
    { id: "canard", name: "Duck", scale: 2, color: 0xfff000, parts: [
        S([-0.1, -0.4, 0], [0.95, 0.58, 0.72], 0, { main: 1 }),
        S([0.42, 0.42, 0], 0.47, 0, { main: 1 }),
        CY([-0.95, -0.12, 0], [0, 0.28, 0.55], 0, { main: 1, r: [0, 0, 1.0] }),
        S([0.9, 0.36, 0], [0.26, 0.09, 0.2], 0xff7a1a),
        S([0.76, 0.58, 0.2], 0.075, BLACK, { opaque: 1, deco: 1 }), S([0.76, 0.58, -0.2], 0.075, BLACK, { opaque: 1, deco: 1 })] },
    { id: "ourson", name: "Teddy", scale: 2, color: 0xff1a3c, parts: [
        S([0, -0.35, 0], [0.62, 0.7, 0.5], 0, { main: 1 }), S([0, 0.58, 0], 0.5, 0, { main: 1 }),
        S([-0.36, 0.96, 0], 0.18, 0, { main: 1 }), S([0.36, 0.96, 0], 0.18, 0, { main: 1 }),
        S([0, 0.48, 0.4], [0.2, 0.15, 0.15], 0, { main: 1 }),
        S([-0.62, -0.12, 0.05], [0.19, 0.3, 0.19], 0, { main: 1, r: [0, 0, 0.6] }), S([0.62, -0.12, 0.05], [0.19, 0.3, 0.19], 0, { main: 1, r: [0, 0, -0.6] }),
        S([-0.33, -0.98, 0.08], [0.25, 0.22, 0.28], 0, { main: 1 }), S([0.33, -0.98, 0.08], [0.25, 0.22, 0.28], 0, { main: 1 }),
        S([-0.17, 0.7, 0.43], 0.055, BLACK, { opaque: 1, deco: 1 }), S([0.17, 0.7, 0.43], 0.055, BLACK, { opaque: 1, deco: 1 }),
        S([0, 0.54, 0.55], 0.06, BLACK, { opaque: 1, deco: 1 })] },
    { id: "glouglou", name: "Glouglou", scale: 2, color: 0xb026ff, parts: [
        S([0, -0.3, 0], [0.92, 0.78, 0.82], 0, { main: 1 }),
        CA([-0.33, 0.62, 0.15], [0.1, 0.45], 0, { main: 1, r: [0, 0, 0.35] }), CA([0.33, 0.62, 0.15], [0.1, 0.45], 0, { main: 1, r: [0, 0, -0.35] }),
        S([-0.45, 0.98, 0.18], 0.22, WHITE, { opaque: 1 }), S([0.45, 0.98, 0.18], 0.22, WHITE, { opaque: 1 }),
        S([-0.46, 1.0, 0.38], 0.09, BLACK, { opaque: 1, deco: 1 }), S([0.46, 1.0, 0.38], 0.09, BLACK, { opaque: 1, deco: 1 }),
        TO([0, -0.12, 0.78], [0.28, 0.045, Math.PI], 0x2a0a3a, { opaque: 1, deco: 1, r: [-0.2, 0, Math.PI] }),
        S([-0.45, -1.0, 0.2], [0.3, 0.15, 0.36], 0, { main: 1 }), S([0.45, -1.0, 0.2], [0.3, 0.15, 0.36], 0, { main: 1 })] },
    { id: "donut", name: "Donut", scale: 2, color: 0xff1fa9, parts: donutParts() },
    { id: "pikachu", name: "Pikachu", scale: 2, color: 0xffe14a, parts: pikachuParts() },
    // swim : nage (période, part de contraction) ; drag : frein de l'eau
    { id: "meduse", name: "Jellyfish", scale: 2, h: 0.22, meshScale: 0.5, color: 0x00c8ff, drag: 2, buoy: 0.7,
      swim: { T: 1.3, D: 0.45, on: 4, off: 2, lift: 1.45, squeeze: 0.3, right: 6 }, parts: meduseParts() },
];

/* ---------- géométrie des formes ---------- */

const mul3 = (a, b) => { let o = []; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) o.push(a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j]); return o; };
function partXf(pt) {
    let [a, b, c] = pt.r || [0, 0, 0];
    let Rx = [1, 0, 0, 0, Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a)];
    let Ry = [Math.cos(b), 0, Math.sin(b), 0, 1, 0, -Math.sin(b), 0, Math.cos(b)];
    let Rz = [Math.cos(c), -Math.sin(c), 0, Math.sin(c), Math.cos(c), 0, 0, 0, 1];
    let R = mul3(mul3(Rx, Ry), Rz), s = pt.g == "sphere" || pt.g == "dome" ? pt.s : (pt.s || [1, 1, 1]), p = pt.p;
    return {
        k: Math.min(s[0], s[1], s[2]),
        fwd: (x, y, z) => { x *= s[0]; y *= s[1]; z *= s[2]; return [p[0] + R[0] * x + R[1] * y + R[2] * z, p[1] + R[3] * x + R[4] * y + R[5] * z, p[2] + R[6] * x + R[7] * y + R[8] * z]; },
        inv: (x, y, z) => { x -= p[0]; y -= p[1]; z -= p[2]; return [(R[0] * x + R[3] * y + R[6] * z) / s[0], (R[1] * x + R[4] * y + R[7] * z) / s[1], (R[2] * x + R[5] * y + R[8] * z) / s[2]]; },
    };
}

function sdfLocal(pt, x, y, z) {
    switch (pt.g) {
    case "sphere": return Math.hypot(x, y, z) - 1;
    case "dome": return Math.max(Math.hypot(x, y, z) - 1, -y);
    case "box": { let qx = Math.abs(x) - pt.a[0] / 2, qy = Math.abs(y) - pt.a[1] / 2, qz = Math.abs(z) - pt.a[2] / 2;
        return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0); }
    case "cyl": { let [rt, rb, h] = pt.a, t = Math.min(1, Math.max(0, (y + h / 2) / h)), rr = rb + (rt - rb) * t;
        let dr = Math.hypot(x, z) - rr, dy = Math.abs(y) - h / 2; return Math.hypot(Math.max(dr, 0), Math.max(dy, 0)) + Math.min(Math.max(dr, dy), 0); }
    case "torus": return Math.hypot(Math.hypot(x, y) - pt.a[0], z) - pt.a[1];
    case "capsule": { let l = pt.a[1] / 2, yy = y - Math.max(-l, Math.min(l, y)); return Math.hypot(x, yy, z) - pt.a[0]; }
    }
    return 1;
}

// maillage léger (coordonnées locales) : grilles u×v + bouchons
// finesse des modèles : taille des cellules de la grille (× h) et nombre de facettes de la surface
// finesse des modèles : 20 crans. Taille des cellules de la grille (× h) et nombre de facettes,
// interpolés par morceaux : cran 1 = grossier, cran 8 = normal (×1, ×1), cran 20 = très fin
const DETAIL_STEPS = 20, DETAIL_NORMAL = 8;
function detailLevel(i) {
    i = Math.max(1, Math.min(DETAIL_STEPS, i));
    let lerp = (a, b, t) => a + (b - a) * t;
    if (i <= DETAIL_NORMAL) { let t = (i - 1) / (DETAIL_NORMAL - 1); return { grid: lerp(1.3, 1, t), mesh: lerp(0.5, 1, t) }; }
    let t = (i - DETAIL_NORMAL) / (DETAIL_STEPS - DETAIL_NORMAL);
    return { grid: lerp(1, 0.6, t), mesh: lerp(1, 2, t) };
}

function meshLocal(pt, md = 1) {
    let V = [], T = [];
    let G = [], gid = 0;   // G : numéro de nappe de chaque sommet (pour lisser les normales sans arrondir les arêtes)
    let grid = (nu, nv, f) => {
        let base = V.length / 3; gid++;
        for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { V.push(...f(i / nu, j / nv)); G.push(gid); }
        for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
            let a = base + i + (nu + 1) * j, b = a + 1, c = a + nu + 1, d = c + 1;
            T.push(a, b, d, a, d, c);
        }
    };
    let fan = (n, y, r) => {
        let c = V.length / 3; V.push(0, y, 0); gid++; G.push(gid);
        for (let i = 0; i <= n; i++) { let t = i / n * 2 * Math.PI; V.push(r * Math.cos(t), y, r * Math.sin(t)); G.push(gid); }
        for (let i = 0; i < n; i++) T.push(c, c + 1 + i, c + 2 + i);
    };
    let small = (pt.deco && !pt.fine) || (!pt.fine && Math.max(...(pt.s || [1])) < 0.12);
    switch (pt.g) {
    case "sphere": {
        let nu = small ? 7 : Math.max(6, Math.round(md * Math.max(8, Math.min(22, 6 + 18 * Math.max(...pt.s))))), nv = small ? 4 : Math.round(nu * 0.6);
        grid(nu, nv, (u, v) => { let t = u * 2 * Math.PI, ph = v * Math.PI; return [Math.sin(ph) * Math.cos(t), Math.cos(ph), Math.sin(ph) * Math.sin(t)]; });
        break; }
    case "dome": {
        let nu = Math.max(24, Math.round(md * Math.min(30, 6 + 18 * Math.max(...pt.s)))), nv = Math.max(7, Math.round(nu * 0.3));
        grid(nu, nv, (u, v) => { let t = u * 2 * Math.PI, ph = v * Math.PI / 2; return [Math.sin(ph) * Math.cos(t), Math.cos(ph), Math.sin(ph) * Math.sin(t)]; });
        fan(nu, 0, 1);
        break; }
    case "box": {
        let n = Math.max(2, Math.round((pt.seg || 4) * md));
        for (let a = 0; a < 3; a++) for (let s of [-1, 1]) grid(n, n, (u, v) => {
            let l = [0, 0, 0]; l[a] = s * pt.a[a] / 2; l[(a + 1) % 3] = (u - 0.5) * pt.a[(a + 1) % 3]; l[(a + 2) % 3] = (v - 0.5) * pt.a[(a + 2) % 3]; return l; });
        break; }
    case "cyl": {
        let [rt, rb, h] = pt.a, nu = small ? 8 : Math.round(16 * md);
        grid(nu, small ? 1 : 3, (u, v) => { let t = u * 2 * Math.PI, r = rt + (rb - rt) * v; return [r * Math.cos(t), h / 2 - v * h, r * Math.sin(t)]; });
        if (rt > 0.01) fan(nu, h / 2, rt);
        if (rb > 0.01) fan(nu, -h / 2, rb);
        break; }
    case "torus": {
        let [R, r, arc] = pt.a;
        grid(small ? 12 : Math.max(pt.fine ? 14 : 4, Math.round(32 * md * arc / (2 * Math.PI))), small ? 5 : Math.max(6, Math.round(10 * md)), (u, v) => {
            let t = u * arc, ph = v * 2 * Math.PI; return [(R + r * Math.cos(ph)) * Math.cos(t), (R + r * Math.cos(ph)) * Math.sin(t), r * Math.sin(ph)]; });
        break; }
    case "capsule": {
        if (pt.thin) {   // tentacule : 6 côtés, des anneaux sur toute la longueur pour qu'il se courbe en douceur, effilé (taper)
            let [r, len] = pt.a, m = Math.max(2, Math.round(len / 0.12)), tp = pt.taper || 0;
            grid(6, m + 2, (u, v) => {
                let j = Math.round(v * (m + 2)), t = u * 2 * Math.PI;
                if (j == 0) return [0, len / 2 + r, 0];
                if (j == m + 2) return [0, -len / 2 - r * (1 - tp), 0];
                let w = (j - 1) / m, rr = r * (1 - tp * w);
                return [rr * Math.cos(t), len / 2 - w * len, rr * Math.sin(t)];
            });
            break;
        }
        let [r, len] = pt.a, nv = small ? 2 : 2 * Math.max(2, Math.round(4 * md));
        grid(small ? 4 : Math.round(10 * md), nv + 1, (u, v) => {
            let j = Math.round(v * (nv + 1)), up = j <= nv / 2, ph = (up ? j : j - 1) / nv * Math.PI, t = u * 2 * Math.PI;
            return [r * Math.sin(ph) * Math.cos(t), r * Math.cos(ph) + (up ? len / 2 : -len / 2), r * Math.sin(ph) * Math.sin(t)]; });
        break; }
    }
    // orientation : la normale de chaque triangle doit sortir de la forme
    let e = 1e-3, g = (x, y, z) => [sdfLocal(pt, x + e, y, z) - sdfLocal(pt, x - e, y, z), sdfLocal(pt, x, y + e, z) - sdfLocal(pt, x, y - e, z), sdfLocal(pt, x, y, z + e) - sdfLocal(pt, x, y, z - e)];
    for (let t = 0; t < T.length; t += 3) {
        let a = T[t] * 3, b = T[t + 1] * 3, c = T[t + 2] * 3;
        let ux = V[b] - V[a], uy = V[b + 1] - V[a + 1], uz = V[b + 2] - V[a + 2], vx = V[c] - V[a], vy = V[c + 1] - V[a + 1], vz = V[c + 2] - V[a + 2];
        let n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
        let gr = g((V[a] + V[b] + V[c]) / 3, (V[a + 1] + V[b + 1] + V[c + 1]) / 3, (V[a + 2] + V[b + 2] + V[c + 2]) / 3);
        if (n[0] * gr[0] + n[1] * gr[1] + n[2] * gr[2] < 0) { let k = T[t + 1]; T[t + 1] = T[t + 2]; T[t + 2] = k; }
    }
    return { V, T, G };
}

/* ======================================================================== */
/*  Gélatine : grille de masses-ressorts découpée à la forme du modèle      */
/* ======================================================================== */

class Jelly {
    constructor() {
        this.k = 900; this.c = 1.8; this.g = 10;
        this.grab = null;
        this.M = Float64Array.from([1, 0, 0, 0, 1, 0, 0, 0, 1]);   // orientation de la boîte
        this.w = new Float64Array(3);                               // sa vitesse angulaire
        this.setModel("cube");
    }

    setModel(id, detail = this.detail == null ? DETAIL_NORMAL : this.detail, keepPose = false) {
        // garder la pose : on note où se trouve l'origine du modèle et sa rotation avant de reconstruire
        let pose = keepPose && this.P && this.model && this.model.id == id ? this._pose() : null;
        if (pose) pose.old = { P: this.P.slice(), V: this.V.slice(), R0: this.R0.slice(), NP: this.NP, h: this.h };
        this.detail = detail;
        let lv = detailLevel(detail);
        let model = MODELS.find(m => m.id == id) || MODELS[0];
        this.model = model;
        let R = model.R || 1.25, n = Math.max(3, Math.round(2 * R / ((model.h || 0.25) * lv.grid))), h = 2 * R / n, np1 = n + 1;
        let sc = model.scale || 1;                 // la forme est construite à taille 1 puis agrandie
        this.h = h * sc;
        this.kMul = H_CUBE / h * sc * (model.stiff || 1);   // rigidité : même déformation relative quelle que soit la taille (stiff : modèle plus raide)
        let solid = model.parts.filter(p => !p.deco).map(p => ({ p, x: partXf(p) }));
        let sdf = (x, y, z) => { let d = 1e9; for (let s of solid) { let l = s.x.inv(x, y, z); d = Math.min(d, sdfLocal(s.p, l[0], l[1], l[2]) * s.x.k); } return d; };

        // cellules de la grille qui touchent la forme
        let keep = new Uint8Array(n * n * n), cells = [];
        for (let k = 0; k < n; k++) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++)
            if (sdf(-R + (i + .5) * h, -R + (j + .5) * h, -R + (k + .5) * h) < 0.3 * h) { keep[i + n * (j + n * k)] = 1; cells.push([i, j, k]); }
        // parties fines (thin : tentacules) : plus minces qu'une cellule, elles pourraient tomber entre les centres.
        // On garde toutes les cellules traversées par leur axe, en passant d'une cellule à la suivante
        // par une face (un axe à la fois) : la chaîne reste solide, sans charnière sur une arête ou un coin.
        let cl = v => Math.min(n - 1, Math.max(0, Math.floor((v + R) / h)));
        let keepCell = (i, j, k) => { let g = i + n * (j + n * k); if (!keep[g]) { keep[g] = 1; cells.push([i, j, k]); } };
        for (let sp of solid) if (sp.p.thin && sp.p.g == "capsule") {
            let L = sp.p.a[1] / 2, e0 = sp.x.fwd(0, -L, 0), e1 = sp.x.fwd(0, L, 0);
            let steps = Math.ceil(Math.hypot(e1[0] - e0[0], e1[1] - e0[1], e1[2] - e0[2]) / (h / 4)), prev = null;
            for (let q = 0; q <= steps; q++) {
                let t = q / steps, c = [cl(e0[0] + (e1[0] - e0[0]) * t), cl(e0[1] + (e1[1] - e0[1]) * t), cl(e0[2] + (e1[2] - e0[2]) * t)];
                if (!prev) { prev = c; keepCell(c[0], c[1], c[2]); continue; }
                for (let ax = 0; ax < 3; ax++) if (prev[ax] != c[ax]) { prev[ax] = c[ax]; keepCell(prev[0], prev[1], prev[2]); }
            }
        }

        // particules = coins des cellules gardées ; ressorts entre les coins de chaque cellule
        let pid = new Int32Array(np1 * np1 * np1).fill(-1), pos = [];
        let gid = (i, j, k) => i + np1 * (j + np1 * k);
        let corner = (i, j, k) => { let g = gid(i, j, k); if (pid[g] < 0) { pid[g] = pos.length / 3; pos.push(-R + i * h, -R + j * h, -R + k * h); } return pid[g]; };
        let springs = new Map(), str = [];
        let addS = (a, b, len, structural) => { let key = a < b ? a * 1e6 + b : b * 1e6 + a; if (springs.has(key)) return; springs.set(key, [a, b, len, structural]); };
        let cellIds = [];
        for (let [i, j, k] of cells) {
            let c = []; for (let d = 0; d < 8; d++) c.push([i + (d & 1), j + (d >> 1 & 1), k + (d >> 2 & 1)]);
            let ids = c.map(q => corner(q[0], q[1], q[2]));
            cellIds.push(...ids);
            for (let a = 0; a < 8; a++) for (let b = a + 1; b < 8; b++) {
                let dx = c[a][0] - c[b][0], dy = c[a][1] - c[b][1], dz = c[a][2] - c[b][2];
                addS(ids[a], ids[b], h * Math.hypot(dx, dy, dz), Math.abs(dx) + Math.abs(dy) + Math.abs(dz) == 1);
            }
        }
        for (let k = 0; k < np1; k++) for (let j = 0; j < np1; j++) for (let i = 0; i < np1; i++) {
            let a = pid[gid(i, j, k)]; if (a < 0) continue;
            for (let [di, dj, dk] of [[2, 0, 0], [0, 2, 0], [0, 0, 2]]) {
                if (i + di > n || j + dj > n || k + dk > n) continue;
                let m = pid[gid(i + di / 2, j + dj / 2, k + dk / 2)], b = pid[gid(i + di, j + dj, k + dk)];
                if (m >= 0 && b >= 0) addS(a, b, 2 * h, false);
            }
        }
        this.NP = pos.length / 3;
        this.R0 = Float64Array.from(pos.map(v => v * sc));
        // rigidité par partie (soft) et cloche (bell) : chaque particule prend celles de la partie la plus proche
        this.pk = new Float64Array(this.NP).fill(1); this.bw = new Uint8Array(this.NP); this.nb = 0;
        if (solid.some(sp => sp.p.soft || sp.p.bell)) for (let i = 0; i < this.NP; i++) {
            let x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2], best = null, bd = 1e9;
            for (let sp of solid) { let l = sp.x.inv(x, y, z), d = sdfLocal(sp.p, l[0], l[1], l[2]) * sp.x.k; if (d < bd) { bd = d; best = sp.p; } }
            this.pk[i] = best.soft || 1;
            if (best.bell) { this.bw[i] = 1; this.nb++; }
        }
        // marge de chaque particule : de combien elle dépasse de la vraie surface (coins de grille hors de la forme).
        // Elle peut entrer d'autant dans la paroi : c'est la surface visible qui touche, pas la grille.
        this.pm = new Float64Array(this.NP);
        for (let i = 0; i < this.NP; i++)
            this.pm[i] = Math.min(0.9 * h, Math.max(0, sdf(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]))) * sc;
        this.cellIds = Int32Array.from(cellIds);
        this.nc = cells.length;
        // rigidité de chaque cellule : celle de son coin le plus mou
        this.ck = new Float64Array(this.nc);
        for (let c = 0; c < this.nc; c++) { let m = 1; for (let d = 0; d < 8; d++) m = Math.min(m, this.pk[cellIds[c * 8 + d]]); this.ck[c] = m; }
        this.cq = new Float64Array(this.nc * 4);   // rotation courante de chaque cellule
        this.P = new Float64Array(this.NP * 3); this.V = new Float64Array(this.NP * 3); this.F = new Float64Array(this.NP * 3);
        let all = [...springs.values()];
        this.sa = Int32Array.from(all.map(s => s[0])); this.sb = Int32Array.from(all.map(s => s[1])); this.sr = Float64Array.from(all.map(s => s[2] * sc));
        this.sk = Float64Array.from(all.map(s => Math.min(this.pk[s[0]], this.pk[s[1]])));   // rigidité de chaque ressort
        let st = []; all.forEach((s, i) => { if (s[3]) st.push(i); });
        this.structural = Int32Array.from(st);

        // maillage : chaque sommet suit les 8 coins de sa cellule (interpolation trilinéaire)
        let verts = [], tris = [], triPart = [], slot = [], slotKey = new Map();
        model.parts.forEach((pt, pi) => {
            let m = meshLocal(pt, lv.mesh * (model.meshScale || 1)), x = partXf(pt), base = verts.length / 3;
            for (let q = 0; q < m.V.length; q += 3) {
                let w = x.fwd(m.V[q], m.V[q + 1], m.V[q + 2]);
                verts.push(...w);
                let key = pi + "/" + m.G[q / 3] + "/" + w.map(v => Math.round(v * 1e4)).join(",");
                if (!slotKey.has(key)) slotKey.set(key, slotKey.size);
                slot.push(slotKey.get(key));
            }
            for (let t = 0; t < m.T.length; t += 3) { tris.push(base + m.T[t], base + m.T[t + 1], base + m.T[t + 2]); triPart.push(pi); }
        });
        let nv = verts.length / 3;
        this.nv = nv; this.tris = Int32Array.from(tris); this.triPart = Int32Array.from(triPart);
        this.nSlot = Int32Array.from(slot); this.VN = new Float64Array(slotKey.size * 3);   // normales lissées
        this.vIdx = new Int32Array(nv * 8); this.vW = new Float64Array(nv * 8);
        this.VP = new Float64Array(nv * 3);
        let nearest = (x, y, z) => {
            let cl = v => Math.min(n - 1, Math.max(0, Math.floor((v + R) / h)));
            let ci = cl(x), cj = cl(y), ck = cl(z);
            if (keep[ci + n * (cj + n * ck)]) return [ci, cj, ck];
            let best = cells[0], bd = 1e9;
            for (let c of cells) { let d = (-R + (c[0] + .5) * h - x) ** 2 + (-R + (c[1] + .5) * h - y) ** 2 + (-R + (c[2] + .5) * h - z) ** 2; if (d < bd) { bd = d; best = c; } }
            return best;
        };
        for (let q = 0; q < nv; q++) {
            let x = verts[q * 3], y = verts[q * 3 + 1], z = verts[q * 3 + 2], [ci, cj, ck] = nearest(x, y, z);
            let u = (x + R) / h - ci, w = (y + R) / h - cj, t = (z + R) / h - ck;
            for (let d = 0; d < 8; d++) {
                let a = d & 1, b = d >> 1 & 1, c = d >> 2 & 1;
                this.vIdx[q * 8 + d] = pid[gid(ci + a, cj + b, ck + c)];
                this.vW[q * 8 + d] = (a ? u : 1 - u) * (b ? w : 1 - w) * (c ? t : 1 - t);
            }
        }
        // sommets de contact avec les parois : toute la surface visible, décorations comprises (yeux, vermicelles)
        this.skin = Int32Array.from([...new Set(this.tris)]);
        // tampons de rendu, alloués une fois par modèle
        this.nt = this.tris.length / 3;
        this.SX = new Float64Array(this.NP); this.SY = new Float64Array(this.NP); this.SD = new Float64Array(this.NP);
        this.VX = new Float64Array(nv); this.VY = new Float64Array(nv); this.VD = new Float64Array(nv);
        this.order = new Int32Array(this.nt); this.depth = new Float64Array(this.nt);
        // forme de repos centrée, pour le rappel de forme
        // poids de chaque particule dans le rappel global (soft²) : les tentacules ne sont presque pas
        // ramenés à leur pose de repos, ils pendent librement ; la cloche, elle, garde sa forme
        this.sw = Float64Array.from(this.pk, v => v * v);
        let c0 = [0, 0, 0], sws = 0;
        for (let i = 0; i < this.NP; i++) sws += this.sw[i];
        for (let i = 0; i < this.NP; i++) for (let k = 0; k < 3; k++) c0[k] += this.R0[i * 3 + k] * this.sw[i] / sws;
        this.swSum = sws;
        this.swimT = 0;
        this.Q0 = new Float64Array(this.NP * 3);
        for (let i = 0; i < this.NP; i++) for (let k = 0; k < 3; k++) this.Q0[i * 3 + k] = this.R0[i * 3 + k] - c0[k];
        this.rq = Float64Array.from([0, 0, 0, 1]);
        this.bucket = new Int32Array(2049);
        this.facing = new Int8Array(this.tris.length / 3);   // fil de fer : 1 = face vers nous
        this.shx = new Float64Array(3); this.shy = new Float64Array(3);
        let hex = c => [(c >> 16 & 255) / 255, (c >> 8 & 255) / 255, (c & 255) / 255];
        this.partCol = model.parts.map(pt => hex(pt.c || 0));
        this.grab = null;
        if (pose) this._transfer(pose); else this.drop();
    }

    // pose actuelle : rotation globale (rappel de forme) et position de l'origine du modèle
    _pose() {
        let q = Array.from(this.rq), [cx, cy, cz] = this.centroid(), R0 = this.R0, NP = this.NP;
        let ox = 0, oy = 0, oz = 0;
        for (let n = 0; n < NP * 3; n += 3) { ox += R0[n]; oy += R0[n + 1]; oz += R0[n + 2]; }
        let m = qmat(q), c0 = [ox / NP, oy / NP, oz / NP];
        let rc = [m[0] * c0[0] + m[1] * c0[1] + m[2] * c0[2], m[3] * c0[0] + m[4] * c0[1] + m[5] * c0[2], m[6] * c0[0] + m[7] * c0[1] + m[8] * c0[2]];
        return { q, o: [cx - rc[0], cy - rc[1], cz - rc[2]] };
    }

    // reprend l'état de l'ancienne grille : chaque nouvelle particule prend la position (déformation comprise)
    // et la vitesse que lui prédisent ses voisines de l'ancienne grille, au repos à moins de 1,8 cellule
    _transfer(pose) {
        this.kick();
        let { q, old } = pose, m = qmat(q), { P, V, R0 } = this, oR = old.R0, oP = old.P, oV = old.V;
        for (let i = 0; i < this.nc * 4; i += 4) this.cq.set(q, i);
        this.rq.set(q);
        let rad = 1.8 * old.h, rad2 = rad * rad;
        for (let n = 0; n < this.NP * 3; n += 3) {
            let x = R0[n], y = R0[n + 1], z = R0[n + 2];
            let sw = 0, px = 0, py = 0, pz = 0, vx = 0, vy = 0, vz = 0, best = -1, bd = 1e9;
            for (let j = 0; j < old.NP * 3; j += 3) {
                let dx = x - oR[j], dy = y - oR[j + 1], dz = z - oR[j + 2], d2 = dx * dx + dy * dy + dz * dz;
                if (d2 < bd) { bd = d2; best = j; }
                if (d2 > rad2) continue;
                let w = 1 / (d2 + 1e-4);
                // position prédite par la voisine : sa position + l'écart au repos, tourné
                px += w * (oP[j] + m[0] * dx + m[1] * dy + m[2] * dz);
                py += w * (oP[j + 1] + m[3] * dx + m[4] * dy + m[5] * dz);
                pz += w * (oP[j + 2] + m[6] * dx + m[7] * dy + m[8] * dz);
                vx += w * oV[j]; vy += w * oV[j + 1]; vz += w * oV[j + 2];
                sw += w;
            }
            if (sw == 0) {   // aucune voisine proche : la plus proche
                let j = best, dx = x - oR[j], dy = y - oR[j + 1], dz = z - oR[j + 2];
                px = oP[j] + m[0] * dx + m[1] * dy + m[2] * dz; py = oP[j + 1] + m[3] * dx + m[4] * dy + m[5] * dz;
                pz = oP[j + 2] + m[6] * dx + m[7] * dy + m[8] * dz; vx = oV[j]; vy = oV[j + 1]; vz = oV[j + 2]; sw = 1;
            } else { px /= sw; py /= sw; pz /= sw; vx /= sw; vy /= sw; vz /= sw; }
            P[n] = px; P[n + 1] = py; P[n + 2] = pz;
            V[n] = vx; V[n + 1] = vy; V[n + 2] = vz;
        }
    }

    // place la forme de repos avec cette pose, immobile
    _place(pose) {
        let { q, o } = pose, m = qmat(q), { P, V, R0 } = this;
        for (let i = 0; i < this.nc * 4; i += 4) this.cq.set(q, i);
        this.rq.set(q);
        for (let n = 0; n < this.NP * 3; n += 3) {
            let x = R0[n], y = R0[n + 1], z = R0[n + 2];
            P[n] = o[0] + m[0] * x + m[1] * y + m[2] * z;
            P[n + 1] = o[1] + m[3] * x + m[4] * y + m[5] * z;
            P[n + 2] = o[2] + m[6] * x + m[7] * y + m[8] * z;
            V[n] = V[n + 1] = V[n + 2] = 0;
        }
    }

    // positions courantes des sommets du maillage
    updateVerts() {
        let { P, VP, vIdx, vW } = this;
        for (let q = 0; q < this.nv; q++) {
            let x = 0, y = 0, z = 0;
            for (let d = 0; d < 8; d++) { let i = vIdx[q * 8 + d] * 3, w = vW[q * 8 + d]; x += P[i] * w; y += P[i + 1] * w; z += P[i + 2] * w; }
            VP[q * 3] = x; VP[q * 3 + 1] = y; VP[q * 3 + 2] = z;
        }
    }

    drop() {
        this.kick();
        let ax = Math.random() - .5, ay = Math.random() - .5, az = Math.random() - .5;
        [ax, ay, az] = norm([ax, ay, az]);
        let an = 0.3 + Math.random() * 0.6, c = Math.cos(an), s = Math.sin(an), t = 1 - c;
        let M = [t * ax * ax + c, t * ax * ay - s * az, t * ax * az + s * ay,
                 t * ax * ay + s * az, t * ay * ay + c, t * ay * az - s * ax,
                 t * ax * az - s * ay, t * ay * az + s * ax, t * az * az + c];
        let { P, V, R0 } = this, sh = Math.sin(an / 2), ch = Math.cos(an / 2);
        for (let i = 0; i < this.nc * 4; i += 4) { this.cq[i] = ax * sh; this.cq[i + 1] = ay * sh; this.cq[i + 2] = az * sh; this.cq[i + 3] = ch; }
        if (this.rq) this.rq.set([ax * sh, ay * sh, az * sh, ch]);
        for (let n = 0; n < this.NP * 3; n += 3) {
            let x = R0[n], y = R0[n + 1], z = R0[n + 2];
            P[n] = BC[0] + M[0] * x + M[1] * y + M[2] * z;
            P[n + 1] = BC[1] + M[3] * x + M[4] * y + M[5] * z;
            P[n + 2] = BC[2] + M[6] * x + M[7] * y + M[8] * z;
            V[n] = V[n + 1] = V[n + 2] = 0;
        }
    }

    centroid() {
        let x = 0, y = 0, z = 0, P = this.P, NP = this.NP;
        for (let n = 0; n < NP * 3; n += 3) { x += P[n]; y += P[n + 1]; z += P[n + 2]; }
        return [x / NP, y / NP, z / NP];
    }

    // réveil de la veille (lâcher, secouer, changement de modèle ou de finesse, réglages)
    kick() { this.awake = true; }

    // Veille : toutes les 0,5 s on mesure le plus grand déplacement d'une particule.
    // Presque immobile (< 0,06) : freinage doux pour finir de se poser. Immobile (< 0,008) : sommeil.
    restCheck(el) {
        // le tampon suit la taille du modèle (un changement de modèle ou de finesse change le nombre de particules)
        if (!this.snap || this.snap.length != this.P.length) { this.snap = Float64Array.from(this.P); this.restT = 0; }
        if (this.awake) { this.awake = false; this.calm = false; this.asleep = false; this.restT = 0; this.snap.set(this.P); }
        if (this.calm) { let f = Math.max(0, 1 - 3 * el), V = this.V; for (let i = 0; i < V.length; i++) V[i] *= f; }
        this.restT = (this.restT || 0) + el;
        if (this.restT < 0.5) return;
        this.restT = 0;
        let P = this.P, S = this.snap, m = 0;
        for (let i = 0; i < P.length; i++) { let d = Math.abs(P[i] - S[i]); if (d > m) m = d; }
        S.set(P);
        if (m < 0.008 && this.calm) { this.asleep = true; this.V.fill(0); }
        this.calm = m < 0.06;
    }

    shake() {
        this.kick();
        let C = this.centroid(), P = this.P, V = this.V;
        let vx = (Math.random() - .5) * 6, vz = (Math.random() - .5) * 6, vy = 6 + Math.random() * 4;
        let w = [(Math.random() - .5) * 8, (Math.random() - .5) * 8, (Math.random() - .5) * 8];
        for (let n = 0; n < this.NP * 3; n += 3) {
            let rx = P[n] - C[0], ry = P[n + 1] - C[1], rz = P[n + 2] - C[2];
            V[n] += vx + w[1] * rz - w[2] * ry;
            V[n + 1] += vy + w[2] * rx - w[0] * rz;
            V[n + 2] += vz + w[0] * ry - w[1] * rx;
        }
    }

    step(dt) {
        let { P, V, F, sa, sb, sr, sk, c } = this, NP3 = this.NP * 3;
        let k = this.k * this.kMul;
        F.fill(0);
        let gy = this.g * (1 - (this.model.buoy || 0));      // buoy : poussée d'Archimède (méduse presque aussi légère que l'eau)
        for (let n = 1; n < NP3; n += 3) F[n] -= gy;
        for (let s = 0, ns = sa.length; s < ns; s++) {
            let a = sa[s] * 3, b = sb[s] * 3;
            let dx = P[b] - P[a], dy = P[b + 1] - P[a + 1], dz = P[b + 2] - P[a + 2];
            let L = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
            dx /= L; dy /= L; dz /= L;
            let vr = (V[b] - V[a]) * dx + (V[b + 1] - V[a + 1]) * dy + (V[b + 2] - V[a + 2]) * dz;
            let f = k * sk[s] * (L - sr[s]) + c * vr;
            F[a] += f * dx; F[a + 1] += f * dy; F[a + 2] += f * dz;
            F[b] -= f * dx; F[b + 1] -= f * dy; F[b + 2] -= f * dz;
        }
        this._shapeMatch(k);
        this._cellMatch(k);
        if (this.swimming && this.model.swim && this.nb) this._swim(dt);
        let g = this.grab;
        // la main tire assez fort pour soulever tout l'objet (poids réparti sur les quelques points saisis)
        let kg = g ? 90 + 3 * this.g * this.NP / Math.max(1, g.ids.length) : 0, cg = Math.sqrt(kg);
        if (g) for (let i = 0; i < g.ids.length; i++) {
            let n = g.ids[i] * 3;
            for (let q = 0; q < 3; q++) F[n + q] += kg * (g.T[q] + g.off[i * 3 + q] - P[n + q]) - cg * V[n + q];
        }
        let air = 1 - (0.05 + (this.model.drag || 0)) * dt;   // drag : la méduse « nage » dans l'eau
        for (let n = 0; n < NP3; n += 3) {
            V[n] = (V[n] + F[n] * dt) * air; V[n + 1] = (V[n + 1] + F[n + 1] * dt) * air; V[n + 2] = (V[n + 2] + F[n + 2] * dt) * air;
            P[n] += V[n] * dt; P[n + 1] += V[n + 1] * dt; P[n + 2] += V[n + 2] * dt;
            this._collide(n);
        }
        this._collideSkin();
    }

    // Nage (méduse) : la cloche se contracte en rythme (forces vers son axe), et chaque contraction
    // la pousse le long de son axe ; un couple doux la remet tête en haut. Les tentacules ne reçoivent
    // rien : tirés par la cloche, ils traînent derrière elle. Poussée moyenne un peu supérieure au poids :
    // elle monte doucement, et retombe dès qu'elle est à l'envers ou que la nage s'arrête. Sans allocation.
    _swim(dt) {
        let P = this.P, F = this.F, bw = this.bw, q = this.rq, sm = this.model.swim, NP = this.NP;
        // salves : sm.on battements, puis sm.off battements de repos pendant lesquels elle coule doucement
        this.swimT = (this.swimT + dt) % (sm.T * (sm.on + sm.off));
        let beat = Math.floor(this.swimT / sm.T), ph = this.swimT / sm.T - beat;
        let pulse = beat < sm.on && ph < sm.D ? Math.sin(Math.PI * ph / sm.D) : 0;
        // axe de la cloche : colonne y de la rotation globale
        let x = q[0], y = q[1], z = q[2], w = q[3];
        let ux = 2 * (x * y - z * w), uy = 1 - 2 * (x * x + z * z), uz = 2 * (y * z + x * w);
        let cx = 0, cy = 0, cz = 0;
        for (let i = 0, n = 0; i < NP; i++, n += 3) if (bw[i]) { cx += P[n]; cy += P[n + 1]; cz += P[n + 2]; }
        cx /= this.nb; cy /= this.nb; cz /= this.nb;
        // poussée : en moyenne sm.lift × le poids apparent de toute la méduse, portée par la seule cloche
        let thr = pulse * sm.lift * this.g * (1 - (this.model.buoy || 0)) * NP / this.nb / (sm.D * 2 / Math.PI);
        let kc = pulse * sm.squeeze * CELL_K * this.k * this.kMul / 1000;     // contraction, à l'échelle de la rigidité
        // redressement : rotation autour de u × (0, 1, 0), plus forte quand la cloche penche
        let rx = -uz, rz = ux, kr = sm.right;
        for (let i = 0, n = 0; i < NP; i++, n += 3) {
            if (!bw[i]) continue;
            let dx = P[n] - cx, dy = P[n + 1] - cy, dz = P[n + 2] - cz, a = dx * ux + dy * uy + dz * uz;
            let px = dx - a * ux, py = dy - a * uy, pz = dz - a * uz;      // écart à l'axe
            F[n] += thr * ux - kc * px + kr * (-rz * dy);
            F[n + 1] += thr * uy - kc * py + kr * (rz * dx - rx * dz);
            F[n + 2] += thr * uz - kc * pz + kr * (rx * dy);
        }
    }

    // contact de la surface visible : un sommet qui sort de la boîte est ramené sur la paroi,
    // la correction (position et vitesse) est répartie sur les 8 particules qui le portent
    _collideSkin() {
        let P = this.P, V = this.V, M = this.M, w = this.w, vIdx = this.vIdx, vW = this.vW, skin = this.skin;
        const MU = 0.5, RE = 0;   // sans rebond : sinon chaque pas relance de petites vibrations qui ne s'éteignent jamais
        for (let si = 0; si < skin.length; si++) {
            let q8 = skin[si] * 8, x = 0, y = 0, z = 0;
            for (let d = 0; d < 8; d++) { let i = vIdx[q8 + d] * 3, wt = vW[q8 + d]; x += P[i] * wt; y += P[i + 1] * wt; z += P[i + 2] * wt; }
            let rx = x - BC[0], ry = y - BC[1], rz = z - BC[2];
            let lx = M[0] * rx + M[3] * ry + M[6] * rz, ly = M[1] * rx + M[4] * ry + M[7] * rz, lz = M[2] * rx + M[5] * ry + M[8] * rz;
            if (lx >= -B && lx <= B && ly >= -B && ly <= B && lz >= -B && lz <= B) continue;
            // vitesse du sommet relative à la paroi, dans le repère de la boîte
            let vx = 0, vy = 0, vz = 0, s2 = 0;
            for (let d = 0; d < 8; d++) { let i = vIdx[q8 + d] * 3, wt = vW[q8 + d]; vx += V[i] * wt; vy += V[i + 1] * wt; vz += V[i + 2] * wt; s2 += wt * wt; }
            vx -= w[1] * rz - w[2] * ry; vy -= w[2] * rx - w[0] * rz; vz -= w[0] * ry - w[1] * rx;
            let ux = M[0] * vx + M[3] * vy + M[6] * vz, uy = M[1] * vx + M[4] * vy + M[7] * vz, uz = M[2] * vx + M[5] * vy + M[8] * vz;
            let ox = lx, oy = ly, oz = lz, vx0 = ux, vy0 = uy, vz0 = uz, j, t, f;
            if (lx < -B || lx > B) {
                let sg = lx < -B ? -1 : 1; lx = sg * B; j = 0;
                if (ux * sg > 0) { j = (1 + RE) * Math.abs(ux); ux *= -RE; }
                t = Math.hypot(uy, uz); f = t > 1e-9 ? Math.max(0, 1 - MU * j / t) : 0; uy *= f; uz *= f;
            }
            if (ly < -B || ly > B) {
                let sg = ly < -B ? -1 : 1; ly = sg * B; j = 0;
                if (uy * sg > 0) { j = (1 + RE) * Math.abs(uy); uy *= -RE; }
                t = Math.hypot(ux, uz); f = t > 1e-9 ? Math.max(0, 1 - MU * j / t) : 0; ux *= f; uz *= f;
            }
            if (lz < -B || lz > B) {
                let sg = lz < -B ? -1 : 1; lz = sg * B; j = 0;
                if (uz * sg > 0) { j = (1 + RE) * Math.abs(uz); uz *= -RE; }
                t = Math.hypot(ux, uy); f = t > 1e-9 ? Math.max(0, 1 - MU * j / t) : 0; ux *= f; uy *= f;
            }
            // corrections dans le repère du monde, réparties au prorata des poids
            let dlx = lx - ox, dly = ly - oy, dlz = lz - oz, dux = ux - vx0, duy = uy - vy0, duz = uz - vz0;
            let px = M[0] * dlx + M[1] * dly + M[2] * dlz, py = M[3] * dlx + M[4] * dly + M[5] * dlz, pz = M[6] * dlx + M[7] * dly + M[8] * dlz;
            let qx = M[0] * dux + M[1] * duy + M[2] * duz, qy = M[3] * dux + M[4] * duy + M[5] * duz, qz = M[6] * dux + M[7] * duy + M[8] * duz;
            for (let d = 0; d < 8; d++) {
                let i = vIdx[q8 + d] * 3, a = vW[q8 + d] / s2;
                P[i] += a * px; P[i + 1] += a * py; P[i + 2] += a * pz;
                V[i] += a * qx; V[i + 1] += a * qy; V[i + 2] += a * qz;
            }
        }
    }

    // Rappel de forme (« shape matching ») : on cherche la rotation qui colle le mieux
    // à la forme actuelle et on tire chaque particule vers sa place dans la forme de
    // repos ainsi tournée. Une rotation ne peut pas être un retournement : un objet
    // emmêlé ou retourné par une rotation trop rapide de la boîte revient toujours.
    _shapeMatch(k) {
        let P = this.P, F = this.F, Q0 = this.Q0, NP = this.NP, q = this.rq, sw = this.sw;
        let cx = 0, cy = 0, cz = 0;
        for (let n = 0, i = 0; n < NP * 3; n += 3, i++) { let w = sw[i]; cx += P[n] * w; cy += P[n + 1] * w; cz += P[n + 2] * w; }
        cx /= this.swSum; cy /= this.swSum; cz /= this.swSum;
        // A = Σ w (p - c) q0ᵀ
        let a00 = 0, a01 = 0, a02 = 0, a10 = 0, a11 = 0, a12 = 0, a20 = 0, a21 = 0, a22 = 0;
        for (let n = 0, i = 0; n < NP * 3; n += 3, i++) {
            let w = sw[i], px = (P[n] - cx) * w, py = (P[n + 1] - cy) * w, pz = (P[n + 2] - cz) * w, qx = Q0[n], qy = Q0[n + 1], qz = Q0[n + 2];
            a00 += px * qx; a01 += px * qy; a02 += px * qz;
            a10 += py * qx; a11 += py * qy; a12 += py * qz;
            a20 += pz * qx; a21 += pz * qy; a22 += pz * qz;
        }
        // rotation extraite de A (Müller et al. 2016), en partant de la précédente
        let x = q[0], y = q[1], z = q[2], w = q[3], r00, r01, r02, r10, r11, r12, r20, r21, r22;
        for (let it = 0; it < 3; it++) {
            r00 = 1 - 2 * (y * y + z * z); r01 = 2 * (x * y - z * w); r02 = 2 * (x * z + y * w);
            r10 = 2 * (x * y + z * w); r11 = 1 - 2 * (x * x + z * z); r12 = 2 * (y * z - x * w);
            r20 = 2 * (x * z - y * w); r21 = 2 * (y * z + x * w); r22 = 1 - 2 * (x * x + y * y);
            // ω = Σ colonne(R) × colonne(A) / |Σ colonne(R) · colonne(A)|
            let ox = (r10 * a20 - r20 * a10) + (r11 * a21 - r21 * a11) + (r12 * a22 - r22 * a12);
            let oy = (r20 * a00 - r00 * a20) + (r21 * a01 - r01 * a21) + (r22 * a02 - r02 * a22);
            let oz = (r00 * a10 - r10 * a00) + (r01 * a11 - r11 * a01) + (r02 * a12 - r12 * a02);
            let den = Math.abs(r00 * a00 + r10 * a10 + r20 * a20 + r01 * a01 + r11 * a11 + r21 * a21 + r02 * a02 + r12 * a12 + r22 * a22) + 1e-9;
            ox /= den; oy /= den; oz /= den;
            let an = Math.sqrt(ox * ox + oy * oy + oz * oz);
            if (an < 1e-9) break;
            let sh = Math.sin(an / 2) / an, dx = ox * sh, dy = oy * sh, dz = oz * sh, dw = Math.cos(an / 2);
            let nx = dw * x + dx * w + dy * z - dz * y, ny = dw * y - dx * z + dy * w + dz * x;
            let nz = dw * z + dx * y - dy * x + dz * w, nw = dw * w - dx * x - dy * y - dz * z;
            let l = Math.sqrt(nx * nx + ny * ny + nz * nz + nw * nw); x = nx / l; y = ny / l; z = nz / l; w = nw / l;
        }
        q[0] = x; q[1] = y; q[2] = z; q[3] = w;
        r00 = 1 - 2 * (y * y + z * z); r01 = 2 * (x * y - z * w); r02 = 2 * (x * z + y * w);
        r10 = 2 * (x * y + z * w); r11 = 1 - 2 * (x * x + z * z); r12 = 2 * (y * z - x * w);
        r20 = 2 * (x * z - y * w); r21 = 2 * (y * z + x * w); r22 = 1 - 2 * (x * x + y * y);
        let ks0 = SHAPE_K * k / 1000;
        for (let n = 0, i = 0; n < NP * 3; n += 3, i++) {
            let qx = Q0[n], qy = Q0[n + 1], qz = Q0[n + 2], ks = ks0 * sw[i];
            F[n] += ks * (cx + r00 * qx + r01 * qy + r02 * qz - P[n]);
            F[n + 1] += ks * (cy + r10 * qx + r11 * qy + r12 * qz - P[n + 1]);
            F[n + 2] += ks * (cz + r20 * qx + r21 * qy + r22 * qz - P[n + 2]);
        }
    }

    // Même rappel, cellule par cellule : chaque petit cube de la grille garde sa forme
    // et ne peut plus se plier « à l'envers » quand la boîte tourne vite.
    // Toutes les cellules ont la même forme de repos (coins à ±h/2), d'où un calcul léger.
    _cellMatch(k) {
        // plancher proportionnel à la gravité : même très molle, la gelée ne reste pas froissée (cellules retournées)
        let P = this.P, F = this.F, ids = this.cellIds, cq = this.cq, hh = this.h / 2;
        let ks0 = CELL_K / 1000, kmin = 8 * this.g * (1 - (this.model.buoy || 0)) * this.kMul, ckk = this.ck;   // poids apparent
        for (let c = 0; c < this.nc; c++) {
            let o = c * 8, ks = ks0 * Math.max(k * ckk[c], kmin);
            // centre et A = Σ p sᵀ (s = signes du coin) ; le centre s'annule dans A car Σ s = 0
            let cx = 0, cy = 0, cz = 0, a00 = 0, a01 = 0, a02 = 0, a10 = 0, a11 = 0, a12 = 0, a20 = 0, a21 = 0, a22 = 0;
            for (let d = 0; d < 8; d++) {
                let n = ids[o + d] * 3, px = P[n], py = P[n + 1], pz = P[n + 2];
                let sx = (d & 1) ? 1 : -1, sy = (d & 2) ? 1 : -1, sz = (d & 4) ? 1 : -1;
                cx += px; cy += py; cz += pz;
                a00 += px * sx; a01 += px * sy; a02 += px * sz;
                a10 += py * sx; a11 += py * sy; a12 += py * sz;
                a20 += pz * sx; a21 += pz * sy; a22 += pz * sz;
            }
            cx /= 8; cy /= 8; cz /= 8;
            let qi = c * 4, x = cq[qi], y = cq[qi + 1], z = cq[qi + 2], w = cq[qi + 3];
            let r00, r01, r02, r10, r11, r12, r20, r21, r22;
            for (let it = 0; it < 2; it++) {
                r00 = 1 - 2 * (y * y + z * z); r01 = 2 * (x * y - z * w); r02 = 2 * (x * z + y * w);
                r10 = 2 * (x * y + z * w); r11 = 1 - 2 * (x * x + z * z); r12 = 2 * (y * z - x * w);
                r20 = 2 * (x * z - y * w); r21 = 2 * (y * z + x * w); r22 = 1 - 2 * (x * x + y * y);
                let ox = (r10 * a20 - r20 * a10) + (r11 * a21 - r21 * a11) + (r12 * a22 - r22 * a12);
                let oy = (r20 * a00 - r00 * a20) + (r21 * a01 - r01 * a21) + (r22 * a02 - r02 * a22);
                let oz = (r00 * a10 - r10 * a00) + (r01 * a11 - r11 * a01) + (r02 * a12 - r12 * a02);
                let den = Math.abs(r00 * a00 + r10 * a10 + r20 * a20 + r01 * a01 + r11 * a11 + r21 * a21 + r02 * a02 + r12 * a12 + r22 * a22) + 1e-9;
                ox /= den; oy /= den; oz /= den;
                let an = Math.sqrt(ox * ox + oy * oy + oz * oz);
                if (an < 1e-7) break;
                let sh = Math.sin(an / 2) / an, dx = ox * sh, dy = oy * sh, dz = oz * sh, dw = Math.cos(an / 2);
                let nx = dw * x + dx * w + dy * z - dz * y, ny = dw * y - dx * z + dy * w + dz * x;
                let nz = dw * z + dx * y - dy * x + dz * w, nw = dw * w - dx * x - dy * y - dz * z;
                let l = Math.sqrt(nx * nx + ny * ny + nz * nz + nw * nw); x = nx / l; y = ny / l; z = nz / l; w = nw / l;
            }
            cq[qi] = x; cq[qi + 1] = y; cq[qi + 2] = z; cq[qi + 3] = w;
            r00 = 1 - 2 * (y * y + z * z); r01 = 2 * (x * y - z * w); r02 = 2 * (x * z + y * w);
            r10 = 2 * (x * y + z * w); r11 = 1 - 2 * (x * x + z * z); r12 = 2 * (y * z - x * w);
            r20 = 2 * (x * z - y * w); r21 = 2 * (y * z + x * w); r22 = 1 - 2 * (x * x + y * y);
            for (let d = 0; d < 8; d++) {
                let n = ids[o + d] * 3;
                let sx = (d & 1) ? hh : -hh, sy = (d & 2) ? hh : -hh, sz = (d & 4) ? hh : -hh;
                F[n] += ks * (cx + r00 * sx + r01 * sy + r02 * sz - P[n]);
                F[n + 1] += ks * (cy + r10 * sx + r11 * sy + r12 * sz - P[n + 1]);
                F[n + 2] += ks * (cz + r20 * sx + r21 * sy + r22 * sz - P[n + 2]);
            }
        }
    }

    // parois de la boîte (qui peut tourner) : on travaille dans son repère,
    // avec la vitesse relative à la paroi pour que les parois entraînent la gélatine
    _collide(n) {
        let P = this.P, V = this.V, M = this.M, w = this.w;
        let rx = P[n] - BC[0], ry = P[n + 1] - BC[1], rz = P[n + 2] - BC[2];
        let lx = M[0] * rx + M[3] * ry + M[6] * rz, ly = M[1] * rx + M[4] * ry + M[7] * rz, lz = M[2] * rx + M[5] * ry + M[8] * rz;
        const B = BOXB + this.pm[n / 3];   // une particule hors de la vraie surface peut entrer d'autant dans la paroi
        if (lx >= -B && lx <= B && ly >= -B && ly <= B && lz >= -B && lz <= B) return;
        let vx = V[n] - (w[1] * rz - w[2] * ry), vy = V[n + 1] - (w[2] * rx - w[0] * rz), vz = V[n + 2] - (w[0] * ry - w[1] * rx);
        let ux = M[0] * vx + M[3] * vy + M[6] * vz, uy = M[1] * vx + M[4] * vy + M[7] * vz, uz = M[2] * vx + M[5] * vy + M[8] * vz;
        // frottement sec (Coulomb) : la vitesse le long de la paroi diminue d'au plus MU × le choc normal.
        // Sans appui (paroi verticale effleurée), pas de frottement : l'objet glisse et tombe.
        const MU = 0.5, RE = 0.2;
        let j, t, f;
        if (lx < -B || lx > B) {
            let s = lx < -B ? -1 : 1; lx = s * B; j = 0;
            if (ux * s > 0) { j = (1 + RE) * Math.abs(ux); ux *= -RE; }
            t = Math.hypot(uy, uz); f = t > 1e-9 ? Math.max(0, 1 - MU * j / t) : 0; uy *= f; uz *= f;
        }
        if (ly < -B || ly > B) {
            let s = ly < -B ? -1 : 1; ly = s * B; j = 0;
            if (uy * s > 0) { j = (1 + RE) * Math.abs(uy); uy *= -RE; }
            t = Math.hypot(ux, uz); f = t > 1e-9 ? Math.max(0, 1 - MU * j / t) : 0; ux *= f; uz *= f;
        }
        if (lz < -B || lz > B) {
            let s = lz < -B ? -1 : 1; lz = s * B; j = 0;
            if (uz * s > 0) { j = (1 + RE) * Math.abs(uz); uz *= -RE; }
            t = Math.hypot(ux, uy); f = t > 1e-9 ? Math.max(0, 1 - MU * j / t) : 0; ux *= f; uy *= f;
        }
        rx = M[0] * lx + M[1] * ly + M[2] * lz; ry = M[3] * lx + M[4] * ly + M[5] * lz; rz = M[6] * lx + M[7] * ly + M[8] * lz;
        P[n] = BC[0] + rx; P[n + 1] = BC[1] + ry; P[n + 2] = BC[2] + rz;
        V[n] = M[0] * ux + M[1] * uy + M[2] * uz + (w[1] * rz - w[2] * ry);
        V[n + 1] = M[3] * ux + M[4] * uy + M[5] * uz + (w[2] * rx - w[0] * rz);
        V[n + 2] = M[6] * ux + M[7] * uy + M[8] * uz + (w[0] * ry - w[1] * rx);
    }

    // rotation rigide du contenu avec la boîte (utilisée en pause)
    rotateWith(D) {
        let { P, V } = this;
        for (let n = 0; n < this.NP * 3; n += 3) {
            let x = P[n] - BC[0], y = P[n + 1] - BC[1], z = P[n + 2] - BC[2];
            P[n] = BC[0] + D[0] * x + D[1] * y + D[2] * z; P[n + 1] = BC[1] + D[3] * x + D[4] * y + D[5] * z; P[n + 2] = BC[2] + D[6] * x + D[7] * y + D[8] * z;
            x = V[n]; y = V[n + 1]; z = V[n + 2];
            V[n] = D[0] * x + D[1] * y + D[2] * z; V[n + 1] = D[3] * x + D[4] * y + D[5] * z; V[n + 2] = D[6] * x + D[7] * y + D[8] * z;
        }
    }
}

/* ======================================================================== */
/*  Rendu Cairo                                                             */
/* ======================================================================== */

function makeCamera(yaw, pitch, dist, tgt, W, H, focal) {
    let e = [tgt[0] + dist * Math.cos(pitch) * Math.sin(yaw), tgt[1] + dist * Math.sin(pitch), tgt[2] + dist * Math.cos(pitch) * Math.cos(yaw)];
    let f = norm([tgt[0] - e[0], tgt[1] - e[1], tgt[2] - e[2]]);
    let r = norm([f[1] * 0 - f[2] * 1, f[2] * 0 - f[0] * 0, f[0] * 1 - f[1] * 0]); // f × (0,1,0)
    let u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
    let cam = { e, f, r, u, W, H, focal };
    cam.proj = (x, y, z) => {
        let dx = x - e[0], dy = y - e[1], dz = z - e[2];
        let d = Math.max(0.05, dx * f[0] + dy * f[1] + dz * f[2]);
        return [W / 2 + (dx * r[0] + dy * r[1] + dz * r[2]) / d * focal, H / 2 - (dx * u[0] + dy * u[1] + dz * u[2]) / d * focal, d];
    };
    // version sans allocation : résultat dans cam.px, cam.py, cam.pd
    cam.projTo = (x, y, z) => {
        let dx = x - e[0], dy = y - e[1], dz = z - e[2];
        let d = Math.max(0.05, dx * f[0] + dy * f[1] + dz * f[2]);
        cam.px = W / 2 + (dx * r[0] + dy * r[1] + dz * r[2]) / d * focal; cam.py = H / 2 - (dx * u[0] + dy * u[1] + dz * u[2]) / d * focal; cam.pd = d;
    };
    cam.unproj = (sx, sy, d) => {
        let a = (sx - W / 2) / focal * d, b = -(sy - H / 2) / focal * d;
        return [0, 1, 2].map(q => e[q] + f[q] * d + r[q] * a + u[q] * b);
    };
    return cam;
}

function poly(cr, pts) {
    cr.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) cr.lineTo(pts[i][0], pts[i][1]);
    cr.closePath();
}

function drawScene(cr, sim, cam, o) {
    // Aucune allocation par sommet ni par triangle : le ramasse-miettes de Cinnamon
    // bloque l'affichage de tout le bureau s'il doit tourner en permanence.
    let P = sim.P, W = cam.W, H = cam.H, NP = sim.NP;
    let ex = cam.e[0], ey = cam.e[1], ez = cam.e[2], fx = cam.f[0], fy = cam.f[1], fz = cam.f[2];
    let rx = cam.r[0], ry = cam.r[1], rz = cam.r[2], ux = cam.u[0], uy = cam.u[1], uz = cam.u[2], foc = cam.focal;
    let parts = sim.model.parts, partCol = sim.partCol, mc = o.color;
    for (let i = 0; i < parts.length; i++) if (parts[i].main) partCol[i] = mc;
    let Lx = LIGHT[0], Ly = LIGHT[1], Lz = LIGHT[2];

    // projection des particules (sélection à la souris, ressorts)
    let SX = sim.SX, SY = sim.SY, SD = sim.SD;
    for (let n = 0; n < NP; n++) {
        let dx = P[n * 3] - ex, dy = P[n * 3 + 1] - ey, dz = P[n * 3 + 2] - ez;
        let d = Math.max(0.05, dx * fx + dy * fy + dz * fz);
        SX[n] = W / 2 + (dx * rx + dy * ry + dz * rz) / d * foc; SY[n] = H / 2 - (dx * ux + dy * uy + dz * uz) / d * foc; SD[n] = d;
    }
    cam.SX = SX; cam.SY = SY; cam.SD = SD;

    // projection des sommets du maillage
    sim.updateVerts();
    let VPw = sim.VP, nv = sim.nv, tris = sim.tris, triPart = sim.triPart, nt = sim.nt;
    let VX = sim.VX, VY = sim.VY, VD = sim.VD;
    for (let q = 0; q < nv; q++) {
        let dx = VPw[q * 3] - ex, dy = VPw[q * 3 + 1] - ey, dz = VPw[q * 3 + 2] - ez;
        let d = Math.max(0.05, dx * fx + dy * fy + dz * fz);
        VX[q] = W / 2 + (dx * rx + dy * ry + dz * rz) / d * foc; VY[q] = H / 2 - (dx * ux + dy * uy + dz * uz) / d * foc; VD[q] = d;
    }

    if (!o.mini) {
        // fond
        let bg = new Cairo.LinearGradient(0, 0, 0, H);
        bg.addColorStopRGB(0, 0.05, 0.06, 0.13);
        bg.addColorStopRGB(1, 0.015, 0.02, 0.05);
        cr.setSource(bg); cr.paint();

        // sol fixe du monde (uni) : le repère ne tourne pas avec la boîte
        cam.projTo(0, GY, 0);
        let gcx = cam.px, gcy = cam.py, gr = 0;
        for (let i = 0; i < 64; i++) {
            let a = i / 64 * 2 * Math.PI;
            cam.projTo(11 * Math.cos(a), GY, 11 * Math.sin(a));
            if (i == 0) cr.moveTo(cam.px, cam.py); else cr.lineTo(cam.px, cam.py);
            gr = Math.max(gr, Math.hypot(cam.px - gcx, cam.py - gcy));
        }
        cr.closePath();
        let grad = new Cairo.RadialGradient(gcx, gcy, 0, gcx, gcy, gr);
        grad.addColorStopRGBA(0, 0.15, 0.16, 0.27, 1);
        grad.addColorStopRGBA(1, 0.05, 0.06, 0.13, 0);
        cr.setSource(grad);
        cr.fill();
        // léger damier fixe sur le sol (cases claires seulement), estompé vers le bord
        const TILE = 1.6;
        for (let i = -7; i < 7; i++) for (let j = -7; j < 7; j++) {
            if ((i + j) & 1) continue;
            let x0 = i * TILE, z0 = j * TILE, x1 = x0 + TILE, z1 = z0 + TILE;
            if (Math.hypot(x0 + TILE / 2, z0 + TILE / 2) > 10.5) continue;
            cam.projTo(x0, GY, z0); cr.moveTo(cam.px, cam.py);
            cam.projTo(x1, GY, z0); cr.lineTo(cam.px, cam.py);
            cam.projTo(x1, GY, z1); cr.lineTo(cam.px, cam.py);
            cam.projTo(x0, GY, z1); cr.lineTo(cam.px, cam.py);
            cr.closePath();
        }
        let cgrad = new Cairo.RadialGradient(gcx, gcy, 0, gcx, gcy, gr);
        cgrad.addColorStopRGBA(0, 0.6, 0.65, 1, 0.07);
        cgrad.addColorStopRGBA(1, 0.6, 0.65, 1, 0);
        cr.setSource(cgrad);
        cr.fill();

        // ombre de l'objet : un seul tracé, triangles tous orientés pareil => union
        let shx = sim.shx, shy = sim.shy;
        for (let t = 0; t < nt; t++) {
            if (parts[triPart[t]].deco) continue;
            for (let k = 0; k < 3; k++) {
                let i = tris[t * 3 + k] * 3, s = (VPw[i + 1] - GY) / Ly;
                let dx = VPw[i] - Lx * s - ex, dy = GY - ey, dz = VPw[i + 2] - Lz * s - ez;
                let d = Math.max(0.05, dx * fx + dy * fy + dz * fz);
                shx[k] = W / 2 + (dx * rx + dy * ry + dz * rz) / d * foc; shy[k] = H / 2 - (dx * ux + dy * uy + dz * uz) / d * foc;
            }
            let ccw = (shx[1] - shx[0]) * (shy[2] - shy[0]) - (shy[1] - shy[0]) * (shx[2] - shx[0]) >= 0;
            cr.moveTo(shx[0], shy[0]);
            if (ccw) { cr.lineTo(shx[1], shy[1]); cr.lineTo(shx[2], shy[2]); } else { cr.lineTo(shx[2], shy[2]); cr.lineTo(shx[1], shy[1]); }
            cr.closePath();
        }
        cr.setFillRule(Cairo.FillRule.WINDING);
        cr.setSourceRGBA(0, 0, 0, 0.45);
        if (o.mini) cr.fill();
        else {
            cr.fillPreserve();
            // caustique : la gélatine translucide concentre la lumière en une tache colorée au cœur de son ombre,
            // plus vive quand l'objet est près du sol
            let cxw = 0, cyw = 0, czw = 0, nvv = sim.nv;
            for (let i = 0; i < nvv * 3; i += 3) { cxw += VPw[i]; cyw += VPw[i + 1]; czw += VPw[i + 2]; }
            cxw /= nvv; cyw /= nvv; czw /= nvv;
            let s = (cyw - GY) / Ly, rad = 0.45 * (sim.model.R || 1.25) * (sim.model.scale || 1);
            cam.projTo(cxw - Lx * s, GY, czw - Lz * s);
            let gx = cam.px, gy = cam.py;
            cam.projTo(cxw - Lx * s + rad, GY, czw - Lz * s);
            let gr = Math.max(4, Math.hypot(cam.px - gx, cam.py - gy));
            let hgt = Math.max(0, cyw - GY), glow = 0.55 / (1 + 0.25 * hgt);
            let cg = new Cairo.RadialGradient(gx, gy, 0, gx, gy, gr);
            cg.addColorStopRGBA(0, Math.min(1, mc[0] * 1.3 + 0.15), Math.min(1, mc[1] * 1.3 + 0.15), Math.min(1, mc[2] * 1.3 + 0.15), glow);
            cg.addColorStopRGBA(0.55, mc[0], mc[1], mc[2], glow * 0.35);
            cg.addColorStopRGBA(1, mc[0], mc[1], mc[2], 0);
            cr.setSource(cg);
            cr.fill();
        }
        cr.setLineWidth(1.5);
        cr.setSourceRGBA(0, 0, 0, 0.35);
        let E = boxEdgesInto(sim.M);
        for (let i = 0; i < 72; i += 3) {
            let t = (E[i + 1] - GY) / Ly;
            cam.projTo(E[i] - Lx * t, GY, E[i + 2] - Lz * t);
            if (i % 6 == 0) cr.moveTo(cam.px, cam.py); else cr.lineTo(cam.px, cam.py);
        }
        cr.stroke();

        // parois du fond (voile très léger), puis arêtes arrière ; l'avant est tracé après l'objet
        fillWalls(cr, cam, sim.M, false);
        strokeEdges(cr, cam, sim.M, false);
    }

    // ressorts internes
    if (o.springs) {
        cr.setLineWidth(o.mini ? 0.5 : 1);
        cr.setSourceRGBA(1, 1, 1, 0.25);
        let st = sim.structural;
        for (let i = 0; i < st.length; i++) {
            let a = sim.sa[st[i]], b = sim.sb[st[i]];
            cr.moveTo(SX[a], SY[a]); cr.lineTo(SX[b], SY[b]);
        }
        cr.stroke();
    }

    // fil de fer : on regroupe les traits par partie et par côté (2 appels par partie au lieu d'un par triangle)
    if (o.wire) {
        let fc = sim.facing;
        for (let t = 0; t < nt; t++) {
            let a = tris[t * 3] * 3, b = tris[t * 3 + 1] * 3, c = tris[t * 3 + 2] * 3;
            let ax = VPw[b] - VPw[a], ay = VPw[b + 1] - VPw[a + 1], az = VPw[b + 2] - VPw[a + 2];
            let bx = VPw[c] - VPw[a], by = VPw[c + 1] - VPw[a + 1], bz = VPw[c + 2] - VPw[a + 2];
            let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
            fc[t] = nx * (ex - VPw[a]) + ny * (ey - VPw[a + 1]) + nz * (ez - VPw[a + 2]) > 0 ? 1 : 0;
        }
        cr.setLineWidth(o.mini ? 0.5 : 0.8);
        for (let side = 0; side < 2; side++) for (let pi = 0; pi < parts.length; pi++) {
            if (side == 0 && parts[pi].opaque) continue;
            let any = false;
            for (let t = 0; t < nt; t++) {
                if (triPart[t] != pi || fc[t] != side) continue;
                let i0 = tris[t * 3], i1 = tris[t * 3 + 1], i2 = tris[t * 3 + 2];
                cr.moveTo(VX[i0], VY[i0]); cr.lineTo(VX[i1], VY[i1]); cr.lineTo(VX[i2], VY[i2]); cr.closePath();
                any = true;
            }
            if (!any) continue;
            let col = partCol[pi];
            cr.setSourceRGBA(col[0], col[1], col[2], side ? 0.9 : 0.25);
            cr.stroke();
        }
        if (!o.mini) { fillWalls(cr, cam, sim.M, true); strokeEdges(cr, cam, sim.M, true); }
        return;
    }

    // triangles triés du plus lointain au plus proche (transparence par l'algorithme du peintre)
    let order = sim.order, depth = sim.depth, cnt = sim.bucket, NB = cnt.length - 1, dmin = 1e9, dmax = -1e9;
    for (let t = 0; t < nt; t++) {
        let d = VD[tris[t * 3]] + VD[tris[t * 3 + 1]] + VD[tris[t * 3 + 2]];
        depth[t] = d; if (d < dmin) dmin = d; if (d > dmax) dmax = d;
    }
    let sc = (NB - 1) / Math.max(1e-6, dmax - dmin);
    cnt.fill(0);
    for (let t = 0; t < nt; t++) cnt[1 + ((dmax - depth[t]) * sc | 0)]++;   // le plus lointain d'abord
    for (let i = 1; i <= NB; i++) cnt[i] += cnt[i - 1];
    for (let t = 0; t < nt; t++) order[cnt[(dmax - depth[t]) * sc | 0]++] = t;

    // normales lissées : somme des normales (pondérées par l'aire) des triangles autour de chaque sommet
    let VN = sim.VN, ns = sim.nSlot;
    VN.fill(0);
    for (let t = 0; t < nt; t++) {
        let a = tris[t * 3] * 3, b = tris[t * 3 + 1] * 3, c = tris[t * 3 + 2] * 3;
        let ax = VPw[b] - VPw[a], ay = VPw[b + 1] - VPw[a + 1], az = VPw[b + 2] - VPw[a + 2];
        let bx = VPw[c] - VPw[a], by = VPw[c + 1] - VPw[a + 1], bz = VPw[c + 2] - VPw[a + 2];
        let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
        for (let k = 0; k < 3; k++) { let s3 = ns[tris[t * 3 + k]] * 3; VN[s3] += nx; VN[s3 + 1] += ny; VN[s3 + 2] += nz; }
    }

    cr.setLineWidth(o.mini ? 0.5 : 0.8);
    cr.setLineJoin(Cairo.LineJoin.ROUND);
    for (let oi = 0; oi < nt; oi++) {
        let t = order[oi];
        let i0 = tris[t * 3], i1 = tris[t * 3 + 1], i2 = tris[t * 3 + 2];
        let a = i0 * 3, b = i1 * 3, c = i2 * 3;
        let ax = VPw[b] - VPw[a], ay = VPw[b + 1] - VPw[a + 1], az = VPw[b + 2] - VPw[a + 2];
        let bx = VPw[c] - VPw[a], by = VPw[c + 1] - VPw[a + 1], bz = VPw[c + 2] - VPw[a + 2];
        let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx, nl = Math.sqrt(nx * nx + ny * ny + nz * nz);
        if (nl < 1e-9) continue;
        nx /= nl; ny /= nl; nz /= nl;
        let vx = ex - (VPw[a] + VPw[b] + VPw[c]) / 3, vy = ey - (VPw[a + 1] + VPw[b + 1] + VPw[c + 1]) / 3, vz = ez - (VPw[a + 2] + VPw[b + 2] + VPw[c + 2]) / 3;
        let vl = Math.sqrt(vx * vx + vy * vy + vz * vz) || 1; vx /= vl; vy /= vl; vz /= vl;
        let fa = nx * vx + ny * vy + nz * vz;
        let pi = triPart[t], pt = parts[pi], col = partCol[pi];
        if (pt.opaque && fa < 0) continue;
        // éclairage avec la normale lissée (moyenne des normales des trois sommets) : plus de facettes visibles
        {
            let s0 = ns[i0] * 3, s1 = ns[i1] * 3, s2 = ns[i2] * 3;
            let mx = VN[s0] + VN[s1] + VN[s2], my = VN[s0 + 1] + VN[s1 + 1] + VN[s2 + 1], mz = VN[s0 + 2] + VN[s1 + 2] + VN[s2 + 2];
            let ml = Math.sqrt(mx * mx + my * my + mz * mz);
            if (ml > 1e-12) { nx = mx / ml; ny = my / ml; nz = mz / ml; }
            if (fa < 0) { nx = -nx; ny = -ny; nz = -nz; }
            let sf = nx * vx + ny * vy + nz * vz;            // incidence lissée (reflet, Fresnel)
            fa = fa < 0 ? -Math.abs(sf) : Math.abs(sf);
        }

        cr.moveTo(VX[i0], VY[i0]); cr.lineTo(VX[i1], VY[i1]); cr.lineTo(VX[i2], VY[i2]); cr.closePath();
        if (o.wire) {
            cr.setSourceRGBA(col[0], col[1], col[2], fa > 0 ? 0.9 : 0.25);
            cr.stroke();
            continue;
        }
        let k, al, spec = 0, dl = nx * Lx + ny * Ly + nz * Lz;
        if (fa < 0) {                                   // face intérieure, vue à travers la gélatine
            k = 0.45 + 0.35 * Math.max(0, -dl); al = 0.5;
        } else {
            let fr = (1 - fa) * (1 - fa);
            k = pt.opaque ? 0.5 + 0.6 * Math.max(0, dl) : 0.62 + 0.5 * Math.max(0, dl) + 0.5 * fr;
            al = pt.opaque ? 1 : 0.55 + 0.35 * fr;
            let hx = Lx + vx, hy = Ly + vy, hz = Lz + vz, hl = Math.sqrt(hx * hx + hy * hy + hz * hz) || 1;
            // reflet large et doux (s'étale en dégradé sur plusieurs facettes) + petit éclat plus vif au centre
            let sd = Math.max(0, (nx * hx + ny * hy + nz * hz) / hl);
            spec = 0.4 * Math.pow(sd, 10) + 0.45 * Math.pow(sd, 40);
        }
        cr.setSourceRGBA(Math.min(1, col[0] * k), Math.min(1, col[1] * k), Math.min(1, col[2] * k), al);
        if (spec > 0.015) { cr.fillPreserve(); cr.setSourceRGBA(1, 1, 1, Math.min(0.85, spec)); }
        cr.fill();
    }
    if (!o.mini) { fillWalls(cr, cam, sim.M, true); strokeEdges(cr, cam, sim.M, true); }
}

// 12 arêtes de la boîte : coins locaux (table fixe) et tampon monde réutilisé
const EDGE_LOCAL = (() => {
    let out = [];
    for (let a = 0; a < 3; a++) for (let s1 of [-B, B]) for (let s2 of [-B, B]) {
        let l0 = [0, 0, 0], l1 = [0, 0, 0];
        l0[a] = -B; l1[a] = B; l0[(a + 1) % 3] = l1[(a + 1) % 3] = s1; l0[(a + 2) % 3] = l1[(a + 2) % 3] = s2;
        out.push(...l0, ...l1);
    }
    return Float64Array.from(out);
})();
const EDGE_BUF = new Float64Array(72);
function boxEdgesInto(M) {
    for (let i = 0; i < 72; i += 3) {
        let x = EDGE_LOCAL[i], y = EDGE_LOCAL[i + 1], z = EDGE_LOCAL[i + 2];
        EDGE_BUF[i] = BC[0] + M[0] * x + M[1] * y + M[2] * z;
        EDGE_BUF[i + 1] = BC[1] + M[3] * x + M[4] * y + M[5] * z;
        EDGE_BUF[i + 2] = BC[2] + M[6] * x + M[7] * y + M[8] * z;
    }
    return EDGE_BUF;
}

// parois de la cage de verre : un voile bleuté à peine visible. Celles du fond (tournées dos à la caméra)
// sous l'objet, celles de devant par-dessus, encore plus légères. Sans allocation.
const FACE_CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
function fillWalls(cr, cam, M, front) {
    let e = cam.e;
    for (let a = 0; a < 3; a++) for (let sg = -1; sg <= 1; sg += 2) {
        // normale et centre de la face, dans le monde
        let nx = M[a] * sg, ny = M[3 + a] * sg, nz = M[6 + a] * sg;
        let cx = BC[0] + nx * B, cy = BC[1] + ny * B, cz = BC[2] + nz * B;
        let facing = nx * (e[0] - cx) + ny * (e[1] - cy) + nz * (e[2] - cz) > 0;
        if (facing !== front) continue;
        let b = (a + 1) % 3, c = (a + 2) % 3;
        for (let k = 0; k < 4; k++) {
            let u = FACE_CORNERS[k][0] * B, v = FACE_CORNERS[k][1] * B;
            let x = cx + M[b] * u + M[c] * v, y = cy + M[3 + b] * u + M[3 + c] * v, z = cz + M[6 + b] * u + M[6 + c] * v;
            cam.projTo(x, y, z);
            if (k == 0) cr.moveTo(cam.px, cam.py); else cr.lineTo(cam.px, cam.py);
        }
        cr.closePath();
    }
    cr.setSourceRGBA(0.55, 0.62, 1, front ? 0.035 : 0.06);
    cr.fill();
}

// arêtes de la cage de verre : celles de devant (plus proches que le centre) ou de derrière
function strokeEdges(cr, cam, M, front) {
    let E = boxEdgesInto(M), e = cam.e, f = cam.f;
    let dc = (BC[0] - e[0]) * f[0] + (BC[1] - e[1]) * f[1] + (BC[2] - e[2]) * f[2];
    cr.setLineWidth(front ? 1.6 : 1);
    cr.setSourceRGBA(0.55, 0.62, 1, front ? 0.8 : 0.4);
    for (let i = 0; i < 72; i += 6) {
        let mx = (E[i] + E[i + 3]) / 2 - e[0], my = (E[i + 1] + E[i + 4]) / 2 - e[1], mz = (E[i + 2] + E[i + 5]) / 2 - e[2];
        if ((mx * f[0] + my * f[1] + mz * f[2] < dc) !== front) continue;
        cam.projTo(E[i], E[i + 1], E[i + 2]); cr.moveTo(cam.px, cam.py);
        cam.projTo(E[i + 3], E[i + 4], E[i + 5]); cr.lineTo(cam.px, cam.py);
    }
    cr.stroke();
}

// Encart « caméra » : la scène vue de profil (projection orthogonale dans le plan vertical de la caméra),
// avec le sol, la boîte, et une caméra en fil de fer à la position du point de vue, tournée vers la boîte.
// On y lit l'inclinaison de la vue (angle avec l'horizontale) et son champ vertical. Sans allocation.
function drawCameraGizmo(cr, sim, view, x0, y0, w, h) {
    let sy = Math.sin(view.yaw), cy = Math.cos(view.yaw), cp = Math.cos(view.pitch), sp = Math.sin(view.pitch);
    let camS = view.dist * cp, camY = view.dist * sp;           // position de la caméra dans le plan de profil
    // cadrage : de derrière la boîte jusqu'après la caméra, du sol jusqu'au-dessus des deux
    let sMin = -B * 1.9, sMax = camS + 2.2, yMin = GY - BC[1] - 0.8, yMax = Math.max(camY, B * 1.75) + 2;
    // marges : 30 px à gauche et 22 en haut pour le dessin de la caméra, qui dépasse de son point de vue
    let iw = w - 30 - 8, ih = h - 22 - 8;
    let k = Math.min(iw / (sMax - sMin), ih / (yMax - yMin));
    let px = x0 + 30 + (iw - (sMax - sMin) * k) / 2, py = y0 + 22 + (ih - (yMax - yMin) * k) / 2;
    // axe horizontal retourné : la caméra à gauche, la boîte à droite, comme si on regardait par-dessus son épaule
    let X = sv => px + (sMax - sv) * k, Y = yv => py + (yMax - yv) * k;

    // fond arrondi
    let r = 8;
    cr.newSubPath();
    cr.arc(x0 + w - r, y0 + r, r, -Math.PI / 2, 0); cr.arc(x0 + w - r, y0 + h - r, r, 0, Math.PI / 2);
    cr.arc(x0 + r, y0 + h - r, r, Math.PI / 2, Math.PI); cr.arc(x0 + r, y0 + r, r, Math.PI, 1.5 * Math.PI);
    cr.closePath();
    cr.setSourceRGBA(0.04, 0.055, 0.15, 0.78); cr.fillPreserve();
    cr.setSourceRGBA(0.36, 0.94, 0.54, 0.45); cr.setLineWidth(1); cr.stroke();
    cr.save();
    cr.rectangle(x0 + 1, y0 + 1, w - 2, h - 2); cr.clip();

    // sol
    let gy = Y(GY - BC[1]);
    cr.setSourceRGBA(0.55, 0.6, 0.85, 0.55); cr.setLineWidth(1);
    cr.moveTo(x0 + 4, gy); cr.lineTo(x0 + w - 4, gy); cr.stroke();
    cr.setSourceRGBA(0.55, 0.6, 0.85, 0.25);
    for (let hx = x0 + 8; hx < x0 + w - 4; hx += 7) { cr.moveTo(hx, gy); cr.lineTo(hx - 4, gy + 4); }
    cr.stroke();

    // boîte (ses 12 arêtes, à son inclinaison réelle)
    let E = boxEdgesInto(sim.M);
    cr.setSourceRGBA(0.55, 0.62, 1, 0.85); cr.setLineWidth(1);
    for (let i = 0; i < 72; i += 6) {
        let s0 = (E[i] - BC[0]) * sy + (E[i + 2] - BC[2]) * cy, s1 = (E[i + 3] - BC[0]) * sy + (E[i + 5] - BC[2]) * cy;
        cr.moveTo(X(s0), Y(E[i + 1] - BC[1])); cr.lineTo(X(s1), Y(E[i + 4] - BC[1]));
    }
    cr.stroke();
    // l'objet : un point à son centre
    let C = sim.centroid();
    cr.arc(X((C[0] - BC[0]) * sy + (C[2] - BC[2]) * cy), Y(C[1] - BC[1]), 2.5, 0, 2 * Math.PI);
    cr.setSourceRGBA(1, 1, 1, 0.8); cr.fill();

    // champ de vision (vertical) et axe de visée
    let cx = X(camS), cyy = Y(camY), a = Math.atan2(-camY, -camS);   // direction de visée dans le plan de profil
    let L = Math.hypot(camS, camY) + B * 1.5;
    cr.setSourceRGBA(0.36, 0.94, 0.54, 0.12);
    cr.moveTo(cx, cyy);
    cr.lineTo(X(camS + L * Math.cos(a + FOV / 2)), Y(camY + L * Math.sin(a + FOV / 2)));
    cr.lineTo(X(camS + L * Math.cos(a - FOV / 2)), Y(camY + L * Math.sin(a - FOV / 2)));
    cr.closePath(); cr.fill();
    cr.setSourceRGBA(0.36, 0.94, 0.54, 0.6); cr.setDash([3, 3], 0);
    cr.moveTo(cx, cyy); cr.lineTo(X(0), Y(0)); cr.stroke();
    // horizontale de référence et arc de l'angle
    cr.setSourceRGBA(1, 1, 1, 0.35);
    cr.moveTo(cx, cyy); cr.lineTo(cx + 34, cyy); cr.stroke();
    cr.setDash([], 0);
    let sa = Math.atan2(Y(0) - cyy, X(0) - cx);                        // angle écran de la visée
    cr.setSourceRGBA(1, 0.95, 0.3, 0.9); cr.setLineWidth(1.5);
    cr.arc(cx, cyy, 24, 0, sa); cr.stroke();

    // la caméra en fil de fer : boîtier, deux bobines, objectif évasé, orientée selon la visée
    cr.save();
    cr.translate(cx, cyy); cr.rotate(sa);
    cr.setSourceRGB(0.36, 0.94, 0.54); cr.setLineWidth(1.3);
    cr.rectangle(-17, -6, 16, 12);                                     // boîtier (l'objectif est en x > 0)
    cr.moveTo(-1, -3); cr.lineTo(7, -7); cr.lineTo(7, 7); cr.lineTo(-1, 3); cr.closePath();   // objectif
    cr.stroke();
    cr.arc(-13, -10, 4, 0, 2 * Math.PI); cr.stroke();                  // bobines (au-dessus du boîtier)
    cr.arc(-5, -10, 4, 0, 2 * Math.PI); cr.stroke();
    cr.restore();

    cr.restore();
    // angle en degrés
    cr.setSourceRGBA(1, 0.95, 0.3, 0.95);
    cr.selectFontFace("Sans", Cairo.FontSlant.NORMAL, Cairo.FontWeight.BOLD); cr.setFontSize(11);
    let txt = Math.round(view.pitch * 180 / Math.PI) + "°", ext = cr.textExtents(txt);
    cr.moveTo(x0 + w - 8 - ext.xAdvance, y0 + 16);
    cr.showText(txt);
}

function parseColor(s) {
    let m = String(s).match(/[\d.]+/g);
    if (!m || m.length < 3) return [0.25, 0.95, 0.4];
    return [m[0] / 255, m[1] / 255, m[2] / 255];
}

// langues proposées : code du fichier po/<code>.po, nom dans la langue elle-même
// les 10 langues les plus parlées au monde (locuteurs natifs et seconde langue), plus « automatique »
const LANGUAGES = [["auto", ""], ["en", "English"], ["zh_CN", "中文"], ["hi", "हिन्दी"], ["es", "Español"], ["fr", "Français"],
                   ["ar", "العربية"], ["bn", "বাংলা"], ["pt", "Português"], ["ru", "Русский"], ["ur", "اردو"]];

const SWATCHES = [
    ["Neon green", "rgb(57,255,20)"], ["Neon pink", "rgb(255,31,169)"], ["Neon yellow", "rgb(255,240,0)"],
    ["Neon orange", "rgb(255,106,0)"], ["Electric blue", "rgb(0,200,255)"], ["Neon purple", "rgb(176,38,255)"],
];
// anciennes couleurs (avant la palette fluo) : converties au chargement
const OLD_COLORS = ["rgb(64,242,102)", "rgb(250,46,64)", "rgb(255,140,26)", "rgb(89,102,255)", "rgb(179,64,242)",
                    "rgb(255,210,31)", "rgb(255,51,68)", "rgb(155,92,255)", "rgb(255,111,181)"];

/* ======================================================================== */
/*  Applet                                                                  */
/* ======================================================================== */

class JelloApplet extends Applet.Applet {
    constructor(metadata, orientation, panelHeight, instanceId) {
        super(orientation, panelHeight, instanceId);
        this.sim = new Jelly();
        this.paused = false;
        this.timer = 0;
        this.view = { yaw: 0.6, pitch: 0.38, dist: 16 };
        this.boxQ = [0, 0, 0, 1];          // orientation réelle de la boîte
        this.boxTarget = [0, 0, 0, 1];     // orientation demandée (souris, rotation auto, redressement)
        this.boxPrev = [0, 0, 0, 1];
        this.auto = false;
        this.righting = false;
        this.cam = null;
        this.drag = null;
        this._dir = metadata.path;
        this._meta = metadata;

        this.settings = new Settings.AppletSettings(this, UUID, instanceId);
        for (let k of ["stiffness", "damping", "gravity"])
            this.settings.bind(k, k, () => { this._syncPhysics(); this._refreshPrefs(); });
        this.settings.bind("live-icon", "live_icon", () => this._setupLive());
        this.settings.bind("camera-gizmo", "camera_gizmo", () => this._repaint());
        for (let k of ["color", "show-springs", "wireframe"])
            this.settings.bind(k, k.replace(/-/g, "_"), () => this._repaint());
        this.settings.bind("view-size", "view_size", () => this._resizeView());
        this.settings.bind("model", "model", () => this._applyModel());
        this.settings.bind("finesse", "detail", () => this._applyDetail());
        this.settings.bind("language", "language", () => this._applyLanguage());
        this.lang = loadLanguage(this._dir, this.language);
        this._syncPhysics();
        this.sim.setModel(this.model, this._detailLevel());
        if (this.sim.model.id != this.model) this.model = this.sim.model.id;   // modèle retiré -> cube
        if (OLD_COLORS.includes(String(this.color).replace(/\s/g, ""))) {             // ancienne palette -> fluo
            let c = this.sim.model.color;
            this.color = "rgb(" + (c >> 16 & 255) + "," + (c >> 8 & 255) + "," + (c & 255) + ")";
        }

        // miniature dans le panneau
        let ps = Math.max(16, panelHeight - 4);
        this.icon = new St.DrawingArea({ width: ps, height: ps, y_align: Clutter.ActorAlign.CENTER });
        this.icon.connect("repaint", a => this._paint(a, true));
        this.actor.add_child(this.icon);
        this.set_applet_tooltip("Jello");

        // fenêtre
        this.menuManager = new PopupMenu.PopupMenuManager(this);
        this.menu = new Applet.AppletPopupMenu(this, orientation);
        this.menuManager.addMenu(this.menu);
        this.menu.box.style = "padding: 0;";
        this.menu.connect("open-state-changed", (m, open) => {
            if (open) { this._refreshPrefs(); this._start(); return; }   // réglages toujours visibles : à jour à l'ouverture
            this._stop();
            this._toggleLangMenu(false);
            let a = this.aboutPanel;   // à la fermeture du popup, le volet « À propos » se range sans animation
            if (a) { a.remove_all_transitions(); a._open = false; a.translation_x = a._w; a.visible = false; this.aboutLink.checked = false; }
        });
        this._loadFreshStylesheet();
        this._buildUI();
        this._setupLive();
        this._start();   // la gelée tombe dès le chargement, se pose, puis s'endort (l'animation s'arrête seule)
    }

    // Cinnamon garde stylesheet.css en cache jusqu'à son redémarrage : on charge en plus une copie
    // sous un nom unique, pour que les retouches de style s'appliquent dès le rechargement de l'applet
    _loadFreshStylesheet() {
        try {
            let [ok, bytes] = GLib.file_get_contents(this._dir + "/stylesheet.css");
            if (!ok) return;
            let path = GLib.get_user_runtime_dir() + "/jello-" + GLib.get_monotonic_time() + ".css";
            GLib.file_set_contents(path, bytes);
            St.ThemeContext.get_for_stage(global.stage).get_theme().load_stylesheet(path);
            this._cssCopy = path;
        } catch (e) {
            global.logError(UUID + ": " + e);
        }
    }

    _buildUI() {
        // le contenu, et par-dessus une couche libre (non cliquable) qui accueille le menu déroulant des langues
        let wrap = new St.Widget({ layout_manager: new Clutter.BinLayout() });
        this.menu.box.add_child(wrap);
        let root = new St.BoxLayout({ vertical: true, style_class: "jello-root", x_expand: true, y_expand: true });
        wrap.add_child(root);
        this._overlay = new St.Widget({ layout_manager: new Clutter.FixedLayout(), x_expand: true, y_expand: true, reactive: false });
        wrap.add_child(this._overlay);
        this._wrap = wrap;

        let head = new St.BoxLayout({ style_class: "jello-head" });
        head.add_child(new St.Label({ text: "Jello", style_class: "jello-title", y_align: Clutter.ActorAlign.CENTER }));
        head.add_child(new St.Label({
            text: _("Drag the jelly: grab and throw it · drag the background: tilt the box\nRight click: orbit the camera · Wheel: zoom"),
            style_class: "jello-hint", y_align: Clutter.ActorAlign.CENTER, x_expand: true,
        }));
        root.add_child(head);

        let s = this.view_size;
        this.area = new St.DrawingArea({ width: s, height: s, reactive: true, style_class: "jello-view" });
        this.area.connect("repaint", a => this._paint(a, false));
        this.area.connect("button-press-event", (a, ev) => this._press(a, ev));
        this.area.connect("motion-event", (a, ev) => this._motion(a, ev));
        this.area.connect("button-release-event", () => { this._release(); return Clutter.EVENT_STOP; });
        this.area.connect("leave-event", () => { this._release(); return Clutter.EVENT_PROPAGATE; });
        this.area.connect("scroll-event", (a, ev) => {
            let d = ev.get_scroll_direction();
            if (d == Clutter.ScrollDirection.UP) this.view.dist *= 0.92;
            else if (d == Clutter.ScrollDirection.DOWN) this.view.dist *= 1.08;
            else if (d == Clutter.ScrollDirection.SMOOTH) { let [dx, dy] = ev.get_scroll_delta(); this.view.dist *= Math.exp(dy * 0.08); }
            this.view.dist = Math.max(8, Math.min(32, this.view.dist));
            this._repaint();
            return Clutter.EVENT_STOP;
        });
        // la vue et, par-dessus, le volet « À propos » qui glisse depuis la droite
        let stack = new St.Widget({ layout_manager: new Clutter.BinLayout(), clip_to_allocation: true });
        stack.add_child(this.area);
        this.aboutPanel = this._buildAbout();
        stack.add_child(this.aboutPanel);
        root.add_child(stack);

        // une seule rangée : FORME en menu déroulant, ACTIONS en icônes (nom complet au survol),
        // puis à droite les couleurs et l'icône À propos ;
        // le panneau de réglages, dessous, est toujours visible
        let bar = new St.BoxLayout({ style_class: "jello-bar" });
        // forme : pastille « ◆ Méduse ▾ » qui ouvre un menu déroulant (même style que celui des langues)
        this._modelBtn = new St.Button({ style_class: "jello-modelsel", can_focus: true, toggle_mode: true,
                                         accessible_name: _("SHAPE"), y_align: Clutter.ActorAlign.CENTER });
        this._modelBtn.connect("clicked", () => this._toggleDrop(this._modelDD));
        bar.add_child(this._modelBtn);
        // action : icône seule ; son nom (« ≋ Secouer »…) en info-bulle et pour les lecteurs d'écran
        let act = (icon, name, cb) => {
            let b = new St.Button({ label: icon, style_class: "jello-action jello-icon", can_focus: true, accessible_name: name, y_align: Clutter.ActorAlign.CENTER });
            b.connect("clicked", cb);
            b._tip = new Tooltips.Tooltip(b, name);
            bar.add_child(b);
            return b;
        };
        act("≋", _("≋ Shake"), () => this.sim.shake());
        act("⤓", _("⤓ Drop"), () => this.sim.drop());
        this.pauseBtn = act(this.paused ? "▶" : "❚❚", this.paused ? _("▶ Resume") : _("❚❚ Pause"), () => {
            this.paused = !this.paused;
            let name = this.paused ? _("▶ Resume") : _("❚❚ Pause");
            this.pauseBtn.label = this.paused ? "▶" : "❚❚"; this.pauseBtn.accessible_name = name; this.pauseBtn._tip.set_text(name);
        });
        act("⟲", _("⟲ Straighten"), () => {   // remet la boîte d'aplomb et la caméra dans sa vue de départ
            this.auto = false; this.autoBtn.checked = false; this.righting = true;
            this.view.yaw = 0.6; this.view.pitch = 0.38;
        });
        this.autoBtn = act("↻", _("↻ Auto-rotate"), () => { this.auto = this.autoBtn.checked; this.righting = false; });
        this.autoBtn.toggle_mode = true;
        bar.add_child(new St.Widget({ x_expand: true }));   // espaceur : les couleurs vont à droite

        let sw = new St.BoxLayout({ style_class: "jello-swatches", y_align: Clutter.ActorAlign.CENTER });
        for (let [name, c] of SWATCHES) {
            let b = new St.Button({ style_class: "jello-swatch", style: "background-color: " + c + ";", can_focus: true, accessible_name: _(name) });
            b.connect("clicked", () => { this.color = c; this._repaint(); });
            b._tip = new Tooltips.Tooltip(b, _(name));
            sw.add_child(b);
        }
        bar.add_child(sw);
        // À propos : icône seule, son nom en info-bulle
        this.aboutLink = new St.Button({ label: "ⓘ", style_class: "jello-btn jello-cfg jello-icon", can_focus: true, toggle_mode: true,
                                         accessible_name: _("ⓘ About"), y_align: Clutter.ActorAlign.CENTER });
        this.aboutLink._tip = new Tooltips.Tooltip(this.aboutLink, _("ⓘ About"));
        this.aboutLink.connect("clicked", () => this._toggleAbout());
        bar.add_child(this.aboutLink);
        root.add_child(bar);
        this.prefs = this._buildPrefs();
        root.add_child(this.prefs);
        this._buildLangMenu();
        this._markModel();
    }

    // Menu déroulant flottant (langues, formes) : une ligne par choix, le choix actif coché.
    // Il vit dans la couche libre _overlay, au-dessus du bouton qui l'ouvre, sans rien décaler ;
    // un attrape-clic transparent sur tout le popup le referme. items : [[id, texte], …]
    _buildDrop(btn, items, cur, onPick, alignLeft) {
        let catcher = new St.Widget({ reactive: true, visible: false });
        let menu = new St.BoxLayout({ vertical: true, reactive: true, visible: false,
                                      style: "background-color: #141938; border: 1px solid #5df08a; border-radius: 8px;" +
                                             " padding: 4px 0; box-shadow: 0 4px 14px 1px rgba(0,0,0,0.7);" });
        let dd = { btn, menu, catcher, alignLeft, rows: [] };
        catcher.connect("button-press-event", () => { this._toggleDrop(dd, false); return Clutter.EVENT_STOP; });
        this._overlay.add_child(catcher);
        for (let [id, text] of items) {
            let b = new St.Button({ style_class: "jello-langitem", can_focus: true, x_expand: true, accessible_name: text });
            // contenu : colonne de coche (largeur fixe) puis le nom, aligné à gauche
            let line = new St.BoxLayout({ x_expand: true }), mark = new St.Label({ text: "", style: "width: 18px;" });
            line.add_child(mark);
            line.add_child(new St.Label({ text, x_expand: true }));
            b.set_child(line);
            // St.Button (St.Bin) de Cinnamon centre son contenu : on le fait occuper toute la ligne, à gauche
            try { b.x_fill = true; b.x_align = St.Align.START; } catch (e) {}
            b.connect("clicked", () => { this._toggleDrop(dd, false); onPick(id); });
            dd.rows.push({ id, b, mark });
            menu.add_child(b);
        }
        this._overlay.add_child(menu);
        this._markDrop(dd, cur);
        return dd;
    }

    _markDrop(dd, cur) {
        if (!dd) return;
        for (let r of dd.rows) {
            r.mark.text = r.id == cur ? "✓" : "";
            if (r.id == cur) r.b.add_style_class_name("jello-langitem-current"); else r.b.remove_style_class_name("jello-langitem-current");
        }
    }

    _toggleDrop(dd, show) {
        if (!dd) return;
        let { menu: m, catcher: c, btn: b } = dd;
        if (show === undefined) show = !m.visible;
        b.checked = show;                                  // le bouton reste en surbrillance tant que le menu est ouvert
        if (!show) { m.visible = c.visible = false; return; }
        for (let o of [this._langDD, this._modelDD]) if (o && o != dd) this._toggleDrop(o, false);
        // position : au-dessus du bouton (il est en bas du popup), aligné sur son bord gauche ou droit
        let [wx, wy] = this._wrap.get_transformed_position(), [ww, wh] = this._wrap.get_transformed_size();
        let [bx, by] = b.get_transformed_position(), [bw] = b.get_transformed_size();
        let [, , mw, mh] = m.get_preferred_size();
        let x = dd.alignLeft ? bx - wx : bx - wx + bw - mw;
        x = Math.max(4, Math.min(ww - mw - 4, x));
        let y = Math.max(4, by - wy - mh - 4);
        m.set_position(Math.round(x), Math.round(y));
        c.set_position(0, 0); c.set_size(ww, wh);
        c.visible = m.visible = true;
    }

    // menu des langues (chaque langue écrite dans sa propre langue) et menu des formes
    _buildLangMenu() {
        this._langDD = this._buildDrop(this._langBtn, LANGUAGES.map(([code, name]) => [code, code == "auto" ? _("Automatic") : name]),
            this.language || "auto", code => { if (code != (this.language || "auto")) { this.language = code; this._applyLanguage(); } }, false);
        this._modelDD = this._buildDrop(this._modelBtn, MODELS.map(m => [m.id, _(m.name)]), this.model,
            id => { this.model = id; this._applyModel(); }, true);
    }

    _toggleLangMenu(show) { this._toggleDrop(this._langDD, show); }

    // nouvelle langue : on recharge les textes et on reconstruit le popup, réglages ouverts comme avant
    _applyLanguage() {
        this.lang = loadLanguage(this._dir, this.language);
        if (!this.menu) return;
        if (this._aboutTimer) { GLib.source_remove(this._aboutTimer); this._aboutTimer = 0; }
        this.menu.box.destroy_all_children();
        this._buildUI();
        if (this.auto) this.autoBtn.checked = true;
        this._repaint();
    }

    /* --------------------------------------------------------- panneau de réglages */

    _buildPrefs() {
        let box = new St.BoxLayout({ vertical: true, style_class: "jello-prefs" });
        let sync = () => this._syncPhysics();
        const SLIDERS = [
            // rigidité : curseur progressif (logarithmique), précis dans les valeurs molles
            { key: "stiffness", label: _("Stiffness"), min: 20, max: 3000, log: true, fmt: v => String(v), apply: sync },
            { key: "damping", label: _("Viscosity"), min: 0, max: 10, step: 0.1, fmt: v => v.toFixed(1), apply: sync },
            { key: "gravity", label: _("Gravity"), min: 0, max: 30, step: 1, fmt: v => String(v), apply: sync },
            // finesse : 20 crans ; le modèle n'est reconstruit qu'au changement de cran
            { key: "detail", label: _("Detail"), min: 1, max: DETAIL_STEPS, step: 1, fmt: v => v + " / " + DETAIL_STEPS, apply: () => this._applyDetail() },
            { key: "view_size", label: _("View"), min: 240, max: 900, step: 20, fmt: v => v + " px", apply: () => this._resizeView() },
        ];
        for (let d of SLIDERS) {
            if (d.log) {
                d.toPos = v => Math.log(Math.max(d.min, v) / d.min) / Math.log(d.max / d.min);
                d.fromPos = t => { let v = d.min * Math.pow(d.max / d.min, t), st = v < 100 ? 5 : v < 1000 ? 10 : 50;
                                   return Math.round(v / st) * st; };
            } else {
                d.toPos = v => (v - d.min) / (d.max - d.min);
                d.fromPos = t => +(d.min + Math.round(t * (d.max - d.min) / d.step) * d.step).toFixed(2);
            }
        }
        // disposition compacte : deux réglages par ligne, « libellé · curseur · valeur » sur une seule ligne
        this._prefSliders = [];
        let cell = d => {
            let c = new St.BoxLayout({ style_class: "jello-pref-cell", x_expand: true });
            c.add_child(new St.Label({ text: d.label, style_class: "jello-pref-label", y_align: Clutter.ActorAlign.CENTER }));
            let sl = new Slider.Slider(d.toPos(this[d.key]));
            sl.actor.add_style_class_name("jello-slider");
            sl.actor.x_expand = true;
            sl.actor.y_align = Clutter.ActorAlign.CENTER;
            c.add_child(sl.actor);
            let val = new St.Label({ text: d.fmt(this[d.key]), style_class: "jello-pref-value", y_align: Clutter.ActorAlign.CENTER });
            c.add_child(val);
            sl.connect("value-changed", (o, v) => {
                let x = d.fromPos(v);
                if (this[d.key] === x) return;
                this[d.key] = x;            // enregistré dans les réglages de l'applet
                val.text = d.fmt(x);
                d.apply();
            });
            this._prefSliders.push({ d, sl, val });
            return c;
        };
        for (let i = 0; i < SLIDERS.length; i += 2) {
            let row = new St.BoxLayout({ style_class: "jello-pref-row" });
            row.get_layout_manager().homogeneous = true;   // deux colonnes de même largeur
            row.add_child(cell(SLIDERS[i]));
            row.add_child(SLIDERS[i + 1] ? cell(SLIDERS[i + 1]) : new St.Widget({ x_expand: true }));
            box.add_child(row);
        }

        // interrupteurs et remise à zéro sur une même ligne
        let row = new St.BoxLayout({ style_class: "jello-pref-row" });
        const TOGGLES = [
            { label: _("Springs"), get: () => this.show_springs, set: v => { this.show_springs = v; this._repaint(); } },
            { label: _("Wireframe"), get: () => this.wireframe, set: v => { this.wireframe = v; this._repaint(); } },
            { label: _("Live icon"), get: () => this.live_icon, set: v => { this.live_icon = v; this._setupLive(); } },
            { label: _("Camera"), get: () => this.camera_gizmo, set: v => { this.camera_gizmo = v; this._repaint(); } },
        ];
        this._prefToggles = [];
        for (let t of TOGGLES) {
            let b = new St.Button({ label: t.label, style_class: "jello-model", can_focus: true, toggle_mode: true });
            b.connect("clicked", () => t.set(b.checked));
            row.add_child(b);
            this._prefToggles.push({ t, b });
        }
        row.add_child(new St.Widget({ x_expand: true }));
        let reset = new St.Button({ label: _("Defaults"), style_class: "jello-btn", can_focus: true });
        // langue : petit lien discret « 🌐 Français ▾ » ; il ouvre un menu déroulant flottant (_buildLangMenu)
        let cur = this.language || "auto", curName = (LANGUAGES.find(l => l[0] == cur) || LANGUAGES[0])[1];
        let langBtn = new St.Button({ label: "🌐 " + (cur == "auto" ? _("Automatic") : curName) + "  ▾", style_class: "jello-langsel",
                                      can_focus: true, accessible_name: _("Language"), y_align: Clutter.ActorAlign.CENTER });
        langBtn.connect("clicked", () => this._toggleLangMenu());
        row.add_child(langBtn);
        row.add_child(reset);
        this._langBtn = langBtn;
        reset.connect("clicked", () => {
            this.stiffness = 900; this.damping = 1.8; this.gravity = 10; this.view_size = 440;
            this.show_springs = false; this.wireframe = false; this.live_icon = true; this._setupLive(); this.camera_gizmo = true;
            this.detail = DETAIL_NORMAL; this._applyDetail();
            this._syncPhysics(); this._resizeView(); this._refreshPrefs(); this._repaint();
        });
        box.add_child(row);
        return box;
    }

    // volet « À propos » : collé au bord droit de la vue, caché hors champ, il glisse à l'ouverture
    _buildAbout() {
        const W = 270;
        // styles écrits ici : le volet reste juste même si Cinnamon sert une vieille feuille de style en cache
        let p = new St.BoxLayout({ vertical: true, reactive: true, width: W,
                                   style: "background-color: #141938; border: 2px solid #5df08a; border-radius: 10px;" +
                                          " padding: 14px 16px; spacing: 10px; box-shadow: 0 4px 18px 2px rgba(0,0,0,0.75);",
                                   x_align: Clutter.ActorAlign.END, y_align: Clutter.ActorAlign.FILL, y_expand: true });
        p.margin_top = 12; p.margin_bottom = 12; p.margin_right = 12;   // carte flottante (la marge laisse voir l'ombre)
        p._w = W + 30;
        let label = (text, style, parent = p) => {
            let l = new St.Label({ text, style });
            l.clutter_text.line_wrap = true;
            // jamais de « … » : en hindi ou en bengali, Clutter sous-estime parfois la hauteur et coupait la fin
            l.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
            parent.add_child(l);
            return l;
        };
        // une section : petit titre gris puis son texte, serrés dans leur boîte
        let section = (title, text, style) => {
            let b = new St.BoxLayout({ vertical: true, style: "spacing: 2px;" });
            label(title, "font-size: 9px; font-weight: bold; color: #6f76a0;", b);
            let l = label(text, style, b);
            p.add_child(b);
            return l;
        };

        // en-tête : la gelée en direct, le nom, la version
        let head = new St.BoxLayout({ style: "spacing: 12px;" });
        let ic = new St.DrawingArea({ width: 60, height: 60, y_align: Clutter.ActorAlign.CENTER });
        ic.connect("repaint", a => {
            let cr = a.get_context();
            try {
                let [w, h] = a.get_surface_size();
                let r = 10, x1 = w - 0.5, y1 = h - 0.5, x0 = 0.5, y0 = 0.5;
                cr.newSubPath();
                cr.arc(x1 - r, y0 + r, r, -Math.PI / 2, 0); cr.arc(x1 - r, y1 - r, r, 0, Math.PI / 2);
                cr.arc(x0 + r, y1 - r, r, Math.PI / 2, Math.PI); cr.arc(x0 + r, y0 + r, r, Math.PI, 1.5 * Math.PI);
                cr.closePath();
                cr.setSourceRGB(0.043, 0.059, 0.149); cr.fillPreserve();
                cr.setSourceRGB(0.17, 0.2, 0.4); cr.setLineWidth(1); cr.strokePreserve();
                cr.clip();
                this._render(cr, w, h, true);
            } catch (e) {
                global.logError(UUID + ": " + e);
            }
            cr.$dispose();
        });
        this.aboutIcon = ic;
        head.add_child(ic);
        let tb = new St.BoxLayout({ vertical: true, x_expand: true, y_align: Clutter.ActorAlign.CENTER, style: "spacing: 3px;" });
        let tl = new St.BoxLayout({ style: "spacing: 8px;" });
        label("Jello", "font-size: 24px; font-weight: bold; color: #5df08a;", tl);
        label("v" + (this._meta.version || "?"), "font-size: 11px; font-weight: bold; color: #ff1fa9; padding-top: 10px;", tl);
        tb.add_child(tl);
        label(_("a jelly toy"), "font-size: 11px; font-style: italic; color: #9aa0bf;", tb);
        head.add_child(tb);
        let close = new St.Button({ label: "✕", style_class: "jello-link", can_focus: true, accessible_name: _("Close"),
                                    y_align: Clutter.ActorAlign.START });
        close.connect("clicked", () => this._toggleAbout(false));
        head.add_child(close);
        p.add_child(head);
        p.add_child(new St.Widget({ x_expand: true, style: "height: 1px; background-color: #3a4170;" }));

        section(_("CREATED BY"), "François Billard", "font-size: 15px; font-weight: bold; color: #e6e8f2;");
        label("✦ Made with Claude", "font-size: 11px; font-weight: bold; color: #d97757;");
        section(_("TRIBUTE"), _("To the jelly cube of the Silicon Graphics workstations running IRIX, wobbling in its glass box."),
                "font-size: 12px; color: #c9cde3;");
        this.aboutStats = section(_("UNDER THE HOOD"), " ", "font-size: 11px; color: #c9cde3;");
        section(_("DID YOU KNOW?"), _("With “Live icon”, the panel jelly shivers when the processor is busy " +
                "and jumps at every notification."), "font-size: 11px; color: #c9cde3;");
        label("© 2026 François Billard", "font-size: 10px; color: #6f76a0; padding-top: 4px;");
        p.translation_x = p._w;
        p.visible = false;
        return p;
    }

    // chiffres « sous le capot », mis à jour chaque seconde tant que le volet est ouvert
    _updateAboutStats() {
        let sim = this.sim, sp = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, "\u202f");
        let m = MODELS.find(x => x.id == sim.model.id);
        this.aboutStats.text =
            "● " + _f("%s: %s particles, %s triangles", m ? _(m.name) : sim.model.id, sp(sim.NP), sp(sim.tris.length / 3)) + "\n" +
            "● " + _f("physics %s steps/s, Cairo drawing %s", RATE, this._paintMs ? this._paintMs.toFixed(1) + " ms" : "—") + "\n" +
            "● " + (this.paused ? _("paused ❚❚") : sim.asleep ? _("asleep, using no CPU 💤") : _("moving"));
    }

    _toggleAbout(show) {
        let p = this.aboutPanel;
        if (show === undefined) show = !p._open;
        p._open = show;
        if (this.aboutLink) this.aboutLink.checked = show;
        p.remove_all_transitions();
        if (show) p.visible = true;
        if (this._aboutTimer) { GLib.source_remove(this._aboutTimer); this._aboutTimer = 0; }
        if (show) {
            this._updateAboutStats();
            this._aboutTimer = GLib.timeout_add_seconds(GLib.PRIORITY_LOW, 1, () => {
                if (!p._open) { this._aboutTimer = 0; return GLib.SOURCE_REMOVE; }
                this._updateAboutStats();
                return GLib.SOURCE_CONTINUE;
            });
        }
        p.ease({
            translation_x: show ? 0 : p._w, duration: 220,
            mode: show ? Clutter.AnimationMode.EASE_OUT_QUAD : Clutter.AnimationMode.EASE_IN_QUAD,
            onComplete: () => { if (!p._open) p.visible = false; },
        });
    }

    // remet les curseurs et interrupteurs sur les valeurs enregistrées
    _refreshPrefs() {
        for (let { d, sl, val } of this._prefSliders || []) {
            sl.setValue(d.toPos(this[d.key]));
            val.text = d.fmt(this[d.key]);
        }
        for (let { t, b } of this._prefToggles || []) b.checked = t.get();
    }

    _detailLevel() {
        let d = parseInt(this.detail);
        return d >= 1 && d <= DETAIL_STEPS ? d : DETAIL_NORMAL;
    }

    // changement de finesse : le modèle est reconstruit (et relâché)
    _applyDetail() {
        if (!this.sim) return;
        let d = this._detailLevel();
        if (this.sim.detail !== d) { this.sim.setModel(this.model, d, true); this._repaint(); }   // même pose
    }

    _applyModel() {
        if (!this.sim || this.sim.model.id == this.model) { this._markModel(); return; }
        this.sim.setModel(this.model, this._detailLevel());
        let c = this.sim.model.color;
        this.color = "rgb(" + (c >> 16 & 255) + "," + (c >> 8 & 255) + "," + (c & 255) + ")";
        this._markModel();
        this._repaint();
    }

    _markModel() {
        let m = MODELS.find(x => x.id == this.model) || MODELS[0];
        if (this._modelBtn) this._modelBtn.label = "◆ " + _(m.name) + "  ▾";
        this._markDrop(this._modelDD, m.id);
    }

    _syncPhysics() {
        this.sim.k = this.stiffness;
        this.sim.c = this.damping;
        this.sim.g = this.gravity;
        this.sim.kick();
    }

    _resizeView() {
        if (this.area) this.area.set_size(this.view_size, this.view_size);
    }

    _repaint() {
        if (this.area) this.area.queue_repaint();
        if (this.icon) this.icon.queue_repaint();
        if (this.aboutIcon && this.aboutPanel && this.aboutPanel._open) this.aboutIcon.queue_repaint();
    }

    _paint(area, mini) {
        let cr = area.get_context();
        try {
            let [W, H] = area.get_surface_size();
            let t0 = mini ? 0 : GLib.get_monotonic_time();
            this._render(cr, W, H, mini);
            if (!mini) this._paintMs = 0.8 * (this._paintMs || 0) + 0.2 * (GLib.get_monotonic_time() - t0) / 1000;
        } catch (e) {
            global.logError(UUID + ": " + e + "\n" + e.stack);
        }
        cr.$dispose();
    }

    _render(cr, W, H, mini) {
        let cam;
        if (mini) {
            cam = makeCamera(0.6, 0.45, 7 * (this.sim.model.scale || 1), this.sim.centroid(), W, H, 1.9 * Math.min(W, H));
        } else {
            cam = makeCamera(this.view.yaw, this.view.pitch, this.view.dist, BC, W, H, (H / 2) / Math.tan(FOV / 2));
            this.cam = cam;
        }
        drawScene(cr, this.sim, cam, {
            mini, color: parseColor(this.color),
            springs: this.show_springs, wire: this.wireframe,
        });
        if (!mini && this.camera_gizmo) {
            let gw = Math.round(Math.max(120, Math.min(170, W * 0.22))), gh = Math.round(gw * 0.75);
            drawCameraGizmo(cr, this.sim, this.view, 10, H - gh - 10, gw, gh);
        }
    }

    /* --------------------------------------------------------- animation */

    _start() {
        if (this.timer) return;
        this.last = GLib.get_monotonic_time() / 1e6;
        this.timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 16, () => {
            // une erreur dans une image ne doit jamais arrêter l'animation en silence (l'applet semblerait figée)
            try {
                return this._tick();
            } catch (e) {
                if (!this._tickErr) global.logError(UUID + ": " + e + "\n" + e.stack);
                this._tickErr = true;
                return GLib.SOURCE_CONTINUE;
            }
        });
    }

    /* --------------------------------------------------------- icône vivante */

    // La mini-gelée du panneau réagit à la machine : elle frissonne quand le processeur est chargé
    // et sursaute à chaque notification. L'animation ne tourne que le temps de se calmer.
    _setupLive(enabled = this.live_icon) {
        if (this._liveTimer) { GLib.source_remove(this._liveTimer); this._liveTimer = 0; }
        if (this._notifId) { try { this._notifBin.disconnect(this._notifId); } catch (e) {} this._notifId = 0; }
        if (!enabled) return;
        this._cpuPrev = null;
        this._liveTimer = GLib.timeout_add_seconds(GLib.PRIORITY_LOW, 2, () => { this._checkCpu(); return GLib.SOURCE_CONTINUE; });
        try {
            this._notifBin = Main.messageTray._notificationBin;     // la bulle de notification à l'écran
            if (this._notifBin) this._notifId = this._notifBin.connect("show", () => this._poke(0, 7));
        } catch (e) {
            global.logError(UUID + ": notifications non suivies : " + e);
        }
    }

    // charge du processeur (tous cœurs) depuis /proc/stat, entre deux lectures
    _checkCpu() {
        try {
            let [ok, bytes] = GLib.file_get_contents("/proc/stat");
            if (!ok) return;
            let f = ByteArray.toString(bytes).split("\n", 1)[0].trim().split(/\s+/).slice(1).map(Number);
            let idle = f[3] + (f[4] || 0), total = f.reduce((a, b) => a + b, 0);
            if (this._cpuPrev) {
                let dt = total - this._cpuPrev[1], load = dt > 0 ? 1 - (idle - this._cpuPrev[0]) / dt : 0;
                this.cpuLoad = load;
                if (load > 0.5) this._poke((load - 0.5) * 8, 0);       // frisson proportionnel à la charge
            }
            this._cpuPrev = [idle, total];
        } catch (e) {}
    }

    // petite secousse (jitter aléatoire) et/ou saut vers le haut, puis animation jusqu'au calme
    _poke(jitter, hop) {
        let V = this.sim.V;
        for (let n = 0; n < V.length; n += 3) {
            V[n] += (Math.random() - 0.5) * jitter; V[n + 1] += hop + (Math.random() - 0.5) * jitter; V[n + 2] += (Math.random() - 0.5) * jitter;
        }
        this.sim.kick();
        this._start();
    }

    _stop() {
        if (this.timer) GLib.source_remove(this.timer);
        this.timer = 0;
        this._release();
        if (this.icon) this.icon.queue_repaint();
    }

    _tick() {
        let now = GLib.get_monotonic_time() / 1e6;
        let el = Math.min(now - this.last, 1 / 30);
        this.last = now;
        // orientation de la boîte : souris, rotation auto, redressement
        let prev = this.boxPrev, tgt = this.boxTarget;
        if (this.auto) {
            if (!this.autoSt) this.autoSt = { phase: "hold", t: 0, T: 0.6 };    // première bascule presque tout de suite
            let da = autoStep(this.autoSt, el);
            tgt = qnorm(qmul(qaxis(this.autoSt.axis, da), tgt));
        }
        if (this.righting) {
            tgt = qlerp(tgt, [0, 0, 0, 1], Math.min(1, el * 5));
            if (Math.abs(tgt[3]) > 0.99999) { tgt = [0, 0, 0, 1]; this.righting = false; }
        }
        this.boxTarget = tgt;
        // la boîte suit la demande sans dépasser BOX_MAX_SPEED (sinon la gélatine se fait broyer)
        let d = Math.abs(prev[0] * tgt[0] + prev[1] * tgt[1] + prev[2] * tgt[2] + prev[3] * tgt[3]);
        let ang = 2 * Math.acos(Math.min(1, d)), maxA = BOX_MAX_SPEED * el;
        let cur = ang > maxA ? qlerp(prev, tgt, maxA / ang) : tgt;
        this.boxQ = cur;
        // veille : tout ce qui fait bouger réveille la simulation
        let sim = this.sim;
        // la méduse nage tant que le popup est ouvert ; popup fermé, elle se pose et s'endort (pas de CPU en fond)
        sim.swimming = !!sim.model.swim && this.menu.isOpen;
        if (sim.swimming && !this.paused) sim.kick();
        if (this.auto || this.righting || sim.grab || (this.drag && this.drag.mode == "box") || ang > 1e-5) sim.kick();
        if (!this.paused && sim.asleep && !sim.awake) {
            this.boxPrev = cur;
            if (!this.menu.isOpen) { this.timer = 0; return GLib.SOURCE_REMOVE; }   // icône seule : on s'arrête
            return GLib.SOURCE_CONTINUE;        // endormie : ni calcul ni dessin
        }
        if (!this.paused) {
            let n = Math.max(1, Math.round(el * RATE)), dt = el / n;
            sim.w.set(qomega(prev, cur, el));
            for (let i = 0; i < n; i++) {
                qlerpMatInto(sim.M, prev, cur, (i + 1) / n);
                sim.step(dt);
            }
            sim.restCheck(el);
        } else {
            this.sim.rotateWith(qmat(qmul(cur, qconj(prev))));   // en pause, le contenu suit la boîte
            this.sim.M.set(qmat(cur));
        }
        this.boxPrev = cur;
        // dessin lourd : on saute des images pour que le dessin prenne au plus ~45 % du temps de Cinnamon
        // (≤ 7 ms : 60 images/s ; 14 ms : 30 ; 27 ms : 20 ; au-delà : 15). La physique, elle, avance à chaque tic.
        let every = Math.max(1, Math.min(4, Math.ceil((this._paintMs || 0) / 7.5)));
        this._skip = ((this._skip || 0) + 1) % every;
        if (this._skip == 0) this._repaint();
        return GLib.SOURCE_CONTINUE;
    }

    /* --------------------------------------------------------- souris */

    _local(a, ev) {
        let [sx, sy] = ev.get_coords();
        let [ok, x, y] = a.transform_stage_point(sx, sy);
        return ok ? [x, y] : null;
    }

    _press(a, ev) {
        let p = this._local(a, ev), cam = this.cam;
        if (!p || !cam) return Clutter.EVENT_STOP;
        let best = -1, bd = 1e9;
        let NP = this.sim.NP;
        // positions recalculées avec la caméra de la grande vue (les tampons d'écran sont partagés avec l'icône du panneau)
        let P0 = this.sim.P;
        for (let n = 0; n < NP; n++) {
            cam.projTo(P0[n * 3], P0[n * 3 + 1], P0[n * 3 + 2]);
            if (Math.hypot(cam.px - p[0], cam.py - p[1]) < 18 && cam.pd < bd) { bd = cam.pd; best = n; }
        }
        let button = ev.get_button();
        if (best >= 0 && button == 1) {
            let P = this.sim.P, q = [P[best * 3], P[best * 3 + 1], P[best * 3 + 2]], ids = [], off = [];
            for (let n = 0; n < NP; n++) {
                let dx = P[n * 3] - q[0], dy = P[n * 3 + 1] - q[1], dz = P[n * 3 + 2] - q[2];
                // prise resserrée (une dizaine de points) : la gelée s'étire autour de la main
                if (Math.hypot(dx, dy, dz) < Math.max(2 * this.sim.h, 0.4)) { ids.push(n); off.push(dx, dy, dz); }
            }
            this.sim.grab = { ids, off, T: q };
            this.drag = { mode: "grab", depth: bd };
        } else {
            this.drag = { mode: button == 1 ? "box" : "orbit", x: p[0], y: p[1] };
        }
        return Clutter.EVENT_STOP;
    }

    _motion(a, ev) {
        if (!this.drag) return Clutter.EVENT_PROPAGATE;
        let p = this._local(a, ev);
        if (!p) return Clutter.EVENT_STOP;
        if (this.drag.mode == "grab" && this.sim.grab && this.cam) {
            let T = this.cam.unproj(p[0], p[1], this.drag.depth), M = this.sim.M;
            let r = [T[0] - BC[0], T[1] - BC[1], T[2] - BC[2]], lim = B + 0.5, cl = v => Math.max(-lim, Math.min(lim, v));
            let l = [cl(M[0] * r[0] + M[3] * r[1] + M[6] * r[2]), cl(M[1] * r[0] + M[4] * r[1] + M[7] * r[2]), cl(M[2] * r[0] + M[5] * r[1] + M[8] * r[2])];
            this.sim.grab.T = [0, 1, 2].map(i => BC[i] + M[i * 3] * l[0] + M[i * 3 + 1] * l[1] + M[i * 3 + 2] * l[2]);
        } else if (this.drag.mode == "box" && this.cam) {
            let dq = qmul(qaxis(this.cam.u, (p[0] - this.drag.x) * 0.01), qaxis(this.cam.r, (p[1] - this.drag.y) * 0.01));
            this.boxTarget = qnorm(qmul(dq, this.boxTarget));
            this.righting = false;
            this.drag.x = p[0]; this.drag.y = p[1];
        } else if (this.drag.mode == "orbit") {
            this.view.yaw -= (p[0] - this.drag.x) * 0.008;
            // pas de vue de dessus : vue d'en haut, la gravité pointe dans l'écran et on ne la voit plus
            this.view.pitch = Math.max(0.02, Math.min(0.85, this.view.pitch + (p[1] - this.drag.y) * 0.008));
            this.drag.x = p[0]; this.drag.y = p[1];
            this._repaint();
        }
        return Clutter.EVENT_STOP;
    }

    _release() {
        this.drag = null;
        this.sim.grab = null;
    }

    /* --------------------------------------------------------- panneau */

    on_applet_clicked() {
        this.menu.toggle();
    }

    on_panel_height_changed() {
        let ps = Math.max(16, this._panelHeight - 4);
        this.icon.set_size(ps, ps);
    }

    on_applet_removed_from_panel() {
        if (this._aboutTimer) { GLib.source_remove(this._aboutTimer); this._aboutTimer = 0; }
        this._stop();
        this._setupLive(false);   // arrêt sans toucher au réglage enregistré
        if (this._cssCopy) {
            try { St.ThemeContext.get_for_stage(global.stage).get_theme().unload_stylesheet(this._cssCopy); } catch (e) {}
            GLib.unlink(this._cssCopy);
        }
        this.settings.finalize();
    }
}

function main(metadata, orientation, panelHeight, instanceId) {
    return new JelloApplet(metadata, orientation, panelHeight, instanceId);
}

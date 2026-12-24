/*
 * Atlas Meteo — traduction. Les textes du code sont en anglais ; po/<langue>.po fournit les autres langues.
 * Les fichiers .po sont lus directement : la langue se choisit dans les paramètres, indépendamment du système.
 */

const GLib = imports.gi.GLib;

let dict = {}, lang = "en";

function parsePo(text) {
    let out = {}, id = null, str = null, target = "", fuzzy = false, skip = false;
    let flush = () => { if (id && str && !skip) out[id] = str; };
    for (let line of text.split("\n")) {
        line = line.trim();
        if (line.startsWith("#,") && line.includes("fuzzy")) fuzzy = true;
        else if (line.startsWith("msgid ")) { flush(); skip = fuzzy; fuzzy = false; id = JSON.parse(line.slice(6)); str = null; target = "id"; }
        else if (line.startsWith("msgstr ")) { str = JSON.parse(line.slice(7)); target = "str"; }
        else if (line[0] === '"') { if (target === "id") id += JSON.parse(line); else str += JSON.parse(line); }
    }
    flush();
    return out;
}

// Cherche la langue voulue. pref : « auto » (langue du système) ou un code ; read(chemin) → Promise<texte ou null>
async function find(dir, pref, read) {
    let wanted = pref && pref !== "auto" ? [pref] : GLib.get_language_names();
    for (let name of wanted) {
        name = name.split(".")[0].split("@")[0];
        if (name === "C" || name.split("_")[0] === "en") break;
        for (let n of [name, name.split("_")[0]]) {
            let text = await read(dir + "/po/" + n + ".po");
            if (!text) continue;
            try {
                return { lang: n.split("_")[0], dict: parsePo(text) };
            } catch (e) { global.logError("atlas-meteo@fran: " + n + ".po " + e); }
        }
    }
    return { lang: "en", dict: {} };
}

function use(found) {
    dict = found.dict;
    lang = found.lang;
}

// _("… {x} …", { x: valeur })
function _(text, args) {
    let s = dict[text] || text;
    return args ? s.replace(/\{(\w+)\}/g, (m, k) => args[k] === undefined ? m : args[k]) : s;
}
// Marque un texte traduit plus tard, à l'affichage. Ce nom est reconnu par l'outil de traduction du catalogue (xgettext).
const gettext = s => s;
const language = () => lang;

var exports_ = { find, use, parsePo, _, gettext, language };
if (typeof module !== "undefined") module.exports = exports_;

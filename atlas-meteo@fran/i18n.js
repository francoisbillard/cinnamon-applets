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

// pref : « auto » (langue du système) ou un code de langue ; renvoie le code retenu
function setLanguage(dir, pref) {
    let wanted = pref && pref !== "auto" ? [pref] : GLib.get_language_names();
    dict = {}; lang = "en";
    for (let name of wanted) {
        name = name.split(".")[0].split("@")[0];
        if (name === "C" || name.split("_")[0] === "en") break;
        for (let n of [name, name.split("_")[0]]) {
            let file = dir + "/po/" + n + ".po";
            if (!GLib.file_test(file, GLib.FileTest.EXISTS)) continue;
            try {
                dict = parsePo(new TextDecoder().decode(GLib.file_get_contents(file)[1]));
                lang = n.split("_")[0];
                return lang;
            } catch (e) { global.logError("atlas-meteo@fran: " + file + " " + e); }
        }
    }
    return lang;
}

// _("… {x} …", { x: valeur })
function _(text, args) {
    let s = dict[text] || text;
    return args ? s.replace(/\{(\w+)\}/g, (m, k) => args[k] === undefined ? m : args[k]) : s;
}
const N_ = s => s;          // marque un texte à traduire plus tard
const language = () => lang;

var exports_ = { setLanguage, parsePo, _, N_, language };
if (typeof module !== "undefined") module.exports = exports_;

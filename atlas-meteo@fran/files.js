/*
 * Atlas Meteo — lecture des fichiers sans bloquer Cinnamon.
 * load() lit en arrière-plan et garde le texte en mémoire ; json() et text() s'en servent ensuite.
 */

const Gio = imports.gi.Gio;

const texts = new Map(), parsed = new Map();

// Texte du fichier, ou null s'il n'existe pas ou n'est pas lisible
function load(path) {
    if (texts.has(path)) return Promise.resolve(texts.get(path));
    if (parsed.has(path)) return Promise.resolve("");
    return new Promise(resolve => {
        Gio.File.new_for_path(path).load_contents_async(null, (file, res) => {
            let text = null;
            try { text = new TextDecoder().decode(file.load_contents_finish(res)[1]); } catch (e) { }
            texts.set(path, text);
            resolve(text);
        });
    });
}

function text(path) { return texts.get(path) || ""; }

// Contenu JSON d'un fichier déjà chargé, ou null ; analysé à la première demande
function json(path) {
    if (!parsed.has(path)) {
        let t = texts.get(path);
        if (!t) return null;
        parsed.set(path, JSON.parse(t));
        texts.delete(path);
    }
    return parsed.get(path);
}

module.exports = { load, text, json };

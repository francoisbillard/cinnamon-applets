/*
 * Atlas Meteo — signalement d'un problème.
 * Rien n'est envoyé par l'applet : elle prépare un texte, que l'utilisateur relit puis publie lui-même sur GitHub.
 * Les signalements sont publics : ni lieu, ni coordonnées, ni favoris, ni recherche, ni nom d'utilisateur.
 */

const GLib = imports.gi.GLib;
const Files = require("./files.js");

const ISSUES = "https://github.com/francoisbillard/cinnamon-applets/issues";      // remplacé par celui du catalogue dans son paquet (tools/package_spice.py)
const REPORTED = ISSUES + "?q=" + encodeURIComponent("is:issue atlas-meteo@fran");
const MAX = 8;                  // dernières erreurs gardées en mémoire
let errors = [];

// Garde l'erreur en mémoire (jamais sur le disque) ; les répétitions sont comptées
function remember(text, now) {
    text = String(text);
    let last = errors[errors.length - 1];
    if (last && last.text === text) { last.n++; last.t = now; return; }
    errors.push({ text, t: now, n: 1 });
    if (errors.length > MAX) errors.shift();
}

function forget() { errors = []; }

// Retire d'un texte tout ce qui peut situer ou identifier quelqu'un. privateTexts : lieu, favoris, recherche…
function clean(text, privateTexts) {
    text = String(text).replace(/\b(?:https?|file):\/\/[^\s"'<>)]+/gi, m => {
        let host = /^https?:\/\/([^\/?#:]+)/i.exec(m);
        return host ? "<" + host[1] + ">" : "<file>";
    });
    let hide = privateTexts.concat([GLib.get_home_dir(), GLib.get_user_name(), GLib.get_real_name(), GLib.get_host_name()])
        .filter(s => s && String(s).trim().length > 1).map(s => String(s).trim()).sort((a, b) => b.length - a.length);
    for (let s of hide) {
        let rx = new RegExp("(?<![\\p{L}\\p{N}])" + s.replace(/[.*+?^${}()|[\]\\\/]/g, "\\$&") + "(?![\\p{L}\\p{N}])", "giu");
        text = text.replace(rx, "<…>");
    }
    return text.replace(/\/(?:home|media|mnt|run|tmp)\/[^\s:"']*(?:\/([^\s:"'\/]+))?/g, (m) => m.split("/").pop() || "<path>")
        .replace(/-?\d{1,3}[.,]\d{2,}/g, "<n>")                 // coordonnées
        .replace(/`/g, "'");
}

const SYSTEM_FILES = ["/etc/os-release", "/proc/cpuinfo"];       // à charger avant details()
function firstMatch(file, rx) {
    let m = rx.exec(Files.text(file));
    return m ? m[1].trim() : "?";
}

// Texte technique joint au signalement, en anglais. info : [libellé, valeur][]
function details(info, privateTexts, now) {
    let lines = info.concat([
        ["System", firstMatch("/etc/os-release", /^PRETTY_NAME="?([^"\n]*)/m)],
        ["Processor", firstMatch("/proc/cpuinfo", /^model name\s*:\s*(.*)$/m)],
    ]).map(([k, v]) => k + ": " + v);
    let list = errors.map(e => "- " + Math.max(0, Math.round((now - e.t) / 60000)) + " min ago" + (e.n > 1 ? " (x" + e.n + ")" : "") + ": " +
        clean(e.text, privateTexts).replace(/\s*\n\s*/g, " | ").slice(0, 260));
    // GitHub refuse les adresses trop longues : les erreurs les plus anciennes partent en premier
    for (;; list.shift()) {
        let text = lines.concat(["", "Recent errors:" + (list.length ? "" : " none")], list).join("\n");
        if (!list.length || encodeURIComponent(text).length < 6000) return text;
    }
}

function issueUrl(text) {
    let body = "**What happens?**\n\n\n\n**How to reproduce it**\n\n1. \n2. \n\n**What did you expect?**\n\n\n\n" +
        "**Technical information**\n\n```\n" + text + "\n```\n\n@francoisbillard\n";          // prévient l'auteur, comme le demande le catalogue
    return ISSUES + "/new?title=" + encodeURIComponent("atlas-meteo@fran: ") + "&body=" + encodeURIComponent(body);
}

module.exports = { REPORTED, SYSTEM_FILES, remember, forget, clean, details, issueUrl };

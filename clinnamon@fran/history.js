/*
 * Clinnamon — conversation history.
 *
 * Claude Code saves every conversation (terminal or headless) as a JSONL file
 * in <config dir>/projects/<working folder, non-alphanumerics → "-">/<id>.jsonl.
 * The chat lists those of its working folder and can resume one with --resume.
 * Files can be large, so the list only reads the start and the end of each.
 */

const Gio = imports.gi.Gio;
const GLib = imports.gi.GLib;
const U = require('./util');

const CHUNK = 96 * 1024;

function configDir() {
    let dir = GLib.getenv("CLAUDE_CONFIG_DIR");
    return dir ? U.expandHome(dir) : GLib.build_filenamev([GLib.get_home_dir(), ".claude"]);
}

/* The model Claude Code uses in this folder when none is asked for: an alias ("opus")
   or a full name; "" when nothing sets it (then it depends on the plan). Same order as
   Claude Code: environment, organisation, folder, user. */
function configuredModel(cwd) {
    let env = GLib.getenv("ANTHROPIC_MODEL");
    if (env) return env;
    for (let f of ["/etc/claude-code/managed-settings.json", cwd + "/.claude/settings.local.json",
                   cwd + "/.claude/settings.json", configDir() + "/settings.json"]) {
        try {
            if (!GLib.file_test(f, GLib.FileTest.EXISTS)) continue;
            let m = JSON.parse(new TextDecoder().decode(GLib.file_get_contents(f)[1])).model;
            if (typeof m === "string" && m) return m === "default" ? "" : m;
        } catch (e) { }   // unreadable: Claude Code reports it itself
    }
    return "";
}

function projectDir(cwd) {
    return GLib.build_filenamev([configDir(), "projects", cwd.replace(/[^A-Za-z0-9]/g, "-")]);
}

function _readRange(file, size, start, length) {
    let stream = file.read(null);
    try {
        if (start > 0) stream.seek(start, GLib.SeekType.SET, null);
        let bytes = stream.read_bytes(length, null);
        return new TextDecoder("utf-8").decode(bytes.get_data() || new Uint8Array(0));
    } finally {
        stream.close(null);
    }
}

function _lines(text, dropFirst) {
    let lines = text.split("\n");
    if (dropFirst) lines.shift();   // probably cut in the middle
    let out = [];
    for (let l of lines) {
        if (!l || l[0] !== "{") continue;
        try { out.push(JSON.parse(l)); } catch (e) { }
    }
    return out;
}

/* Text the user typed, or null for tool results, reminders and commands. */
function userText(msg) {
    let c = msg && msg.content;
    let parts = typeof c === "string" ? [c] : Array.isArray(c) ? c.filter(b => b.type === "text").map(b => b.text) : [];
    let text = parts.filter(t => t && !/^\s*</.test(t)).join("\n").trim();
    return text || null;
}

function attachmentCount(msg) {
    let c = msg && msg.content;
    return Array.isArray(c) ? c.filter(b => b.type === "image" || b.type === "document").length : 0;
}

/* Number of messages the user wrote, counted over the whole file. Only lines that
   can be one are parsed; results are kept until the file changes. */
const _countCache = new Map();
function _countPrompts(file, mtime) {
    let path = file.get_path();
    let hit = _countCache.get(path);
    if (hit && hit.mtime === mtime) return hit.count;
    let count = 0;
    let [ok, data] = file.load_contents(null);
    for (let l of new TextDecoder("utf-8").decode(data).split("\n")) {
        if (!l.includes('"type":"user"') || l.includes('"toolUseResult"') ||
            l.includes('"isMeta":true') || l.includes('"isSidechain":true')) continue;
        try {
            let d = JSON.parse(l);
            if (d.type === "user" && (userText(d.message) !== null || attachmentCount(d.message))) count++;
        } catch (e) { }
    }
    _countCache.set(path, { mtime, count });
    return count;
}

/* "claude-opus-5-5" → "Opus" */
function modelName(id) {
    let m = /^claude-([a-z]+)/.exec(id || "");
    return m ? m[1][0].toUpperCase() + m[1].slice(1) : null;
}

/* Most recent conversations of a working folder:
   [{ id, path, mtime, title, messages, context, model }]. `context` is the size, in
   tokens, of what Claude rereads at each new message (from the last reply). */
function listSessions(cwd, limit) {
    let dir = Gio.File.new_for_path(projectDir(cwd));
    let items = [];
    let en;
    try { en = dir.enumerate_children("standard::name,standard::size,time::modified", Gio.FileQueryInfoFlags.NONE, null); }
    catch (e) { return []; }
    let info;
    while ((info = en.next_file(null))) {
        let name = info.get_name();
        if (!name.endsWith(".jsonl")) continue;
        items.push({ id: name.slice(0, -6), file: dir.get_child(name), size: info.get_size(),
                     mtime: info.get_attribute_uint64("time::modified") * 1000 });
    }
    en.close(null);
    items.sort((a, b) => b.mtime - a.mtime);

    let out = [];
    for (let it of items) {
        if (out.length >= (limit || 50)) break;
        try {
            let head = _lines(_readRange(it.file, it.size, 0, CHUNK), false);
            let tail = it.size > CHUNK ? _lines(_readRange(it.file, it.size, it.size - CHUNK, CHUNK), true) : head;
            let title = null, first = null, last = null, usage = null, model = null;
            for (let d of head.concat(tail)) {
                if (d.type === "assistant" && !d.isSidechain && d.message && d.message.usage) {
                    usage = d.message.usage;
                    model = d.message.model || model;
                }
                if (d.type === "ai-title" && d.aiTitle) title = d.aiTitle;
                else if (d.type === "last-prompt" && d.lastPrompt) last = d.lastPrompt;
                else if (d.type === "user" && !d.isMeta && !d.isSidechain && !first) first = userText(d.message);
            }
            let text = title || first || last;
            if (!text) continue;   // nothing the user wrote: skip
            let context = usage ? (usage.input_tokens || 0) + (usage.cache_read_input_tokens || 0) +
                                  (usage.cache_creation_input_tokens || 0) + (usage.output_tokens || 0) : 0;
            let messages = 0;
            try { messages = _countPrompts(it.file, it.mtime); } catch (e) { }
            out.push({ id: it.id, path: it.file.get_path(), mtime: it.mtime, title: text.replace(/\s+/g, " ").trim(),
                       messages, context, model: modelName(model) });
        } catch (e) { }
    }
    return out;
}

/* Folders that have conversations, most recent first: [{ cwd, mtime, count }].
   The real path comes from the "cwd" field of the newest conversation (the folder
   name under projects/ is lossy: every non-alphanumeric becomes "-"). */
function listProjects(limit) {
    let root = Gio.File.new_for_path(GLib.build_filenamev([configDir(), "projects"]));
    let out = [];
    let en;
    try { en = root.enumerate_children("standard::name,standard::type", Gio.FileQueryInfoFlags.NONE, null); }
    catch (e) { return []; }
    let info;
    while ((info = en.next_file(null))) {
        if (info.get_file_type() !== Gio.FileType.DIRECTORY) continue;
        let dir = root.get_child(info.get_name());
        let newest = null, count = 0;
        try {
            let en2 = dir.enumerate_children("standard::name,standard::size,time::modified", Gio.FileQueryInfoFlags.NONE, null);
            let i2;
            while ((i2 = en2.next_file(null))) {
                if (!i2.get_name().endsWith(".jsonl")) continue;
                count++;
                let m = i2.get_attribute_uint64("time::modified") * 1000;
                if (!newest || m > newest.mtime) newest = { file: dir.get_child(i2.get_name()), size: i2.get_size(), mtime: m };
            }
            en2.close(null);
        } catch (e) { continue; }
        if (!newest) continue;
        // a conversation can move to another folder midway: keep the path whose
        // encoded form is this folder's name
        let cwd = null, key = info.get_name();
        try {
            for (let d of _lines(_readRange(newest.file, newest.size, 0, CHUNK), false))
                if (d.cwd && d.cwd.replace(/[^A-Za-z0-9]/g, "-") === key) { cwd = d.cwd; break; }
        } catch (e) { }
        if (!cwd || !GLib.file_test(cwd, GLib.FileTest.IS_DIR)) continue;
        out.push({ cwd, mtime: newest.mtime, count });
    }
    en.close(null);
    out.sort((a, b) => b.mtime - a.mtime);
    return out.slice(0, limit || 40);
}

/* Messages of a conversation, for display: [{ who: "user"|"assistant"|"tool", text, attachments }]. */
function loadSession(path, callback) {
    let file = Gio.File.new_for_path(path);
    file.load_contents_async(null, (f, res) => {
        let msgs = [];
        try {
            let [ok, data] = f.load_contents_finish(res);
            let cur = null;   // assistant text being gathered
            for (let d of _lines(new TextDecoder("utf-8").decode(data), false)) {
                if (d.isSidechain || d.isMeta) continue;
                if (d.type === "user") {
                    let text = userText(d.message), n = attachmentCount(d.message);
                    if (text === null && !n) continue;   // tool results
                    cur = null;
                    msgs.push({ who: "user", text: text || "", attachments: n });
                } else if (d.type === "assistant") {
                    let c = (d.message && d.message.content) || [];
                    for (let b of (Array.isArray(c) ? c : [])) {
                        if (b.type === "text" && b.text) {
                            if (!cur) { cur = { who: "assistant", text: "" }; msgs.push(cur); }
                            cur.text += (cur.text ? "\n\n" : "") + b.text;
                        } else if (b.type === "tool_use") {
                            cur = null;
                            msgs.push({ who: "tool", name: b.name, input: b.input || {} });
                        }
                    }
                }
            }
        } catch (e) {
            callback(null, e);
            return;
        }
        callback(msgs, null);
    });
}

/* Move a conversation to the trash: its .jsonl and the folder Claude Code keeps
   beside it (sub-agents, large tool results), if any. */
function deleteSession(path) {
    let file = Gio.File.new_for_path(path);
    let dir = Gio.File.new_for_path(path.replace(/\.jsonl$/, ""));
    file.trash(null);
    if (dir.get_path() !== path && dir.query_exists(null)) {
        try { dir.trash(null); } catch (e) { }
    }
}

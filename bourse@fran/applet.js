// Applet Cinnamon « Bourse » : cours de bourse à partir de codes ISIN.
// Source des données : Yahoo Finance (recherche ISIN -> symbole, puis cours).

const Applet = imports.ui.applet;
const PopupMenu = imports.ui.popupMenu;
const Settings = imports.ui.settings;
const St = imports.gi.St;
const Clutter = imports.gi.Clutter;
const GLib = imports.gi.GLib;
const Gio = imports.gi.Gio;
const Soup = imports.gi.Soup;
const Mainloop = imports.mainloop;

const UA = "Mozilla/5.0 (X11; Linux x86_64) CinnamonBourseApplet/1.0";
const SEARCH_URL = "https://query1.finance.yahoo.com/v1/finance/search?quotesCount=10&newsCount=0&q=";
const CHART_URL = "https://query1.finance.yahoo.com/v8/finance/chart/";
const ISIN_RE = /^[A-Z]{2}[A-Z0-9]{9}[0-9]$/;

const COLOR_UP = "#4caf50";
const COLOR_DOWN = "#ef5350";
const COLOR_FLAT = "#9e9e9e";

const CURRENCY = { EUR: "€", USD: "$", GBP: "£", GBp: "p", CHF: "CHF", JPY: "¥", CAD: "C$" };

// Vérifie la clé de contrôle d'un ISIN (algorithme de Luhn).
function isValidIsin(code) {
    if (!ISIN_RE.test(code)) return false;
    let digits = "";
    for (let c of code) digits += isNaN(c) ? (c.charCodeAt(0) - 55).toString() : c;
    let sum = 0;
    let dbl = false;
    for (let i = digits.length - 1; i >= 0; i--) {
        let d = parseInt(digits[i], 10);
        if (dbl) { d *= 2; if (d > 9) d -= 9; }
        sum += d;
        dbl = !dbl;
    }
    return sum % 10 === 0;
}

function fmtNum(n, decimals) {
    if (n === null || n === undefined || isNaN(n)) return "–";
    let s = Math.abs(n).toFixed(decimals);
    let [int, dec] = s.split(".");
    int = int.replace(/\B(?=(\d{3})+(?!\d))/g, " ");
    return (n < 0 ? "-" : "") + int + (dec ? "," + dec : "");
}

function fmtPct(p) {
    if (p === null || p === undefined || isNaN(p)) return "";
    let arrow = p > 0 ? "▲" : (p < 0 ? "▼" : "■");
    return arrow + fmtNum(Math.abs(p), 2) + "%";
}

function colorFor(p) {
    if (p > 0) return COLOR_UP;
    if (p < 0) return COLOR_DOWN;
    return COLOR_FLAT;
}

function esc(s) {
    return GLib.markup_escape_text(String(s), -1);
}

class BourseApplet extends Applet.TextIconApplet {
    constructor(metadata, orientation, panelHeight, instanceId) {
        super(orientation, panelHeight, instanceId);
        this.setAllowedLayout(Applet.AllowedLayout.BOTH);
        this.set_applet_icon_symbolic_name("office-chart-line-symbolic");
        this.set_applet_tooltip("Bourse");

        this._quotes = {};        // code saisi -> données de cours
        this._refreshTimer = 0;
        this._rotateTimer = 0;
        this._rotateIndex = 0;
        this._generation = 0;
        this._lastUpdate = null;

        this._session = new Soup.Session({ user_agent: UA, timeout: 20 });

        this.settings = new Settings.AppletSettings(this, metadata.uuid, instanceId);
        this.settings.bind("isins", "isins", () => this._onListChanged());
        this.settings.bind("preferred-exchange", "preferredExchange", () => {
            this.settings.setValue("symbol-cache", {});
            this.symbolCache = {};
            this.refresh();
        });
        this.settings.bind("panel-mode", "panelMode", () => this._updatePanel());
        this.settings.bind("rotate-interval", "rotateInterval", () => this._updatePanel());
        this.settings.bind("show-price-in-panel", "showPriceInPanel", () => this._updatePanel());
        this.settings.bind("refresh-interval", "refreshInterval", () => this._scheduleRefresh());
        this.settings.bind("symbol-cache", "symbolCache");
        if (!this.symbolCache || typeof this.symbolCache !== "object") this.symbolCache = {};

        this._buildMenu(orientation);
        this.refresh();
    }

    // ---------- Menu ----------

    _buildMenu(orientation) {
        this.menuManager = new PopupMenu.PopupMenuManager(this);
        this.menu = new Applet.AppletPopupMenu(this, orientation);
        this.menuManager.addMenu(this.menu);

        this._listSection = new PopupMenu.PopupMenuSection();
        this.menu.addMenuItem(this._listSection);

        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        // Champ de saisie d'un ISIN
        let entryItem = new PopupMenu.PopupBaseMenuItem({ reactive: false });
        let box = new St.BoxLayout({ vertical: true, x_expand: true });
        this._entry = new St.Entry({
            hint_text: "Ajouter un ISIN ou un ticker puis Entrée",
            can_focus: true,
            track_hover: true,
            x_expand: true,
            style: "min-width: 340px;"
        });
        this._entry.clutter_text.connect("activate", () => this._addFromEntry());
        this._entry.clutter_text.connect("text-changed", () => this._setStatus(""));
        this._status = new St.Label({ text: "", style: "font-size: 0.85em; padding-top: 3px;" });
        this._status.hide();
        box.add_child(this._entry);
        box.add_child(this._status);
        entryItem.addActor(box, { expand: true, span: -1 });
        this.menu.addMenuItem(entryItem);

        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        this._updateItem = new PopupMenu.PopupMenuItem("Actualiser");
        this._updateItem.connect("activate", () => this.refresh());
        this.menu.addMenuItem(this._updateItem);

        let cfg = new PopupMenu.PopupMenuItem("Gérer la liste…");
        cfg.connect("activate", () => this.configureApplet());
        this.menu.addMenuItem(cfg);

        this.menu.connect("open-state-changed", (menu, open) => {
            if (open) {
                this._rebuildList();
                Mainloop.idle_add(() => { global.stage.set_key_focus(this._entry); return false; });
            }
        });
    }

    _setStatus(text, isError) {
        if (!text) { this._status.hide(); return; }
        this._status.set_text(text);
        this._status.style = "font-size: 0.85em; padding-top: 3px; color: " + (isError ? COLOR_DOWN : COLOR_FLAT) + ";";
        this._status.show();
    }

    _rebuildList() {
        this._listSection.removeAll();
        let list = this.isins || [];
        if (list.length === 0) {
            let empty = new PopupMenu.PopupMenuItem("Aucune valeur : ajoutez un code ISIN ci-dessous", { reactive: false });
            this._listSection.addMenuItem(empty);
        }
        list.forEach((entry, index) => {
            this._listSection.addMenuItem(this._makeRow(entry, index));
        });

        let txt = "Actualiser";
        if (this._lastUpdate) txt += "   (mis à jour à " + this._lastUpdate.format("%H:%M:%S") + ")";
        this._updateItem.label.set_text(txt);
    }

    _makeRow(entry, index) {
        let code = (entry.isin || "").trim().toUpperCase();
        let q = this._quotes[code] || {};
        let item = new PopupMenu.PopupBaseMenuItem();

        let row = new St.BoxLayout({ x_expand: true, style: "spacing: 12px;" });

        // Nom + détails
        let left = new St.BoxLayout({ vertical: true, x_expand: true });
        let title = entry.label || q.name || code;
        let nameLbl = new St.Label({ text: "" });
        nameLbl.clutter_text.set_markup("<b>" + esc(title) + "</b>");
        let details = [];
        if (q.name && entry.label) details.push(q.name);
        if (q.symbol) details.push(q.symbol + (q.exchange ? " · " + q.exchange : ""));
        if (q.symbol !== code) details.push(code);
        if (q.time) details.push(q.time);
        let sub = new St.Label({ text: details.join("  ·  "), style: "font-size: 0.8em; color: " + COLOR_FLAT + "; max-width: 420px;" });
        sub.clutter_text.ellipsize = 3; // Pango.EllipsizeMode.END
        left.add_child(nameLbl);
        left.add_child(sub);
        row.add_child(left);

        // Cours + variation
        let right = new St.BoxLayout({ vertical: true, y_align: Clutter.ActorAlign.CENTER });
        let priceLbl = new St.Label({ text: "", x_align: Clutter.ActorAlign.END });
        let chgLbl = new St.Label({ text: "", x_align: Clutter.ActorAlign.END, style: "font-size: 0.85em;" });
        if (q.error) {
            priceLbl.set_text(q.error);
            priceLbl.style = "color: " + COLOR_DOWN + ";";
        } else if (q.price !== undefined) {
            priceLbl.clutter_text.set_markup("<b>" + esc(fmtNum(q.price, q.decimals)) + "</b> " + esc(q.currencySymbol));
            chgLbl.set_text((q.change > 0 ? "+" : "") + fmtNum(q.change, q.decimals) + "  " + fmtPct(q.pct));
            chgLbl.style = "font-size: 0.85em; color: " + colorFor(q.pct) + ";";
        } else {
            priceLbl.set_text("…");
        }
        right.add_child(priceLbl);
        right.add_child(chgLbl);
        row.add_child(right);

        // Bouton suppression
        let del = new St.Button({
            child: new St.Icon({ icon_name: "edit-delete-symbolic", icon_size: 14 }),
            style_class: "popup-menu-item",
            style: "padding: 4px;",
            y_align: Clutter.ActorAlign.CENTER
        });
        del.connect("clicked", () => {
            this._removeAt(index);
            return Clutter.EVENT_STOP;
        });
        row.add_child(del);

        item.addActor(row, { expand: true, span: -1 });
        item.connect("activate", () => {
            let target = q.symbol
                ? "https://finance.yahoo.com/quote/" + encodeURIComponent(q.symbol)
                : "https://www.boursorama.com/recherche/?query=" + encodeURIComponent(code);
            try { Gio.AppInfo.launch_default_for_uri(target, null); } catch (e) { global.logError(e); }
        });
        return item;
    }

    // ---------- Gestion de la liste ----------

    _addFromEntry() {
        let code = this._entry.get_text().trim().toUpperCase().replace(/\s+/g, "");
        if (!code) return;
        if (ISIN_RE.test(code) && !isValidIsin(code)) {
            this._setStatus("Code ISIN invalide (clé de contrôle incorrecte)", true);
            return;
        }
        let list = (this.isins || []).slice();
        if (list.some(e => (e.isin || "").trim().toUpperCase() === code)) {
            this._setStatus(code + " est déjà dans la liste", true);
            return;
        }
        list.push({ isin: code, label: "", show: true });
        this._entry.set_text("");
        this._setStatus("Recherche de " + code + "…");
        this._saveList(list);
    }

    _removeAt(index) {
        let list = (this.isins || []).slice();
        list.splice(index, 1);
        this._saveList(list);
    }

    _saveList(list) {
        this.isins = list;
        this.settings.setValue("isins", list);
        this._onListChanged();
    }

    _onListChanged() {
        // Regroupe les notifications multiples en une seule actualisation.
        if (this._listChangedId) return;
        this._listChangedId = Mainloop.idle_add(() => {
            this._listChangedId = 0;
            this.refresh();
            return false;
        });
    }

    // ---------- Réseau ----------

    _fetchJson(url, callback) {
        let msg = Soup.Message.new("GET", url);
        if (!msg) { callback(null, "URL invalide"); return; }
        this._session.send_and_read_async(msg, GLib.PRIORITY_DEFAULT, null, (session, res) => {
            let data = null, err = null;
            try {
                let bytes = session.send_and_read_finish(res);
                let status = msg.get_status();
                let text = new TextDecoder().decode(bytes.get_data());
                if (status === 404) err = "introuvable";
                else if (status !== 200) err = "HTTP " + status;
                else data = JSON.parse(text);
            } catch (e) {
                err = "réseau";
                global.logWarning("[bourse] " + url + " : " + e.message);
            }
            callback(data, err);
        });
    }

    _resolveSymbol(code, callback) {
        if (!ISIN_RE.test(code)) { callback(code, null); return; }   // ticker saisi directement
        if (this.symbolCache[code]) { callback(this.symbolCache[code], null); return; }

        this._fetchJson(SEARCH_URL + encodeURIComponent(code), (data, err) => {
            if (err) { callback(null, err); return; }
            let quotes = (data && data.quotes || []).filter(q => q.symbol);
            if (quotes.length === 0) { callback(null, "ISIN inconnu"); return; }
            let pref = (this.preferredExchange || "").trim().toUpperCase();
            let best = quotes.find(q => (q.exchange || "").toUpperCase() === pref)
                    || quotes.find(q => q.isYahooFinance)
                    || quotes[0];
            this.symbolCache[code] = best.symbol;
            this.settings.setValue("symbol-cache", this.symbolCache);
            callback(best.symbol, null);
        });
    }

    _fetchQuote(code, symbol, callback) {
        let url = CHART_URL + encodeURIComponent(symbol) + "?range=1d&interval=1d";
        this._fetchJson(url, (data, err) => {
            if (err) { callback({ symbol: symbol, error: err }); return; }
            let r = data && data.chart && data.chart.result && data.chart.result[0];
            if (!r || !r.meta || r.meta.regularMarketPrice === undefined) {
                callback({ symbol: symbol, error: "pas de cours" });
                return;
            }
            let m = r.meta;
            let price = m.regularMarketPrice;
            let prev = m.previousClose !== undefined ? m.previousClose : m.chartPreviousClose;
            let change = prev ? price - prev : 0;
            let pct = prev ? (change / prev) * 100 : 0;
            let decimals = m.priceHint !== undefined ? Math.max(2, m.priceHint) : 2;
            let time = "";
            if (m.regularMarketTime) {
                let dt = GLib.DateTime.new_from_unix_local(m.regularMarketTime);
                let today = GLib.DateTime.new_now_local().format("%Y%m%d");
                time = dt.format(dt.format("%Y%m%d") === today ? "%H:%M" : "%d/%m %H:%M");
            }
            callback({
                symbol: symbol,
                name: m.longName || m.shortName || symbol,
                exchange: m.fullExchangeName || m.exchangeName || "",
                price: price,
                change: change,
                pct: pct,
                decimals: decimals,
                currency: m.currency || "",
                currencySymbol: CURRENCY[m.currency] || m.currency || "",
                time: time
            });
        });
    }

    refresh() {
        let gen = ++this._generation;
        let list = this.isins || [];
        let pending = list.length;
        let codes = list.map(e => (e.isin || "").trim().toUpperCase());

        // Supprime les cours des valeurs retirées
        for (let k of Object.keys(this._quotes))
            if (!codes.includes(k)) delete this._quotes[k];

        if (pending === 0) { this._finishRefresh(); return; }

        codes.forEach(code => {
            const done = (q) => {
                if (gen !== this._generation) return;
                this._quotes[code] = q;
                if (--pending === 0) this._finishRefresh();
                else this._updatePanel();
            };
            if (!code) { done({ error: "code vide" }); return; }
            this._resolveSymbol(code, (symbol, err) => {
                if (gen !== this._generation) return;
                if (err) { done({ error: err }); return; }
                this._fetchQuote(code, symbol, done);
            });
        });
        this._scheduleRefresh();
    }

    _finishRefresh() {
        this._lastUpdate = GLib.DateTime.new_now_local();
        this._updatePanel();
        if (this._status.visible && !this._status.text.startsWith("Code") && !this._status.text.includes("déjà"))
            this._setStatus("");
        if (this.menu.isOpen) this._rebuildList();
    }

    _scheduleRefresh() {
        if (this._refreshTimer) Mainloop.source_remove(this._refreshTimer);
        let secs = Math.max(1, this.refreshInterval || 5) * 60;
        this._refreshTimer = Mainloop.timeout_add_seconds(secs, () => {
            this._refreshTimer = 0;
            this.refresh();
            return false;
        });
    }

    // ---------- Panneau ----------

    _panelSegment(entry) {
        let code = (entry.isin || "").trim().toUpperCase();
        let q = this._quotes[code];
        let name = entry.label || (q && q.symbol ? q.symbol.split(".")[0] : code);
        let box = new St.BoxLayout({ style: "spacing: 4px;", y_align: Clutter.ActorAlign.CENTER });
        let txt = name;
        if (!q || q.price === undefined) txt += (q && q.error) ? " ⚠" : " …";
        else if (this.showPriceInPanel) txt += " " + fmtNum(q.price, 2);
        box.add_child(new St.Label({ text: txt, style_class: "applet-label", y_align: Clutter.ActorAlign.CENTER }));
        if (q && q.price !== undefined) {
            box.add_child(new St.Label({
                text: fmtPct(q.pct),
                style_class: "applet-label",
                style: "color: " + colorFor(q.pct) + ";",
                y_align: Clutter.ActorAlign.CENTER
            }));
        }
        return box;
    }

    _updatePanel() {
        if (this._rotateTimer) { Mainloop.source_remove(this._rotateTimer); this._rotateTimer = 0; }
        if (!this._panelBox) {
            this._panelBox = new St.BoxLayout({ style: "spacing: 14px;", y_align: Clutter.ActorAlign.CENTER });
            this.actor.add_child(this._panelBox);
        }
        this._panelBox.destroy_all_children();
        this.hide_applet_label(true);

        let shown = (this.isins || []).filter(e => e.show !== false && (e.isin || "").trim());

        if (this.panelMode === "icon" || shown.length === 0) {
            this._applet_icon_box.show();
            this._panelBox.hide();
        } else {
            this._applet_icon_box.hide();
            this._panelBox.show();
            if (this.panelMode === "rotate") {
                this._rotateIndex = this._rotateIndex % shown.length;
                this._panelBox.add_child(this._panelSegment(shown[this._rotateIndex]));
                if (shown.length > 1) {
                    this._rotateTimer = Mainloop.timeout_add_seconds(Math.max(2, this.rotateInterval || 5), () => {
                        this._rotateTimer = 0;
                        this._rotateIndex++;
                        this._updatePanel();
                        return false;
                    });
                }
            } else {
                shown.forEach(e => this._panelBox.add_child(this._panelSegment(e)));
            }
        }

        // Info-bulle : récapitulatif complet
        let lines = (this.isins || []).map(e => {
            let code = (e.isin || "").trim().toUpperCase();
            let q = this._quotes[code] || {};
            let name = e.label || q.name || code;
            if (q.error) return name + " : " + q.error;
            if (q.price === undefined) return name + " : …";
            return name + " : " + fmtNum(q.price, q.decimals) + " " + q.currencySymbol + "  " + fmtPct(q.pct);
        });
        if (this._lastUpdate) lines.push("", "Mis à jour à " + this._lastUpdate.format("%H:%M:%S"));
        this.set_applet_tooltip(lines.length ? lines.join("\n") : "Bourse : cliquez pour ajouter un ISIN");
    }

    // ---------- Cycle de vie ----------

    on_applet_clicked() {
        this.menu.toggle();
    }

    on_applet_removed_from_panel() {
        this._generation++;
        if (this._refreshTimer) Mainloop.source_remove(this._refreshTimer);
        if (this._rotateTimer) Mainloop.source_remove(this._rotateTimer);
        if (this._listChangedId) Mainloop.source_remove(this._listChangedId);
        this._refreshTimer = this._rotateTimer = this._listChangedId = 0;
        this._session.abort();
        this.settings.finalize();
    }
}

function main(metadata, orientation, panelHeight, instanceId) {
    return new BourseApplet(metadata, orientation, panelHeight, instanceId);
}

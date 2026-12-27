/*
 * Clinnamon — usage view (shown in the popup and in detached windows).
 * All data comes from the applet; this class only renders it.
 */

const St = imports.gi.St;
const Clutter = imports.gi.Clutter;
const GLib = imports.gi.GLib;
// The applet's own files: the way of Cinnamon 6.8, or the older one that 6.6 still needs.
const Extension = imports.ui.extension;
const Me = Extension.getCurrentExtension ? Extension.getCurrentExtension().imports : null;
const local = name => (Me ? Me[name] : require("./" + name + ".js")).exports_;
const U = local("util");
const { _, fmt, label, num, fmtPct, fmtWhen, fmtDuration, fmtTime, capitalize } = U;

class UsageView {
    /* themeKey(): the theme of the place it is shown in (popup or its own window) */
    constructor(applet, themeKey) {
        this._applet = applet;
        this._themeKey = themeKey || (() => applet.theme);
        this._width = U.SIZE.minW;
        this.actor = new St.BoxLayout({ vertical: true, style_class: "cu-pane" });
        this._body = new St.BoxLayout({ vertical: true, style_class: "cu-body" });
        this.actor.add_child(this._body);
        this._footer = label("", "cu-footer");
        this._footer.clutter_text.line_wrap = true;
        this.actor.add_child(this._footer);
    }

    setWidth(w) {
        let first = !this._shown;
        this._shown = true;
        this._width = w;
        this.actor.set_width(w - 32);   // root padding is 16 px each side
        // bars are fluid and follow the width by themselves
        if (first) this.render();
    }

    destroy() {
        if (this._renderTimer) GLib.source_remove(this._renderTimer);
        this.actor.destroy();
    }

    /* Shown when Claude Code is missing or not signed in. */
    _welcome(kind) {
        let a = this._applet;
        let card = new St.BoxLayout({ vertical: true, style_class: "cu-card cu-welcome" });
        card.add_child(label(_("Welcome to Clinnamon"), "cu-welcome-title"));
        let text = kind === "install"
            ? _("This applet shows how much of your Claude plan you have used, and lets you chat with Claude Code. It uses Claude Code's sign-in, so Claude Code must be installed first.")
            : _("Claude Code is installed. Sign in with your Claude account: a terminal opens, then follow the prompts in your browser.");
        let l = label(text, "cu-welcome-text");
        l.clutter_text.line_wrap = true;
        card.add_child(l);
        if (kind === "install") {
            let n = label(_("Requires a Pro, Max, Team or Enterprise plan; the free plan does not include Claude Code."), "cu-muted");
            n.clutter_text.line_wrap = true;
            card.add_child(n);
        }
        if (kind === "signin") {
            let row = new St.BoxLayout({ style_class: "cu-welcome-buttons" });
            let main = new St.Button({ style_class: "cu-welcome-btn", can_focus: true, label: _("Sign in") });
            U.tip(main, _("Opens a terminal running “claude auth login”"));
            main.connect("clicked", () => a._signIn());
            row.add_child(main);
            card.add_child(row);
        }
        let w = label(_("The applet detects it automatically: no need to restart anything."), "cu-muted");
        w.clutter_text.line_wrap = true;
        card.add_child(w);
        return card;
    }

    /* inner width available for bars inside a card */
    _barWidth() { return this._width - 32 - 30; }

    _card(titleText) {
        let c = new St.BoxLayout({ vertical: true, style_class: "cu-card" });
        if (titleText) c.add_child(label(titleText.toUpperCase(), "cu-card-title"));
        this._body.add_child(c);
        return c;
    }

    _bar(pct, pace, width, height, rgb) {
        let a = this._applet;
        return U.bar(pct, pace, width, height, rgb, this._themeKey(), a._color(pct || 0));
    }

    render() {
        let a = this._applet;
        if (!this._body || this.actor.is_finalized && this.actor.is_finalized()) return;
        this._body.destroy_all_children();

        if (a._setup && !a._data) {
            this._body.add_child(this._welcome(a._setup));
            this._footer.text = "";
            return;
        }

        if (a._error) {
            let card = new St.BoxLayout({ vertical: true, style_class: "cu-card cu-error-card" });
            card.add_child(label(_("Could not fetch usage"), "cu-error-title"));
            let msg = label(a._error, "cu-error-text");
            msg.clutter_text.line_wrap = true;
            card.add_child(msg);
            if (a._data) card.add_child(label(_("Showing the last known values."), "cu-muted"));
            this._body.add_child(card);
        }

        if (!a._data) {
            if (!a._error) this._body.add_child(label(_("Loading…"), "cu-muted"));
            this._footer.text = "";
            return;
        }

        for (let r of a._lockReasons()) {
            let c = new St.BoxLayout({ vertical: true, style_class: "cu-card cu-error-card" });
            c.add_child(label(fmt(_("Limit reached: %s"), r), "cu-error-title"));
            this._body.add_child(c);
        }

        let bw = this._barWidth();
        let limits = a._limits();
        let main = limits.filter(l => l.key === "session" || l.key === "weekly");
        let scoped = limits.filter(l => l.key !== "session" && l.key !== "weekly");
        if (!main.length && scoped.length) main = scoped.splice(0, scoped.length);

        if (main.length) {
            let card = this._card(null);
            main.forEach((l, i) => card.add_child(this._limitRow(l, i === 0, false, bw)));
        }
        if (scoped.length) {
            let c2 = this._card(_("Per-model limits"));
            scoped.forEach(l => c2.add_child(this._limitRow(l, false, true, bw)));
        }

        let bd = a._data.seven_day_breakdown;
        if (bd && Array.isArray(bd.rows) && bd.rows.some(r => num(r.percent) > 0)) {
            let c3 = this._card(_("This week's breakdown"));
            for (let r of bd.rows) {
                if (!(num(r.percent) > 0)) continue;
                let row = new St.BoxLayout({ style_class: "cu-bd-row", reactive: true });
                row.add_child(label(r.display_name || capitalize(r.key), "cu-bd-name"));
                row.add_child(this._bar(r.percent, null, bw - 174, 6, U.theme(this._themeKey()).neutral));
                let v = label(fmtPct(r.percent), "cu-bd-val");
                if (num(r.percent_of_limit) !== null) U.tip(row, fmt(_("%s of the weekly limit"), fmtPct(r.percent_of_limit)));
                row.add_child(v);
                c3.add_child(row);
            }
        }

        let sp = a._spend();
        if (sp) {
            let c4 = this._card(_("Extra usage"));
            let top = new St.BoxLayout();
            top.add_child(label(sp.text, "cu-limit-title-sm"));
            top.add_child(new St.Widget({ x_expand: true }));
            if (sp.pct !== null) top.add_child(label(fmtPct(sp.pct), "cu-pct-sm"));
            c4.add_child(top);
            if (sp.pct !== null) c4.add_child(this._bar(sp.pct, null, bw, 6));
        }

        if (!limits.length && !sp) {
            let c = this._card(null);
            let l = label(_("No usage limits reported for this account."), "cu-muted");
            l.clutter_text.line_wrap = true;
            c.add_child(l);
        }

        let t = a._fetchedAt;
        let foot = t ? fmt(_("Updated %s · every %s min"), fmtTime(t), a.refresh_minutes) : "";
        if (limits.some(l => l.win)) foot += " · " + _("white mark = steady pace");
        this._footer.text = foot;
    }

    _limitRow(l, first, compact, bw) {
        let a = this._applet;
        let box = new St.BoxLayout({ vertical: true, style_class: "cu-limit" + (first ? " cu-limit-first" : "") });

        let top = new St.BoxLayout();
        let names = new St.BoxLayout({ vertical: true, x_expand: true });
        names.add_child(label(l.title, compact ? "cu-limit-title-sm" : "cu-limit-title"));
        let sub = [l.sub, l.money].filter(Boolean).join(" · ");
        if (!compact && sub) names.add_child(label(sub, "cu-limit-sub"));
        top.add_child(names);
        let lvl = a._level(l.pct);
        top.add_child(label(fmtPct(l.pct), (compact ? "cu-pct-sm" : "cu-pct") +
            (lvl === 2 ? " cu-crit" : lvl === 1 ? " cu-warn" : "")));
        box.add_child(top);

        // "steady pace" marker: share of the window already elapsed
        let pace = null;
        if (l.resets && l.win) {
            let elapsed = 1 - (l.resets.getTime() - Date.now()) / l.win;
            if (elapsed > 0 && elapsed < 1) pace = elapsed * 100;
        }
        box.add_child(this._bar(l.pct, pace, bw, compact ? 6 : 9));

        if (l.resets) {
            let left = l.resets.getTime() - Date.now();
            let info = fmt(_("Resets %s · in %s"), fmtWhen(l.resets), fmtDuration(left));
            if (pace !== null && !compact) {
                let diff = l.pct - pace;
                if (diff > 5) info += " · " + _("ahead of pace");
                else if (diff < -5) info += " · " + _("on track");
            }
            let r = label(info, "cu-reset");
            r.clutter_text.line_wrap = true;
            box.add_child(r);
        }
        return box;
    }
}

var exports_ = { UsageView };

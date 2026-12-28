/*
 * Clinnamon — small cards shown while the pointer rests on something, where a tooltip
 * would be a wall of text
 */

const St = imports.gi.St;
const Clutter = imports.gi.Clutter;
const GLib = imports.gi.GLib;
const Pango = imports.gi.Pango;
const Main = imports.ui.main;
// The applet's own files: the way of Cinnamon 6.8, or the older one that 6.6 still needs.
const Extension = imports.ui.extension;
const Me = Extension.getCurrentExtension ? Extension.getCurrentExtension().imports : null;
const local = name => (Me ? Me[name] : require("./" + name + ".js")).exports_;
const U = local("util");
const { _, label } = U;

const DELAY = 350;       // ms, like a tooltip: not while the pointer only passes by
const STEPS = 4;

/* Put a card on screen next to `anchor`, centred on its x (px inside the anchor): on the
   side asked for, or the other one when there is no room; never off the screen. */
function place(card, anchor, x, below) {
    Main.uiGroup.add_child(card);
    U.setDirection(card);
    let m = Main.layoutManager.findMonitorForActor(anchor);
    let [ax, ay] = anchor.get_transformed_position();
    // its height for that width: without it, wrapped text is cut to one line
    let w = card.width, h = Math.ceil(card.get_preferred_height(w)[1]);
    card.set_size(w, h);
    let left = Math.max(m.x + 6, Math.min(m.x + m.width - w - 6, ax + x - w / 2));
    let over = ay - h - 8, under = ay + anchor.height + 8;
    let top = below ? (under + h <= m.y + m.height - 6 ? under : over) : (over >= m.y + 6 ? over : under);
    card.set_position(Math.round(left), Math.round(top));
    card.opacity = 0;
    card.ease({ opacity: 255, duration: 120, mode: Clutter.AnimationMode.EASE_OUT_QUAD });
}

/* What the choice under the pointer (a model, permissions, a system prompt) stands for.
   describe() is called each time the card opens and returns { themeKey, title } and, when
   there is something to say: dot (style class of a coloured dot before the title), text,
   levels ([capability, speed, plan usage] of a model, 1..4), checks ([[name, allowed]]), notes. */
class InfoCard {
    constructor(actor, describe) {
        this._actor = actor;
        this._describe = describe;
        this._timer = 0;
        actor.connect("enter-event", () => { this._wait(); return Clutter.EVENT_PROPAGATE; });
        actor.connect("leave-event", () => { this._hide(); return Clutter.EVENT_PROPAGATE; });
        actor.connect("button-press-event", () => { this._hide(); return Clutter.EVENT_PROPAGATE; });
        actor.connect("notify::mapped", () => { if (!actor.mapped) this._hide(); });
        actor.connect("destroy", () => { this._actor = null; this._hide(); });
    }

    _wait() {
        if (this._timer || this._card) return;
        this._timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, DELAY, () => {
            this._timer = 0;
            if (this._actor && this._actor.mapped) this._show();
            return GLib.SOURCE_REMOVE;
        });
    }

    _show() {
        this._card = this._build(this._describe());
        place(this._card, this._actor, this._actor.width / 2, true);
    }

    _hide() {
        if (this._timer) GLib.source_remove(this._timer);
        this._timer = 0;
        if (this._card) this._card.destroy();
        this._card = null;
    }

    _build(d) {
        let card = new St.BoxLayout({ vertical: true, style_class: "cu-pace-card cu-model-card" });
        U.applyThemeClass(card, d.themeKey);
        let wrapped = (text, cls) => {
            let l = label(text, cls);
            l.clutter_text.line_wrap = true;
            l.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
            card.add_child(l);
        };
        let head = new St.BoxLayout({ style_class: "cu-mode-row" });
        if (d.dot) head.add_child(new St.Label({ text: "●", style_class: d.dot, y_align: Clutter.ActorAlign.CENTER }));
        head.add_child(label(d.title, "cu-card-title"));
        card.add_child(head);
        if (d.text) wrapped(d.text, "cu-card-text");
        if (d.levels) {
            let gauges = new St.BoxLayout({ vertical: true, style_class: "cu-gauges" });
            [_("Capability"), _("Speed"), _("Plan usage")].forEach((name, i) => {
                let row = new St.BoxLayout({ style_class: "cu-gauge" });
                let l = label(name, "cu-gauge-name");
                l.x_expand = true;
                row.add_child(l);
                for (let k = 1; k <= STEPS; k++)
                    row.add_child(new St.Widget({ style_class: "cu-gauge-step" + (k <= d.levels[i] ? " cu-gauge-on" : ""),
                                                  y_align: Clutter.ActorAlign.CENTER }));
                gauges.add_child(row);
            });
            card.add_child(gauges);
        }
        if (d.checks) {
            let list = new St.BoxLayout({ vertical: true, style_class: "cu-gauges" });
            for (let [name, yes] of d.checks) {
                let row = new St.BoxLayout({ style_class: "cu-gauge" });
                let l = label(name, "cu-gauge-name" + (yes ? "" : " cu-check-off"));
                l.x_expand = true;
                row.add_child(l);
                row.add_child(new St.Label({ text: yes ? "✓" : "✕", style_class: yes ? "cu-check-yes" : "cu-check-no" }));
                list.add_child(row);
            }
            card.add_child(list);
        }
        for (let n of d.notes || []) wrapped(n, "cu-muted");
        return card;
    }
}

var exports_ = { InfoCard, place };

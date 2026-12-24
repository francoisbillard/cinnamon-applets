/*
 * Atlas Meteo — téléchargements, avec Soup 3 (Cinnamon 6.0 et plus) ou Soup 2.4 (versions antérieures).
 */

const Soup = imports.gi.Soup;
const GLib = imports.gi.GLib;

function newSession(userAgent, timeout) {
    return new Soup.Session({ user_agent: userAgent, timeout: timeout });
}

// Contenu texte (UTF-8) de l'adresse ; erreur si le réseau échoue ou si la réponse n'est pas 200
function getText(session, url) {
    return new Promise((resolve, reject) => {
        let msg = Soup.Message.new("GET", url);
        if (!msg) { reject(new Error("invalid URL")); return; }
        let finish = (status, reason, data) => {
            if (status !== 200) throw new Error(status >= 100 ? "HTTP " + status : reason || "network error");
            resolve(new TextDecoder().decode(data()));
        };
        if (session.send_and_read_async) {
            session.send_and_read_async(msg, GLib.PRIORITY_DEFAULT, null, (s, res) => {
                try {
                    let bytes = s.send_and_read_finish(res);
                    // status_code et non get_status(), qui échoue sur les codes absents de Soup.Status (429)
                    finish(msg.status_code, "", () => bytes.get_data());
                } catch (e) { reject(e); }
            });
        } else {
            session.queue_message(msg, (s, m) => {
                // sous 100 : erreur de Soup (nom introuvable, délai dépassé…), pas une réponse du serveur
                try { finish(m.status_code, m.reason_phrase, () => m.response_body.flatten().get_as_bytes().get_data()); }
                catch (e) { reject(e); }
            });
        }
    });
}

var exports_ = { newSession, getText };
if (typeof module !== "undefined") module.exports = exports_;

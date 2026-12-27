#!/usr/bin/env python3
"""Prépare une applet au format du catalogue Cinnamon (linuxmint/cinnamon-spices-applets). N'envoie rien.

    tools/package_spice.py atlas-meteo@fran [dossier]        dossier : « dist » par défaut, ou un clone du catalogue

Résultat : <dossier>/<uuid>/{info.json, README.md, screenshot.png, files/<uuid>/…}. Seuls les fichiers suivis par Git
sont copiés, dans leur état actuel. Vérifier ensuite avec leur script : ./validate-spice <uuid>
"""
import json
import os
import re
import shutil
import subprocess
import sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
AUTHOR = "francoisbillard"                      # compte GitHub
TOP = re.compile(r"(README|CHANGELOG)[\w.]*\.md$|screenshot[\w.-]*\.(png|gif)$")      # page du catalogue ; le reste va dans l'applet
CATALOGUE = "https://github.com/linuxmint/cinnamon-spices-applets/%s/master/%s/"
ISSUES = ("https://github.com/%s/cinnamon-applets/issues" % AUTHOR, "https://github.com/linuxmint/cinnamon-spices-applets/issues")
INSTALL = {
    "README.md": "Open **System Settings → Applets → Download**, search for **{name}** and install it, then add it to the panel from the **Manage** tab.\n",
    "README.fr.md": "Ouvrez **Paramètres système → Applets → Télécharger**, cherchez **{name}** et installez-la, puis ajoutez-la au panneau depuis l'onglet **Gérer**.\n",
}


def readme(text, name, uuid, applet):
    """Le catalogue interdit de faire installer depuis ailleurs, et son site n'affiche que les images à l'adresse complète."""
    raw, page = (CATALOGUE % (kind, uuid.replace("@", "%40")) for kind in ("raw", "blob"))
    text = re.sub(r"(?ms)^(## Installation)\n.*?(?=^## )", lambda m: m[1] + "\n\n" + INSTALL[name].format(name=applet) + "\n", text)
    text = re.sub(r'(\]\(|src=")(icons/|icon\.png)', lambda m: m[1] + raw + "files/" + uuid + "/" + m[2], text)
    text = re.sub(r"(\]\()(screenshot)", lambda m: m[1] + raw + m[2], text)
    text = text.replace("](LICENSE)", "](" + page + "files/" + uuid + "/LICENSE)")
    return re.sub(r"\]\((README[\w.]*\.md)\)", lambda m: "](" + page + m[1] + ")", text)


def main():
    if len(sys.argv) not in (2, 3):
        sys.exit(__doc__)
    uuid = sys.argv[1].rstrip("/")
    dest = os.path.join(os.path.abspath(sys.argv[2] if len(sys.argv) == 3 else os.path.join(ROOT, "dist")), uuid)
    os.chdir(ROOT)
    files = subprocess.run(["git", "ls-files", "-z", uuid], check=True, capture_output=True, text=True).stdout.split("\0")[:-1]
    if not files:
        sys.exit("applet inconnue : " + uuid)
    if os.path.isdir(dest):
        if not os.path.exists(os.path.join(dest, "info.json")):
            sys.exit("dossier existant qui ne ressemble pas à une applet du catalogue : " + dest)
        shutil.rmtree(dest)
    applet = json.load(open(os.path.join(uuid, "metadata.json"), encoding="utf-8"))["name"]
    for f in files:
        rel = os.path.relpath(f, uuid)
        out = os.path.join(dest, rel) if TOP.match(rel) else os.path.join(dest, "files", uuid, rel)
        os.makedirs(os.path.dirname(out), exist_ok=True)
        if rel in INSTALL:
            open(out, "w", encoding="utf-8").write(readme(open(f, encoding="utf-8").read(), rel, uuid, applet))
        elif rel == "report.js":                      # les signalements du catalogue vont dans son propre dépôt
            code = open(f, encoding="utf-8").read()
            if code.count(ISSUES[0]) != 1:
                sys.exit("adresse des signalements introuvable dans " + f)
            open(out, "w", encoding="utf-8").write(code.replace(*ISSUES))
        elif rel.endswith(".js"):                     # pas de lien vers une autre source que le catalogue
            code = open(f, encoding="utf-8").read()
            page = "https://github.com/%s/cinnamon-applets/tree/main/%s" % (AUTHOR, uuid)
            code = code.replace(page, CATALOGUE.replace("%s/master", "tree/master", 1) % uuid.replace("@", "%40")).replace(*ISSUES)
            open(out, "w", encoding="utf-8").write(code)
        elif rel == "metadata.json":
            meta = json.load(open(f, encoding="utf-8"))
            if meta.get("website", "").startswith("https://github.com/%s/" % AUTHOR):
                meta["website"] = "https://cinnamon-spices.linuxmint.com"
                with open(out, "w", encoding="utf-8") as o:
                    json.dump(meta, o, indent=4, ensure_ascii=False)
                    o.write("\n")
            else:
                shutil.copyfile(f, out)
        else:
            shutil.copyfile(f, out)
    with open(os.path.join(dest, "info.json"), "w", encoding="utf-8") as f:
        json.dump({"author": AUTHOR}, f, indent=4)
        f.write("\n")
    print("prêt :", dest)


if __name__ == "__main__":
    main()

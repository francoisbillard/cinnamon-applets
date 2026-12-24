#!/usr/bin/env python3
"""Met à jour po/<uuid>.pot et les traductions d'Atlas Meteo (code, paramètres, metadata). Nécessite gettext.

    tools/update_po.py            met à jour le modèle et tous les .po
    tools/update_po.py --check    vérifie seulement que chaque .po est complet
"""
import glob
import json
import os
import re
import subprocess
import sys
import tempfile

APPLET = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "atlas-meteo@fran")
UUID = "atlas-meteo@fran"


def settings_strings():
    meta = json.load(open("metadata.json", encoding="utf-8"))
    out = [meta["name"], meta["description"]]
    schema = json.load(open("settings-schema.json", encoding="utf-8"))
    for key, item in list(schema["layout"].items()) + list(schema.items()):
        if isinstance(item, dict):
            out += [item[k] for k in ("title", "description", "units") if isinstance(item.get(k), str)]
            out += list(item.get("options", {}))
    return list(dict.fromkeys(out))


def complete_header(po):
    """En-têtes exigés par « msgfmt -c », que lance le vérificateur du catalogue Cinnamon."""
    s = open(po, encoding="utf-8").read()
    head, rest = s.split("\n\n", 1)
    date = re.search(r'"POT-Creation-Date: (.*?)\\n"', head).group(1)
    for field, value in (("PO-Revision-Date", date), ("Last-Translator", "François Billard"), ("Language-Team", "none")):
        if field + ":" not in head:
            head = head.replace('"Language:', '"%s: %s\\n"\n"Language:' % (field, value))
    open(po, "w", encoding="utf-8").write(head + "\n\n" + rest)


def main():
    os.chdir(APPLET)
    pos = [p for p in sorted(glob.glob("po/*.po")) if "conflicted" not in p]
    if "--check" not in sys.argv:
        with tempfile.NamedTemporaryFile("w", suffix=".js", encoding="utf-8") as extra:
            extra.write("\n".join("_(%s);" % json.dumps(s, ensure_ascii=False) for s in settings_strings()))
            extra.flush()
            pot = "po/%s.pot" % UUID
            subprocess.run(["xgettext", "--language=JavaScript", "--from-code=UTF-8", "--keyword=_", "--keyword=gettext", "--no-location",
                            "--sort-output", "--package-name=" + UUID, "--output=" + pot, *sorted(glob.glob("*.js")), extra.name], check=True)
        for po in pos:
            subprocess.run(["msgmerge", "--quiet", "--update", "--backup=none", "--no-fuzzy-matching", po, pot], check=True)
            complete_header(po)
    for po in pos:
        print(po, end=" : ", flush=True)
        subprocess.run(["msgfmt", "--check-format", "--statistics", "--output-file=/dev/null", po], check=True)


if __name__ == "__main__":
    main()

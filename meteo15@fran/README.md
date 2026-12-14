# Météo 15 jours — applet Cinnamon

Applet pour Linux Mint Cinnamon (testé sur Cinnamon 6.6).

## Fonctions
- **Panneau** : icône météo + température, et `☂ 14h25` quand la pluie arrive dans l'heure (`☔` s'il pleut déjà).
- **Conditions actuelles** : température, ressenti, vent et rafales, humidité, pression, UV, visibilité, lever et coucher du soleil.
- **Pluie dans l'heure** (façon RainToday) : courbe d'intensité sur l'heure qui vient et bandeau de 12 cases de 5 min (modèles Météo-France AROME / AROME-PI via Open-Meteo), avec un résumé du type « Pluie faible à partir de 23h15 » et une notification optionnelle. Anti fausses alertes : une trace isolée (0,1 mm sur un quart d'heure) est ignorée et la pluie doit être confirmée par AROME HD (1,3 km) à ±15 min, sinon « bruine / averse possible ».
- **Heure par heure** sur 24 h : courbe de température et précipitations.
- **15 jours** : icônes Jour et Nuit (calculées sur les heures de jour, puis de la nuit suivante), cumul de pluie, min/max avec barre de températures, vent (alerte rafales ≥ 60 km/h). Cliquez sur un jour pour voir son détail heure par heure.
- **Indice de confiance** (1 à 5) pour chaque jour : accord entre les 51 scénarios de l'ensemble ECMWF, sur les températures et la pluie. Le détail d'un jour montre les fourchettes de températures et la part de scénarios pluvieux.
- **Carte de France** : régions colorées selon la température, 22 villes avec leur météo en direct. Un clic n'importe où donne les prévisions de la commune (géocodage geo.api.gouv.fr).
- **Recherche** (nom de ville ou code postal) et **favoris** (☆).
- **Menu des favoris** : le bouton « Favoris (n) ▾ » de la barre de titre ouvre un menu déroulant avec la météo actuelle de chaque favori. Un clic affiche le lieu, ✕ le retire ; la dernière ligne ajoute ou retire le lieu affiché.
- **Menu ⋮** (en haut à droite) : À propos (crédits, licences), Sources des données & aide (provenance de chaque donnée et lecture de l'interface), accès aux paramètres.

## Installation
Depuis la racine du dépôt :
```bash
ln -sfn "$PWD/meteo15@fran" ~/.local/share/cinnamon/applets/meteo15@fran
```
Ajoutez ensuite l'applet via *Paramètres système → Applets*. Pour recharger après une modification :
```bash
gdbus call --session --dest org.Cinnamon --object-path /org/Cinnamon --method org.Cinnamon.ReloadXlet 'meteo15@fran' 'APPLET'
```

## Sources de données (gratuites, sans clé)
- api.open-meteo.com : prévisions et prévision immédiate
- geocoding-api.open-meteo.com et geo.api.gouv.fr : recherche et géocodage inverse
- Contours des régions : gregoiredavid/france-geojson (régénérer avec `tools/build_meteo_assets.py`, à la racine du dépôt)

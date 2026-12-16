# Météo 15 jours

**La météo de la France dans votre panneau Cinnamon : 15 jours de prévisions, la pluie dans l'heure et une carte interactive.**

Une applet pour Linux Mint Cinnamon, en français. Elle utilise les modèles de Météo-France (AROME) via Open-Meteo, sans compte ni clé d'API.

![Popup de Météo 15 jours pour Paris : conditions actuelles, pluie dans l'heure, prochaines 24 heures et prévisions sur 15 jours](screenshot.png)

Le panneau affiche l'icône du temps et la température. Cliquez dessus pour ouvrir les prévisions complètes.

---

## Fonctions

- **Panneau** : icône météo et température, et `☂ 14h25` quand la pluie arrive dans l'heure (`☔` s'il pleut déjà).
- **Conditions actuelles** : température, ressenti, vent et rafales, humidité, pression, indice UV, visibilité, lever et coucher du soleil.
- **Pluie dans l'heure** : courbe d'intensité et bandeau de 12 cases de 5 minutes (modèles Météo-France AROME et AROME-PI), avec un résumé du type « Pluie faible à partir de 23h15 » et une notification si vous le souhaitez.
  - Anti fausses alertes : une trace isolée est ignorée, et la pluie doit être confirmée par AROME HD (1,3 km) à ±15 minutes. Sinon l'applet indique « bruine / averse possible ».
- **Prochaines 24 heures** : icônes, courbe de température et précipitations, heure par heure.
- **15 jours** : icônes jour et nuit, cumul de pluie, minimales et maximales avec une barre de températures, vent (alerte dès 60 km/h de rafales). Un clic sur un jour affiche son détail heure par heure.
- **Indice de confiance** de 1 à 5 pour chaque jour : l'accord entre les 51 scénarios du modèle d'ensemble ECMWF, sur les températures et la pluie. Le détail d'un jour montre les fourchettes de températures et la part de scénarios pluvieux.
- **Carte de France** : régions colorées selon la température, et 22 villes avec leur météo en direct. Un clic n'importe où sur la carte donne les prévisions de la commune.
- **Recherche** par nom de ville ou code postal, et **favoris** (☆ à côté du nom du lieu).
- **Menu des favoris** : le bouton « Favoris (n) ▾ » montre la météo actuelle de chaque favori. Un clic affiche le lieu, ✕ le retire.
- **Menu ⋮** : À propos (crédits, licences), Sources des données et aide, Paramètres.

## Prérequis

- **Linux Mint** avec le bureau **Cinnamon**, ou toute distribution qui utilise Cinnamon. Testé sur Linux Mint 22.3 avec Cinnamon 6.6.
- Une connexion Internet. Rien d'autre à installer.

## Installation

L'applet est le dossier `meteo15@fran` du dépôt [cinnamon-applets](https://github.com/francoisbillard/cinnamon-applets). Copiez-le dans votre dossier d'applets :

```bash
git clone https://github.com/francoisbillard/cinnamon-applets.git
mkdir -p ~/.local/share/cinnamon/applets
cp -r cinnamon-applets/meteo15@fran ~/.local/share/cinnamon/applets/
```

Sans git, en une seule commande :

```bash
mkdir -p ~/.local/share/cinnamon/applets && \
curl -L https://github.com/francoisbillard/cinnamon-applets/archive/refs/heads/main.tar.gz \
  | tar xz --strip-components=1 -C ~/.local/share/cinnamon/applets 'cinnamon-applets-main/meteo15@fran'
```

Ajoutez-la ensuite au panneau : clic droit sur le panneau, **Applets**, choisissez **Météo 15 jours** et cliquez sur **+**.
Si elle n'apparaît pas dans la liste, redémarrez Cinnamon : <kbd>Alt</kbd>+<kbd>F2</kbd>, puis `r` et <kbd>Entrée</kbd>.

### Mise à jour

```bash
cd cinnamon-applets && git pull
rm -rf ~/.local/share/cinnamon/applets/meteo15@fran
cp -r meteo15@fran ~/.local/share/cinnamon/applets/
gdbus call --session --dest org.Cinnamon --object-path /org/Cinnamon \
  --method org.Cinnamon.ReloadXlet 'meteo15@fran' 'APPLET'
```

Vos réglages et vos favoris sont conservés.

### Désinstallation

Retirez l'applet du panneau, puis supprimez son dossier :

```bash
rm -rf ~/.local/share/cinnamon/applets/meteo15@fran
```

## Paramètres

Le plus simple est de choisir le lieu depuis la recherche ou la carte de l'applet. Les autres réglages sont dans *clic droit → Configurer* :

| Paramètre | Rôle |
|---|---|
| Nom affiché, sous-titre, latitude, longitude | Le lieu des prévisions (Paris par défaut) |
| Température dans le panneau | Afficher ou masquer la température à côté de l'icône |
| Arrivée de la pluie dans le panneau | Afficher `☂ 14h25` quand la pluie arrive dans l'heure |
| Notification de pluie | Prévenir quand la pluie arrive dans l'heure |
| Actualisation des prévisions | De 5 à 180 minutes (20 par défaut) |
| Actualisation de la pluie dans l'heure | De 5 à 30 minutes (5 par défaut) |

## Sources des données

Toutes gratuites et sans clé d'API :

- **Prévisions** et **pluie dans l'heure** : [Open-Meteo](https://open-meteo.com) (modèles Météo-France AROME, AROME HD et ARPEGE, ECMWF, DWD…).
- **Indice de confiance** : API d'ensemble d'Open-Meteo, modèle ECMWF IFS (51 scénarios).
- **Recherche et géocodage** : Open-Meteo Geocoding et [geo.api.gouv.fr](https://geo.api.gouv.fr) (communes, codes postaux, clic sur la carte).
- **Contours des régions** : [gregoiredavid/france-geojson](https://github.com/gregoiredavid/france-geojson), simplifiés par `tools/build_meteo_assets.py` (à la racine du dépôt), qui dessine aussi les 14 icônes météo.

## Développement

Pour travailler directement dans le dépôt, remplacez la copie par un lien, puis rechargez l'applet après chaque modification :

```bash
ln -sfn "$PWD/meteo15@fran" ~/.local/share/cinnamon/applets/meteo15@fran
gdbus call --session --dest org.Cinnamon --object-path /org/Cinnamon \
  --method org.Cinnamon.ReloadXlet 'meteo15@fran' 'APPLET'
```

Les erreurs sont écrites dans `~/.xsession-errors`.

## Crédits

- Créé par **François Billard**.
- ✦ **Made with Claude.** Cette applet a été développée avec l'aide de Claude (Anthropic). L'auteur l'a conçue, testée et validée.
- Données météo : Open-Meteo (CC BY 4.0), à partir des modèles de Météo-France, de l'ECMWF et du DWD.

## Licence

Code sous licence MIT — voir [LICENSE](LICENSE).

Les contours des régions (`francemap.json`) proviennent d'IGN Admin Express via france-geojson, sous Licence Ouverte 2.0 / Etalab. Les données météo (Open-Meteo) et la recherche de lieux (GeoNames) sont sous CC BY 4.0 et sont créditées dans le menu « À propos ».

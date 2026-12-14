# Bourse — applet Cinnamon

Cours de bourse dans le panneau de Linux Mint Cinnamon, à partir de codes ISIN ou de tickers Yahoo.
Testé sur Cinnamon 6.6 (compatible 5.4 à 6.6).

## Fonctions
- **Panneau** : nom court, cours et variation du jour en couleur (`▲` vert, `▼` rouge) pour chaque valeur cochée.
  Trois modes : toutes les valeurs côte à côte, défilement (une valeur à la fois, durée réglable) ou icône seule.
  Le cours peut être masqué pour n'afficher que la variation.
- **Info-bulle** : récapitulatif de toutes les valeurs et heure de la dernière mise à jour.
- **Menu** (clic sur l'applet) : pour chaque valeur, nom, symbole, place de cotation, heure du dernier cours,
  cours avec sa devise, variation en valeur et en %. Un clic sur une ligne ouvre la fiche Yahoo Finance ;
  l'icône 🗑 retire la valeur.
- **Ajout rapide** : tapez un ISIN ou un ticker dans le champ du menu puis Entrée. La clé de contrôle des ISIN
  est vérifiée (Luhn) et les doublons sont refusés.
- **ISIN → symbole** : l'ISIN est converti en symbole Yahoo, en privilégiant la place de cotation choisie
  (Paris par défaut). La correspondance est gardée en cache.
- **Mise à jour automatique** toutes les 5 minutes (réglable de 1 à 120 min), ou à la demande avec « Actualiser ».

## Paramètres
*Clic droit → Configurer* (ou « Gérer la liste… » dans le menu) :

| Paramètre | Rôle |
|---|---|
| Valeurs suivies | Liste des ISIN / tickers, avec un nom court optionnel et une case « Dans le panneau ». |
| Place de cotation préférée | Code Yahoo de la place : `PAR`, `AMS`, `GER`, `LSE`, `NMS`, `NYQ`… |
| Dans le panneau | Toutes les valeurs cochées, défilement, ou icône seule. |
| Durée d'affichage | En mode défilement, de 2 à 60 secondes. |
| Afficher le cours | Sinon, seulement la variation en %. |
| Fréquence de mise à jour | De 1 à 120 minutes. |

Exemples : `FR0000120271` (TotalEnergies), `FR0000121014` (LVMH), `LU1681043599` (Amundi MSCI World, CW8),
`AAPL`, `TTE.PA`.

## Installation
Depuis la racine du dépôt :
```bash
ln -sfn "$PWD/bourse/bourse@fran" ~/.local/share/cinnamon/applets/bourse@fran
```
Ajoutez ensuite l'applet via *Paramètres système → Applets*. Pour recharger après une modification :
```bash
gdbus call --session --dest org.Cinnamon --object-path /org/Cinnamon --method org.Cinnamon.ReloadXlet 'bourse@fran' 'APPLET'
```

## Source des données
Yahoo Finance, API publique sans clé (`query1.finance.yahoo.com`) : recherche de l'ISIN, puis cours du jour.
Les cours peuvent être différés selon la place de cotation. Données fournies à titre indicatif, sans garantie.

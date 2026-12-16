# Bourse

**Vos cours de bourse dans le panneau Cinnamon, à partir de codes ISIN ou de tickers Yahoo.**

Une applet pour Linux Mint Cinnamon, en français. Saisissez un code ISIN (par exemple `FR0000120271`) ou un ticker (`AAPL`) : l'applet trouve la valeur et affiche son cours et sa variation du jour.

![Bourse : la variation du jour de quatre valeurs dans le panneau, et le menu avec leurs cours détaillés](screenshot.png)

En haut, le panneau. En dessous, le menu qui s'ouvre au clic.

---

## Fonctions

- **Panneau** : pour chaque valeur cochée, son nom court et sa variation du jour, en vert (`▲`) ou en rouge (`▼`). Le cours peut s'afficher aussi.
  - Trois modes : toutes les valeurs côte à côte, défilement (une valeur à la fois) ou icône seule.
- **Info-bulle** : le récapitulatif de toutes les valeurs et l'heure de la dernière mise à jour.
- **Menu** : pour chaque valeur, son nom complet, son symbole, sa place de cotation, l'heure du dernier cours, le cours dans sa devise et la variation en valeur et en %.
  - Un clic sur une ligne ouvre la fiche de la valeur sur Yahoo Finance.
  - ⊗ retire la valeur de la liste.
- **Ajout rapide** : tapez un ISIN ou un ticker dans le champ du menu, puis <kbd>Entrée</kbd>. La clé de contrôle de l'ISIN est vérifiée, et les doublons sont refusés.
- **Du code ISIN au cours** : l'ISIN est converti en symbole Yahoo, en privilégiant la place de cotation de votre choix (Paris par défaut). La correspondance est gardée en mémoire.
- **Mise à jour automatique** toutes les 5 minutes (réglable), ou à la demande avec « Actualiser ».
- **Nombres à la française** : espace pour les milliers, virgule pour les décimales.

## Prérequis

- **Linux Mint** avec le bureau **Cinnamon**, ou toute distribution qui utilise Cinnamon. Testé sur Linux Mint 22.3 avec Cinnamon 6.6 (compatible à partir de Cinnamon 5.4).
- Une connexion Internet. Rien d'autre à installer.

## Installation

L'applet est le dossier `bourse@fran` du dépôt [cinnamon-applets](https://github.com/francoisbillard/cinnamon-applets). Copiez-le dans votre dossier d'applets :

```bash
git clone https://github.com/francoisbillard/cinnamon-applets.git
mkdir -p ~/.local/share/cinnamon/applets
cp -r cinnamon-applets/bourse@fran ~/.local/share/cinnamon/applets/
```

Sans git, en une seule commande :

```bash
mkdir -p ~/.local/share/cinnamon/applets && \
curl -L https://github.com/francoisbillard/cinnamon-applets/archive/refs/heads/main.tar.gz \
  | tar xz --strip-components=1 -C ~/.local/share/cinnamon/applets 'cinnamon-applets-main/bourse@fran'
```

Ajoutez-la ensuite au panneau : clic droit sur le panneau, **Applets**, choisissez **Bourse** et cliquez sur **+**.
Si elle n'apparaît pas dans la liste, redémarrez Cinnamon : <kbd>Alt</kbd>+<kbd>F2</kbd>, puis `r` et <kbd>Entrée</kbd>.

### Mise à jour

```bash
cd cinnamon-applets && git pull
rm -rf ~/.local/share/cinnamon/applets/bourse@fran
cp -r bourse@fran ~/.local/share/cinnamon/applets/
gdbus call --session --dest org.Cinnamon --object-path /org/Cinnamon \
  --method org.Cinnamon.ReloadXlet 'bourse@fran' 'APPLET'
```

Votre liste de valeurs et vos réglages sont conservés.

### Désinstallation

Retirez l'applet du panneau, puis supprimez son dossier :

```bash
rm -rf ~/.local/share/cinnamon/applets/bourse@fran
```

## Paramètres

*Clic droit sur l'applet → Configurer*, ou « Gérer la liste… » dans le menu :

| Paramètre | Rôle |
|---|---|
| Valeurs suivies | La liste des ISIN ou tickers, avec un nom court facultatif et une case « Dans le panneau » |
| Place de cotation préférée | Le code Yahoo de la place à privilégier : `PAR` (Paris), `AMS`, `GER`, `LSE`, `NMS`, `NYQ`… |
| Dans le panneau | Toutes les valeurs cochées, défilement, ou icône seule |
| Durée d'affichage | En mode défilement, de 2 à 60 secondes par valeur |
| Afficher le cours dans le panneau | Sinon, seulement la variation en % |
| Fréquence de mise à jour | De 1 à 120 minutes (5 par défaut) |

Exemples de codes : `FR0000120271` (TotalEnergies), `FR0000121014` (LVMH), `LU1681043599` (Amundi MSCI World, CW8), `AAPL` (Apple), `TTE.PA`.

## Source des données

[Yahoo Finance](https://finance.yahoo.com), sans compte ni clé d'API : la recherche convertit l'ISIN en symbole, puis l'applet lit le cours du jour.
Selon la place de cotation, les cours peuvent être différés. Ils sont donnés à titre indicatif, sans garantie : ne prenez pas de décision d'investissement sur cette seule base.

## Développement

Pour travailler directement dans le dépôt, remplacez la copie par un lien, puis rechargez l'applet après chaque modification :

```bash
ln -sfn "$PWD/bourse@fran" ~/.local/share/cinnamon/applets/bourse@fran
gdbus call --session --dest org.Cinnamon --object-path /org/Cinnamon \
  --method org.Cinnamon.ReloadXlet 'bourse@fran' 'APPLET'
```

Les erreurs sont écrites dans `~/.xsession-errors`, avec le préfixe `[bourse]`.

## Crédits

- Créé par **François Billard**.
- ✦ **Made with Claude.** Cette applet a été développée avec l'aide de Claude (Anthropic). L'auteur l'a conçue, testée et validée.

## Licence

MIT — voir [LICENSE](LICENSE).

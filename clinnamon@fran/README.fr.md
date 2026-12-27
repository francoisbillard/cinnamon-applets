<img src="icon.png" width="112" alt="Icône de Clinnamon : deux anneaux d'utilisation concentriques">

# Clinnamon

[English](README.md) · **Français**

**Votre forfait Claude d'un coup d'œil, et un chat Claude Code, dans votre panneau Cinnamon.**

Une applet pour le bureau Cinnamon (Linux Mint), en douze langues. Elle utilise la connexion du Claude Code déjà présent sur votre ordinateur : aucune clé à copier, aucun mot de passe à saisir.

*Projet indépendant, sans lien avec Anthropic ni approbation de sa part. « Claude » et « Claude Code » sont des marques d'Anthropic.*

![Clinnamon ouverte sur ses deux onglets : Usage, avec les limites de session et de semaine, et Chat, avec une réponse à propos d'un script](screenshot.fr.png)

Le panneau affiche deux anneaux et deux pourcentages : votre session de 5 heures (anneau extérieur) et votre semaine (anneau intérieur). Un clic ouvre la fenêtre.

## Le panneau vous dit ce que fait Claude

![L'applet dans le panneau : au repos, bleue quand Claude travaille, orange et clignotante quand il attend une réponse, verte quand il a fini, rouge quand une réponse a échoué](screenshot-activity.fr.gif)

Cela concerne les chats de l'applet **et toutes les sessions Claude Code de l'ordinateur**, terminaux et éditeurs compris. Lancez une tâche, faites autre chose, et revenez quand la couleur change.

**Passez la souris sur l'applet** pour avoir le détail sans rien ouvrir : vos limites, le temps avant leur réinitialisation, et ce que fait chaque session.

![L'infobulle au-dessus du panneau : limites de session, de semaine et de Fable avec leur réinitialisation, puis trois sessions avec leur état](screenshot-tooltip.fr.png)

Vous préférez les notifications ? Choisissez les couleurs, les notifications système, les deux ou rien, ainsi que vos propres couleurs, dans *Réglages → Activité*.

## Fonctions

### Votre forfait

- **Session en cours et semaine**, avec l'heure de réinitialisation et un compte à rebours.
- **Repère de rythme régulier** sur chaque barre : au-delà, vous consommez votre forfait plus vite qu'il ne se recharge.
- **Limites par modèle**, répartition de la semaine, et crédits supplémentaires si votre forfait en a.
- **Alertes** à 75 % et 90 %, réglables.

### Vos terminaux

![Trois sessions Claude Code en haut de la fenêtre : l'une attend une réponse, une autre a fini, la dernière travaille](screenshot-sessions.fr.png)

Quand une session d'un terminal a besoin de vous, la fenêtre la nomme. Un clic met son terminal au premier plan.

### Discuter avec Claude Code

![À gauche, l'historique des conversations d'un dossier. À droite, le choix du modèle, avec les versions d'Opus](screenshot-chat.fr.png)

- **Réponses affichées au fil de l'écriture**, avec tableaux, blocs de code et bouton Copier.
- **Historique des conversations**, dossier par dossier, y compris celles commencées dans un terminal.
- **Choix du modèle** pour chaque conversation, à tout moment.
- **Images et fichiers** : collez une image, joignez des fichiers, ou déposez-les sur une fenêtre détachée.
- **Sélection du texte à la souris**, collé d'un clic du milieu comme partout sous Linux.
- **Droits toujours visibles** : jaune en lecture seule (par défaut), orange si Claude peut modifier des fichiers, rouge pour l'accès complet.

### Prompts système

![À gauche, la liste des prompts système. À droite, l'éditeur de prompt](screenshot-prompts.fr.png)

Écrivez une consigne une fois (« réponds par oui ou non », « traduis tout ce que j'envoie »), donnez-lui un nom, et appliquez-la à une conversation d'un clic. L'étoile en choisit une par défaut.

### Fenêtres détachées

![Trois fenêtres détachées : l'utilisation en gris, un chat traducteur en bleu, un chat de programmation en violet](screenshot-windows.fr.png)

Placez l'utilisation ou une conversation dans sa propre fenêtre sur le bureau, autant que vous voulez. Chacune a son modèle, son prompt, son dossier et son thème. Les fenêtres reviennent à leur place à la prochaine ouverture de session ; les conversations précédentes sont dans l'historique.

### Douze thèmes

![Le chat dans les douze thèmes de couleur](screenshot-themes.png)

Minuit, Océan, Forêt, Violet, Rose, Braise, Couchant, Nord, Graphite, Contraste élevé, Clair et Papier.

*Les chiffres et les conversations de ces captures sont fictifs.*

## Prérequis

- Le bureau **Cinnamon**. Testé sur Linux Mint 22.3 (Cinnamon 6.6, X11).
- **Claude Code** (la commande `claude`), récent, installé et connecté avec un forfait **Pro, Max, Team ou Enterprise**. L'applet ne l'installe pas. Avec une clé API, il n'y a pas de limite de forfait à afficher.

## Installation

```bash
git clone https://github.com/francoisbillard/cinnamon-applets.git
mkdir -p ~/.local/share/cinnamon/applets ~/.local/share/locale/fr/LC_MESSAGES
cp -r cinnamon-applets/clinnamon@fran ~/.local/share/cinnamon/applets/
msgfmt -o ~/.local/share/locale/fr/LC_MESSAGES/clinnamon@fran.mo cinnamon-applets/clinnamon@fran/po/fr.po
```

La dernière commande met la fenêtre des réglages en français ; elle demande le paquet `gettext`. L'applet elle-même n'en a pas besoin.

Faites ensuite un clic droit sur le panneau, choisissez **Applets**, sélectionnez **Clinnamon** et cliquez sur **+**.
Si elle n'est pas dans la liste, redémarrez Cinnamon : <kbd>Alt</kbd>+<kbd>F2</kbd>, puis `r` et <kbd>Entrée</kbd>.

Pour mettre à jour, actualisez le dépôt, refaites les deux dernières commandes et redémarrez Cinnamon. Vos réglages et vos prompts sont conservés. Les nouveautés de chaque version sont dans le [journal des versions](CHANGELOG.md) (en anglais), et dans l'applet : cliquez sur le numéro de version.

## Réglages

Tout se trouve dans *clic droit → Configurer* :

| Page | Ce que vous choisissez |
|---|---|
| **Général** | langue, pourcentages et anneau dans le panneau, thème, seuils d'alerte, fréquence d'actualisation |
| **Activité** | couleurs, notifications, les deux ou rien ; la couleur de chaque état ; l'animation |
| **Chat** | ce que Claude peut faire, modèle par défaut, dossier de travail |
| **À propos** | version, auteur, licence, code source, signalement d'un problème |

⚠️ **L'accès complet** permet à Claude de lancer des commandes sur votre ordinateur sans demander. Le chat n'a pas de fenêtre de confirmation : restez en lecture seule si vous n'avez pas besoin de plus.

## Vie privée

- **Votre connexion** : l'applet lit le fichier où Claude Code la conserve (`~/.claude/.credentials.json`), ne le modifie jamais, et ne l'utilise qu'avec `api.anthropic.com`.
- **Vos messages** passent par la commande `claude`, exactement comme dans un terminal, et comptent dans votre forfait.
- **Le suivi des sessions** est local : il utilise `claude agents --json`, qui n'envoie rien et ne consomme rien.
- Aucune statistique, aucun autre serveur.

Si votre connexion a expiré, l'applet demande à Claude Code de la renouveler, avec une commande qui n'appelle pas le modèle. Cela se désactive dans les réglages.

## Bon à savoir

- Les chiffres d'utilisation viennent de l'adresse que Claude Code utilise pour son propre écran `/usage`. Ce n'est **pas une interface publique documentée** : elle peut changer sans prévenir, et l'applet devrait alors être mise à jour.
- Une session de terminal passe au vert même si sa dernière phrase est une question : seules les questions et les demandes d'autorisation propres à Claude Code la font passer à l'orange. Dans les chats de l'applet, une réponse qui se termine par une question suffit.
- Si une fenêtre de terminal a plusieurs onglets, l'applet met la fenêtre au premier plan, pas l'onglet.

## Langues

Français, anglais, allemand, espagnol, italien, néerlandais, polonais, portugais (Brésil), russe, turc, japonais et chinois simplifié. L'applet suit la langue du système ; choisissez-en une autre dans *Réglages → Général → Langue*, le changement est immédiat. La fenêtre des réglages, elle, suit toujours la langue du système.

Le français et l'anglais sont tenus à jour par l'auteur. Les autres langues ont été écrites avec Claude et n'ont pas encore été relues par des personnes dont c'est la langue : les corrections sont bienvenues. Pour en ajouter une, copiez `po/clinnamon@fran.pot` vers `po/<langue>.po` et traduisez-le.

## Crédits et licence

Créée par **François Billard**. ✦ **Faite avec Claude** : développée avec l'aide de Claude (Anthropic), conçue, testée et validée par l'auteur.

Code sous licence MIT, voir [LICENSE](LICENSE).

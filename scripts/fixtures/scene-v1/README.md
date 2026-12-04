# Corpus portable des scènes v1 et v2

Le lot C133 a établi le corpus de lecture du studio Flame Lab à partir de `01a3659`.
C166 y fixe le rejet des doublons et la protection des enveloppes trop longues.
Chaque cas décrit un document de réglages visuels ou son transport et peut
être rejoué directement par les lecteurs de la même couche.

`npm run c133` rejoue le corpus dans Node. `npm run c133 -- --write`
régénère uniquement les champs `expected` à partir du lecteur TypeScript.
Relire leurs différences avant de valider une évolution du contrat.

## Fichiers et attendus

Chaque fichier JSON UTF-8 porte `version` (version du corpus), `category`
(nom du fichier sans extension) et un tableau `cases`. Chaque entrée contient
`id` (unique dans le corpus), `input` et `expected`.

| Fichier | Couverture |
| --- | --- |
| `valid.json` | Un document de création par recette du studio, quatre tiers couverts. |
| `legacy.json` | Formes v1 antérieures et leur normalisation à la lecture. |
| `neutral.json` | Défauts ajoutés, options neutres omises, surcharges zéro conservées. |
| `edited.json` | Caméra, paramètres visuels, domaine, outils, vent et rafales. |
| `corrupt.json` | Refus de syntaxe et de schéma, borne de taille inclusive et doublons. |
| `share.json` | Fragments, URL HTTPS et lien profond Electron, erreurs de transport. |
| `autosave.json` | Ancienne sauvegarde, emplacements du studio, priorité de chargement et refus. |
| `positions.json` | 35 cas C156a de version 2. Poses, dimensions, corruption et transports mixtes. |

`expected.document` contient le document canonique complet, ou `null` si
aucun document n'est fourni. Comparer les objets sans tenir compte de l'ordre
de leurs membres et conserver l'ordre des tableaux. Lors de cette comparaison,
une clé absente diffère d'une clé présente à zéro. Les cas `studio-start` attendent
aussi `decor` (id du catalogue ou `null`) et `startupTierEligible` (booléen).
Le décor issu de la query est indépendant du document v1.
Les 121 cas historiques comparent tous les champs après projection du numéro
de version. Trois témoins de version inconnue utilisent désormais la version 3.
Les cas C156a comparent le document v2 canonique complet.
Un cas `studio-slot` peut aussi porter `expected.warning` (`future-slot` ou
`slot-size`) à côté d'un document. L'enveloppe reste en lecture seule pendant
qu'une ancienne sauvegarde de la même recette fournit le document.

`expected.reject` donne un `code` et, pour les erreurs du lecteur de document,
un `path`. Le chemin emploie la notation pointée et des indices commençant
à zéro, par exemple `flow.wind[1]`. `JSON` désigne la couche de lecture
du texte et `document` la racine. Les clés hors lettres ASCII, chiffres et
underscore sont entre crochets sous forme de chaîne JSON. Le pilote traduit les diagnostics français
actuels en ces codes portables.

## Formes de l'entrée

| `input.kind` | Données et opération |
| --- | --- |
| `scene` | Sérialiser `value` en texte JSON compact et le lire comme un document. |
| `scene-text` | Lire `text` tel quel. Ce format préserve un JSON mal formé, un exposant hors capacité et les clés dupliquées. |
| `hash` | Lire `text` comme fragment, préfixe `#flame-core-v1=` inclus. Le payload encode du JSON UTF-8 en base64url sans remplissage. Le fragment vide est admis. |
| `url` | Extraire le fragment de l'URL absolue `text`, puis le lire. La query ne surcharge pas le document partagé. |
| `autosave` | Lire la clé historique `flame-core:scene:v1` dans le stockage `entries`. |
| `studio-slot` | Consulter l'emplacement du studio pour `preset` et, si fourni, `decor`, dans `entries`. `entryState` peut porter l'identité d'une retouche d'un ancien décor. |
| `studio-start` | Ouvrir le studio en mode lecture avec l'URL `text` et le stockage `entries`. Les cas fournis attendent une ouverture sans avis. |

Une entrée textuelle peut fournir un `suffix` facultatif de la forme
`{ "unit": " ", "count": 16300 }`. Il faut ajouter exactement `count`
copies de `unit` au champ `text`. Le corpus emploie un espace ASCII ou
`a` pour atteindre les limites de longueur sans allonger les fichiers.
`entries` associe des clés littérales à des chaînes ou à ce même objet
`{ text, suffix }`. Une clé omise correspond à une entrée absente. La lecture
ne provoque ni réécriture ni suppression.

Les lecteurs rejettent le premier doublon de clé rencontré dans un JSON bien
formé. Ils comparent les unités UTF-16 des clés décodées par les règles JSON.
Ainsi `"a"` et `"\u0061"` désignent la même clé, et `"a\"b"` et `"a"` sont
distinctes. La comparaison respecte la casse et les unités d'origine après
décodage, sans normalisation Unicode. Les exposants `1e309` et `-1e309` sont des nombres
syntaxiquement valides dont la conversion dépasse la plage des flottants
IEEE 754 sur 64 bits.
Le lecteur les refuse au chemin de la valeur. Le lecteur de document compte
16 384 unités de code UTF-16 au maximum. Le lecteur de fragment applique sa
propre taille maximale au texte base64url et retire un BOM UTF-8 initial au
décodage.

L'emplacement courant est `flame-studio:scene:v1:preset:<preset>` ou
`flame-studio:scene:v1:scene:<decor>`. Son enveloppe v1 contient `version`,
`revision` et `document`. En l'absence d'une enveloppe utilisable,
le studio peut reprendre l'autosave global, puis l'ancienne copie de recette
`flame-studio:palette:scene:v1:<preset>`. La reprise d'un autosave global pour
un décor demande la même identité dans `entryState.studioSceneEdit`.
La limite d'une enveloppe studio est de 16 544 unités UTF-16 incluses.
Au-delà, le lecteur signale `slot-size` avant toute analyse JSON et protège
le texte contre l'écrasement par une sauvegarde. Dans la limite, une enveloppe
future reste opaque et préservée sous `future-slot`.

## Codes de rejet

| Code | Sens |
| --- | --- |
| `json-size`, `json-syntax` | Texte de document trop long ou JSON invalide. |
| `duplicate-key` | Clé répétée dans un objet du document. Le chemin désigne cet objet. |
| `unknown-version` | Version du document différente de la valeur numérique 1. |
| `required-key`, `unknown-key` | Champ requis absent ou clé inconnue. |
| `object-required`, `boolean-required`, `vec3-required` | Type ou forme attendus. |
| `finite-number-required`, `integer-required` | Nombre fini ou entier attendu. |
| `nonzero-vector-required`, `out-of-range` | Direction nulle interdite ou valeur hors bornes. |
| `unknown-reference`, `unavailable-tool`, `incompatible-tools` | Référence inconnue, outil indisponible ou association d'outils refusée. |
| `unsupported-value`, `recipe-constraint` | Valeur hors ensemble discret ou restriction de la recette. |
| `url-required`, `share-format`, `share-size`, `share-encoding` | URL non absolue, préfixe inconnu, fragment trop long ou encodage invalide. |
| `corrupt-slot`, `future-slot`, `slot-size` | Emplacement sans document utilisable à cause d'une corruption, d'une version future ou d'une enveloppe trop longue. Les deux derniers cas sont en lecture seule. |

Les erreurs après décodage du fragment ou lecture de l'autosave historique
gardent les codes du document. L'emplacement du studio signale une corruption
de l'enveloppe ou de son document par le même code `corrupt-slot`. Une ancienne
sauvegarde utilisable peut prendre le relais.

[Journal C133](../../../docs/refonte/journal/C133.md)

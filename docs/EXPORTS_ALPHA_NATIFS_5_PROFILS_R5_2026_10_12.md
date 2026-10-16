# Exports alpha natifs sur cinq profils — R5

Les sept recettes passent leurs sorties natives sur le build courant **c9f0/4465** :
35 couples recette/profil, **315 téléchargements et 1 440 PNG de séquence**
reçus puis relus. Cette preuve qualifie les exports par défaut ; la matrice
native de performance garde sa portée propre.

| Famille | Recettes | Profils | Parcours / PNG |
| --- | --- | --- | --- |
| Sources | Jet animé, Vortex, Impulsion, Fumée soufflée | Faible, Safe, Équilibré, Référence, Haute | 20 / 480 |
| Scènes guidées | Nappe, Bois, Pièce | Les cinq mêmes profils | 15 / 960 |

Les sources produisent 24 images à 2 FPS sur 12 s ; les scènes guidées 64 images
à 2 FPS sur 32 s. Grilles et budgets effectifs sont contrôlés. La méthode PNG
est `scene-coverage-transmittance-max-emission-v1`, y compris dans les atlas.
Scène 8, configuration 1 et bundle 2 restent inchangés ; cette tranche ne
modifie pas le moteur.

Chaque couple reçoit neuf téléchargements. ZIP/CRC, pixels décodés,
configuration/bundle, sources/forces et fichiers des modèles sont relus.
Les trois stills restaurés par cas sont exacts en pixels. Annulation bouton,
Escape et échec d’encodage ne produisent pas de téléchargement partiel.
Pièce contrôle aussi la disponibilité collision stable après les actions.
Le consommateur HTML vérifie cadence, pause/reprise et fonds clair/sombre.
Ces checks ne constituent pas un verdict esthétique sur les flammes.

Trois reçus guidés Safe proviennent de la qualification précédente du même
build et des mêmes helpers : 27 téléchargements et 192 PNG. Leurs attestations,
SHA, paramètres et fichiers sont contrôlés avant copie ; lecteurs et
consommateurs sont rejoués. `receivedBeforeThisCampaign` marque leur réutilisation
et le lecteur compare les fichiers à leur origine. Les 32 parcours nouveaux
apportent 288 téléchargements et 1 248 PNG.

Le premier lanceur échoue en préparation Python avant tout export. Le second
exécute les 35 parcours, puis son lecteur global guidé attend le nom de méthode
v2 historique. Le littéral est corrigé pour le nom alpha v1 réellement reçu,
et les fichiers existants sont relus. Le job natif global exit 1 reste consigné
comme tel ; sources et journaux échoués sont conservés. Un contrôle préalable
aux métadonnées Portly expirées n’a pas de résultat conservé ; une validation
fraîche précède la correction. Aucun changement de shader n’est revendiqué.

La [matrice R0b courante](./BASELINE_ALPHA_ROADMAP_2026_10_12.md) passe sur ce
build. Flamme, optique, fusion et cache expérimentaux sont off dans ces exports.
Les cinq profils d’export ne certifient pas toutes les fonctions runtime,
le cache lumineux natif, le réimport GPU, le checkpoint portable, la physique
ou Windows/NVIDIA. R2d reste off, coût NO-GO ; le mandat R0–R7 reste ouvert.

Build `c9f0a78e5079bc0e76758addbda71e77d90cbf84eb9f247809e719cb26225ca0`, sources `44658c3cadf09bb288e77435af9c536103d54048fc6dcc3a1e5d786a93cfa577`, sorties `5b3b4c2b0bd5afb5158b63bdf10f5920236e1c9cca133a7843529c684dddbe89`. Les quatre fichiers de protocole de chaque matrice sont identiques avant/après ; le lecteur corrigé est scellé séparément.

Relecture corrigée et validations avant/après : tmp_c62a2a08, exit 0, 2026-10-12T11:00:31Z. Provenance et manifeste vérifiés, runtime inchangé.

- source : `artifacts/native-alpha-source-export-matrix-2026-10-12/campaign-r1/report.json`, SHA-256 8e5532e283f3ea8907af053dde94e61ab66bf37444f74b38efc365e365e15a30 ; revue `artifacts/native-alpha-source-export-matrix-2026-10-12/campaign-r1/review.json`, SHA-256 9838d6a7ddd9f05473ee1f4baf045a94b131bec28a31673556b12ac83c0ced55.
- guided : `artifacts/native-alpha-guided-export-matrix-2026-10-12/campaign-r1/report.json`, SHA-256 3288d4334718fd1f69ce88047bec0888a704f70b30650a62ec2dafdb3fb5a48e ; revue `artifacts/native-alpha-guided-export-matrix-2026-10-12/campaign-r1/review.json`, SHA-256 8abb055810d84b482d88c17ac065e87cfdc3dc9dd7dfea28c30136f4733e647c.

Archive consolidée : `artifacts/native-alpha-export-protocol-2026-10-12/evidence-qualified-r1`,
**2 221 fichiers hors index**. La relecture du 12 octobre à 15:32 UTC vérifie
leurs tailles/SHA et les identités source/build/sorties courantes. Index SHA-256
`7e6d1c595668eeb8d3c79b15a7c961f29db0628587523d23c9ef9ca43433d26a`.
Les sources runtime sont incluses par référence à l’archive alpha de 2 597
fichiers précédemment vérifiée ; ce paquet n’est pas autonome.

Le reçu terminal du premier archiver n’est plus disponible. Le job de
relecture fraîche `tmp_1403a863` passe, exit 0, 15:32:35–15:33:31 UTC, avec
`validate:project` et contrôle de provenance. Les reçus et l’index relu restent
dans `artifacts/native-alpha-export-protocol-2026-10-12/operations/`.

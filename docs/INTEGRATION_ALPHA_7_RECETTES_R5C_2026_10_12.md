# Intégration Three.js des sept recettes alpha

Qualification du **12 octobre 2026** sur les sources courantes **c9f0/4465**.
Les 35 couples natifs recette/profil passent dans un hôte partagé puis dans
l’exemple Three.js compilé : paramètres, assets, redémarrage à froid, replay,
réexport, réimport et annulations. Le runtime principal reste inchangé.

| Parcours | Couverture | Reçus relus |
| --- | --- | --- |
| Hôte partagé | Sept recettes × cinq profils | 175 PNG, 70 A/A, 35 replays en pixels exacts, 245 paires de hashes GPU niveau 0 |
| Exemple compilé | Les 35 mêmes couples | 70 téléchargements JSON/bundle, 140 PNG, lecture et réimport par le contrôle de fichiers |

Jet animé, Vortex, Impulsion, Fumée soufflée, Nappe, Bois et Pièce utilisent les
profils Faible, Safe, Équilibré, Référence et Haute. Les entrées proviennent des
[exports natifs courants](./EXPORTS_ALPHA_NATIFS_5_PROFILS_R5_2026_10_12.md) ;
leurs reports, fichiers et attestations sont vérifiés avant chargement.
Les pilotes Safe constituent des preuves distinctes ; les deux matrices
complètes rejouent leurs 35 cas, sans réutilisation de reçus de consommateurs.

## Hôte partagé et état simulé

Un renderer et son device restent possédés par l’hôte. Chaque effet démarre
en pause à t=0, sans gaz ni champs transitoires disponibles. Deux replays de
360 sous-pas atteignent 3 secondes simulées et donnent les mêmes hashes de
dye, vitesse, pressure A/B, flame A/B et source, ainsi que les mêmes images.
Les sorties de configuration redémarrent à froid et conservent sources,
forces, look, sélection et fichiers des modèles avec leurs SHA.

Les sources directionnelles suivent le temps simulé sans déplacer la géométrie
solide. Les stocks VFX Nappe/Bois décroissent pendant le replay et redémarrent
à leur état froid ; les tableaux CPU restent finis et bornés. Pièce attend sa
collision statique prête. Ces stocks constituent des sources VFX.

La relecture supplémentaire contrôle 700 tailles de payloads scalaires sur
35 couples, conformes au nombre de cellules du profil prescrit. Elle n’observe
pas séparément les dimensions de chaque axe ou les budgets de rendu effectifs.
Les payloads GPU bruts ne sont pas archivés ; la preuve compare leurs hashes,
sans qualification de tous les champs ni validation physique.

Les huit gardes couvrent pré-annulation, version inconnue, checksum corrompu,
annulation aux phases validated/initialized/restored, lease exclusive du
renderer et boucle hôte conservée pendant un retrait avec fence différée.
Trois tours sur les sept recettes Safe conservent zéro texture possédée vivante,
aucune double destruction et un nombre de buffers stable après chauffe.
Ces compteurs ne mesurent pas la VRAM pilote ou une absence exhaustive de fuite.

## Consommateurs compilés

Les 49 fichiers de l’exemple compilé ont l’empreinte
`045ba3c605af9c74d6781d942e3eda046025c9ac6e142e01e7383282c7bf7fa3`. Chaque paire native est choisie dans le contrôle
de fichiers, jouée au moins trois secondes simulées, réexportée en deux
téléchargements réellement reçus puis réimportée en pause à zéro.
Les assets et prescriptions restent exacts. Les adaptateurs des 35 cas sont
non fallback ; les interfaces à 1100 et 560 px et le focus du contrôle sont vérifiés.

Une version refusée conserve l’effet et sa caméra ; une annulation pendant
un vrai compute en attente nettoie l’effet ; son retrait pendant une fence
différée laisse l’hôte présent. L’exemple applique la caméra du document à
l’import ; l’API conserve les ressources et la boucle appartenant à l’hôte.
Le spot blanc est routé temporairement sur le layer 10 durant le rendu de
l’effet, avec restauration du masque dans un finally.

## Incident de livraison des assets

La première matrice compilée échoue après 15 cas, au chargement initial :
six ERR_CONNECTION_RESET puis timeout, avant disponibilité de l’effet.
Son exit 1 et les sources du protocole sont conservés.
Le serveur Python reste vivant ; trois replays isolés passent.
Un probe HTTP hors navigateur reproduit huit resets sur 130 requêtes avec
six connexions, tandis que les 130 requêtes en série passent.

Le serveur de cette campagne est remplacé par le preview Vite sur les mêmes
49 fichiers. Les 130 requêtes concurrentes passent avec contenus SHA exacts,
puis la matrice complète de 35 consommateurs passe. Le mécanisme bas niveau
des resets n’est pas établi ; aucune correction GPU n’est revendiquée.
Les erreurs, logs et probes restent dans le dossier operations et dans les
campagnes échouées. Aucune garde n’est relâchée pour obtenir ce résultat.

## Identités et portée

Build natif `c9f0a78e5079bc0e76758addbda71e77d90cbf84eb9f247809e719cb26225ca0`,
sources `44658c3cadf09bb288e77435af9c536103d54048fc6dcc3a1e5d786a93cfa577`
(358 fichiers), sorties principales
`5b3b4c2b0bd5afb5158b63bdf10f5920236e1c9cca133a7843529c684dddbe89` (61 fichiers).
Les fichiers du protocole, les entrées natives, les sources et le compilé
restent identiques avant/après chaque matrice complète.
Scène/autosave 8, configuration 1 et bundle 2 restent inchangés.

Les options flamme, optique, fusion et cache sont désactivées dans les entrées.
Cette qualification porte sur les configurations natives par défaut et leur
redémarrage, sans checkpoint portable, cache GPU natif, SLA de performance,
verdict esthétique final ou preuve Windows/NVIDIA. La baseline principale
conserve sa [portée R0b](./BASELINE_ALPHA_ROADMAP_2026_10_12.md).
Le détail du jet, le coût complet, les caches et le mandat R0–R7 restent ouverts.

## Reçus

- Avant : `tmp_9d039a8d`, exit 0, validate:project et provenance.
- Pilote partagé et compilation : `tmp_8f04d8c8`, exit 0, sept Safe.
- Partagé complet : `tmp_8e69d8b7`, exit 0, 2026-10-12T16:00:10Z–2026-10-12T16:05:13Z.
- Pilote compilé : `tmp_feceec53`, exit 0, sept Safe.
- Compilé complet R1 : `tmp_61963bd3`, exit 1, 15 cas avant échec réseau.
- Compilé complet R2 : `tmp_010ec2c9`, exit 0, 2026-10-12T16:22:56Z–2026-10-12T16:29:03Z.
- Avertissements conservés : 3016 partagés et 2060 compilés ; aucune erreur runtime rapportée dans les matrices retenues.

Rapport partagé : `output/playwright/native-alpha-integration-2026-10-12/shared-full-r1/report.json`, SHA `e84d5727dbd69f9d007ded9c59e09627e0f6d221004f321e1f7879f545655f4b`.
Revue partagée : SHA `cf32d30642b8aa29ff96d19aa2a7aa4fb644eeea5feeb7bf434ba3f3df318fbe`.
Rapport compilé : `output/playwright/native-alpha-integration-2026-10-12/compiled-full-r2/report.json`, SHA `5eb278807887e802b4111169298ea2904b024a8b69bb5383f4760e0f2081e79a`.
Revue compilée : SHA `774f095d1b75623172c50c6045d951ddf5b10e86ce1d0dd6004c7d4f9c05ec4e`.

Après : `tmp_19da32b2`, exit 0, 2026-10-12T16:33:24Z. Projet, provenance et manifeste passent ; 1094 fichiers source vérifiés.

Archive vérifiée : `artifacts/native-alpha-integration-2026-10-12/evidence-qualified-r1`, 1254 fichiers hors index. Index SHA `df30b5ce62cb8c519c68d92bfd4e872f008ba6c508aeca91cdd95adf1498d178`. Les 2 597 fichiers de la référence alpha sont revérifiés ; paquet non autonome, copies documentaires avant ce pointeur.

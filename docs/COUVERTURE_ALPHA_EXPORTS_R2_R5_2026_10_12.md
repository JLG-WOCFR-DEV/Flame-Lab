# Couverture alpha des exports — R2/R5

Lot du 12 octobre 2026, version `0.6.6-alpha.3`.
Les exports transparents conservent maintenant l’opacité des décors sombres
et de la fumée non éclairée. Le précédent alpha dérivé de la luminosité
pouvait transformer un objet noir opaque en trou transparent.

## Correction et contrat

Le moteur capture une couverture RGBA8 de l’image, exclusivement pendant
un export réservé, avec le renderer et le GPUDevice déjà actifs. Il combine
la couverture géométrique et l’opacité optique du volume en transmittance.
Le traitement PNG conserve également les pixels émissifs par un terme
max-channel ; le mode legacy conserve seulement la couverture géométrique
et ce support émissif. Le rendu interactif et le solveur ne reçoivent aucune
nouvelle lecture GPU par frame.

Le PNG utilise `scene-coverage-transmittance-max-emission-v1`. Le lecteur
accepte toujours `black-plate-max-channel-unpremultiply-v1` et `opaque`,
et rejette une méthode inconnue. Les conteneurs de séquence/sidecar restent
version 1, avec méthode d’alpha explicitement versionnée ; scene/autosave 8,
bundle 2 et configuration 1 restent inchangés. L’option transitoire
`legacyAlpha` permet le rollback sans entrer dans la scène enregistrée.
Les plaques opaques de la bibliothèque gardent leur chemin antérieur.

Cette matte LDR ne transporte pas l’émission HDR séparément de l’opacité.
L’apparence d’une flamme peut donc varier selon le fond de composition.
La correction ne constitue ni une nouvelle loi de combustion ni une preuve
physique du volume.

## Pixels et lifecycle réellement vérifiés

La reproduction rouge reçoit `[0,0,0,0]` au centre d’un objet noir opaque.
Le candidat reçoit `[0,0,0,255]`, avec fond `[0,0,0,0]`. Le rejeu final sur
les sources 4465 vérifie huit cas dans séquence, atlas et still HQ : décor
opaque, position asymétrique, opacité 0,25, scène vide, rollback, composite
legacy et fumée non éclairée avec/sans rollback. La revue indépendante relit
24 PNG ; alpha du décor partiel 64, de la fumée synthétique non éclairée 28,
et zéro avec l’ancienne méthode. Le cas asymétrique contrôle aussi le sens Y.
La fumée est une injection numérique de test, pas une recette native qualifiée.

Le diagnostic lifecycle suit les textures de couverture et les staging
buffers possédés : trois textures, cinq buffers, zéro vivant et zéro double
destruction après succès, trois captures réutilisées, annulation après map,
erreur de rendu et destruction du moteur après map. La première implémentation
laissait vivre une texture lors de la dernière situation ; le moteur libère
désormais la capture avant la destruction du renderer. Ces compteurs ne
mesurent pas la mémoire du driver ni toutes les allocations Three.js.

## Campagne interrompue et discipline de rejeu

Le premier passage des 35 cas s’arrête après 30 : Vite journalise
`page reload scripts/fixtures/alpha-coverage-probes.mjs` à 05:07:49 UTC,
et Chrome perd son contexte JavaScript à 05:07:50 UTC. La modification
de cette fixture importée provoque ce rechargement malgré l’empreinte
inchangée du moteur et des quatre fichiers initialement suivis. Le serveur
reste sur le même PID, sans restart. Le corpus interrompu et les reçus des
jobs dépendants arrêtés avant exécution sont conservés.

Le rejeu instrumenté suit les navigations de frame principale, les crashes,
les connexions Vite et six fichiers de protocole, dont la fixture modifiée.
Impulsion/Haute passe seul avec cleanup complet ; toutes les fixtures sont
ensuite figées pendant la matrice. Aucune correction de simulation n’est
attribuée à cette interruption.

## Identité et portée

Build natif c9f0a78e5079bc0e76758addbda71e77d90cbf84eb9f247809e719cb26225ca0 ;
sources 44658c3cadf09bb288e77435af9c536103d54048fc6dcc3a1e5d786a93cfa577,
358 fichiers ; sorties 5b3b4c2b0bd5afb5158b63bdf10f5920236e1c9cca133a7843529c684dddbe89,
61 fichiers. `desktop:build`, validations statiques et TypeScript strict passent
avec le job tmp_19ea4c31, exit 0, 04:55:31–04:56:54 UTC.
React Doctor conserve 85/100 et les trois mêmes avertissements avant/après.

Les preuves db3b/a188, dont les 80 fenêtres natives R0b, deviennent historiques
après cette modification runtime. Elles ne certifient pas c9f/4465.
R0b du défaut courant est depuis [recertifié](./BASELINE_ALPHA_ROADMAP_2026_10_12.md).
Les [sept recettes sur cinq profils d’export](./EXPORTS_ALPHA_NATIFS_5_PROFILS_R5_2026_10_12.md)
passent également. Esthétique finale, coût global, checkpoint portable, cache
natif/réimport GPU, toutes les fonctions runtime et Windows/NVIDIA restent ouverts.
Le cache R2d reste off par défaut, coût NO-GO. R0c et le mandat R0–R7 restent ouverts.

## Matrice de restauration et parcours natifs

Les 35 recettes/profils passent dans la fixture de développement avec cache
activé explicitement : 140 images, 210 buffers bruts et 4 410 paires de hashes
de restauration relus, continuation douze pas et dix gardes de corruption.
Aucune navigation inattendue ni crash de page n’est reçu ; les 1220 warnings
sont conservés sans attribution séparée au nouveau chemin alpha.

Nappe, Bois et Pièce passent dans le build natif en Safe par défaut, cache off :
27 téléchargements, 192 PNG sur trois séquences de 32 s, ZIP/CRC, assets,
atlas/configuration et trois stills restaurés exacts par scène. Le consommateur
HTML indépendant et le lecteur des fichiers reçus passent pour chaque scène.
Cette réception ne qualifie pas les quatre autres profils natifs ni le cache.

Premier pipeline : tmp_f1fdc6a3, exit 1, 2026-10-12T05:25:33Z–2026-10-12T05:39:48Z. La matrice et Nappe native passent, puis le consommateur reçoit un dossier positionnel au lieu de `--out` et échoue avant lancement du navigateur.
Reprise des lecteurs et Bois/Pièce : tmp_5426ccd3, exit 0, 2026-10-12T05:40:53Z–2026-10-12T05:44:00Z. Le reçu Nappe initial est relu sans nouveau bake.
Revue indépendante des 24 PNG : tmp_fb75ff2a, exit 0.

- Matrice : `output/playwright/alpha-coverage-2026-10-12/cache-35-r2/report.json`, SHA-256 2ddbbf627fe6386095934e2dd98ce815a2450bf721d3238887c00380160faa9b.
- Revue : `output/playwright/alpha-coverage-2026-10-12/cache-35-r2/review.json`, SHA-256 8fd73a5f0dd9ef0d5bd9b642c86f3551a4cf03e9f9b2ec6d329b9b1f219a6d20.
- Lecteur : SHA-256 2bbbd65479f6a3b1344449d8eb405941b730a6663783aa7f7b1c6378003bf1f5.

Les erreurs de préparation/import, le défaut lifecycle rouge, les attentes
textuelles obsolètes des tests et le premier passage interrompu sont conservés.
Aucun job échoué n’est présenté comme réussi. Les copies source/build et les
reçus figés sont archivés après validation finale, avec index vérifié.

La dernière image Nappe reçue, t = 31,5 s, a été inspectée sur fond clair :
le décor noir reste visible. Cette inspection n’est pas un verdict sur la
qualité esthétique des flammes.

![Image Nappe reçue à 31,5 s sur fond clair](../artifacts/native-alpha-guided-exports-2026-10-12/safe-r2/nappe/consumer-final-light.png)

Validation finale : tmp_0113cb14, exit 0, 2026-10-12T05:47:04Z.
validate:project, provenance du build et manifeste passent ; 1 076 fichiers
source sont vérifiés. git diff --check passe sur les fichiers de cette tranche.

Archive vérifiée : `artifacts/alpha-coverage-2026-10-12/evidence-qualified-r3`, 2597 fichiers hors index.
Index SHA-256 ef8c4b3a1f51052348c798ec83678dc69ec26f5ba0367d9f76ba8f9ccba052ab, job tmp_ace13f1d, exit 0.
Les 358 sources runtime et 61 sorties correspondent aux empreintes du build ;
les 763 fichiers de la référence historique sont revérifiés. L’archive n’est
pas un paquet autonome et ses copies documentaires précèdent ce pointeur.
Le premier archiver, tmp_595a5144 exit 1, utilisait un tri par segments de chemin ;
le tri lexicographique des chemins complets corrige le calcul sans modifier
les sources copiées. L’essai et ses journaux restent conservés.

R0b du défaut c9f0/4465 est depuis recertifié : [80 fenêtres et relecture](./BASELINE_ALPHA_ROADMAP_2026_10_12.md). Les autres profils/options et Windows restent ouverts.

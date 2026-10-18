# Contre revue du rendu de Flame Lab pour Grok

Le dossier demande à Grok une revue indépendante des six effets, en priorité **Torche et Foyer**, puis trois corrections au maximum. Codex préparera et validera les lots après réception de cette revue. Aucun verdict attribué à Grok ni correction proposée par Grok n’existe encore.

## Transmission et ordre de lecture

Le dossier local est `artifacts/grok-render-review-2026-10-01/`. Son archive est `artifacts/grok-render-review-2026-10-01.zip`. Ouvrir `index.html` après extraction pour consulter les images sans dépendance réseau. Transmettre à Grok le contenu de `PROMPT_GROK.md` et l’archive, ou joindre séparément les images et textes si son interface ne lit pas les ZIP. Ne pas supposer que Grok peut exécuter le lecteur HTML ou lire une animation : les cinq cases demandées sont aussi des PNG ordinaires.

1. Fournir d’abord `01-observation/` et le prompt. Grok écrit sa première passe avant de consulter les verdicts précédents.
2. Fournir ensuite `02-technique/`, qui contient le bilan actualisé, les contrôles résolus, les presets, leurs bases, les caméras, le code pertinent, la provenance et les preuves historiques d’interface.
3. Demander une réponse suivant `03-retour/REPONSE_ATTENDUE.md`. Le fichier est un modèle vierge, pas une revue accomplie.

## Preuves et limites

Les six affiches 640 px et atlases livrés viennent du build `fde34401968561ef84ca49618a927e5f399d515b4f87385928b09edae5d4c978`. Les captures ont une grille Safe 64 × 64 × 128, une qualité fixe, 128 pas de rayon, une échelle 1 et 48 cases à 16 i/s. Chaque planche donne les temps **effectivement simulés**, issus du sidecar ; le seed concerne le jitter de rendu et ne garantit pas une simulation identique entre GPU.

Les planches livrées découpent les cases 0, 12, 24, 36 et 47 sans modifier leurs pixels. Les quatre dernières cases WebP comportent un fondu vers la première. La case 47 n’est donc pas l’image brute au dernier temps simulé. Une seconde planche par effet et les atlas PNG bruts permettent d’examiner cette différence et le mouvement sans raccord éditorial. Les aperçus 120 px sont complétés par la capture native de la revue précédente ; cette dernière reste datée et identifiée.

Les exports reçus et importés dans Blender viennent du build final `32b7d14242ff4f0fe56dbcd5d05926e5e2833b855897320e2f5ef37c1d2b7af5`. Le PNG transparent mesure 1280 × 720 ; le flipbook 2398 × 1764, soit quatre cases 1199 × 882 à 24 i/s. Le flipbook utilise effectivement **96 pas de rayon**, contrairement aux stills à 128 pas. Cette différence est conservée dans les légendes et les métadonnées.

L’alpha est `black-plate-max-channel-unpremultiply-v1`, une reconstruction heuristique sur fond noir. Les compositions originales Blender clair/sombre sont incluses. Les compositions supplémentaires d’atlas sont des présentations CPU dans l’espace RGB encodé, identifiées comme telles. La fixture d’export est Torche uniquement. L’import Blender, les UV et la composition CPU ont été vérifiés ; un rendu d’animation Blender et l’import Niagara ne l’ont pas été.

Les captures d’interface de septembre sont dans un répertoire historique distinct. Elles aident à motiver la décision de redesign mais ne qualifient ni le rendu actuel ni la performance du build final. Les qualifications Safe 5×, matrice 8×2 et Windows/NVIDIA restent séparées et ouvertes sur cette identité.

## Recommandations et reprise par Codex

Pour chaque effet, demander GO, GO avec réserve ou NO-GO, en séparant observation, hypothèse et information manquante. Examiner silhouette, conformité au nom, détail à 640 px, lisibilité à 120 px, luminance du corps, saturation du pied, stries, mouvement et raccord lorsque les preuves le permettent.

Après cette première passe, comparer avec les références officielles EmberGen et Houdini Pyro listées dans le dossier. Grok cite les pages réellement consultées et leurs différences de contexte. Ces références ne constituent pas un benchmark GPU.

Limiter la réponse à trois corrections classées par impact. Chacune indique les images et cases concernées, la cause probable et son test, les valeurs ou le changement de rendu précis, le résultat attendu, les risques, le rollback et un critère d’acceptation. Traiter preset et caméra d’abord ; toute correction shader ou compositing exige un diagnostic et un lot distinct. Aucun patch contre une fonction absente du dossier.

Codex préservera les modifications préexistantes, archivera un rollback incrémental et exécutera `validate:project` avant et après chaque lot. Référence et candidat seront capturés au même état, temps, seed, caméra et qualité ; un changement de caméra aura aussi une comparaison à caméra identique. Presets, recettes, médias et sidecar seront revus en staging puis installés ensemble. Un lot export ou compositing rejouera réception native, alpha, dimensions, ordre, restauration après erreur et import Blender. Build desktop et provenance devront passer ; les performances demanderont ensuite leur propre campagne sur cette identité.

Effort SOL : élevé pour diagnostic de rendu et shaders ; moyen pour presets, captures et tests ; faible pour documentation mécanique. Conserver les trois ateliers et l’identité sombre/ambre. Exclure solveurs, chimie liquide, collisions mobiles, port Slang 3D et nouveaux formats d’export. Aucun readback par frame et aucune conclusion physique tirée d’une image.

## Génération et vérification

Le générateur `scripts/prepare-grok-render-review.py` utilise Pillow disponible dans le runtime de documents de Codex. Il vérifie les empreintes des médias et des exports avant écriture, refuse d’écraser un dossier existant, crée les planches, les index, les sources et un `MANIFEST.sha256` propre au dossier avant de produire le ZIP. `--verify DOSSIER` contrôle l’exhaustivité du manifeste, l’archive et la parité pixel des trente découpes de chaque série de planches avec leurs atlas.

La génération est une opération hors ligne sur des captures existantes. Elle ne lance aucune simulation, ne recapture aucun effet et ne crée aucune nouvelle attestation GPU. Le code copié est une photographie de l’arbre local, pas un dépôt Git propre ; ses empreintes sont fournies.

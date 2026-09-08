# Bilan produit, code et rendu — 8 septembre 2026

Flame Lab `0.6.6-alpha.3`, dépôt initial propre sur `e696e1a`.
Audit local de Volume3D dans le navigateur intégré de Codex sur macOS.
Ce rapport est consultatif : la gate normative Windows/NVIDIA et les
identités des builds déjà certifiés restent celles de `project-status.json`.

**Verdict : le moteur possède déjà une base VFX riche ; les prochains gains
viendront surtout de la fiabilité des parcours et de la direction visuelle.**
Une réécriture du solveur n'est pas justifiée par ce bilan. Le produit reste
un laboratoire alpha, avec une couverture GPU et physique incomplète.

## Ce qui est réellement présent

| Domaine | État constaté dans le code et les validations |
|---|---|
| Simulation | Volume3D dense, advection MacCormack bornée, vorticité, pression Jacobi ; backend Planar2D conservé avec grille MAC, BFECC et multigrille. |
| Scène | Huit émetteurs maximum, import GLB/GLTF, timeline d'injection, documents versionnés, bundles avec SHA-256, historique logique et protection des assets. |
| Collisions | Voxelisation CPU/Worker bornée, champs partagés, diagnostics explicites, fallbacks ; un obstacle rigide sélectionné expérimental. |
| Rendu | Composition par transmittance et profondeur, ombres budgétées, échantillon volumique partagé, occupation grossière GPU, corps noir, courbe tonale, bloom, filtres spatial/temporel et netteté. |
| Outils | Palette de commandes, modes Création/Labo, bookmarks caméra, profiler, looks A/B, capture HQ, bake de flipbook déterministe. |
| Réalisme | Seul Visuel est actif. Matière persistée dans le document, oracles CPU et intentions de modèles futurs ne constituent pas une simulation matérielle active. |

Les optimisations et captures ci-dessous ne prouvent ni une extinction
physique, ni des cut-cells mobiles exactes, ni une cadence garantie sur tout GPU.

## Parcours observés et corrections

Les captures ont été produites et inspectées pendant cet audit. Les fichiers
locaux sont dans `artifacts/audit-2026-09-08/` (répertoire ignoré par Git).
Les deux captures du workbench utilisent 1280 × 720 ; le contrôle compact
utilise 768 × 900. Le viewport temporaire a ensuite été rétabli.

### 1. Ouverture et sélection — dense, puis corrigée

![Workbench avant correction](../artifacts/audit-2026-09-08/01-workbench-before.png)

Le transport commun et le viewport sont bien identifiables. En revanche, les
réglages de matière non simulée prenaient la première place dans l'inspecteur,
repoussant température et densité sous le pli. Le menu proposait même
« Matériau · Recommandé », alors que ce moteur est indisponible.

**Correction :** Source VFX passe en premier. Matière reste accessible dans un
accordéon natif, replié en Création, ouvert en Labo, avec « non simulée »
visible. Les options de réalisme indisponibles le disent dès le menu ; leur
intention reste sélectionnable et le fallback demandé/actif est conservé.
Aucun champ sérialisé n'a changé.

### 2. Choix d'effet et clavier — bugs reproduits, corrigés

![Workbench après correction](../artifacts/audit-2026-09-08/02-workbench-after.png)

Avant correction, la grille faisait **235 px utiles pour 258 px défilables**.
Les pistes CSS à minimum implicite et les infobulles positionnées hors des
cartes contribuaient au débordement. Les trois faux boutons radio étaient
tous tabulables et la flèche droite depuis Feu ne sélectionnait pas Fumée.

**Correction :** colonnes `minmax(0, 1fr)`, cartes compressibles, descriptions
directement lisibles sous les aperçus et radios HTML natifs avec focus visible.
Après correction : **235 / 235 px** à 1280 px, navigation Feu → Fumée et
Fumée → Tous effective. Un contrôle supplémentaire confirme que ces flèches
ne changent pas l'outil d'interaction du viewport. L'accordéon Matière
s'ouvre et se ferme au clavier ; ses réglages restent accessibles.

La sémantique clavier suit le [modèle de groupe radio du W3C](https://www.w3.org/WAI/ARIA/apg/patterns/radio/).
Cela ne constitue pas une certification WCAG ou un test VoiceOver complet.

### 3. Apparence du feu — marge réelle, amélioration partielle

![Look interactif](../artifacts/audit-2026-09-08/03-render-interactive.png)

![Preset Netteté existant](../artifacts/audit-2026-09-08/04-render-nettete.png)

Comparaison sur le même état de simulation en pause à **22,04 s**, avec la
même grille **64 × 64 × 128** et le même cadrage. Le look interactif avait
une cible de 40 pas et une échelle de 0,42 ; Netteté demande 56 pas, 0,72 et
une politique fixe, avec d'autres changements de post-traitement.

Netteté réduit visuellement le voile et sépare davantage le panache du fond.
Le foyer reste très lumineux et la silhouette assez simple. Ce changement
de plusieurs paramètres n'isole pas leur contribution et ne démontre pas
une meilleure physique. La persistance temporelle du preset demande encore
un essai en mouvement. Les chiffres FPS visibles pendant la pause ne sont
pas des mesures de simulation active.

**Décision :** aucun shader, profil GPU par défaut ni algorithme de simulation
modifié dans cette tranche. Le preset d'origine a été réappliqué après les
captures. L'apparence peut progresser avec les outils présents, mais un
nouveau défaut de rendu doit être choisi sur plusieurs scènes et mesuré.

### 4. Fenêtre compacte — utilisable, encore encombrée

![Workbench compact](../artifacts/audit-2026-09-08/05-compact-after.png)

À 768 px, l'inspecteur passe sous le viewport et le document ne déborde pas
horizontalement. La bibliothèque et les barres flottantes prennent encore
une part importante de l'image. La disparition de certains contrôles du
transport à cette largeur mérite un menu de débordement explicite.
Le mobile étroit et le tactile n'ont pas été testés.

## Diagnostic du code

| Priorité | Constat | Action / statut |
|---|---|---|
| P1 | `validate:project` bloquait avant toute modification sur `right: 88px`, alors que la localisation livrée utilise `inset-inline-end: 88px`. | Corrigé dans `check-control-contracts.mjs`. Le test de localisation existant passait déjà ; aucune régression CSS introduite pour satisfaire l'ancien test. |
| P1 | Bibliothèque débordante et navigation radio incomplète. | Corrigées et vérifiées dans le navigateur réel. |
| P1 | Disponibilité des modèles et hiérarchie de l'inspecteur trompeuses. | Corrigées dans la présentation ; moteur et données conservés. |
| P1 | Manifeste d'archive utilisé dans les workflows CI alors qu'il inclut des fichiers locaux ignorés par Git. | Le manifeste régénéré référence 743 fichiers `release-electron/` et 1 299 fichiers `validation-artifacts/` absents des fichiers suivis. La vérification locale passe ; un checkout CI ne dispose pas de ces fichiers. Prévoir un contrôle d'intégrité des sources distinct de celui des paquets livrables, sans supprimer les preuves locales. Politique d'archive non modifiée dans cette tranche. |
| P2 | Beaucoup de validations portent sur des expressions régulières du source. | Le blocage CSS en est un exemple concret. Ajouter progressivement des tests DOM de parcours : recherche, sélection, changement de panneau, clavier, import et annulation. Garder les invariants numériques existants. |
| P2 | Documentation partiellement périmée. | README RV4/RV5 et valeurs Safe/Netteté/Cinéma du document de rendu remis en accord avec le code. D'autres roadmaps mêlent descriptions anciennes et cases livrées ; consolidation conseillée. |
| P2 | Gros bundles. | Build : entrée ~532 kB, Three ~1 001 kB minifiés (environ 160 et 275 kB gzip). Avertissement Vite conservé ; mesurer le chargement avant de découper davantage. |
| À instruire | Avertissements TSL sur les retours de `Fn` inline observés au démarrage. | Pas de correction aveugle par `setLayout` : le code documente des problèmes de bindings de la version épinglée. Diagnostic ciblé séparé, avec reproduction shader et rollback. |

**React Doctor :** 64/100 avant et après sur le périmètre complet, 42 alertes
(1 erreur et 41 avertissements) ; 93/100 sur les fichiers modifiés, une alerte
de complexité de la barre d'application. Les périmètres ne sont pas comparables
entre eux. Le scan complet sort avec le code 1 : il n'est pas « vert ».

Le signal « hook conditionnel » pointe `useDialKitController` dans
`VolumeDialBridge`, mais l'appel est inconditionnel dans le composant observé :
pas de panne React reproduite pour cette alerte, à instruire côté analyseur.
Le signal d'URL Blob non révoquée dans `LocalGltfAssetLoader` est contredit
par le nettoyage de toutes les URLs dans le `finally`. Plusieurs `await`
séquentiels sont requis par les protocoles de diagnostic et de restauration.
Ne pas transformer ces alertes en refactorisations automatiques.

## État de l'art utile à Flame Lab

Sources primaires consultées le 8 septembre 2026. Ce tableau compare des
capacités et des méthodes ; ce n'est pas un benchmark entre produits.

| Référence | Ce qu'elle apporte | Conséquence pour Flame Lab |
|---|---|---|
| [Exemple volumétrique Three.js](https://threejs.org/examples/webgpu_volume_fire.html) | Simulation 3D GPU, advection, poussée, bruit et projection. | Flame Lab a déjà développé la scène, les collisions et les diagnostics autour de cette base. Ne pas confondre exemple graphique et solveur de production. |
| [Houdini Pyro Sparse](https://www.sidefx.com/docs/houdini/nodes/dop/pyrosolver_sparse.html) | Régions actives, champs distincts et contrôles de forme. | Le stockage dense limite l'échelle. Une grille sparse est un chantier structurel à mesurer, distinct de l'occupation grossière utilisée au rendu. |
| [Houdini : shading Pyro](https://www.sidefx.com/docs/houdini/pyro/shading.html) | Réglages séparés de fumée, feu et diffusion de lumière. | Affiner l'apparence et les sources avant d'augmenter seulement la résolution. |
| [PBRT : transmittance](https://pbr-book.org/4ed/Volume_Scattering/Transmittance) | Atténuation suivant les propriétés du milieu et intégration le long des rayons. | Vérifier indépendamment les réponses de densité, illumination et émission ; le composite par transmittance ne suffit pas à certifier le transport physique. |
| [NVIDIA : bruit bleu spatiotemporel](https://developer.nvidia.com/blog/rendering-in-real-time-with-spatiotemporal-blue-noise-textures-part-1/) | Échantillonnage pensé pour le filtrage spatial et temporel. | Piste pour la stabilité à faible nombre de pas, avec tests de mouvement. La tuile 2D décalée et l'after-image actuels ne sont pas une reprojection volumétrique. |
| [EmberGen, documentation officielle](https://docs.jangafx.com/index.html) | Itération interactive, flipbooks, séquences d'images et VDB. | La valeur produit est aussi dans l'export et la réutilisation des effets. Flame Lab a déjà un bake de flipbook ; les échanges volumétriques restent une extension. |

Le corps noir de Flame Lab fournit une chromaticité normalisée ; son intensité
reste une réponse artistique bornée. Présenter ce mode comme « physiquement
exact » serait excessif. Le sharpening ne crée pas de détails de simulation
absents. Une accumulation temporelle peut stabiliser le grain mais doit être
testée sur les mouvements de caméra, changements de source et coupes franches.

## Fonctionnalités et prochaines tranches proposées

| Ordre | Proposition | Pourquoi / critère de réussite | Effort relatif |
|---|---|---|---|
| 1 | Fiabiliser la CI, compléter les campagnes GPU et les tests de parcours | Distinguer manifeste source et archive locale ; matrice 8 × 2 avec builds attestés ; gate Windows/NVIDIA inchangée. Pas de seuil relâché. Import/restauration/clavier vérifiés par le DOM réel. | Moyen à élevé |
| 2 | Un mode « Présentation » cohérent | Réunir les contrôles déjà présents de guides, meshes, cadrage et fond en une action réversible. Voir le feu sans nettoyer plusieurs panneaux. Préserver le retour exact au mode édition. | Faible à moyen |
| 3 | Comparaison A/B d'images sur les mêmes champs | Les slots actuels comparent surtout des paramètres et exportent du JSON. Ajouter avant/après visuel, état figé, caméra et graine identiques, différences explicites. | Moyen |
| 4 | Bibliothèque de presets avec vraies vignettes | Les dégradés actuels se ressemblent. Capturer hors boucle des fixtures torche, foyer, fumée et braises ; associer intention visuelle, coût mesuré et version de preset. | Moyen |
| 5 | Export final orienté image | Étendre le wizard HQ existant avec dimensions, cadrage, fond/alpha et aperçu. Une graine fixe ne garantit pas à elle seule une scène entière déterministe. Puis séquences/EXR ou passerelle VDB si l'usage le justifie. | Moyen puis élevé |
| 6 | Courbes d'animation et bibliothèque personnelle | La timeline d'injection existe ; ajouter des courbes auteur de débit/vent/transform et sauvegarde de presets personnels avec assets référencés. Éviter de confondre cela avec le mouvement rigide validé. | Élevé |
| 7 | Améliorer le raymarch et les ombres à budget contrôlé | Comparer netteté, luminance, bruit temporel et coût sur fumée dense/feu/obstacle. Examiner une intersection boîte explicite, le saut de blocs vides et la stabilité de l'historique. Aucun gain annoncé avant mesure. | Élevé |
| 8 | Matière active, puis chimie ou sparse | Features pertinentes à long terme ; nécessitent une décision normative et leurs propres oracles, gates et rollbacks. Ne pas les mêler à cette tranche UX. | Très élevé |

Pour le mode Création, poursuivre également la suppression des doublons
(qualité en barre et en panneau ; réglages d'émetteur dans deux zones), et
remplacer les chiffres GPU permanents par une synthèse courte dépliable.
Les données détaillées restent précieuses en Labo.

## Vérifications et limites

| Vérification | Résultat de cette exécution |
|---|---|
| `npm run validate:project` avant | Échec reproductible sur le contrôle CSS obsolète. |
| `node scripts/test-locale-layout.mjs` avant correction | Réussite. |
| `npm run controls:check` après | Réussite. |
| `npm run typecheck` après | Réussite. |
| `npm run validate:project` après | Réussite, y compris les contrats et tests de mouvement rigide déjà inclus. |
| `npm run build` après | Réussite, avertissement de taille des chunks. |
| `npm run integrity:write` puis `npm run integrity:check` | Manifeste régénéré et 2 665 fichiers vérifiés localement. Ce résultat ne prouve pas la portabilité du manifeste en CI. |
| React Doctor complet / modifié | Diagnostics ci-dessus, aucun assainissement global revendiqué. |
| Navigateur local | Volume3D rendu ; radio/clavier, accordéon, labels, largeur 1280 et 768, comparaison de look à simulation en pause. |

Les logs et le relevé DOM sont conservés à côté des captures. Pas de campagne
de performance active, de test Windows/NVIDIA, de validation physique, de
compilation Slang réelle, de test d'import utilisateur ou de capture HQ
exportée pendant cet audit. Le build produit ici a une nouvelle identité ;
les anciennes certifications ne lui sont pas transférées.

Rollback : rétablir les composants de présentation et leurs styles ; les
formats de scène, solveurs et ressources GPU sont inchangés. Conserver la
correction du contrat de localisation tant que le CSS logique est utilisé.

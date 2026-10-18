# Passation à Grok sur grok.com — Flame Lab

Demande utilisateur : reprendre avec Grok directement, pas la version intégrée à Cursor.
Date : 19 septembre 2026. Ce document est autonome ; les chemins cités désignent
le workspace local de l’utilisateur, **pas des fichiers auxquels Grok Web aurait
implicitement accès**. Utiliser les pièces jointes ; ne pas prétendre exécuter
les tests locaux sans environnement effectivement connecté.

## Mission immédiate

Faire une contre-revue exigeante de la tranche « lisibilité, fluidité et bibliothèque
d’effets », puis proposer les prochaines corrections bornées, avec patches concrets
quand les sources jointes suffisent. Commencer par les images : les médias ont été
produits, mais leur réussite artistique n’est pas acquise. Priorités :

1. Grain visible en Safe, pied très lumineux, silhouette et pointes parfois faibles.
2. Panache et Fumée froide encore trop proches et trop doux ; le Panache ne raconte
   pas suffisamment une colonne haute. Proposer des recettes/presets plus distincts.
3. Axes clairs du quadrillage perceptibles à travers le feu lorsqu’ils sont activés.
   Distinguer ce compositing d’une découpe de profondeur ; ne pas proposer
   `depthWrite=false` comme nouveauté, il est déjà présent.
4. Revue des cartes, du focus, du chargement différé et des boucles.
5. Finir la matrice 8×2 sur une machine locale réellement disponible, en conservant
   toutes les fenêtres déjà mesurées. Ne pas assimiler la campagne Safe VFX à cette matrice.

Livrable attendu : un verdict GO/NO-GO par effet et par point critique, les trois
correctifs prioritaires, leurs fichiers/patches, leurs risques, un protocole A/B
et une roadmap IA/effort S/M/L. Pas d’estimation horaire inventée. Si un correctif
nécessite un accès GPU absent, donner un protocole reproductible à l’exécutant local.

## Contexte et contraintes

Flame Lab `0.6.6-alpha.3`, TypeScript strict, React, Three.js r185, WebGPU,
Volume3D alpha par défaut ; Planar2D conservé. Workspace local :
`/Volumes/Dev/Code/ChatGPT-Flame-lab`.
HEAD inchangé : `22179c2eb04c1c5f05c3b21fb8dace889b7a4da3`.
Le worktree est volontairement sale, avec du travail antérieur à cette tranche.
Aucun commit, push ou déploiement n’a été effectué ni demandé.

Le diff initial est conservé dans `artifacts/quality-2026-09-19/initial.patch`.
Préserver notamment les changements préexistants de jets, particules, maintien
horizontal du jet, film au sol et interactions. Ne jamais faire de reset global.
Le snapshot de passation inclut les fichiers modifiés et nouveaux ; le patch Git
seul n’inclut pas les nouveaux fichiers non suivis.

Invariants : un GPUDevice par backend actif ; aucune ressource de simulation dans
React state ; aucun readback volumique par frame ; captures et diagnostics seulement
sur action explicite. Campagnes GPU séquentielles. Huit émetteurs maximum, un volume
et un accumulateur partagés. Préserver les formats versionnés, checksums et migrations.
Les objets importés doivent rester visibles et la source au sol sélectionnable.
Un arrêt d’émission n’est pas une extinction physique.

Hors périmètre : solveurs, chimie, Slang, nouvelles collisions mobiles. La gate
Windows reste `0.6.6-browser-scripted-rigid-motion-campaign-validation` ; aucune
machine Windows/NVIDIA disponible n’est supposée. Les résultats Apple ne valent
pas validation Chrome/Edge/NVIDIA. Lire AGENTS.md avant toute exécution locale.
Utiliser Portly pour les serveurs et campagnes locales ; commencer par
`portly status --json`. Serveur dev existant : `http://localhost:5199`.

## Direction validée

Studio VFX contrasté ; affiche carrée et animation au survol/focus. Tous les médias
proviennent du moteur. Pas d’image IA qui ferait croire à un effet absent du preset.
Références de composition, aucune image tierce copiée :
- https://jangafx.com/software/embergen/download/free-vdb-animations
- https://docs.jangafx.com/embergen/pages/references/settings.html#thumbnail
- https://www.sidefx.com/docs/houdini/pyro/lookdev.html

Six identités : Torche étroite/verticale ; Brasier large/turbulent ; Foyer compact
au contact du sol ; Braise basse ; Fumée froide sombre sur ardoise ; Panache haut.
Cible de cadrage : 70–85 % de la dimension dominante sans découpe.

## Déjà implémenté

### Aides, source et rendu

- `showFloorGrid` indépendant de `showDomainBounds` et `showEmitterWireframe`.
  Nouvelles scènes sans grille ni contours. Présentation masque ces trois aides.
- Document logique v4 ; lecteurs v1–v3 conservés, grille ancienne dérivée de l’ancien
  `showDomainBounds` même si une clé future parasite existe. Matériaux v3 préservés.
  Conteneur `.flame-scene` toujours v2. Autosave v4 remplace les anciens seulement
  après écriture réussie. Migration, corruption, historique et quota sont testés.
- Disque au sol sans remplissage couleur/profondeur ; mesh gardé sélectionnable.
  Contour discret seulement sur sélection et si les contours sont activés.
  Le test a d’abord échoué quand le mesh était totalement invisible : corrigé.
- Sol moins spéculaire, intensité de lumière principale réduite ; presets historiques
  conservés comme bases, patches des effets effectivement appliqués dans le produit.
- Des bandes de raymarch étaient visibles sans aucune aide. Le midpoint Safe constant
  est remplacé par un jitter spatial fixe réutilisant la texture blue-noise existante.
  Pas de jitter temporel ajouté en Safe. **Compromis restant : grain nettement visible
  à 40 pas / échelle 0,42.** Ne pas présenter cette correction comme parfaite.
- Dans le compositing transmittance, l’extinction de fumée dépend maintenant de la
  densité (`density × 0.25`), au lieu de disparaître avec la lumière. Coefficient
  artistique, sans calibration physique. Fork documenté dans THIRD_PARTY_NOTICES.

### Photoshoots

- Six PNG masters 1024², affiches WebP 640², atlas WebP 2048×1536 : 48 cases 256²,
  16 images/s, trois secondes. Dernières quatre images fondues vers la première.
- Budgets : affiche ≤100 Kio, atlas ≤1 Mio. Médias livrés : 307 196 octets au total.
  Les six séquences brutes ont chacune 48 images distinctes.
- Recettes caméra explicites dans `scripts/effect-library-recipes.mjs`, aucune
  recherche de cadrage par seuil de luminosité. Fonds noir/ardoise, studio masqué
  dans le bake. Aucun changement de simulation caché réservé aux photos.
- `effect-library-preview-v2` : empreinte du preset et des bases, contrôles complets,
  seed 1179402573, calendrier fixe, reset vérifié, caméra, qualité effective,
  identité du build et checksums. Seed de jitter + reset/calendrier déterministes,
  pas une promesse de parité bit-à-bit entre GPU.
- Le bake attend un vrai tick Three par pas et par rendu, puis copie le swapchain
  avant de céder au compositeur. Cela corrige les captures vides/statiques découvertes
  pendant le travail. Snapshot explicite et restauration dans un finally.

### Bibliothèque

- Cartes carrées, descriptions, recherche/filtres conservés, affiches lazy/async.
- Survol 250 ms, focus clavier immédiat, une seule lecture et décodage sérialisé.
  Aucun atlas demandé avant interaction. Dessin limité aux changements de frame à 16 Hz.
- Arrêt hors écran, au masquage du panneau/onglet ; statique en tactile ou motion réduit.
  Affiche conservée en cas d’erreur réseau/décodage/dimensions.
- Priorité du focus : remplacer le canvas sous la souris pouvait synthétiser un
  nouvel enter et voler la lecture clavier. Bug reproduit et corrigé.
- Appliquer un effet en Création replie seulement la bibliothèque ; objets conservés,
  bouton explicite de réouverture et focus restauré.

## Identités et preuves

Build de livraison testé :
`5867c7d887b5f95d5b95ae53ca8db82036b888b72b44124f2c482941bec75c37`
Sorties :
`db7b0a6a9fe4fc79c512f73f499f1b7a2a0c8d9a923399e28289c98cccac7782`.

Build de capture des médias, distinct car il ne contient pas encore les nouveaux médias :
`1c1608688dae224e651645cdb8220700d40fb6d47933e21d51cf04524e2191c3`.
Son attestation complète est dans `public/effect-library/sidecar.json`.

- `validate:project` initial et après changements réussis. TypeScript et build réussis.
  Validation finale de clôture après le correctif de focus : PASS. Vérification
  de provenance : PASS sur le build indiqué. Logs conservés dans le dossier de preuves.
- QA Electron locale réussie : chargement, délai, carte précise au focus, lecture
  unique, hors écran, motion réduit, document caché, tactile émulé, 404 injectée,
  repli Création/focus, layouts 360/768/1280 sans débordement horizontal.
- Échantillons de cinq secondes : p95 rAF 17,6 ms, affiche seule comme animée.
  Ces échantillons ne sont pas une certification performance générale.
- 40 observations adaptatives en dix secondes : 40 pas / 0,42 constants, sans
  oscillation observée. Paire d’images figées face à 128 pas / échelle 1.
  Le contrôleur, son lissage, son délai de resize 500 ms et les seuils sont conservés.
- 12 captures aides : normal/rasant/proche × aucune/grille/limites/contours.
  Grille perceptible à travers le feu activée, pas de découpe de profondeur prouvée.
- Quatre séquences de 24 images : sol, objet en feu, jet, fumée ; deux images d’objet
  devant/derrière, état simulé figé. Cadence réelle conservée, pas un benchmark.
- React Doctor : 84/100, six avertissements (complexité existante et attentes GPU
  séquentielles intentionnelles du bake), aucun échec.

### Safe VFX 5× : PASS

Electron 44 / Chromium 152, macOS arm64, Apple Metal 3, 1600×1000, DPR 1.
Premier geste p50 162 ms ; burst rAF p95 17,425 ms ; idle-before/after p95 17,5 ms ;
FPS p50 59,94 ; pic 78 particules. Cinq répétitions, aucune erreur retenue.
Seuils inchangés. Le pilote observe maintenant `appliedPointCount` après clic plutôt
qu’un texte placé dans le popover replié ; ce changement est déclaré dans les rapports.
La certification historique `a98b50…` n’a pas été réécrite.

### Matrice 8×2 : INCOMPLÈTE, 12/80 fenêtres conservées

Arrêt demandé pour cette passation. La fenêtre suivante non achevée est exclue.
- empty-volume / Safe : 1–5 présentes, résumé PASS, p95 17,6 ms.
- empty-volume / Balanced : 3–5 présentes ; 1–2 manquantes après timeouts de connexion
  au lancement Electron. Aucune donnée inventée pour ces deux tentatives.
- stationary-emission / Safe : 1–4 présentes ; 5 reste à exécuter.
- Toutes les autres cellules restent à exécuter. Balanced sans SLA.

Reprise locale, **sur ce même build uniquement** :
`node scripts/run-quality-performance-campaign.mjs --resume`, via Portly, séquentiellement.
Le mode reprise conserve les fenêtres attestées existantes, même un NO-GO ; il ne
remplace pas un mauvais résultat. Trois essais successifs sans rapport arrêtent
le pilote. La reprise du nouveau pilote reste à éprouver en situation réelle.
Un changement de runtime exige un nouveau build et une nouvelle campagne.

## Emplacement des preuves locales

- `docs/ROADMAP_QUALITY_2026_09_19.md` : tableau opérationnel IA/effort/preuves.
- `docs/HANDOFF_GROK.md` : relais A photoshoots, B QA, C Windows, historique conservé.
- `artifacts/quality-2026-09-19/photoshoots/1c1608688dae224e/` : masters/atlas bruts/planche.
- `artifacts/quality-2026-09-19/qa/5867c7d887b5f95d/` : QA et comparaisons figées.
- `artifacts/quality-2026-09-19/visual/5867c7d887b5f95d/` : séquences et timestamps.
- `artifacts/quality-2026-09-19/logs/` : logs réels, y compris tentatives rejetées.
- `validation-artifacts/interaction-vfx-campaign/v3/5867c7d887b5f95d-db7b0a6a9fe4fc79/safe/summary.json`.
- `validation-artifacts/interaction-performance-baseline/v3/5867c7d887b5f95d-db7b0a6a9fe4fc79/`.

Les artefacts sont ignorés par Git, à transférer avec le worktree. Une pièce jointe
ne donne pas accès aux fichiers locaux cités. La galerie HTML jointe fonctionne
avec le dossier de médias local ; elle ne constitue pas un hébergement public.

## Rollback et conditions d’arrêt

Pour le rendu : remettre uniquement `stableNoise` à `float(0.5)` pour comparer le
midpoint ; passer au composite `legacy` pour comparer l’ancienne extinction.
Conserver les preuves avant/après, aucune restauration globale du worktree.
Un preset retouché doit être disponible dans l’application et recapturé.

Arrêter et rapporter en cas de shader/pipeline non reproductible, perte de device,
fuite GPU reproductible, ressource obsolète activée, checksum ambigu, migration non
déterministe ou besoin d’élargir aux solveurs/chimie/Slang. Ne jamais relâcher les
seuils pour obtenir un PASS. Aucun résultat physique, GPU ou Windows ne doit être inventé.

## Format de première réponse attendu de Grok

1. Ce qui est réellement acquis, et ce qui ne l’est pas.
2. Verdict visuel par effet fondé sur les images effectivement vues.
3. Trois corrections prioritaires, avec un patch ou un protocole A/B précis.
4. Exécution à demander à l’agent local pour la matrice restante.
5. Roadmap IA/effort actualisée et conditions de sortie.

Ne pas répondre seulement « je reprends ». Produire directement une revue utile.

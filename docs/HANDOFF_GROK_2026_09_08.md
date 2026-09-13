# Relais Grok — stabilisation et UX de Flame Lab

Date : 2026-09-08. Workspace : `/Volumes/Dev/Code/ChatGPT-Flame-lab`.
Version : `0.6.6-alpha.3`. Branche et HEAD : les relire avec Git à la reprise.
Ce plan accompagne le bilan produit, les corrections UI et la correction CI.
Astra a relu l’intégrité et étudié les contraintes de l’A/B moteur.
**P2a–P2d (A/B visuel) sont livrés. P3–P15 aussi : vignettes WebGPU
`effect-library-preview-v1` ; overflow transport `<details>` natif ; export
still HQ `still-image-compose-v1` (encode PNG prouvé une fois) ; flipbook
`deterministic-png-alpha-flipbook-v1` exposé (wizard + palette) ; campagne
A=A / A/B pixels `look-image-pixel-l1-v1` ; en Création, qualité barre unique,
mesures GPU dépliables, Source VFX unique, collision dans Sélection, Fluide
sans débit/densité/chaleur, timeline repliée, matière Création repliée.
MacOS/Electron seulement ; pas une gate Windows/NVIDIA. B/A n’a pas été
relancé ici.**

## 1. Mission et ordre de travail

1. Reprendre les changements locaux et vérifier la base ; ne pas les refaire.
2. Livrer le mode Présentation V1, une tranche UX réversible.
3. Livrer l’A/B visuel par étapes : protocole et tests, transaction moteur,
   intégration UI, puis validation navigateur. Ne pas commencer par le bouton.
4. Produire les vraies vignettes de presets sur les outils stabilisés.
5. Instruire le menu compact et l’export image ; ne pas lancer tous ces chantiers
   dans un même diff.

La prochaine gate normative demeure
`0.6.6-browser-scripted-rigid-motion-campaign-validation`.
Ce plan produit ne la remplace pas. La matrice 8×2 reste à exécuter avec ses
propres preuves ; ni Présentation ni l’A/B ne la valident.
N0/M0+, chimie, sparse et port Slang 3D restent hors de cette mission.

## 2. Lecture préalable et état à préserver

Lire `AGENTS.md` et respecter son ordre de lecture des documents normatifs.
Puis lire dans cet ordre :

- [audit produit et état de l’art](AUDIT_PRODUCT_2026_09_08.md) ;
- [politique CI](CI_POLICY.md), [reproductibilité](REPRODUCIBILITY.md) ;
- [provenance des builds](BUILD_PROVENANCE.md) ;
- [handoff historique](HANDOFF_GROK.md), dont les preuves restent attachées aux
  anciens builds ;
- `project-status.json`, `docs/ROADMAP_ACTIVE.md` et
  `docs/ROADMAP_INTERACTIVE_MATERIALS.md`.

P3–P15 (vignettes, overflow transport, export still HQ, qualité Création,
mesures GPU, Source VFX unique, collision Sélection, Fluide sans source live,
timeline Création repliée, flipbook exposé, encode still HQ prouvé, A/B
pixels, matière Création repliée) sont livrés avec ce relais. Aucun reset,
clean ou commit global hors demande. Ne pas supprimer `release-electron/`,
`validation-artifacts/`, `artifacts/` ou `output/`.

Corrections acquises :

| Fichiers | Comportement à conserver |
|---|---|
| `scripts/check-control-contracts.mjs` | Contrat CSS sur `inset-inline-end: 88px`, aligné sur la localisation existante. |
| `VolumeEffectLibrary.tsx`, `src/styles.css` | Radios HTML natifs, navigation par flèches, grille sans débordement, descriptions visibles. |
| `VolumeSelectionInspector.tsx` | Source VFX prioritaire ; Matière repliable et libellée « non simulée ». |
| `WorkbenchAppBar.tsx` | Modèles non disponibles annoncés ; distinction demandé/actif et fallback maintenus. |
| `scripts/test-workbench-product.mjs` | Attente de texte adaptée à la bibliothèque. |
| README, document de rendu, audit | RV4/RV5 et valeurs des profils remis en accord avec le code. |
| `scripts/lib/integrity.mjs`, wrappers et `scripts/test-manifest.mjs` | Politique source partagée, mode package exhaustif, chemins validés, symlinks refusés, 15 tests. |
| `.gitattributes`, workflows | LF au checkout, installation npm exacte, staging livrable séparé du `dist` attesté. |
| `package.json` | `integrity:behavior` inclus dans `validate:project`, deux commandes package ; test ROI Planar2D lancé avec `--experimental-strip-types` requis sous Node 22. Aucune version de dépendance changée. |

Les références de composants abrégées sont sous `src/components/`, celles de
l’inspecteur et bibliothèque sous `src/components/volume-panel/`.

## 3. Reprise exécutable

```bash
git status --short
git diff --stat
git diff --check
node --version
npm --version
npm run validate:project
npm run typecheck
npm run integrity:check
portly status --json
```

Utiliser Node **22.16.0**, fixé dans `.nvmrc` (`nvm use` si disponible).
Installer avec `npm ci` si les dépendances sont absentes ou ne correspondent
plus au lockfile. Ne pas exécuter `npm install` pour « corriger » le lockfile.
Le serveur déjà observé est `Flame Lab Volume/dev`, URL
`http://localhost:5199`, id `srv_02fbd944`. Relire Portly, puis réutiliser le
serveur sain correspondant au workspace. Ne pas lancer `vite` directement.

Un échec d’intégrité au retour d’une modification est normal tant que le
manifeste n’a pas été régénéré **après revue**. Un échec à la reprise avant
modification doit être expliqué : ne pas régénérer immédiatement pour le masquer.
Les résultats détaillés de cette préparation sont consignés à la section 11.

## 4. Tranche P1 — mode Présentation V1

### Résultat utilisateur

Une action « Présentation » montre le rendu avec le minimum d’interface.
Une action « Revenir à l’édition », toujours visible et accessible, restaure
l’espace de travail. Échap sort du mode seulement si aucun dialogue/menu plus
prioritaire ne le consomme. La simulation conserve son état pause/lecture.

### Points d’intégration

- `src/hooks/useWorkbenchChrome.ts` : commandes, raccourcis, préférences UI ;
- `src/app-shell/AppViewportStage.tsx` : chrome, overlays et pont viewport ;
- `src/components/ViewportToolbar.tsx` et `WorkbenchAppBar.tsx` : entrée/sortie ;
- `src/workbench/workbenchPreferences.ts` : préférences existantes ;
- `src/viewport/viewportAppearance.ts` : fond existant ;
- `src/types.ts` : contrôles existants `showDomainBounds`, `showWorldAxes`,
  `showEmitterMeshes`, `showEmitterWireframe` ;
- `src/styles.css` et composants du shell : occupation de l’espace et focus.

### Implémentation bornée

1. Faire un relevé DOM/capture avant à 1280×720 et 768×900. Vérifier le chemin
   Planar2D sans modifier les capacités qu’il ne possède pas.
2. Ajouter un état de session UI pour Présentation ; ne pas sérialiser cette
   V1 dans le document scène ou les slots de look. Ne pas enregistrer un
   nouveau format de préférences sans migration/valeurs par défaut testées.
3. Masquer bibliothèque/inspecteur, HUD et guides visuels non essentiels.
   Conserver sortie du mode, pause et retour d’erreur/device lost.
   Aucun contrôle masqué ne doit rester tabulable.
4. Pour les guides et meshes, dériver des contrôles **effectifs de présentation**
   sans muter les contrôles logiques du store. Prouver que cet override n’entre
   pas dans l’export de scène, l’historique ou l’autosave. Si le pont existant ne
   le permet pas proprement, limiter d’abord P1 au chrome et documenter la suite.
5. Ne pas modifier le fond, le cadrage, le suivi caméra ou la qualité dans cette
   V1 : les commandes actuelles restent utilisables après retour à l’édition.
   Cela évite un faux « retour exact » à une caméra dont la pose n’a pas été sauvée.
6. Bloquer le basculement pendant une opération exclusive, un drag actif ou une
   capture, et vérifier le focus à l’entrée/sortie. Pas de lecture GPU ajoutée.
7. Éviter une animation de resize complexe ; respecter reduced-motion.

### Acceptation et rollback

- Entrée/sortie au pointeur et clavier ; pas de perte du bouton de retour à 768 px.
- Escape ne ferme pas le mode sous un dialogue qui possède déjà ce raccourci.
- Pause, vitesse, scène, caméra, sélection, undo/redo et contrôles logiques inchangés.
- Boucle de cinq entrées/sorties sans double raccourci, fuite de listener ni décalage.
- Les valeurs de visibilité antérieures réapparaissent, y compris si elles étaient
  déjà désactivées. Une modification utilisateur récente ne doit pas être écrasée.
- Aucun relèvement des paramètres de qualité. Mesurer et rapporter la taille du
  canvas et le coût GPU : masquer les panneaux peut agrandir la surface rendue.
  Aucune ressource de simulation dans React.

Tests ciblés : `workbench:behavior`, `responsive-layout:check`, `typecheck`,
puis parcours DOM réel. `validate:project` avant/après et build final.
Rollback : retirer l’état et les overrides Présentation, garder les correctifs
CI et de bibliothèque ; ne toucher ni scène ni solveur.

## 5. Tranche P2 — A/B visuel, conception technique établie avec Astra

### Pourquoi les captures actuelles ne suffisent pas

`captureFrameBlob` applique des contrôles et avance l’index de bruit sans
transaction de restauration. `captureHighQualityFrameBlob` possède un `finally`
mais ne verrouille qu’une image. Dans `start()`, la caméra et les contrôles sont
mis à jour **avant** le guard actuel de capture déterministe. Le resize peut
également modifier le canvas pendant un `await`. Deux captures indépendantes
ne démontrent donc pas une comparaison sur le même état.

Autre limite : l’after-image conserve un historique GPU. Restaurer les valeurs
`temporalDenoise` ne restaure pas cet historique. `pointLightIntensity`, présent
dans les snapshots, est appliqué aux lumières dans le RAF et pas uniquement par
`applyControls`. Ne pas prétendre comparer ce paramètre si sa valeur effective
n’a pas été mise à jour.

### Points d’entrée vérifiés par symboles

| Fichier | À lire / modifier seulement dans cette tranche |
|---|---|
| `src/volume/VolumeFireEngine.ts` | `captureFrameBlob`, `captureHighQualityFrameBlob`, `start`, `createResizeObserver`, `applyControls`, `dispose`. |
| `src/volume/engine/volumeRenderOps.ts` | `rebuildPostProcessing` et création `afterImage`. |
| `src/components/VolumeFireViewport.tsx` | Handle impératif HQ, effet `captureToken`, cycle de vie moteur. |
| `src/components/ViewportToolbar.tsx` | `exportHq`, aujourd’hui protégé par un busy local. |
| `src/operations/volumeOperationCoordinator.ts` | Admission synchrone par token et révision ; ajouter `look-comparison`. |
| `src/hooks/useVolumeOperationController.ts` | État UI dérivé du coordinator ; tous les chemins d’admission. |
| `src/diagnostics/lookSnapshot.ts` | Parseur, `LOOK_FINGERPRINT_KEYS`, diff et application. |
| `src/workbench/lookSlots.ts` | Slots CPU persistés ; ne pas y stocker les images. |
| `src/components/volume-panel/VolumeLookCategory.tsx` | État A/B, action future et comparaison JSON existante. |

Les numéros de ligne ne sont pas normatifs ; rechercher les symboles.

### P2a — protocole pur et admission, avant l’intégration GPU

Créer un module CPU dédié, par exemple `src/diagnostics/lookImageComparison.ts`,
avec sa suite `scripts/test-look-image-comparison.mjs` et une commande npm.
Ce sont des **fichiers proposés**, pas déjà livrés.

Valider intégralement les deux snapshots : version, toutes les clés requises,
types, valeurs finies, bornes et enums du code actif. Le parseur actuel de
snapshot ne suffit pas : une enveloppe valide peut encore manquer de valeurs.
Cloner les données après validation. Une entrée invalide échoue avant toute
allocation, mutation store ou admission GPU.

V1 volontairement limitée :

- Volume3D prêt, vue Beauty ; pas de drag ni collision en construction ;
- temporel **désactivé sur le live et sur les deux slots à l’admission** ;
- `pointLightIntensity` identique live/A/B ; sinon refus explicite ;
- une qualité commune choisie et annoncée : politique fixed, seed, ray steps,
  render scale, débruitage spatial ; valeurs demandées/effectives dans le sidecar ;
- aucune avance de simulation, même pour « stabiliser » une image ;
- pas de redimensionnement export, d’alpha, de VDB, de flipbook ou de worker ajouté.

Définir un sidecar versionné distinct des scènes et bundles, avec un identifiant
méthode tel que `frozen-look-image-pair-v1` après recherche de collision de nom.
Contenu minimum : id commun, temps simulé, révisions d’état, caméra/projection,
canvas physique/DPR, seed, look demandé et effectif de chaque côté, paramètres
neutralisés, hashes des deux PNG et identité **du build chargé**, OS/GPU/pilote/
navigateur disponibles. Toute donnée indisponible reste signalée comme telle.
Une révision d’état n’est pas un hash des champs ; ne pas inventer ce dernier.

### P2b — transaction moteur unique

Créer une méthode dédiée, nom proposé `captureLookComparisonBlobPair`.
Elle produit deux blobs en gardant un seul verrou jusqu’à la restauration.
Ne pas appeler deux fois l’API HQ publique et ne pas utiliser `applyLookSnapshot`
pour alimenter le moteur : ce helper déclenche plusieurs mutations du store.

Ordre exact à respecter :

1. Admission synchrone du coordinator partagé ; le second clic est refusé avant
   le prochain commit React. Prendre aussi un verrou moteur synchrone unique.
2. Revalider état prêt, génération moteur et préconditions. Copier les contrôles
   live et toutes les valeurs qu’un rendu peut modifier. Sauver l’état original.
3. Immobiliser simulation, timeline, poses, caméra, interactions et dimensions.
   Le guard du RAF doit précéder `applyControls`, navigation, OrbitControls,
   suivi caméra et clamp. Préserver le fonctionnement hors capture.
4. Gérer les points d’entrée directs : reset, import, scène, diagnostic, capture
   normale/HQ, changement de backend, resize et destruction. Un bouton grisé
   n’est pas un verrou. Définir refus ou invalidation pour chaque chemin.
5. Attendre les commandes déjà soumises. Appliquer uniquement le sous-ensemble
   de rendu autorisé à une copie des contrôles live, sans toucher au store.
6. Rendre A avec le protocole fixé, attendre la queue, encoder A. Vérifier le
   token/génération/invalidation après chaque `await`.
7. Rendre B sur les mêmes textures avec seed, caméra et dimensions identiques ;
   attendre et encoder B. Toujours aucune étape de simulation.
8. Restaurer l’état dans un `finally`, avec libération des flags/coordinator dans
   un `finally` imbriqué, même si la restauration lève une erreur. Si l’état n’est
   plus garanti, garder le moteur suspendu/en erreur jusqu’à une récupération
   explicite ; la libération du token ne doit pas relancer automatiquement le RAF.
9. Mettre `previousFrameTime` à `undefined` pour éviter le rattrapage du temps
   d’export. Ne pas restaurer des ressources après dispose/device loss.
10. Publier le couple et son sidecar seulement après restauration réussie.
    En cas d’échec, aucun résultat partiel présenté comme un A/B valide.

État à contrôler explicitement : identités des textures et ping-pong, temps et
accumulateur, timeline/émission, poses/collision ; contrôles moteur et caches ;
caméra/projection/orbit target ; taille/DPR ; budgets hybrides et overrides
préexistants, steps/scale/denoise effectifs, seed/frame index, hystérésis ;
lumières, meshes et postprocessing ; flags lifecycle. Pas de snapshot volumique
GPU→CPU pour cette V1 : les champs sont immobilisés en place.

Un resize invalide la comparaison et diffère sa mutation jusqu’à une sortie
contrôlée ; il ne doit pas produire deux images de tailles différentes. Une
ancienne transaction ne peut pas libérer un token ou restaurer la scène d’une
opération plus récente. La destruction gagne sur la restauration.

### P2c — tests de transaction obligatoires

Utiliser de vrais appels au module de transaction avec renderer/queue/encodeur
factices et promesses différées, pas seulement des regex sur le moteur.

| Cas | Résultat attendu |
|---|---|
| A puis B, await volontairement suspendu | Aucun step, déplacement caméra ou changement de texture ; un seul token actif. |
| Même A des deux côtés | Même protocole/seed/dimensions ; aucune mutation de slots/store. |
| Double clic et toute opération concurrente | Refus synchrone ; pas d’allocation supplémentaire. |
| Erreur application, rendu, queue ou encodage A | Aucun B publié, restauration puis libération. |
| Même série d’erreurs sur B | A jeté comme résultat partiel ; état restauré. |
| `toBlob` renvoie null | Erreur explicite, pas de lien de téléchargement vide. |
| Erreur de restauration | Flags libérés, moteur suspendu/en erreur jusqu’à récupération explicite, aucun succès annoncé. |
| Resize, dispose ou device lost à chaque await | Invalidation contrôlée ; aucune utilisation de ressources détruites. |
| Ancien finally après token plus récent | Il ne libère pas la nouvelle opération. |
| Snapshot incomplet/NaN/enum inconnu/temporel activé | Refus avant mutation. |
| Différence de point light interdite | Refus expliqué ; pas de comparaison trompeuse. |
| Captures répétées | Pas d’accumulation d’URLs, listeners ou ressources ; state logic inchangé. |

Les tests HQ existants portent surtout sur la sanitisation des options ; ils ne
prouvent pas ces propriétés. Ajouter le test de transaction à `validate:project`.

### P2d — interface et validation réelle

Une action « Comparer les images A/B » n’est active que lorsque deux slots
valides existent. Expliquer la précondition manquante près de l’action. Afficher
les deux images côte à côte, de dimensions identiques, avec leurs labels et les
paramètres de qualité communs. Réutiliser les dialogues accessibles existants.
Un simple comparateur côte à côte suffit ; le slider de balayage est facultatif.

Créer/révoquer les Object URLs au remplacement et démontage. Conserver les blobs
ou URLs de résultat côté UI, jamais les ressources de simulation dans React.
Le JSON existant reste accessible et correctement nommé. Un export peut contenir
les deux PNG et le sidecar ; ne pas créer une nouvelle dépendance zip pour cela
sans examiner les utilitaires déjà présents.

Sur le navigateur réel, avec action de capture explicite : A=A, A/B puis B/A sur
le même état en pause, tentative de resize et de double clic, retour au rendu,
répétitions. Examiner les pixels décodés avec une tolérance justifiée, pas seulement
les hashes PNG. Échantillonner les performances actives dans une campagne
séparée ; un FPS affiché en pause n’est pas une mesure.

### Arrêts et rollback A/B

Arrêter cette tranche si un chemin de mutation ne peut pas être verrouillé,
si l’historique temporel ne peut pas être préservé selon le périmètre annoncé,
si une API nécessaire manque dans Three piné, si les champs changent entre les
images, ou en cas de shader non reproductible/device loss/fuite reproductible.
Rapporter le cas, son log et un test rouge. Ne pas masquer par un timeout ou
un rétablissement silencieux du preset. Revenir à une revue Astra pour toute
extension du protocole ; ne pas improviser un pipeline temporel.

Rollback : retirer l’opération A/B, sa méthode et son UI ensemble ; garder les
slots JSON et leurs commandes actuelles. Aucun changement de solveur, schema de
scène ou default GPU n’est requis par cette V1.

## 6. Tranche P3 — vignettes de presets

Réutiliser les fixtures/presets existants via `src/workbench/effectLibrary.ts` et
`src/components/volumeControlConfig.ts`. Choisir des rendus torche/foyer/fumée/
braises représentatifs du code réel. Capturer explicitement hors boucle, avec
caméra, seed, build et budget documentés. Ne pas illustrer un effet simulé par
une image générée qui ne correspond pas à son résultat.

Stocker des images optimisées dans `public/` avec fallback lisible ; lazy-loading,
dimensions réservées et alt adaptés. Elles deviennent des sources contrôlées
par le manifeste. Garder recherche, filtres radio, sélection et navigation clavier.
Mesurer le poids ajouté. Un coût indiqué est une mesure sourcée ou une estimation
annoncée ; aucun badge « 60 FPS garanti » sans preuve correspondant au profil.

## 6.1. Tranche P4 — menu de débordement transport

À ≤900 px (donc à 768 px), les actions CSS-masquées du transport (reset, vitesse,
temps simulé, 60 Hz, densité, ⌘K ; profiler seulement ≤600 px) restent
accessibles dans un `<details>` natif, Tab dans le panneau, Escape ferme et
restaure le focus du `summary`. Espace sur « Plus » ne bascule pas le menu :
la pause globale le conserve. Espace sur un bouton du panneau n’ajoute pas une
pause. Présentation reste dans la barre. Qualité et réalisme restent visibles.

Tests : `scripts/test-transport-overflow.mjs` dans `workbench:behavior`. Parcours
navigateur réel à 768×900, 1280×800 et 600×800 sur Portly `http://localhost:5199`
(ouverture Plus, action Réinitialiser, Escape sans entrer en Présentation,
qualité/réalisme/Présentation restés visibles). Rollback : retirer
`WorkbenchAppBarOverflow` et les overrides CSS 900/600 px.

## 6.2. Tranche P5 — export image still

Étendre le wizard HQ existant (3 clics) : format (canvas / 1920×1080 / 1280×720 /
1080² / personnalisé), cadrage (`canvas` / `contain` / `cover`), fond (viewport,
nuit, clair, ou transparent). Le canvas WebGPU live n’est pas redimensionné.
Le PNG transparent réutilise `black-plate-max-channel-unpremultiply-v1` après
une plaque noire temporaire ; ce n’est pas l’alpha du volume ni un cut-cell.
La seed ne fige pas toute la scène. L’aperçu du wizard est le cadrage, pas le
still HQ. Méthode `still-image-compose-v1`. Rollback : retirer
`stillImageExport.ts` et revenir au `toBlob` direct du canvas HQ.

## 6.3. Tranche P6 — qualité 3D unique en Création

En mode Création, un seul sélecteur de qualité 3D : celui de la barre
(`Qualité du volume 3D`). Le panneau affiche une région `Qualité 3D active`
avec le libellé d’option (`Fluide` / `Équilibré` / …, pas le titre interne
du profil) et le hint `réglage dans la barre`. Le `<select>` `Choisir la
qualité 3D` reste en Labo. La QA Electron vise la combobox barre. Rollback :
rendre le `<select>` du panneau inconditionnel.

## 6.4. Tranche P7 — mesures GPU dépliables en Création

En Création, le strip affiche une synthèse `coût` (`léger` / `moyen` / `lourd`)
dans un `<details>` natif `Mesures GPU`. GPU ms, hybrid, grille et fidélité
sont dans le panneau déplié. Espace sur le résumé ne bascule pas le details
(la pause globale le conserve). Escape ferme. Les badges d’honnêteté restent
visibles. Labo garde le strip à plat. Le panneau Création ne répète plus
`pas · rendu · grille`. Rollback : retirer `workbench-status-strip__gpu` et
rendre les métriques du panneau inconditionnelles.

## 6.5. Tranche P8 — Source VFX unique en Création

Sur l’onglet Sélection, Création n’expose débit / densité / température / samples
que dans l’inspecteur `Source VFX`. La section inférieure devient
`Mouvement et sampling` (vent, jitter, décalage), repliée, et son Réinit. ne
touche plus la source. Labo garde `Paramètres de l’émetteur sélectionné` complet.
Rollback : rendre les quatre sliders de `SelectedEmitterSettingsSection`
inconditionnels.

## 6.6. Tranche P9 — collision Création dans Sélection

En Création, activation / géométrie / remplissage / glissement / mouvement du
solide se règlent dans l’inspecteur Sélection. L’onglet Solides garde le statut
runtime et un renvoi `onglet Sélection` ; le sélecteur de mouvement n’y est plus
doublé. Labo conserve Réglages et Mouvement complets. Rollback : réafficher
`SolidsActivationControls` / `SolidsGeometryControls` et le `<select>` mouvement
sans condition d’audience.

## 6.7. Tranche P10 — Fluide Création sans source live

En Création, DialKit Fluide masque le dossier `émission` (densité, température,
débit). Ces clés restent le gabarit de `+ Flamme` ; le panache live se règle
dans Source VFX. Dynamique (flottabilité, turbulence) s’ouvre à la place.
Lab conserve le dossier émission. Rollback : retirer `émission` de
`CREATION_HIDDEN_DIAL_NODES` et les trois clés de
`CREATION_HIDDEN_DIAL_SLIDER_KEYS`.

## 6.8. Tranche P11 — timeline Création repliée

En Création, `Timeline d’allumage` s’ouvre repliée (`defaultOpen={!creation}`),
comme `Mouvement et sampling`. La section se remonte avec `audienceMode` pour
que Labo s’ouvre. Rollback : `defaultOpen` inconditionnel et retirer la `key`.

## 6.9. Tranche P12 — flipbook exposé

Le bake `deterministic-png-alpha-flipbook-v1` déjà présent dans le moteur
s’ouvre depuis le wizard de capture (type Flipbook atlas) et la palette
`Exporter un flipbook`. Options bornées (images, i/s, seed), restore existant,
sidecar JSON. Pas d’EXR, pas de VDB, pas de séquence image-par-image. Les pas
HQ du wizard ne s’appliquent pas au bake. Rollback : retirer le type flipbook,
`onExportFlipbook` et la commande palette.

## 6.10. Tranche P13 — encode still HQ prouvé

`captureHighQualityStill` sur `__FLAME_LAB_TEST_API__` compose le still existant
(`fixed-seed-full-volume-capture-v1` + `still-image-compose-v1`), déclenche le
téléchargement et renvoie la taille. Preuve macOS/Electron du 11 septembre 2026 :
PNG 33 440 octets, `1519×1002` canvas, 96 pas, seed 17996 ; `raySteps` live
resté à 40 et `phase=ready` après restore ; aucun device lost observé. Ce n’est
pas une gate Windows/NVIDIA. Rollback : retirer la méthode API et le
`captureHighQualityFrameBlob` du viewport handle.

## 6.11. Tranche P14 — campagne A/B pixels

`captureLookImagePair` respecte l’admission V1 (`fixed`, beauty, pas de
temporel), encode deux PNG, décode les pixels (`look-image-pixel-l1-v1`) et
restaure. Preuve macOS/Electron du 11 septembre 2026, 1519×1002, seed 17996 :

- A=A `look-pair-aa-mtxht8dh` : looks identiques, hashes PNG identiques
  `788e0c046885cc1af5a61511f3dbd5f6…`, L1 max 0 / mean 0, 348 053 octets.
- A/B `look-pair-ab-mtxhtdka` : `fireIntensity` +8, hashes distincts, L1 max 20
  / mean 0,262, 275 081 canaux différents ; le hash A reste celui de A=A.

`phase=ready` après les deux paires. B/A non relancé. Pas une gate
Windows/NVIDIA. Rollback : retirer `captureLookImagePair`, le comparateur L1 et
les refs coordinateur / contrôles du pont API.

## 6.12. Tranche P15 — matière Création repliée

En Création, `Matière` (`non simulée`) s’ouvre repliée. La section se remonte
avec `audienceMode` pour que Labo s’ouvre. Source VFX reste visible. Rollback :
retirer la `key` et laisser `open` inconditionnel.

## 7. Suites proposées, séparées

- P3–P15 livrés. Bake flipbook multi-images et B/A non cliqués ici.
- Séquences/EXR ou passerelle VDB seulement si l’usage le justifie ensuite.
- Refactorisation des alertes React Doctor uniquement sur panne reproduite.
  Le scan complet vaut 64/100 avec 42 alertes ; le 93/100 limité au diff n’est
  pas une amélioration globale comparable.
- Avertissements TSL `Fn` : diagnostic isolé avec reproduction et rollback. Ne
  pas ajouter `setLayout` partout sur la version Three pinée.

## 8. Gates GPU séparées

Relire les runbooks et vérifier le build effectivement chargé avant une campagne.
Ne pas reprendre les hashes historiques du handoff du 5 septembre. La matrice
8×2 ne se lance pas en parallèle. La gate Windows 11/Chrome/Edge/NVIDIA reste
requise ; une mesure macOS/iab/Electron ne la remplace pas.

Aucun seuil relâché. Aucun readback par frame. Les diagnostics existants restent
uniquement déclenchés par action utilisateur. Si les collisions mobiles sont
modifiées, exécuter `rigid-motion:check` et `rigid-motion:behavior` en plus de la
validation complète. Ne pas mélanger cette campagne et les évolutions A/B/UX.

## 9. Validation et livraison de chaque tranche

Avant : `npm run validate:project`. Après : test ciblé, `typecheck`, parcours réel
si UI, puis `validate:project` et `build`. React Doctor si React modifié, en
rapportant le périmètre et les alertes réelles sans correction automatique.
Un test passé ne doit pas être relancé en boucle sans changement ou nouvelle
hypothèse. Distinguer tests CPU, build, navigateur, performance et physique.

Après revue finale :

```bash
git diff --check
npm run integrity:write
npm run integrity:check
```

Ne pas écrire le manifeste package dans `dist` : il invaliderait la provenance.
Pour un livrable, utiliser le staging parent prévu dans `REPRODUCIBILITY.md` et
les commandes `integrity:package:write/check`. Le manifeste source ne couvre
plus les archives Electron et preuves GPU locales ; c’est intentionnel.

Chaque bilan doit lister : changement et motif, vérifications exécutées, limites,
artefacts, fichiers non suivis à conserver, rollback, prochaine action unique.
Ne pas déclarer « validé » pour un test seulement décrit dans ce plan.

## 10. Prompt de reprise prêt à transmettre

> Reprends Flame Lab dans `/Volumes/Dev/Code/ChatGPT-Flame-lab`. Lis AGENTS.md,
> puis docs/HANDOFF_GROK_2026_09_08.md et docs/AUDIT_PRODUCT_2026_09_08.md.
> Préserve tous les changements locaux et les artefacts existants. Commence par
> la vérification de reprise, puis exécute uniquement la tranche P1 Présentation
> V1 jusqu’à ses critères d’acceptation. Termine par un bilan vérifié et une
> proposition de passage à P2. Pour l’A/B, suis P2a à P2d dans l’ordre : jamais
> deux captures HQ indépendantes, jamais de readback par frame. Ne change pas
> les solveurs, dépendances, gates, seuils ou formats de scène. Portly obligatoire
> pour les serveurs. En cas de condition d’arrêt, fournis le test rouge et le
> diagnostic ; ne contourne pas. Ne crée pas de commit global.

## 11. Résultats de la préparation Astra/Codex

Référence de départ : branche `main`, HEAD
`e696e1ae0f227b922e668b2d4411d1edece8f163` ; les modifications de ce relais sont
encore dans le worktree, sans commit ni push. Aucun relais automatique vers un
modèle Grok n’a été lancé ; le prompt de la section 10 sert à la reprise manuelle.

| Vérification réellement exécutée | Résultat |
|---|---|
| `validate:project` avant cette préparation, Node 26.5.1 | Réussite, sur la base des corrections de l’audit précédent. |
| Copie source initiale, sans `.git` ni dépendances | Deux échecs reproduits : manifeste lié aux sorties locales et import Vite manquant. |
| Première validation avec Node 22.16.0 après installation | Échec du test ROI Planar2D sans strip-types, corrigé dans sa commande npm. |
| `npm ci`, Node 22.16.0 / npm 11.4.2 dans copie isolée | Réussite : 365 paquets installés depuis le lockfile. Avertissements de dépréciation transitifs conservés. |
| `validate:project` final, workspace et copie isolée | Réussite dans les deux environnements sous Node 22.16.0 ; 15 tests d’intégrité et suites numériques existantes compris. |
| `typecheck` dans copie isolée | Réussite ; le build du workspace inclut également `tsc --noEmit`. |
| `build`, workspace et copie isolée | Réussite sous Node 22.16.0. Avertissement de chunks > 500 kB conservé. |
| Checkout Git de fixtures avec `core.autocrlf=true` | Textes LF et octets binaires conservés avec les attributs du projet ; test sur macOS. |
| Manifeste source final | 589 fichiers ; contrôle d’une copie finale sans `.git` ni `node_modules` et génération identique. |
| Livrable web réel | Manifeste du staging vérifié ; corruption d’index détectée, octets restaurés ; provenance du `dist` valide avant et après. |
| Git diff et documentation finale | Aucun défaut de whitespace ; liens actifs vérifiés. |

Le retrait d’environ deux mille entrées du manifeste racine correspond aux
sorties locales exclues, pas à une suppression de fichiers sur disque. La
politique est maintenant explicitée et testée. Le nouveau build a sa propre
identité dans `artifacts/handoff-2026-09-08/delivery-checks.json` et dans `dist`.

Non exécutés pendant cette préparation : GitHub Actions distant, Windows/Linux
réels, nouveau parcours navigateur, GPU A/B, performance active, gate NVIDIA,
compilation Slang et validation physique. Les captures et tests UI de la tranche
précédente restent détaillés dans l’audit, sans transférer les certifications
historiques au nouveau build. La conception A/B a été relue, pas exécutée.
Les captures UI de l’audit sont dans `artifacts/audit-2026-09-08/` ; les logs de
cette préparation sont dans `artifacts/handoff-2026-09-08/`. Ces preuves locales
ne sont pas transportées par un simple clone Git. Le plan reste lisible sans elles.

# Review du code — interactions, matières et preuves de performance

Date : 2026-09-05. Version : `0.6.6-alpha.3`.

## Verdict et périmètre

Le socle Visuel est implémenté, mais la certification de performance et deux
contrats matière doivent être corrigés avant d’étendre la physique GPU.
La revue relève **trois P1 et deux P2**, reproduits sans modifier le runtime.
P1 signifie ici « à traiter avant de se fier à la gate », pas « incident GPU
observé chez l’utilisateur ». Aucun P0 identifié dans ce périmètre.

Lecture ciblée : migration de scène v3, catalogue/oracle matière, inspecteur,
surface de geste, publication/enregistrement des métriques, bancs F1/V3,
chargement Electron et rapport runtime. Ce n’est pas un audit exhaustif du
solveur de pression, de toutes les collisions, de la sécurité ou du rendu.
Le worktree contient de nombreuses modifications antérieures, conservées.

Sources runtime relues : SHA-256
`bc7bd713f14fd140a5db7d2154ef9a65565efbd471d46c344b16a30f56cc2eef`.
Cette empreinte est une identité des **sources**, pas du binaire exécuté.

## Constats classés

### CR-01 · P1 — la campagne peut certifier un autre build que les sources annoncées

Emplacements :
[`run-interaction-vfx-campaign-electron.mjs`](../scripts/run-interaction-vfx-campaign-electron.mjs),
[`interaction-performance-baseline.mjs`](../scripts/interaction-performance-baseline.mjs),
[`electron/main.mjs`](../electron/main.mjs).

Le runner calcule `fingerprintRuntimeSource(rootDir)`, puis lance `electron .`.
Electron sert `dist/`. L’empreinte couvre les sources et la configuration, mais
pas `dist/` ; aucun manifeste de build ne relie ces deux états. Un changement
de source après le dernier build produit donc une campagne étiquetée comme
nouvelle alors que le renderer est ancien. Le banc F1 partage ce mécanisme.

**Reproduction locale effective :** l’empreinte courante et celle du résumé
V3 sont identiques (`bc7bd713f14fd140…`). Pourtant
`src/diagnostics/exportVolumeReport.ts` retire `material` avant le spread des
émetteurs, tandis que le chunk existant
`dist/assets/exportVolumeReport-9FzaKkhV.js` contient encore :

```js
emitters: l.emitters.map(e => ({ ...e, lifecycleState: e.lifecycle, model: { ...e.model, /* … */ } }))
```

Le build local est donc effectivement désynchronisé des sources. Cela ne
prouve pas que tous les anciens runs sont invalides ; cela interdit de
certifier leur correspondance source/build avec le protocole actuel.

Correction attendue : identité de build intégrant sources, sorties et options
effectives de compilation ; handshake du renderer ; refus avant mesure si
identités absentes ou divergentes. Tester explicitement « modifier une source
sans rebuild ». Tickets **RV1**, puis **RV6**.

### CR-02 · P1 — les percentiles de campagne ne mesurent pas la distribution des frames

Emplacements :
[`VolumeFireEngine.ts`](../src/volume/VolumeFireEngine.ts), bloc métriques vers
la ligne 4571 ;
[`usePerformanceSessionRecorder.ts`](../src/components/usePerformanceSessionRecorder.ts) ;
[`summarizeProfilerSamples`](../scripts/interaction-performance-baseline.mjs).

Le moteur publie ses métriques environ toutes les 500 ms. Le champ
`frameIntervalMs` est seulement `frameIntervalSamples.at(-1)`. La campagne
calcule ensuite p95/p99 de ces valeurs, pas de toutes les frames. Les
percentiles glissants du HUD existent, mais ne sont pas utilisés ici ; agréger
leurs p95 ne donnerait pas non plus le p95 exact de la session.

Le résumé V3 archivé contient **56 échantillons** d’intervalle pour cinq
rafales de cinq secondes, pas l’ensemble des frames de ces rafales.
La médiane FPS par fenêtre ne mesure pas davantage les saccades isolées.

**Contre-exemple synthétique, pas une mesure du Mac :** 300 intervalles,
270 à 16,7 ms et 30 à 40 ms. Avec `summarizeMetric`, leur p95 vaut 40 ms.
Échantillonner une frame rapide tous les 30 intervalles donne un p95 de
16,7 ms. Les seuils actuels peuvent ainsi manquer une régression de fluidité.

Correction attendue : collecte CPU bornée de chaque intervalle réellement
rendu pendant une session explicite, sans état React par frame ni readback
GPU supplémentaire. Versionner la méthode, documenter pertes/overflow,
séparer frame-time, temps CPU, timings GPU et latence de geste. Les anciennes
valeurs restent des **percentiles de frames échantillonnées**, sans
certification anti-saccades. Tickets **RV2**, puis **RV6**.

### CR-03 · P1 — l’agrégation V3 peut transformer des entrées invalides en succès

Emplacement :
[`aggregateInteractionVfxCampaignRuns`](../scripts/interaction-vfx-campaign.mjs).

La fonction vérifie cinq éléments mais pas cinq répétitions distinctes. Elle
fait confiance à `outcome.status` sans réévaluer les compteurs ; un statut
`fail` avec `issues: []` ne propage même pas l’échec.

**Reproductions Node sur des copies en mémoire du `run-1.json` archivé :**

| Entrée | Résultat actuel | Résultat attendu |
|---|---|---|
| cinq copies de la répétition 1 | `pass`, répétitions `[1,1,1,1,1]` | rejet des répétitions manquantes/dupliquées |
| cinq IDs distincts, `deviceLost=true` dans un run dont `outcome` reste `pass` | `pass`, `deviceLossCount=1` | `fail` ; l’évaluateur unitaire renvoie bien `gpu-device-lost` |
| un run `outcome={status:'fail', issues:[]}` | `pass` | `fail`, même sans raison détaillée |

Les fichiers archivés n’ont pas été modifiés. Aucun device n’a été perdu
pendant cette revue : la perte est injectée dans un objet de test.

Correction attendue : validation structurelle stricte, nombres finis et
échantillons non vides, IDs 1…5 distincts, réévaluation depuis les données,
échec conservé, comparaison de tous les paramètres effectifs pertinents.
Revoir aussi les primitives numériques partagées qui convertissent une
distribution vide en zéros. Ticket **RV3**, puis **RV6**.

### CR-04 · P2 — les migrations v1/v2 interprètent un champ matière réservé à v3

Emplacement :
[`sanitizeEmitter`](../src/scene/sceneDocument.ts), ligne 381, appelé par
`sanitizeVolumeSceneDocument` sans transmettre la version source.

Le sanitizer lit `value.material` pour les trois versions acceptées. Le preset
Non combustible n’est qu’un fallback lorsque le champ est absent/invalide.
Une ancienne scène comportant une clé supplémentaire valide devient donc
combustible malgré le contrat de migration sûre documenté.

**Reproduction Node :** importer `sanitizeVolumeSceneDocument` avec
`--experimental-strip-types`, puis passer une scène minimale et un émetteur
`box` portant `material: {presetId:'wood-v1', initialFuelLoad:1,
initialMoisture:0}`. Avec `schemaVersion:1`, puis `2`, le résultat est dans
les deux cas une scène v3 Bois, charge 1. Le même résultat est légitime pour
une entrée v3, pas pour v1/v2. Les defaults de contrôles de cette fixture
minimale n’interviennent pas dans la sélection du matériau.

Les fixtures existantes de migration sans champ `material` passent ; elles
ne couvrent pas ce cas. Impact actuel : document logique incorrect, pas une
ignition GPU puisque Matériau reste inactif.

Correction attendue : migration dépendant de la version source ; ignorer les
champs futurs dans v1/v2, préserver les matières auteur v3. Couvrir parse,
autosave, bundle et historique. Aucun changement du conteneur v2 nécessaire
pour rétablir le contrat actuel. Ticket **RV4**.

### CR-05 · P2 — les overrides contredisent le preset « Non combustible »

Emplacements :
[`resolveSurfaceMaterialCoefficients`](../src/interactions/materialPresets.ts),
[`VolumeSelectionInspector.tsx`](../src/components/volume-panel/VolumeSelectionInspector.tsx),
[`stepSurfaceMaterial`](../src/interactions/surfaceMaterialModel.ts).

Le preset annonce `combustible:false` et aucune pyrolyse solide, mais le
resolver accepte une charge et des overrides de pyrolyse/ignition positifs.
L’inspecteur permet de les éditer sans changer le nom du preset.

**Reproduction CPU :** `non-combustible-v1`, charge 1, seuil 0, vitesse de
pyrolyse 4, état de température réduit 1, pas 1/60 s :
`consumedSolidFuel = 0.06666666666666667`, `pyrolysisRate = 4`.
La contradiction est dans le contrat auteur/oracle, pas une combustion
observée dans le renderer actuel.

Correction recommandée : maintenir l’invariant Non combustible aux frontières
de données et de résolution ; une modification qui rend le solide combustible
doit passer explicitement à Personnalisé. Le film de combustible déposé sur
un support inerte reste distinct : ne pas bloquer sa future consommation.
Tester cette distinction. Ticket **RV5**.

## Ce que les vérifications actuelles prouvent — et ne prouvent pas

Exécutés le 2026-09-05 :

- `npm run validate:project` avant et après les modifications documentaires : réussi.
- `npm run typecheck` : réussi.
- `npm run interaction-vfx:behavior` : réussi malgré CR-03.
- `npm run interaction-baseline:behavior` : réussi malgré CR-01/CR-02.
- `npm run scene-document:behavior` : réussi malgré CR-04.
- `npm run material:behavior` : réussi malgré CR-05.
- Reproductions Node et inspection comparative source/chunk décrites ci-dessus.

La commande tentée `surface-material:behavior` n’existe pas ; le script réel
`material:behavior` a ensuite été exécuté avec succès.

Le contrôle des liens et `git diff --check` ont également réussi. La
vérification du manifeste est consignée dans le compte rendu de livraison.
Aucun nouveau build, navigateur, campagne
GPU, soak, VoiceOver humain ou validation physique exécuté pour cette revue.
Les bugs restent ouverts : cette livraison modifie le plan et ses claims,
pas l’implémentation.

## Conséquence sur la roadmap

Suivi après cette review : **CR-01…05 corrigés par RV1–RV5**. RV6 a recertifié
Safe stationnaire en exact-raf et exécuté V3 Safe, d’abord NO-GO sur le repos
après rafale. Le diagnostic idle-after attribue ce NO-GO à une spirale vsync
et un rattrapage 2→4 sous-pas. Après cap de rattrapage, V3 Safe 5× passe sur
`a98b50ef46c4e184…` ([HANDOFF_GROK.md](./HANDOFF_GROK.md)).

Voir la phase **RV** et les affectations des quatre modèles dans
[`ROADMAP_INTERACTIVE_MATERIALS.md`](./ROADMAP_INTERACTIVE_MATERIALS.md).

Priorité : preuves fiables → contrats matière → recampagne macOS → premier
objet causal → eau → film combustible → propagation. Réactif reste une
option de recherche séparée. Le blocage Windows historique n’empêche aucun
ticket RV ; il n’est pas déclaré résolu par cette revue.

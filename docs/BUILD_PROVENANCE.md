# RV1 — provenance locale des builds de campagne

Date : 2026-09-05. Version de l’app : `0.6.6-alpha.3`.

RV1 corrige CR-01 de la [review](./CODE_REVIEW_2026_09_05.md).
Il ne corrigeait pas, à lui seul, le sous-échantillonnage des frames, les
faux succès d’agrégation ni les contrats matière. RV2–RV5 ont ensuite
traité CR-02…05 ; RV6 a recampagné (Safe stationnaire pass, V3 Safe NO-GO) ;
le cap de rattrapage puis une recampagne ont recertifié V3 Safe 5× ;
RV7 a aligné les claims.

## Contrat livré

```text
sources + recette publique + nonce unique de compilation
          ↓
identité embarquée dans le renderer
          ↓
dist/flame-lab-build.json + SHA-256 de chaque fichier de sortie
          ↓
préflight sources / recette / fichiers → handshake renderer
          ↓
fenêtre de campagne → seconde vérification → rapport avec source.build
```

- `runtime-source-files-sha256-v2` couvre les quatre entrées HTML (`index`, `legacy`,
  `core`, `next`), les sources, `electron`, le lockfile,
  `package.json`, la configuration TypeScript/Vite, `public` et les modules de
  `scripts/build-provenance`. Les documents, artefacts et `dist` n’y entrent pas.
- La recette contient mode, base, production, target, minify, sourcemap,
  cssCodeSplit, entrées multipages relatives à la racine Vite, versions Node/Vite et le booléen effectif des interactions VFX.
  Les autres flags `VITE_` sont refusés tant qu’une règle publique explicite
  n’existe pas ; aucun dump de l’environnement système n’est exporté.
- `flame-lab-build-identity-v1` lie source SHA, recette SHA et nonce. Le nonce
  distingue deux compilations, même avec les mêmes entrées. Il n’est pas un
  secret et n’est pas une signature.
- Le plugin Vite injecte un module virtuel et écrit le manifeste après les
  sorties. Il refuse une différence de source entre son début de build et
  la fermeture. Un build échoué ne produit pas un nouveau manifeste valide.
- Le manifeste `flame-lab-build-manifest-v1`, schéma 1, est exclu de son propre
  hash. Les sorties sont inventoriées depuis le disque, pas lues à partir de
  chemins fournis par le manifeste : une entrée `../` ne provoque pas de lecture
  extérieure. Liens symboliques et dépassements de bornes sont refusés.
- `window.__FLAME_LAB_BUILD_IDENTITY__` est immuable et posé avant React, sans
  fetch ni allocation GPU. Il vaut `null` en développement non construit.
- Les deux runners exigent le build desktop (`base: './'`, mode production
  par défaut). `FLAME_LAB_DEV_SERVER_URL` est refusé en campagne attestée.
- Avant et après l’exécution, les sources, la recette et toutes les sorties
  doivent correspondre ; le renderer doit exposer exactement l’identité
  attendue. Une différence empêche l’écriture d’un nouveau rapport passant.

## Formats et fichiers

Les rapports F1 (run/résumé/matrice) et V3 (run/résumé) passent au **schéma 2**
et à des identifiants `*-v2`. L’attestation `source.build` inclut identité,
recette, empreinte des sorties, compte de fichiers, handshake et date de
vérification. Les agrégateurs vérifient sa cohérence et l’identité de build
entre répétitions/cellules. Cela ne ferme pas les autres lacunes de RV3.

Les nouvelles sorties vont dans :

```text
validation-artifacts/interaction-performance-baseline/v2/<buildId16>-<outputsSha16>/…
validation-artifacts/interaction-vfx-campaign/v2/<buildId16>-<outputsSha16>/…
```

Les JSON v1 historiques restent présents et consultables. Ils ne sont pas
migrés en rapports attestés et les agrégateurs v2 les refusent. Recompiler
crée un nouveau dossier de campagne : compiler une fois, puis effectuer les
cinq répétitions. Ne pas mélanger les builds pour compléter une série.
Les schémas de scène, bundle, rapport runtime général et API navigateur sont
inchangés. RV2 a versionné les campagnes en schéma 3 (`exact-raf-intervals-v1`).
Les rapports v2 restent des percentiles de fenêtres HUD échantillonnées ; ils
ne doivent pas être relus comme une distribution exacte de frames.

## Commandes

```bash
npm run build-provenance:behavior
npm run desktop:build
npm run build-provenance:check
node scripts/run-interaction-vfx-campaign-electron.mjs --verify-build-only
```

`build-provenance:check` ne lance pas Electron. Les runners complets utilisent
ensuite le même préflight et ajoutent le handshake réel. Après toute édition
d’une entrée couverte, refaire le build avant une campagne. Ne pas reconstruire
au milieu des cinq répétitions. Les tests sont intégrés à `desktop:check`,
donc à `validate:project` et `desktop:build`.

## Tests et limites

Le test initial `node scripts/test-build-provenance.mjs` a été observé rouge
sur le pipeline sans manifeste, puis vert après correction. La suite utilise
de vrais builds Vite d’une fixture minimale et couvre : source modifiée sans
rebuild, flags réels 0/1, base/mode/outils divergents, chunk altéré, fichier
ajouté, manifeste absent/corrompu, path traversal déclaré, doublon, symlink,
renderer absent/périmé, ancienne version non attestée et modification de source
pendant compilation. Les fichiers de fixture sont temporaires et supprimés.

Le problème initial du chunk `exportVolumeReport` périmé a aussi disparu après
le build desktop complet. Les résultats du smoke Electron et les commandes
de reprise sont consignés dans [HANDOFF_GROK.md](./HANDOFF_GROK.md).

Cette preuve est une **cohérence locale**, pas une attestation signée, une
notarisation, un build reproductible bit à bit ou un audit supply-chain de
`node_modules`. La vérification est faite aux frontières explicites ; elle
ne détecte pas une modification malveillante rétablie entre deux snapshots.
Les campagnes doivent rester isolées de toute édition concurrente. Les
empreintes de sorties évitent de confondre deux émissions différentes ; les
timings GPU restent basse fréquence. Les intervalles rAF de campagne v3
viennent du collecteur `exact-raf-intervals-v1`.

Rollback : revenir aux scripts historiques uniquement pour lire les archives
non attestées. Ne pas supprimer le préflight ni forcer `ok:true` pour poursuivre
une campagne qui refuse le build.

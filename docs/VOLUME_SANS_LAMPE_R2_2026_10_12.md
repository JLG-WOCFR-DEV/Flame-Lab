# Volume sans lampe analytique — R2, 12 octobre 2026

**Correction ciblée du mode transmittance.** Un volume vide laisse voir le
décor ; la fumée sombre l’atténue ; le gaz lumineux émet même sans lampe.
Le diagnostic [R2d du 11 octobre](./JET_ANCRE_ECLAIRAGE_R2D_2026_10_11.md)
est maintenant expliqué et corrigé sur les sources **a188**, après le rouge
reproductible sur **6d4b**. La lampe R2d reste expérimentale, désactivée par
défaut : cette correction ne promeut pas son apport de surface ou son coût.

## Cause et changement

Dans Three r185 piné, `NodeMaterial.setupLighting` crée le contexte seulement
si la liste de lampes ou celle des éclairages de matériau est non vide. Sans
les deux, `FlameVolumetricLightingModel.start/finish` ne sont pas construits :
pas de raymarch d’émission/extinction, alpha opaque du matériau conservé.
L’ajout d’une lampe visible d’intensité zéro suffisait à rétablir le volume.
Les compteurs de construction du cas minimal confirment zéro invocation avant
la correction et une invocation en présence de cette lampe.

`FlameVolumeMaterial.setupLighting` conserve la voie héritée avec lampes et
le mode legacy. Pour transmittance avec portée vide, le wrapper crée le
`lightingContext` public, avec les éclairages de matériau/backdrop et la
queue emissive de NodeMaterial. Le modèle existant calcule ensuite RGB et
alpha. Aucune lampe fictive, aucun nouveau volume, dispatch ou readback par
frame ; simulation, budgets et formats inchangés. Les profils Safe/Équilibré
conservent 40/56 pas et 0,42/0,7 demandés.

Rollback interne de construction shader : `flameEvaluateEmptyLights=false`
avant compilation, puis `needsUpdate` si le matériau existe déjà ; ce n’est
pas une option sérialisée ou UI. Le test vérifie le rollback avant compilation,
pas une permutation à chaud. Le mode legacy reste également disponible.
La provenance Three de cette adaptation est ajoutée aux notices.

## Test qui détecte le défaut

`node scripts/run-empty-volume-light-browser.mjs --out <nouveau-dossier>`
exécute en environ cinq secondes les six cas du matériau réel : volume vide,
fumée sombre et gaz émissif, en transmittance et legacy. Pas de simulation ou
de texture volumique ; boîte/densité/émission constantes, décor non éclairé,
40 pas, deux passes et composite RGB/alpha. Quatre phases absence/zéro/
absence/lampe éclairante, chacune reçue deux fois sur des frames Three
distinctes. La liste vide doit être équivalente à une lampe d’intensité zéro
en transmittance. Le blend source-only reste commun à ce banc : il ne qualifie
pas le composite legacy complet de l’application.

- Rouge `tmp_cfd214f8`, exit 1 attendu : trois assertions d’équivalence
  échouent, 48 PNG reçus, aucun avertissement ou erreur GPU/page.
- Premier vert `tmp_34bebb21`, exit 0, 48 PNG. Rejeu final/rollback direct
  `tmp_89530f3c`, exit 0 : 48 + 48 PNG, puis lecteurs indépendants.
- Lecteur final : **144 PNG / 72 A/A**, 36 images legacy/avec lampes
  strictement identiques avant/après ; 48 images du rollback identiques au
  rouge. Centres des trois cas sans lampe : ancien RGB 0/0/0 ; corrigés
  128/128/128, 80/80/80 et 166/129/118. Valeurs descriptives 8 bits,
  pas une certification radiométrique ou de l’intégrale physique.

Le lancement `tmp_1b2cb42b` a échoué avant navigateur (dossier parent absent).
L’essai `tmp_95b67757` a révélé une erreur du banc : une vue auxiliaire volume
sans dépendance de scène relançait sa profondeur dans le même scope d’écriture.
Aucun PNG qualifié ; la vue auxiliaire a été retirée. Le premier contrôle de
rollback `tmp_d649f8d0` ne désactivait pas l’instance utilisée (48 PNG reçus,
compteurs toujours actifs) ; il a été refusé et remplacé par un paramètre
explicite transmis à chaque matériau. Ces essais ne sont pas des preuves du
runtime de production et leurs rapports/protocoles sont conservés.

## Rejeu du moteur réel

Jet ancré à 1/3/8 s et fumée froide à 3 s, Safe/Équilibré ; contrôle Safe avec
clé visible zéro. **176 PNG / 88 A/A** reçus et relus, 45 réponses GPU.
Les hash velocityA/dyeA/flameA niveau 0, les sommes et RGB des 45 réponses
de cache restent exacts face aux sources 6d4b. Retours off/on/off exacts,
palette/coupure chaude/pose/reset et libération des ressources passent.

Le lecteur distinct `tmp_803d4031`, exit 0, vérifie :

- 72 images Équilibré exactes face au corpus précédent ;
- 116 images de receveurs exactes ;
- 32 images Safe avec clé zéro exactes face au contrôle précédent ;
- 32 images Safe sans lampe désormais exactes au contrôle clé zéro ;
- fumée froide cache RGB zéro, sans changement composite off/on/off.

Ces ensembles se recouvrent : ce ne sont pas des nombres à additionner.
Corpus final de cette tranche : **320 PNG / 160 paires A/A**, dont les 48 PNG
rouges avant correction et 272 après ; le lecteur de parité lit aussi les
176 PNG historiques. Les deux planches composites Safe jet/fumée ci-dessous
ont été inspectées visuellement ; aucun verdict esthétique global n’est déduit.
Les 240 avertissements du corpus moteur et 60 du contrôle sont conservés,
non segmentés par activation. Aucune absence de nouveaux avertissements n’est
certifiée. Le cas synthétique n’en rapporte aucun.

Fumée Safe, off/on/off de haut en bas, pixels originaux :

![Fumée sans lampe après correction](images/empty-light-smoke-safe-2026-10-12.png)

Jet Safe 3 s, même disposition :

![Jet sans lampe après correction](images/empty-light-jet-safe-2026-10-12.png)

## Portée et suite

Chrome 154 visible, Apple Metal 3 non fallback. Développement uniquement,
pas d’attestation native du renderer, de mesure du coût courant ou d’exports.
La [matrice 64a3/6d4b](./BASELINE_ROADMAP_2026_10_11.md) reste historique après
cette modification runtime ; le nouveau build exige sa qualification native
et son propre R0b. R0c Windows/NVIDIA, cinq profils, qualification visuelle
et native/exports/coût de R2d restent ouverts. Aucun défaut du runtime normal
avec sa clé déjà présente n’était démontré par le banc sans lampe.

Le mandat R0–R7 reste actif. Prochaine intention : qualifier la compilation
native et rejouer la matrice R0b sur le build figé avant de poursuivre R2d.

## Reçus

Validation avant : `tmp_13f3ae37`, validate:project et provenance, exit 0.
Sources runtime après : `a188e48c703b41c66e74839be6a2e070e71c5b4211f67ae87fe039f2641381c4`.

- `output/playwright/empty-volume-light-2026-10-12/red-r2/report.json` : `7cbbf6981378348318f0231b381a588b830079dcf09f479214acec3940f7c236`.
- `output/playwright/empty-volume-light-2026-10-12/green-r3/report.json` : `c93b6a88e6e178c21e2431b4b499f00842c85834d7221dbe5c8db21290d76df9`.
- `output/playwright/empty-volume-light-2026-10-12/green-r3/review.json` : `6f8045c98c1c5652c898d0ab9d62bf2ef0d67bb96904eaec8ba6e1047c46f315`.
- `output/playwright/empty-volume-light-2026-10-12/rollback-r2/report.json` : `5e410e21071f5185d49c7d3faf4d64fe74ad0d58ca1ce18cd237d87f385be312`.
- `output/playwright/empty-volume-light-2026-10-12/anchored-held-r1/report.json` : `8bcba6628429e8d23f52c902df4b9e53e5426f5b5c562ac344cba1ecce248e66`.
- `output/playwright/empty-volume-light-2026-10-12/anchored-held-r1/review.json` : `046614490bdd22ece81320d352ad13256e1550b606e0a6f24c8396c5aa1ef6e0`.
- `output/playwright/empty-volume-light-2026-10-12/anchored-held-r1/empty-light-parity-review.json` : `75c061ea28ed4a5227ce649b429ef7039fc84cf63f53075a0a365e21241a7b86`.
- `output/playwright/empty-volume-light-2026-10-12/anchored-zero-key-r1/report.json` : `b9c30007399070baf6c3feeb6207819e9a1e8d365502cf249df31356ac17f30c`.
- `output/playwright/empty-volume-light-2026-10-12/anchored-zero-key-r1/review.json` : `43c9ffad5be4505f5fb3b0c1bbd40a2555a04e0bc33f987a3578017a271f4225`.

Compilation : le job `tmp_fcb6bddf` valide le projet et le typecheck, et compile
le build web e2d9/a188. La provenance native le refuse car le build générique
employait `base=/` au lieu de `./`. Job `tmp_548a53d4`, exit 0 : recompilation
Vite avec `--base ./`, sans modification de source, puis provenance PASS.
Build figé **`db3b82f32f6de02cd888fb44c77cc564de61e5e5e3517c278446cc256daba4e6`**,
sources **`a188e48c703b41c66e74839be6a2e070e71c5b4211f67ae87fe039f2641381c4`** (357 fichiers),
outputs **`398eac52089f5ce631972c4c0475192b23c048a584c64201f63d6c274f01126d`** (60 fichiers).
Build compilé/provenance vérifiée ; aucun renderer natif attesté ou matrice
R0b du nouveau build n’est encore revendiqué.

Archive gelée : `artifacts/empty-volume-light-2026-10-12/source-proof-r2`,
763 fichiers hors index, 357 sources runtime, 320 PNG et 20 planches. Les
sources sont comparées au snapshot R0b : un seul fichier runtime diffère, le
modèle volumétrique. Index SHA-256
`e04d91a2e0d338f0d1380c4ab03c3dcc83c0f125ca8cf5de1077bce829fbfd6b`,
job `tmp_1773829c`, exit 0. Pas de paquet autonome ; snapshots document/statut
avant ajout de ce pointeur. `source-proof-r1` est explicitement marqué incomplet :
le helper attendait un hash de rapport unique pour le lecteur à trois rapports,
job `tmp_48c221d6`, exit 1. Le reçu r2 vérifie le bon rapport référencé.

Suivi : [R0b db3b/a188](./BASELINE_ROADMAP_2026_10_12.md) est recertifié sur
80 fenêtres/97 JSON. Le [coût ancré R2d](./COUT_JET_ANCRE_ECLAIRAGE_R2D_2026_10_12.md)
est reçu à champs tenus, mais refuse la promotion ; son coût complet reste
ouvert. Les restrictions historiques des reçus initiaux ci-dessus sont conservées.

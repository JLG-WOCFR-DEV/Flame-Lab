# Bilan de Flame Lab pour Claude au 28 octobre 2026

Base auditée : `02f521e4848104b2dcec6125a1259916781e27ed`, branche
`refonte/p0-socle`, version `0.7.0-alpha.1`. Arbre propre au début du bilan.
Destinataire : Claude, pour prioriser les corrections et la suite du portage.
Ce lot livre un diagnostic, une reproduction et des contrôles ; il ne corrige
pas le runtime, ne change pas de moteur et ne renouvelle pas les références.

**Le studio TSL dispose d'une base fonctionnelle et testée, mais la bascule
vers wasm reste bloquée par son coût GPU. Un défaut de libération d'une cible
de rendu TSL a été reproduit pendant cet audit, alors que la validation
générale passe.** L'état central de la documentation est en retard sur les
journaux des derniers lots.

## Produit et architecture actuels

- Le produit est Flame Core v2 : studio React `/`, banc `core.html`, alias
  `next.html` préservant query et hash, enveloppe Electron. Le legacy est
  retiré des sources actives depuis C34.
- Six recettes : Bougie, Bois, Torche, Brasier, Lance-flammes, Fumée ; quatre
  grilles S/M/L/XL. Six outils visuels, en plus de l'orbite : lance-flammes,
  souffle, eau, étincelle, explosion et gaz.
- Le studio intègre paramètres Expert, caméra, pause, réinitialisation,
  décors statiques, obstacles calculés dans un Worker, son procédural,
  autosave, partage par URL et photo PNG. Tous les effets sont **visuels**.
- Le chemin par défaut reste Three.js TSL. Le chemin Rust/WGSL/wasm existe
  derrière `?engine=wasm` ; une préférence locale est aussi admise en
  développement. Le choix est fait avant la création du device.
- Les deux façades partagent un contrat public, mais dupliquent encore
  une partie de l'horloge, du gouverneur, de la lumière et des props. Il faut
  donc vérifier les deux implémentations lors d'un correctif transversal.
- Le solveur porte fuel, chaleur, suie et réaction, advection, combustion,
  vorticité et projection multigrille. Le rendu ajoute lumière volumique,
  raymarch avec saut d'espace vide, filtre temporel et bloom.
- GPUI et eframe restent des prototypes séparés, exclus du workspace Cargo
  principal. [C39](journal/C39.md) retient GPUI pour la suite native sur ce Mac,
  après correction des polices. Ce prototype synthétique n'est pas un
  remplacement livré du studio Electron ; le viewport web commun n'est pas
  qualifié.
- C59 est **un brief**, sans résultat intégré à cette base. C36 n'a pas
  encore livré `npm run e2e`. C52/C53 (cabane combustible, érosion et
  effondrements) ne sont pas intégrés dans cet arbre. C35 est annulé, C33
  abandonné : ne pas les présenter comme des fonctionnalités manquantes à
  réactiver automatiquement.

Sources : [sélection du moteur](../../src/core/engine/select.ts),
[contrat](../../src/core/engine/FlameEngine.ts), [recettes](../../src/core/presets.ts),
[outils](../../src/core/tools.ts), [scripts npm](../../package.json),
[workspace Rust](../../Cargo.toml), [briefs](CODEX_BRIEFS.md).

## Bugs et blocages à traiter

### P1 Libération incomplète de la passe de scène TSL

**Confirmé par reproduction CPU sur le code réel, le 28 octobre.**

Dans `src/core/render/FlameVolumeRenderer.ts:162`, `scenePass` est créé comme
variable locale. `dispose()` (ligne 242) libère la passe du volume, le temporel,
le bloom et le pipeline, mais ne libère jamais cette passe de scène. Dans
Three.js épinglé, `RenderPipeline.dispose()` ne détruit que le matériau de son
quad ; il ne libère pas récursivement les passes. `PassNode.dispose()` est
bien le propriétaire de l'appel `renderTarget.dispose()`.

Le scénario produit concerné est la reconstruction du volume lors d'un
changement de recette ou de grille : `FlameCore.build()` détruit l'ancien
volume tout en conservant le renderer. L'absence de libération explicite est
certaine ; une croissance mémoire GPU, sa taille et une éventuelle perte de
device n'ont pas été mesurées ici.

Reproduction depuis la racine :

```sh
node --disable-warning=ExperimentalWarning --experimental-strip-types docs/refonte/reproductions/2026-10-28-scene-dispose.mjs
```

Résultat actuel, **sortie 1 attendue pour signaler le bug** :

```json
{
  "iterations": 3,
  "sceneTargetsCreated": 3,
  "sceneTargetsDisposed": 0,
  "volumeTargetsDisposed": 3,
  "scope": "CPU lifecycle seulement, mémoire GPU non mesurée"
}
```

Le script instancie le vrai `FlameVolumeRenderer`, observe les événements de
destruction des vraies cibles Three et appelle deux fois `dispose()` par
instance. Il ne crée aucun device. Il nettoie aussi les ressources de la
sonde avant de sortir.

**Correction proposée :** garder la passe de scène dans un membre possédé,
la libérer exactement une fois et intégrer cette assertion à
`scripts/test-core-render.mjs`. Puis contrôler plusieurs changements de
recette et de grille dans le navigateur. Ne pas annoncer une fuite GPU
quantifiée sur la seule base de cette reproduction.

**Suite, 28 octobre :** le renderer garde désormais `scenePass` en membre et
le libère une fois dans `dispose()`. La reproduction sort 0 (3/3 cibles de
scène libérées) et `scripts/test-core-render.mjs` vérifie la libération unique
des passes de scène et de volume. Contrôle CPU seulement ; aucune mesure de
mémoire GPU n'est déduite de ce correctif.

Sources : [renderer](../../src/core/render/FlameVolumeRenderer.ts),
[reconstruction](../../src/core/FlameCore.ts),
[reproduction livrée](reproductions/2026-10-28-scene-dispose.mjs).

### P1 Le moteur wasm ne franchit pas la porte de performance

**Mesure historique récente, non rejouée pendant cet audit.**
[C58](journal/C58.md), le 28 octobre, sur Apple M4 partagé, Chrome
156.0.8078.48, grille M, 1280×900, DPR 1, qualité figée, dix paires par recette
et porte de calme tenue :

| Recette | Ratio GPU apparié médian wasm / TSL | Budget ≤ 1,03 |
| --- | ---: | --- |
| Bougie | 0,889 | PASS |
| Bois | 1,064 | ÉCHEC |
| Torche | 1,050 | ÉCHEC |
| Brasier | 1,074 | ÉCHEC |
| Lance | 1,032 | ÉCHEC |
| Fumée | 0,998 | PASS |

Verdict **2/6**, donc bascule fermée. Les dix ratios du Bois dépassent le
seuil ; neuf sur dix pour le Brasier. La Lance échoue de très peu et ses
ratios sont dispersés. Ces ratios mesurent l'union des intervalles GPU,
pas des FPS du studio adaptatif.

Les expériences précédentes évitent plusieurs fausses pistes :

- [C51](journal/C51.md) : borner le raymarch à la boîte projetée réduit le
  coût natif du Bois à image identique, mais ne fait pas passer toute la porte
  navigateur.
- [C54](journal/C54.md) : le profil isolé ne suffit pas à expliquer le coût
  de l'image vivante.
- [C56](journal/C56.md) : supprimer une écriture d'uniforme ou séparer les
  soumissions avance certaines passes, sans gain robuste de l'image complète.
  `base` reste le mode normal.
- [C57](journal/C57.md) : occupation et provenance du champ ne donnent pas
  d'explication cohérente ; les images restaurées sans simulation ne
  reproduisent pas de façon stable le retard de l'image vivante.
- C58 : tenir le calme ne suffit pas à faire passer la porte. L'évolution
  entre C51 et C58 mélange changement de Chrome et changement de code.

**Suite déjà définie : C59**, comparaison de l'arbre C51 et de l'arbre actuel
sous le même Chrome, le même jour et avec le harnais de C58. Conserver les
seuils et TSL par défaut. L'attribution au navigateur reste une hypothèse,
pas une cause démontrée. Le portage n'est pas un échec global : la simulation
wasm est plus courte dans ces mesures, mais l'image complète reste le critère.

### P2 Retours inexpliqués du temps simulé wasm à zéro

**Symptôme historique observé dans le banc, cause ouverte ; pas reproduit
aujourd'hui.** C57 consigne deux retours `10,7 → 0,0167` puis
`2,683 → 0,0167`, déclenchant « Horloge non déterministe ». Des incidents
semblables sont notés dans C50 et C56 sous charge ou pendant l'usage du Mac.
La campagne C58 admise ne comporte aucune répétition de ce défaut.

Ne pas conclure à une instabilité numérique du solveur ni attribuer le reset
au GPU sans preuve. Le banc relie explicitement son bouton de reset à
`core.resetSimulation()` et les changements de recette reconstruisent le
moteur. La répétition automatique d'un essai protège les mesures ; elle
n'explique pas le retour à zéro.

**Prochaine reproduction utile :** tracer, uniquement dans le banc, les
appels à `resetSimulation`, `setPreset`, `setTier`, les événements de page
et l'identité d'instance ; arrêter et conserver la trace dès le premier
recul de temps. Distinguer entrée utilisateur, reconstruction et reset
natif avant de changer un kernel.

**Suite, 28 octobre : mécanisme reproduit, cause historique probable.**
Seuls `resetSimulation()` et les reconstructions (`setPreset`, `setTier`,
`warmup`) remettent `step_count` à zéro ; `trace_reset` ne le touche pas.
Les campagnes appariées et de champ (C50, C56, C57) laissent visibles les
boutons du banc dans une fenêtre Chrome en (0, 0), tandis que les captures de
recettes les masquent (`HIDE_UI`) et n'ont jamais eu l'incident. Sur le banc
réel, TSL et wasm, un clic sur « Réinitialiser » à t ≈ 1 s produit exactement
la signature consignée : `1,033 → 0,0167` (wasm) et `1,167 → 0,0167` (TSL).

`installClock` absorbe désormais toute entrée réelle (souris, clavier, molette,
toucher) pendant une capture et la consigne dans `__RECIPES__.inputs` ; un clic
réel ne perturbe plus la capture (240 pas exacts, trois événements absorbés).
La garde nomme aussi les appels de reconstruction et le nombre d'entrées
absorbées : un futur retour à zéro sans entrée ni appel serait un autre défaut.
L'attribution des incidents passés à une entrée humaine reste une hypothèse :
aucune trace d'entrée n'a été conservée à l'époque.

```sh
APP_URL=http://127.0.0.1:<port>/ node docs/refonte/reproductions/2026-10-28-bench-input-reset.mjs
```

Sources : [reproduction](reproductions/2026-10-28-bench-input-reset.mjs),
[horloge des captures](../../scripts/recipes/capture.mjs),
[C57, essais écartés](journal/C57.md), [C56](journal/C56.md),
[banc](../../src/core-app/bench.ts), [façade wasm](../../src/core/wasm/WasmFlameEngine.ts).

### P2 Deux variantes d'images ont été observées sous Chrome 156

**Observation de C55, non expliquée et non rejouée ici.** Sur le même code,
des passages produisaient deux variantes d'images. Une Lance sans prop
échouait sur l'aire de fumée à 1 s (−1,4 %), puis repassait. Le phénomène a
aussi été observé sur la base antérieure à C55 ; il n'est donc pas expliqué
par les seules nouvelles bûches. La machine était alors très chargée.

Le contrôle final C55 fait **6/6 PASS** et les trois passages ayant renouvelé
la référence Bois ont une dispersion nulle. Cela ne résout pas la cause des
variantes. Avant de renouveler des références à nouveau, comparer plusieurs
passages sous conditions tenues et conserver version du navigateur, hashes
du build, horloge et images. Ne pas élargir une tolérance pour absorber un
changement encore inexpliqué.

Source : [C55, variantes d'image](journal/C55.md).

### P2 Installation et état central devenus incomplets

**Confirmé par inspection de l'arbre courant.**

1. `project-status.json` est daté du 24 octobre et ses lots intégrés s'arrêtent
   à C34. `docs/README.md` indexe les journaux jusqu'à C34. Ils omettent donc
   le portage et les résultats C37–C58 présents dans Git. Le README présente
   surtout les qualifications C21–C28, antérieures aux modifications C46,
   C49 et C55. Ces résultats restent historiques, pas une qualification du
   rendu courant.
2. Le guide mentionne Node/npm/Portly, mais `validate:project` lance désormais
   Cargo et `npm run build` construit le wasm. Il manque au guide Rust stable,
   Clippy/rustfmt, la cible `wasm32-unknown-unknown` et la génération du paquet
   wasm. Le plugin Vite exige ce paquet pour résoudre le module wasm. Aucun
   échec de clone vierge n'a été simulé dans cet audit.
3. `scripts/rust/cargo.mjs` utilise par défaut `artifacts/refonte/C41/target` ;
   le build wasm utilise `C43/target` et `C43/wasm-pkg`. Lorsque `artifacts`
   est partagé entre worktrees, les sorties se recouvrent. C51 a déjà consigné
   un échec de compilation attribué probablement à cette concurrence, levé
   par une cible dédiée. Les variables d'isolation existent, mais le défaut
   ne les impose pas.

**À faire :** consolider l'état et le guide avec liens vers les journaux,
documenter les prérequis réellement nécessaires, et prévoir des cibles de
build propres au checkout. Les workflows CI existants ne préparent pas
explicitement la cible wasm et n'épinglent pas la version Rust ; vérifier
une exécution propre avant d'affirmer qu'ils sont reproductibles. C35 étant
annulé, ceci n'autorise pas à relancer son lot automatiquement.

Sources : [état machine](../../project-status.json), [README](../../README.md),
[index](../README.md), [Cargo](../../scripts/rust/cargo.mjs),
[build wasm](../../scripts/rust/build-wasm.mjs),
[plugin wasm](../../scripts/rust/wasm-plugin.mjs),
[CI de l’époque](https://github.com/JLG-WOCFR-DEV/Flame-Lab/blob/b8d90905a6880bf945981ef5255e5602941b45aa/.github/workflows/reproducible-build.yml), [C51](journal/C51.md).

## Ce qui a déjà été corrigé

- **Découpes horizontales de fumée TSL** : C46 corrige l'échantillonnage de
  profondeur avec les coordonnées écran ; le code courant contient bien
  `sample(screenUV)`. Ne pas repartir du défaut historique C44.
- **Croissance tardive du Bois** : la porte de vorticité A est appliquée en
  C49. C55 confirme la robustesse sur les ensembles testés dans les deux
  moteurs, avec zéro image de flamme au plafond. La présence de fumée au
  plafond ne se confond pas avec ce critère.
- **Parité visuelle wasm** : le critère amendé C50 passe. Bougie/Lance/Fumée
  utilisent une trajectoire ; Bois/Torche/Brasier des ensembles perturbés.
  Le contrôle à une seule trajectoire peut encore sortir 1 pour ces trois
  recettes chaotiques sans invalider le critère adopté.
- **Bûches qui retombaient sur des capsules dans le build** : C55 résout le
  modèle à l'appel pour éviter sa capture avant initialisation du chunk.
- **GPUI sans texte** : corrigé dans C39 par la feature de polices manquante,
  et non par un changement de renderer.
- Les correctifs R1–R8 de pause, reset, liens profonds et conservation des
  réglages restent documentés ; ne pas les confondre avec les anciens lots
  legacy portant les mêmes numéros.

Sources : [C46](journal/C46.md), [C49](journal/C49.md), [C50](journal/C50.md),
[C55](journal/C55.md), [C39](journal/C39.md),
[R1–R8](journal/LOTS_SANS_JOURNAL_2026_10_19.md).

## Contrôles de cet audit

Environnement de commande : Node 26.12.1 sur le Mac local partagé. Le build
utilise les dépendances installées et le cache Rust existant ; il ne prouve
pas une installation à partir de zéro. Plusieurs autres projets travaillent
sur la machine : aucun nouveau chiffre de performance n'est retenu.

| Contrôle | Résultat au 28 octobre | Portée |
| --- | --- | --- |
| `npm run validate:project` avant les fichiers du bilan | PASS, sortie 0 | Typage, cœur CPU, Rust/Clippy, studio CPU, audio, Electron simulé, périmètre, docs, notices, comportement du manifeste |
| `npm run build` avec `FLAME_WASM_PKG=output/bilan-claude-2026-10-28/wasm-pkg` | PASS, sortie 0 | Wasm reconstruit et build Vite de production ; avertissement de chunk > 500 ko |
| `npm run perf:engines:check` | PASS, sortie 0 | Règles CPU du protocole et de la porte de calme |
| `node scripts/recipes/test.mjs` | PASS, sortie 0 | Analyse CPU des images/règles, aucune capture GPU nouvelle |
| `app:browser` sur le build de production | PASS, sortie 0 | Six recettes, grilles, outils, Expert, mobile, absence WebGPU, lifecycle et BFCache |
| `app:studio` sur le build de production | PASS, sortie 0 | Autosave, partage, caméra, photo PNG, reset, documents corrompus et trois tailles d'écran |
| `app:a11y` sur le build de production | PASS, sortie 0 | Clavier, focus, annonces et douze audits sans échec dans les états couverts |
| `npm run validate:project` après ajout du bilan et de la reproduction | PASS, sortie 0 | Même suite générale, incluant les contrats documentaires |
| Reproduction `scene-dispose.mjs` | ÉCHEC attendu, sortie 1 | 0 cible de scène libérée sur 3, contre 3/3 pour le volume |

Les trois suites navigateur ont tourné successivement dans Chrome visible
**156.0.8078.73**, moteur TSL par défaut, avec `APP_URL` pointant sur le serveur
de prévisualisation Portly dédié au port 5378. Elles ne relèvent aucune erreur
dans les parcours couverts. Les captures du studio à 1280×900 et 375×812 ont
aussi été inspectées. La photo obtenue est un PNG décodable de 1280×900.
Il s'agit de contrôles fonctionnels avec GPU, sans campagne de performance
ni qualification du moteur wasm. Ce Chrome diffère de celui de C58.

`docs:check` et `integrity:check` passent après régénération du manifeste,
qui couvre le bilan et sa reproduction (433 fichiers). Le serveur temporaire
Portly a été arrêté après les contrôles.

La suite générale **ignore volontairement les tests Rust nécessitant un GPU**.
`desktop:check` est simulé ; il n'a pas relancé l'application Electron native
ni le paquet macOS. Les preuves locales de cet audit sont sous
`output/bilan-claude-2026-10-28/`, dossier ignoré ; seule la reproduction CPU
ci-dessus est versionnée avec le bilan.

## Qualifications et travaux encore ouverts

- Les campagnes historiques Chrome/Edge/WebKit ne valent que pour leurs
  versions, ce Mac et leurs réglages. Firefox, Safari réel, autres matériels
  et appareils mobiles réels restent à qualifier.
- Le délai Bois < 2 s n'était déjà pas garanti dans Edge et était dépassé
  dans WebKit Playwright (C28). WebKit Playwright ne qualifie pas Safari.
- Le rendu actuel du Bois a changé depuis l'accord artistique C23/C25.
  Aucun nouveau jugement utilisateur n'est déduit des métriques de cet audit.
- Electron empaqueté : C31 couvre le paquet local à signature ad hoc et
  LaunchServices. Developer ID, notarisation, distribution et installation
  d'un téléchargement en quarantaine restent non qualifiés.
- Tests navigateur encore dispersés : ports par défaut 5203, 5209, 5210,
  5230 et 5240 selon les scripts. Il faut fournir `APP_URL` ; C36 prévoit
  leur orchestration, toujours absente de `package.json`.
- Les données des bûches sont chargées dans un chunk partagé même hors Bois.
  C55 chiffre +36 ko gzip. Le build de cet audit conserve un chunk partagé
  `quality` de 125,33 ko (35,77 ko gzip) et un chunk Three de 901,58 ko
  (246,14 ko gzip). Ce poids est une piste de chargement, pas un crash.

## Ordre de reprise conseillé à Claude

1. Corriger la propriété et la libération de `scenePass`, avec la reproduction
   livrée comme test rouge de départ. Ne toucher ni aux kernels ni aux recettes.
2. Consolider l'état central et les prérequis d'installation afin que le
   prochain agent lise bien l'état C58/C59.
3. Exécuter C59 dans son périmètre de mesure, avant toute nouvelle
   optimisation ou attribution au navigateur. Garder TSL par défaut.
4. Isoler les retours de temps à zéro et les variantes d'images par des
   reproductions distinctes ; ce ne sont pas encore des causes connues.
5. Reprendre C36 pour rendre les tests du studio simples à lancer. Garder
   la migration native, C52/C53 et la distribution dans leurs lots respectifs.

Appliquer les invariants d'[AGENTS](../../AGENTS.md), notamment miroirs CPU,
limite des storage textures, aucune lecture GPU par frame, documents validés
avant allocation et opérations asynchrones annulables. Une correction de
kernel exige les deux chemins et leurs tests. Toute nouvelle preuve GPU doit
indiquer le moteur effectivement instancié, le build et les conditions.
Ni push, ni tag, ni bascule de moteur ne sont demandés par ce bilan.

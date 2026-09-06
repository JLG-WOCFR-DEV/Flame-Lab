# Roadmap d’exécution — matières interactives, combustion de surface, eau et combustible

**Version de départ :** `0.6.6-alpha.3`  
**Date :** 2026-09-05 — révision après review du code  
**Statut :** RV1–RV7 livrés ; V3 Safe 5× recertifié exact-raf sur `a98b50ef46c4e184…` (idle-after p95 17,5 ms) ; matrice 8×2 absente  
**Plateforme produit :** macOS Apple Silicon, application Electron ARM64  
**Backends :** `Volume3D` concerné ; `Planar2D` conservé sans régression  
**Roadmap normative :** [`ROADMAP_ACTIVE.md`](./ROADMAP_ACTIVE.md) reste la source des gates physiques actives

Contrat d’architecture :
[`ADR_INTERACTIVE_REALISM_LEVELS.md`](./ADR_INTERACTIVE_REALISM_LEVELS.md).

Ce document transforme l’idée « brûler des objets, les mouiller, ajouter de
l’essence et régler le réalisme » en tranches atomiques exécutables par des
agents. Le contrat, le catalogue, le schéma v3 avec matières auteur, le
dropdown et la première palette d’outils sont implémentés. Eau et Combustible
agissent honnêtement sur la source VFX entière, déposent une réponse VFX locale
via huit capsules fixes et déclenchent un pool instancié borné de gouttes,
étincelles et braises. V3 préchauffe les pipelines à l’activation et dispose
d’une campagne premier geste, rafale et retour au repos. RV6 a requalifié
ces preuves : Safe stationnaire pass en exact-raf ; V3 Safe 5× d’abord
NO-GO RV6, puis recertifié après le cap de rattrapage. Les moteurs Matériau/Réactif ne
sont pas encore actifs.

Review reproductible : [`CODE_REVIEW_2026_09_05.md`](./CODE_REVIEW_2026_09_05.md).
RV1–RV7 sont livrés, voir [HANDOFF_GROK.md](./HANDOFF_GROK.md) et
[BUILD_PROVENANCE.md](./BUILD_PROVENANCE.md). Les résultats historiques
sont conservés, pas transformés en mesures nouvelles.

Lecture rapide : état ci-dessous → §6 modèles/effort → §8 tickets RV → §15
ordre et sous-tickets Matériau → §16 charge restante. Les critères techniques
détaillés et les mesures historiques restent au §9.

### État d’exécution requalifié au 2026-09-05

| Incrément | État | Preuve |
|---|---|---|
| F0 | terminé | ADR accepté, identifiants, claims, unités réduites, fallback et rollback figés |
| F4a | terminé | catalogue pur des trois niveaux et résolution requested/active testés |
| F4b | terminé | cinq presets de surface versionnés, coefficients réduits bornés et tous marqués non calibrés |
| F6 | implémenté, contrat RV5 corrigé | oracle CPU local testé, non branché au runtime ; Non combustible inerte, film liquide distinct |
| F2a | partiel | `volumeInteractionOps` extrait du monolithe ; modules ressources Matériau/Réactif encore absents |
| F5a | terminé | scène logique v2 pour `realism`, migration v1→v2 et double lecture autosave |
| F5b | implémenté, migration RV4 corrigée | scène logique v3, autosaves v3/v2/v1 et bundle conteneur v2 ; v1/v2 ignorent `material` |
| UX0 | terminé | les commandes lifecycle disent `Couper la source` / `Décroissance` ; `Éteindre` est réservé à une causalité eau future |
| UX1a | terminé | dropdown natif compact, palette de commandes, fallback dans le status strip |
| F1 | historique conservé ; stationnaire Safe recertifié | 80 fenêtres archivées (HUD ~2 Hz, build non attesté) ; RV6 recertifie seulement le stationnaire Safe 5×20 s exact-raf ; matrice 8×2 courante absente |
| F3 | terminé | stroke v1 quantifié, espacement fixe, 64 points max, file de huit, coalescence et overflow testés |
| UX2 | terminé | owner pointeur unique, raycast CPU sans readback, annulations de lifecycle, override caméra `⌥` et pan réel au clic secondaire passés dans Electron ; zéro sample dans React state |
| UX3a | terminé | capsule Sélection/Allumer/Eau/Combustible, réglages natifs, clavier `I`/flèches/Entrée/Échap et responsive Electron testés |
| UX4 | terminé | overlay `Scène`, ajout direct `+ Flamme`, menu compact `+ Objet`, fermeture Échap avec retour de focus et limite de huit conservée, QA Electron passée |
| UX5 | livré, garde matière RV5 | inspecteur compact Matière / Source VFX et divulgation Labo ; Non combustible inerte, film liquide distinct |
| UX6a | partiel | arbre Electron : toolbar/sliders nommés, statut coalescé, Guide et retours de focus passés ; écoute VoiceOver humaine reste à exécuter |
| V0 | terminé (transport) | layout fixe 8 capsules/256 octets, round-robin, ressource `StorageBufferAttribute` paresseuse, upload marqué uniquement au geste, disable/dispose testés, zéro dispatch |
| V1 | terminé | resolve VFX local paresseux exécuté sur Electron/Metal : chaleur, refroidissement et fuel visuels ; remplace le resolve historique seulement pendant le drain |
| V2 | terminé | pool fixe de 512 sprites instanciés : jet/gouttes, étincelles et braises, densité liée au profil, un draw maximum et zéro draw à vide ; Electron/Metal passé |
| V3 | runtime livré, gate Safe 5× pass | recertifié exact-raf sur `a98b50ef46c4e184…` : 217/217, burst/idle-after p95 17,5 ms ; NO-GO RV6 conservé comme historique sur `05c194bfb7737eca…` |
| M0+ | bloqué / à faire | moteurs Matériau/Réactif absents ; spike physique après la gate Windows/NVIDIA active |
| Pont Visuel objet | terminé | Allumer/Eau/Combustible pilotent la source entière via l’historique logique ; messages sans claim physique |

F5a fige définitivement la signification du schéma 2. F5b ajoute les champs
matière auteur au nouveau schéma 3. Le contrat exige que toute scène v1/v2
devienne explicitement non combustible ; RV4 corrige le cas des clés futures
que le code interprète encore. UX1 reste ouvert pour le
dialogue de reset qui ne devient pertinent qu’une fois un moteur optionnel
réellement alloué.

V0 ferme uniquement le transport. Le master flag brut reste paresseux ; l’UX
V3 appelle toutefois un préchauffage explicite au choix de l’outil afin de
créer et compiler le `StorageBufferAttribute`, le nœud TSL et le mesh avant le
premier geste. V1 fournit le premier binding effectif ; les tests Node seuls ne
constituent pas une preuve GPU. Les QA Electron historiques documentent une
compilation/exécution Metal ; RV1 relie désormais le build exécuté aux sources
avant toute nouvelle certification de performance.

### Prochaine tranche recommandée

**RV1–RV7 livrés.** V3 Safe 5× recertifié exact-raf après cap de rattrapage
(`a98b50ef46c4e184…`, idle-after p95 17,5 ms). Seuils inchangés.
La matrice 8×2 reste non exécutée. N0/M0+ exige une décision normative
explicite. Aucun de ces
travaux n’exige Windows ni une nouvelle physique GPU. Ne pas relancer F0–V2
déjà implémentés. Ne pas utiliser un score de lint, un test textuel de contrat
ou une moyenne FPS comme substitut d’un comportement réellement vérifié.

---

## 1. Décision produit

### 1.1 Résultat visé

L’utilisateur doit pouvoir :

1. ajouter ou importer un objet ;
2. lui attribuer une matière ;
3. choisir le niveau de réalisme ;
4. allumer localement sa surface ;
5. projeter de l’eau ;
6. déposer un combustible liquide ;
7. observer chauffe, propagation, humidification, carbonisation et arrêt ;
8. comprendre ce qui est simulé et ce qui reste un effet visuel ;
9. revenir instantanément à un mode léger si la machine manque de marge.

La proposition de valeur est un **bac à sable VFX interactif et honnête**. Le
produit ne devient ni un outil de sécurité incendie, ni un solveur réglementaire,
ni un simulateur de liquides généraliste.

### 1.2 Deux axes indépendants

Ne jamais fusionner qualité graphique et réalisme physique.

| Axe | Valeurs | Effet |
|---|---|---|
| `quality` existant | Performance, Équilibré, Référence, Cinéma | grille, raymarch, pression, rendu et mémoire |
| `requestedRealism` nouveau | Visuel, Matériau, Réactif | phénomènes et variables réellement calculés |

Le gouverneur de performance peut réduire les particules secondaires, la
cadence matière, le voisinage de propagation ou la vapeur visuelle. Il ne doit
jamais changer silencieusement la signification physique du mode.

Conserver séparément :

```text
requestedRealism
activeRealism
fallbackReason
```

Une allocation impossible peut produire un fallback explicite, sans modifier le
choix sérialisé. L’interface affiche alors par exemple :

```text
Demandé Réactif · actif Matériau
```

### 1.3 Niveaux de réalisme

| UI | Identifiant versionné proposé | État calculé | Promesse autorisée | Coût |
|---|---|---|---|---|
| **Visuel** | `visual-vfx-v1` | fumée, température réduite, âge, impacts et particules décoratives | interactions VFX, refroidissement visuel | léger |
| **Matériau** | `surface-causal-v1` | température solide, fuel de surface, humidité, film liquide, pyrolyse réduite, char | matière combustible simplifiée ; gaz encore VFX | recommandé |
| **Réactif** | `reactive-volume-v1` | fuel, O₂, produits, réaction, chaleur, suie, vapeur, solide et eau | réaction globale réduite et extinction causale sur les cas validés | Labo, GPU+ |

Règles de vocabulaire :

- Visuel : `Démarrer la source`, `Arrêter la source`,
  `Refroidissement visuel`.
- Matériau : `Objet chauffé`, `Pyrolyse de surface`,
  `Pyrolyse arrêtée`, `Injection issue du matériau arrêtée`.
- Réactif : `Ignition`, `Extinction par refroidissement`,
  `Fuel`, `O₂`, `Vapeur`, uniquement lorsque les variables et diagnostics
  correspondants existent.
- Le mot `Éteindre` ne décrit jamais la simple décroissance de l’enveloppe
  d’un émetteur.

### 1.4 Disponibilité initiale

1. Les scènes existantes migrent vers `visual-vfx-v1`.
2. `surface-causal-v1` reste opt-in pendant sa phase alpha.
3. Il peut devenir le défaut des nouvelles scènes après la gate macOS
   Performance.
4. `reactive-volume-v1` reste Labo, opt-in, jamais sélectionné
   automatiquement.
5. Un niveau indisponible reste expliqué ; il ne produit pas de faux effet.
6. `interactiveMaterialsEnabled = false` est un master flag interne de rollback,
   pas un quatrième niveau présenté à l’utilisateur. Il doit libérer les
   ressources optionnelles et retrouver le chemin historique bit pour bit dans
   les tests applicables.

### 1.5 Prérequis normatif

La gate active
`0.6.6-browser-scripted-rigid-motion-campaign-validation` reste préalable à
toute implémentation thermochimique GPU, donc à M0 et aux phases suivantes. Sur
un poste macOS seul, elle ne peut pas être déclarée passée : il faut soit un
rapport réel Windows 11/Chrome/Edge/NVIDIA provenant d’un autre environnement,
soit une modification explicite des sources normatives du projet. Les travaux
de contrat, UX, schéma, oracles CPU et baseline macOS peuvent avancer sans
préjuger de cette décision.

---

## 2. Périmètre et anti-périmètre

### Inclus

- objets statiques combustibles ;
- obstacle mobile rigide sélectionné, sans reconstruction par frame ;
- matières Non combustible, Bois, Tissu, Plastique simplifié et Personnalisé ;
- outil d’ignition ;
- eau en jet ou brume ;
- combustible liquide de surface, preset Essence ;
- propagation locale sur la surface ;
- humidité, carbonisation, braises et vapeur ;
- états sérialisés d’auteur ;
- snapshot dynamique optionnel déclenché par l’utilisateur ;
- diagnostics et campagnes macOS Electron.

### Explicitement exclus de cette roadmap

- flaque 3D, ruissellement général et interaction goutte-goutte ;
- solveur PBF, SPH, PIC ou FLIP ;
- explosion ou détonation ;
- fracture, effondrement ou disparition physique du mesh ;
- revoxelisation de la collision à chaque frame ;
- plusieurs solides mobiles indépendants ;
- mesh skinné ou déformable ;
- couplage bidirectionnel complet fluide/rigide ;
- chimie détaillée ou certification scientifique ;
- port Slang 3D ;
- modification simultanée du solveur cut-cell ;
- claim de performance hors des machines et scénarios réellement mesurés.

Une dissolution visuelle du mesh peut être étudiée plus tard, mais elle doit
afficher que la collision conserve la géométrie initiale. Elle ne fait pas
partie du chemin de livraison principal.

---

## 3. UX cible

### 3.1 App bar

En Volume3D uniquement :

```text
[Qualité ▾] [Réalisme ▾]
```

- une seule occurrence de chaque réglage ;
- valeurs courtes : `Perf`, `Équil.`, `Réf.`, `Cinéma` et
  `Visuel`, `Matériau`, `Réactif` ;
- le changement Réactif qui recrée des ressources utilise un dialogue
  `Changer et réinitialiser` / `Annuler` ;
- aucun dialogue si la scène est encore à son état initial ;
- focus initial sur `Annuler` ;
- `Escape` annule ;
- le status strip n’affiche le niveau que lors d’un fallback ou d’une
  approximation importante.

### 3.2 Palette d’interaction

Nouvelle capsule au-dessus de la capsule de navigation :

```text
[Sélection] [Allumer] [Eau] [Combustible] [Réglages ▾]
```

- outils primaires toujours visibles ;
- le dropdown contient uniquement rayon, intensité/débit, geste et preset
  liquide ;
- sous 760 px, seul l’outil actif conserve son texte ;
- aucun label du mode actif répété ailleurs dans le viewport ;
- preview projetée : anneau, forme et texte, jamais la couleur seule ;
- clic principal : agir ;
- `Option + glisser` : caméra temporaire ;
- clic secondaire : caméra ;
- `Escape` : annuler le geste et revenir à Sélection ;
- changement de backend, vol libre, perte de device ou fermeture : retour à
  Sélection.

États requis :

```text
select
tool-ready
valid-hit
invalid-hit
applying
disabled-busy
unsupported-by-realism
fallback
device-recovery
```

### 3.3 Scène et inspecteur

L’overlay `Calques` devient `Scène`.

```text
+ Flamme
+ Objet ▾
```

Le menu Objet regroupe primitives, presets et import GLB/GLTF. Il ne crée pas
un émetteur par tache d’eau ou d’essence.

UX4 est livré dans Electron macOS : le menu expose cinq primitives, la
théière de test, l’import GLB/GLTF et l’import de dossier ; Échap le ferme et
rend le focus au déclencheur. Le budget partagé de huit objets/émetteurs n’a
pas changé.

Inspecteur de sélection :

```text
Objet
  nom · matériau · état

Matière
  preset
  charge initiale
  humidité initiale

Réponse au feu
  contrôles essentiels
  avancé replié / Labo

Source VFX
  débit · fumée · température réduite · samples
```

Le bloc global `Look rapide` migre vers Rendu. Les pourcentages runtime ne sont
affichés que s’ils proviennent d’un résumé autoritatif sans readback volumique
continu. Sinon, employer des états qualitatifs ou un diagnostic explicite.

### 3.4 Accessibilité et macOS

- `I` : focus sur la palette Interactions ;
- flèches : parcourir les outils ;
- `Entrée` : activer ;
- `Escape` : Sélection ;
- `Option + glisser` : caméra ;
- `Cmd+K` : commandes Outil et Réalisme ;
- ne pas réutiliser Espace, V, R/F, ZQSD/WASD ou 1–4 ;
- alternative `Appliquer à la sélection` pour les gestes libres ;
- roving tabindex, `aria-pressed`, focus visible ;
- annonces `aria-live` coalescées, jamais par sample ;
- test VoiceOver manuel dans Electron ;
- reduced motion : pas de pulsation du coach ni de particules UI décoratives.

Le banc Electron inspecte automatiquement la représentation ARIA de la palette
et du Guide, les noms Rayon/Intensité, `I`/flèches/Entrée/Échap et le retour de
focus après Guide ou `⌘K`. Cette preuve structurelle ne remplace pas l’écoute
humaine de la diction, de l’ordre et de la verbosité dans VoiceOver.

`Cmd+Z` reste l’historique logique. Son aide doit préciser qu’il ne remonte pas
le temps du fluide. Un undo de document réinitialise les champs conformément au
contrat existant.

---

## 4. Architecture cible

### 4.1 File d’interactions bornée

Contrat logique proposé :

```ts
type VolumeInteractionKind = 'ignition' | 'water' | 'liquid-fuel';

interface InteractionStrokeV1 {
  schemaVersion: 1;
  id: string;
  kind: VolumeInteractionKind;
  startedAtSimulationTime: number;
  targetEmitterId?: string;
  radius: number;
  amountPerSecond: number;
  seed: number;
  points: readonly QuantizedWorldPoint[];
}
```

Politique :

- pointer events bruts jamais conservés dans React ;
- resampling et simplification côté modèle pur ;
- coordonnées quantifiées ;
- traits bornés en nombre et en points ;
- file GPU fixe ;
- proposition initiale : huit capsules actives maximum par sous-pas ;
- overflow : fusion, report déterministe ou rejet signalé ;
- aucune allocation de secours non bornée ;
- aucune lecture GPU nécessaire pour viser la surface : raycast Three côté CPU.

### 4.2 État de surface

Réutiliser les échantillons surfaciques existants.

```text
thermal A/B
├── solidTemperature
├── moisture
├── solidFuel
└── char

coating A/B
├── liquidFuel
├── pyrolysisRate
├── heatRelease
└── flags

adjacency
└── jusqu’à huit voisins u32 par sample
```

Identité stable :

```text
emitterId + sampleRevision + localSampleIndex
```

Ne jamais employer l’offset global seul : l’allocation water-filling peut
repacker les émetteurs.

Le graphe de voisinage :

- est construit dans un Worker ;
- est borné, annulable et déterministe ;
- est mis en cache par hash asset, surfaces, nombre de samples et seed ;
- est indépendant du champ de collision ;
- n’est jamais reconstruit par frame.

Le repacking tente un remap GPU→GPU. Si ce chemin est impossible, seul l’objet
touché est réinitialisé avec une raison visible. Aucun readback.

### 4.3 Cadences

| Système | Cadence proposée | Commentaire |
|---|---:|---|
| fluide | existante, pas fixe 1/120 s | inchangée |
| état de surface | 60 Hz simulés maximum | pas plus de deux ticks rattrapés par frame |
| propagation/film | 15–30 Hz simulés | réglable par profil |
| particules eau/braises | 60 Hz maximum | uniquement si pool actif |
| publication React | cadence descriptive existante | pas de tableaux de samples |

Toutes les cadences sont indexées par le temps simulé. Un retour d’arrière-plan
ne déclenche pas de rafale.

### 4.4 Intégration des passes

Chemin Matériau visé :

```text
advection / pression / projection existantes
→ advection dye
→ mise à jour surfacique quand due
→ scatter pyrolyse dans l’accumulateur existant
→ resolve émission existant
→ coarse occupancy
```

Objectifs :

- Visuel au repos : zéro dispatch nouveau ;
- Matériau : une passe surfacique à la cadence fixée ;
- eau et braises : aucune passe si les pools sont vides ;
- flags off : ordre, ressources et dispatches historiques identiques ;
- pas de nouvel accumulateur 3D pour le MVP si les capsules peuvent être
  intégrées au resolve existant.

### 4.5 Réactif

Premier packing proposé :

```text
species A/B RGBA16F
├── r fuel
├── g oxygen
├── b products / progress
└── a water vapor

dye A/B existant
├── r smoke / soot visual
├── g reduced enthalpy / temperature
├── b age
└── a reaction / expansion source
```

Ce packing est une cible, pas une réinterprétation directe du buffer actuel.
Aujourd’hui, l’advection historique écrit `dye.a = 1`. La tranche R2a doit donc
versionner le layout et modifier ensemble le clear, l’advection, MacCormack, le
resolve, les snapshots, le changement de grille et les diagnostics. Avant que
R2a soit validée, `dye.a` ne peut jamais alimenter l’expansion ; une scène
ancienne réinitialise ce canal au neutre au lieu d’interpréter `1` comme une
source uniforme.

Le beauty raymarch continue de lire principalement `dye`. `species` reste
réservé aux passes compute et vues Labo afin de ne pas ajouter un sample à
chaque pas de raymarch.

Ordre initial :

```text
advect velocity
→ divergence utilisant l’expansion précédente
→ pression / projection
→ advect dye
→ advect species
→ surface update
→ reaction + sources + resolve
```

MacCormack des espèces est un opt-in Labo séparé. Le mode Réactif ne devient
pas disponible avant l’oracle CPU et la compilation GPU réelle.

### 4.6 Eau

Visuel et Matériau :

- trajectoire et gouttes visuelles dans un pool préalloué ;
- cible déterminée par raycast ;
- dépôt sur les samples proches du hit ;
- refroidissement et humidité de surface ;
- arrêt de la pyrolyse uniquement si la condition causale du mode Matériau est
  satisfaite ;
- vapeur d’abord rendue par particules ou canal compact.

Réactif :

- gouttelettes GPU ping-pong ;
- gravité, drag, rayon, masse et température ;
- collision SDF uniquement si le champ est `ready` ;
- avec `selected-rigid`, échantillonnage par le même warp
  current→reference que la collision solide et garde d’échelle inchangée ;
- évaporation bornée ;
- transfert eau/vapeur et chaleur latente ;
- binning spatial GPU, aucun parcours `samples × droplets` ;
- aucun compteur lu par le CPU chaque frame.

Si la collision est `dirty`, `building` ou `error`, si le warp n’est pas prêt,
ou si l’échelle a changé, le jet peut rester visible mais son effet réactif est
désactivé et signalé. Aucun impact réactif n’utilise une SDF de référence comme
si elle était déjà dans le repère courant.

### 4.7 Combustible liquide

- outil générique `Combustible`, preset initial Essence ;
- état stocké comme film sur les samples, pas comme émetteur supplémentaire ;
- quantité finie et saturation bornée ;
- apparence humide/brillante ;
- diffusion de surface lente et bornée ;
- ignition seulement si le mode et l’état thermique l’autorisent ;
- consommation finie ;
- pas de vapeur explosive, pas d’explosion, pas de ruissellement général.

### 4.8 Rendu matière

Ordre recommandé :

1. noircissement procédural object-space ;
2. char lié à l’état surfacique agrégé ;
3. craquelures incandescentes ;
4. braises instanciées et bornées ;
5. variation fumée/suie par preset ;
6. texture/atlas dynamique seulement si la solution procédurale est
   insuffisante.

Le matériau source GLTF est cloné de manière contrôlée. Chaque clone, texture,
buffer et géométrie ajoutés possède un owner et un `dispose()` explicite.

---

## 5. Budgets mémoire et performance

### 5.1 Surcoût surfacique calculable

Deux buffers ping-pong `vec4<f32>` pour l’état thermique :

| Profil | Samples max | Mémoire A/B |
|---|---:|---:|
| Performance | 4 096 | 0,125 Mio |
| Équilibré | 8 192 | 0,25 Mio |
| Référence | 16 384 | 0,5 Mio |
| Cinéma | 32 768 | 1 Mio |

État thermique + coating + voisinage à huit indices :

| Profil | Enveloppe proposée |
|---|---:|
| Performance | ~0,375 Mio |
| Équilibré | ~0,75 Mio |
| Référence | ~1,5 Mio |
| Cinéma | ~3 Mio |

Ce coût est une estimation structurelle, pas une mesure de consommation
driver.

### 5.2 Surcoût du champ Réactif

Un seul champ `species` RGBA16F ping-pong ajoute :

| Profil | Mémoire |
|---|---:|
| Performance | 8 Mio |
| Équilibré | 15,6 Mio |
| Référence | 30,5 Mio |
| Cinéma | 64 Mio |

Le coût critique est aussi la bande passante de deux passes pleine grille ou
plus par sous-pas. Réactif n’a donc pas de promesse 60 Hz.

### 5.3 Budgets de régression

| État | Gate |
|---|---|
| fonctionnalité off | 0 allocation/dispatch matière ; p95 comparable à la baseline |
| Visuel | coût total p95 ≤ +10 % dans le scénario comparable, sinon décision explicite |
| Matériau | au moins Performance passe la gate interactive ci-dessous ; chaque autre qualité est mesurée et étiquetée |
| Réactif | stabilité, progression simulée et absence d’OOM ; pas de SLA frame |

Règle projet conservée : une hausse p95 supérieure à 10 % à qualité et scénario
identiques est refusée ou acceptée explicitement avec bénéfice et contexte.

Gate interactive Matériau proposée, à figer dans F0 avant les mesures :

- sur chaque configuration Mac minimale officiellement supportée, le profil
  Performance doit atteindre `frame interval p95 ≤ 33,3 ms`, `p99 ≤ 50 ms`,
  moins de `1 %` de sous-pas abandonnés et aucun stall supérieur à `250 ms`
  pendant la fenêtre mesurée ;
- le compute GPU p95 doit rester sous `80 %` du budget de frame retenu ;
- la mémoire estimée et le nombre de ressources doivent rester dans
  l’enveloppe publiée et stables pendant le soak ;
- une régression p95 supérieure à `10 %` exige une acceptation explicite ; au-
  delà de `25 %`, la configuration est NO-GO tant qu’un levier non sémantique
  n’a pas corrigé le coût ;
- Équilibré, Référence et Cinéma n’obtiennent aucune promesse implicite : leur
  compatibilité est publiée par couple machine/qualité/réalisme.

Ces seuils sont des critères produit proposés, pas des résultats mesurés. F1
doit capturer les compteurs avant toute annonce de compatibilité.

Ordre de dégradation :

1. particules secondaires ;
2. éclaboussures et braises ;
3. vapeur visuelle ;
4. cadence matière ;
5. coalescence plus forte des strokes ;
6. voisinage de propagation ;
7. proposition de passer de Réactif à Matériau ;
8. proposition de passer de Matériau à Visuel.

Les étapes 7 et 8 nécessitent une information visible. Elles ne sont pas une
mutation automatique du choix utilisateur.

### 5.4 Invariants

- un seul `GPUDevice` ;
- aucune ressource de simulation dans React ;
- aucun readback volumique par frame ;
- aucun tableau non borné ;
- aucun rebuild collision par frame ;
- aucune compilation shader au premier clic : warmup à l’activation ;
- ressources optionnelles libérées au changement de backend et au dispose ;
- mode off = chemin historique exact ;
- aucun changement continu de grille ;
- aucun chiffre de FPS sans contexte et cinq répétitions comparables.

---

## 6. Convention IA et effort

### 6.1 IA

| IA | Travail recommandé | Limite / passage de relais |
|---|---|---|
| Luna · `gpt-5.6-luna` | copy, aide, fixtures dérivées d’un contrat fixé, documentation et petites modifications locales | ne décide pas seule d’une migration, d’une gate ou d’un bilan physique |
| Terra · `gpt-5.6-terra` | UI React, tests adversariaux, migrations locales spécifiées, harnais Electron et intégration bornée | passer à Sol si ownership asynchrone, état multi-couches ou chemin GPU |
| Sol · `gpt-5.6-sol` | auteur principal runtime, instrumentation, TSL, lifecycle et couplages dont le contrat est établi | faire revoir par Astra les nouveaux invariants numériques et les preuves de gate |
| Astra · `gpt-6-astra` | décisions d’architecture difficiles, contre-exemples, conception des oracles, revue des couplages et critères GO/NO-GO | mission bornée avec décision/tests attendus ; ne remplace ni une mesure GPU ni une expertise physique humaine |

Ce sont des affectations proposées pour ce dépôt, pas un benchmark des modèles
ni une estimation de prix. Les lignes déjà livrées ne sont pas à refaire pour
changer de modèle. Aucun agent n’est lancé automatiquement par ce plan.

Revue par défaut : Luna → Terra `high` ; Terra → Sol `high` ; Sol → Sol `high`
avec contexte de revue séparé. Nouveau bilan, migration de layout GPU ou gate
de performance → Astra `high` ou `xhigh`. Pour un contrat conçu par Astra,
Sol vérifie l’implémentabilité et les tests ; une personne compétente valide
les claims physiques. La revue doit chercher un contre-exemple, pas simplement
relancer les tests de l’auteur. Une seule implémentation possède les fichiers
partagés à la fois ; le parallélisme n’est qu’une option explicitement décidée.

### 6.2 Effort de raisonnement

| Effort | Usage |
|---|---|
| `low` | typo, lien ou changement documentaire strictement mécanique |
| `medium` | modification locale, copy avec contexte, petit test déterministe |
| `high` | composant UI, orchestration connue, campagne ou sérialisation locale |
| `xhigh` | changement cross-layer, GPU, lifecycle ou migration |
| `max` | escalade ponctuelle après difficulté identifiée ; pas un défaut GPU |
| `ultra` | non requis par ce plan ; ne donne aucune validation scientifique supplémentaire |

### 6.3 Taille

| Taille | Portée cible |
|---|---|
| XS | une règle ou un petit module pur |
| S | une intention locale, tests inclus |
| M | plusieurs fichiers d’une même couche |
| L | intégration multi-couches avec gate dédiée |
| XL | interdit : scinder avant implémentation |

La taille est une mesure de risque et de surface de revue, pas une promesse de
calendrier. Une PR doit rester revertable sans entraîner les tranches suivantes.

### 6.4 Charge de travail, distincte de l’effort de raisonnement

Une **session** désigne une unité de travail bornée : contexte, une intention,
tests et compte rendu. Elle ne correspond ni à une durée API garantie ni à un
nombre de tokens. Fourchettes de planification, hors attente d’environnement :

| Taille | Sessions d’implémentation | Revue / validation supplémentaire |
|---|---:|---:|
| XS | 1 | contrôle court |
| S | 1–2 | 1 |
| M | 2–4 | 1–2 |
| L | 4–8 | 2–4 ; scinder si plusieurs gates indépendantes |

Le temps machine des campagnes est compté séparément. Recalculer les
fourchettes après RV6 et M0b, puis après les trois premières tranches de chaque
palier. Ne pas additionner des heures fictives à des scores de raisonnement.

### 6.5 Contrat de mission à transmettre à chaque IA

```text
Ticket / modèle / effort / taille :
Version de départ et dépendances réellement closes :
Objectif unique et fichiers possédés :
Comportement utilisateur et invariant à préserver :
Hors périmètre explicite :
Contre-exemple / test rouge attendu avant correction :
Implémentation minimale et rollback :
Commandes exécutées, résultats et tests non exécutés :
Revue indépendante et preuve autorisant le ticket suivant :
```

Pas de tâche « implémenter tout Matériau ». Astra livre notamment un ADR court,
une liste d’invariants et les fixtures adversariales ; Sol/Terra peuvent ensuite
implémenter sans réinventer les choix. Un modèle plus coûteux ne justifie pas
de mélanger collisions mobiles, chimie et port Slang dans une même tranche.

---

## 7. Graphe de dépendances

```mermaid
flowchart TD
  N0[Gate rigide normative ou amendement explicite] --> E
  A[F0 ADR et contrats] --> B[F4/F5 Données et scène v3]
  A --> BL[RV1-6 Mesures et contrats fiables]
  A --> C[UX shell]
  B --> D[VFX interactions]
  BL --> D
  C --> D
  D --> E[État de surface]
  E --> F[M9a Premier objet causal]
  E --> G[Eau Matériau]
  E --> H[Film combustible]
  F --> I[Propagation]
  G --> I
  H --> I
  I --> J[Gate Matériau macOS]
  J --> K[Espèces réactives]
  K --> L[Réaction et expansion]
  L --> M[Couplage solide gaz]
  M --> N[Eau réactive]
  N --> O[Gate Réactif]
  D --> P[QA Electron continue]
  E --> P
  J --> P
  J --> QM[Release candidate Matériau]
  P --> QM
  O --> QR[Promotion Réactif alpha indépendante]
  P --> QR
```

Parallélisme sûr après les contrats :

1. lane baseline/performance ;
2. lane UX et commandes ;
3. lane oracles CPU ;
4. lane rendu particules.

Sérialiser les PR qui touchent :

- `src/types.ts` ;
- `src/scene/sceneDocument.ts` ;
- `src/scene/scenePersistence.ts` ;
- `src/volume/VolumeFireEngine.ts` ;
- `src/volume/engine/volumeEngineHost.ts` ;
- `src/volume/engine/volumeSimulationStepOps.ts` ;
- les layouts `dye/species`.

---

## 8. Plan maître des PR

### Phase RV — fiabilisation issue de la review, avant toute nouvelle physique

Les tickets RV0–RV7 sont **livrés** ; la matrice 8×2 reste **à faire**.
RV6 a recertifié Safe stationnaire et exécuté V3 Safe (NO-GO idle-after,
puis recertifié après le cap de rattrapage).
RV7 a aligné aide, README et claims. Les
modèles/relecteurs sont des affectations, pas des délégations
déjà exécutées. Chaque ticket conserve une intention et son propre diff.

| ID | Priorité / intention | Auteur · effort · taille | Revue | Dépendances | Sessions auteur |
|---|---|---|---|---|---:|
| RV0 | requalifier les preuves et publier CR-01…05 | Sol · high · S | contrôle documentaire | aucune ; livré le 2026-09-05 | réalisé, hors reste |
| RV1 | livré : sources/build/renderer liés, tests et smoke Electron passés | Sol · high · M | Astra · high, revue indépendante non exécutée | CR-01 | réalisé, hors reste |
| RV2 | livré : vrais intervalles rAF, schéma campagne 3, tests CR-02 | Sol · xhigh · L | Astra · high | CR-02 | réalisé 2026-09-05 |
| RV3 | livré : agrégation stricte, CR-03, échec non masquable | Terra · high · M | Sol · high | CR-03 ; RV1/RV2 | réalisé 2026-09-05 |
| RV4 | livré : v1/v2 ignorent `material` ; v3 conserve la matière valide | Terra · high · M | Sol · high | CR-04 | réalisé 2026-09-05 |
| RV5 | livré : invariant Non combustible, Custom explicite, film distinct | Terra · high · M | Sol · high | CR-05 | réalisé 2026-09-05 |
| RV6 | partiel : Safe stationnaire 5× pass exact-raf ; V3 Safe 5× NO-GO idle-after ; matrice 8×2 non exécutée | Terra · high · M | Astra · high | RV1–RV5 | réalisé 2026-09-05, matrice restante |
| RV7 | livré : aide, README et claims F1/V3 alignés sur RV6 | Luna · high · S | Sol · high | RV6, y compris en cas de NO-GO | réalisé 2026-09-05 |

#### RV1 — provenance vérifiable, CR-01

Livré dans [BUILD_PROVENANCE.md](./BUILD_PROVENANCE.md) : formats de campagne
v2 avec métriques encore échantillonnées. RV2 a versionné le contrat frametime
en schéma 3. Tests Vite et smoke réel Electron passés ; pas de recampagne de
performance ni de revue par une autre IA effectuée pour RV1.

- Fichiers : runners F1/V3, utilitaire d’empreinte, chaîne de build Vite et
  point d’exposition d’identité du renderer ; pas de changement du solveur.
- Manifeste de build : source SHA, hashes des sorties réellement servies,
  versions/outils et valeurs effectives des flags qui modifient le runtime,
  notamment `VITE_INTERACTIVE_MATERIALS`. Exclure le manifeste de son propre
  hash et ne pas exporter de variables d’environnement arbitraires/secrètes.
- Avant la mesure : vérifier source, fichiers `dist` et identité du renderer.
  Source modifiée pendant/après build, build absent, fichier altéré ou mauvais
  flag → refus explicite ; aucun résumé `pass`.
- Versionner les rapports si leur contrat change. Les lecteurs v1 peuvent
  afficher l’historique mais ne le promeuvent pas en preuve attestée.
- Tests : build ancien, flag différent, chunk corrompu, handshake absent,
  build correspondant ; l’essentiel peut être testé sans GPU.
- Done : un run ne peut plus être étiqueté avec des sources qu’il n’exécute pas.
  Rollback : revenir au harnais v1 uniquement en mode historique non certifiant.

#### RV2 — frametime et saccades, CR-02

Livré le 2026-09-05. Méthode `exact-raf-intervals-v1`, campagnes schéma 3.

- Collecteur CPU borné hors React state ; un intervalle rAF n’est pas un
  timestamp de présentation. Overflow, onglet caché ou changement de backend
  refusent une gate exacte, sans troncature silencieuse des queues lentes.
- Volume3D et Planar2D enregistrent chaque frame réellement rendue pendant la
  session HUD explicite. CPU, GPU basse fréquence et latence de geste restent
  des séries distinctes.
- Tests CR-02 : 300 frames, 10 % à 40 ms, p95 exact 40 ms contre 16,7 ms si on
  ne garde que la dernière frame de chaque fenêtre HUD. Overflow, hidden,
  backend, skip-first et no-op hors session couverts.
- Les JSON v2 restent historiques. RV6 a recampagné en schéma 3 ; aucun seuil
  n’a été relâché et aucun gain FPS n’est annoncé.

#### RV3 — agrégation défensive, CR-03

Livré le 2026-09-05. Les agrégateurs F1/V3 schéma 3 réévaluent chaque run.

- Cinq copies de la répétition 1, IDs hors 1…5 et rapports v1/v2 sont rejetés.
- `outcome` n’est plus cru : device lost ou erreur renderer échouent le résumé
  même si le fichier dit `pass` ; un `fail` à `issues: []` reste un échec.
- Une distribution vide n’est plus un zéro favorable (`empty`, refus de gate).
- Comparaison élargie : provenance RV1, méthode RV2, outil, réalisme, politique
  qualité, adaptation, refresh, viewport/DPR, adapter et grille.
- Les JSON historiques ne sont pas mélangés. RV6 a recampagné ; aucun seuil
  n’a été relâché.

#### RV4 / RV5 — contrats auteur avant couplage GPU

RV4 est livré le 2026-09-05 : `sanitizeEmitter` reçoit la version source.
v1/v2 ignorent toute clé `material` (absente, valide ou malformée) et migrent
vers Non combustible / charge 0 / humidité 0. v3 conserve une matière valide.
Parse, autosave, bundle et undo/redo sont couverts. Le lecteur du conteneur v1
et les checksums du conteneur v2 restent inchangés.

RV5 est livré le 2026-09-05 : Non combustible force fuel solide 0 et pyrolyse
solide 0 à l’assainissement et à la résolution. Les contrôles charge/pyrolyse
sont désactivés avec une raison accessible ; le passage à Personnalisé reste
explicite. La chauffe et le film liquide déposé restent possibles. Le preset
`non-combustible-v1` n’est pas réinterprété en `custom-v1`.

#### RV6 / RV7 — nouvelle preuve, pas réécriture des anciennes mesures

RV7 livré le 2026-09-05 : aide, README, changelog et claims F1/V3 alignés
sur les preuves RV6 ci-dessous. Aucune nouvelle campagne GPU.

RV6 partiel, 2026-09-05, même build desktop
`05c194bfb7737eca…` / sorties `5ccbb41305e90264…`, méthode
`exact-raf-intervals-v1`, schéma campagne 3. Artefacts :

```text
validation-artifacts/interaction-performance-baseline/v3/05c194bfb7737eca-5ccbb41305e90264/stationary-emission/safe/
validation-artifacts/interaction-vfx-campaign/v3/05c194bfb7737eca-5ccbb41305e90264/safe/
```

- Safe stationnaire 5×20 s : **pass**. 5972 intervalles rAF, FPS p50 59,952,
  p95 17,60 ms, p99 17,70 ms, max 50,1 ms. Device lost 0, erreur renderer 0.
  Les fenêtres HUD (~2 Hz) restent dans `sampledHudWindows`.
- V3 Safe 5× : **fail**. Burst 243/243 gestes, premier geste p50 46 ms,
  burst p95 18,40 ms, overhead −0,54 %. La répétition 4 échoue au **repos
  après rafale** (FPS p50 48,7, p95 rAF 33,96 ms, 250 frames). Les seuils
  Safe ne sont pas relâchés. Pas une certification V3.
- Matrice huit scénarios × deux profils : **non exécutée**.

1. Archiver l’identité de build et la méthode métrique ; conserver les JSON v1.
2. Scénario stationnaire Safe : cinq runs de durée fixe, off/Visuel selon un
   ordre alterné pour limiter le biais thermique ; même scène, même caméra,
   adaptation désactivée et contexte identique hors facteur étudié.
3. V3 Safe : premier geste après warmup, rafale, extinction des particules,
   repos ; cinq répétitions distinctes. Distinguer latence de commande appliquée
   et latence du premier effet affiché, que le compteur seul ne prouve pas.
4. Refaire la matrice de huit scénarios × deux profils × cinq runs avec le
   nouvel instrument : ce sera une **baseline courante**, pas « pré-V0 ».
   Reconstituer un pré-V0 uniquement depuis un état source réellement disponible,
   jamais depuis le seul hash d’un worktree sale.
5. Publier variations entre répétitions, frame tails, stalls, marge CPU/GPU,
   erreurs et pertes. Si Safe échoue, ouvrir une optimisation ciblée sur la
   passe mesurée ; ne pas relâcher automatiquement les seuils pour passer.

Conserver la cible Safe existante (FPS p50 ≥ 55, p95 intervalle ≤ 20 ms à
60 Hz) mais la recertifier avec la nouvelle méthode. Le seuil de +10 % A/B est
un budget produit, pas une preuve statistique universelle ; publier aussi la
dispersion et signaler les comparaisons ambiguës. Balanced reste measure-only.
Le minimum chronométrique de la matrice seule est 80 × (5 + 20) = 2 000 s,
soit environ 33 min, hors lancement, préparation, refroidissement et reprises.
Ne pas lancer plusieurs campagnes GPU simultanées sur ce Mac.

### Phase F — fondations

| ID | Intention | IA · effort · taille | Dépendances | Sortie obligatoire |
|---|---|---|---|---|
| N0 | Clore la gate rigide normative ou amender explicitement l’ordre normatif | Astra · high · M + décision projet | aucune | voie macOS bornée proposée en §15 ; décision normative explicite, jamais un faux résultat Windows |
| F0 | ADR Visuel/Matériau/Réactif et vocabulaire | Astra · high · M | aucune ; déjà livré | IDs, variables, claims, fallback et anti-scope figés |
| F1 | Baseline macOS pré-V0 GPU | Terra · high · M | F0 | cinq runs Electron/Metal depuis une empreinte runtime exacte avant tout ajout de capsules GPU, artefacts archivés |
| F2 | Modules moteur dédiés | Sol · xhigh · M | F0 | `interactionOps`, `materialOps`, `reactiveOps`, flags off identiques |
| F3 | Modèle pur strokes et file bornée | Terra · high · L | F0 | resampling, quantification, coalescence et overflow testés |
| F4 | Catalogue de matières et niveaux | Sol · high · M | F0 | presets et résolution requested/active purs |
| F5 | Documents logiques v2 réalisme + v3 matières | Sol · xhigh · L | F4 | migrations v1/v2→v3 pures, scènes historiques non combustibles |
| F6 | Oracle CPU matière | Sol · xhigh · L | F0, F4, RV5 | fuel/eau/char/chaleur bornés et finis ; revue Astra high des invariants |

### Phase UX — châssis produit

| ID | Intention | IA · effort · taille | Dépendances | Sortie obligatoire |
|---|---|---|---|---|
| UX0 | Copy VFX honnête | Luna · medium · S | F0 | `Éteindre` retiré du lifecycle d’émetteur |
| UX1 | Dropdown Réalisme | Terra · high · M | F4, F5 | une occurrence app bar, dialogue de reset |
| UX2 | Machine d’état pointeur/caméra | Sol · xhigh · L | F3 | owner unique, cancel complet, zéro état par sample dans React |
| UX3 | Capsule des outils | Terra · high · M | UX2 | toolbar compacte, popover et responsive |
| UX4 | `Calques` → `Scène` (livré) | Terra · high · M | F4 | ajout Objet compact, max huit conservé |
| UX5 | Inspecteur matière (livré) | Terra · high · L | F4, F5 | preset, état, essentiel/avancé, Source VFX distincte |
| UX6 | Commandes, guide et accessibilité | Luna · high · M | UX1–UX5 | Cmd+K, clavier, VoiceOver checklist, aide physique |

### Phase V — interactions Visuel

| ID | Intention | IA · effort · taille | Dépendances | Sortie obligatoire |
|---|---|---|---|---|
| V0 | Buffer fixe de capsules | Sol · xhigh · M | F2, F3 | allocation paresseuse, capacité fixe, upload borné, zéro allocation par frame et libération par master flag |
| V1 | Capsules dans le resolve | Sol · xhigh · L | V0, F1 | chaleur/eau/fuel visuels, zéro nouveau dispatch au repos |
| V2 | Pools particules visuels | Terra · high · L | V0, UX3 | étincelles, jet, gouttes, braises ; aucun draw si vide |
| V3 | Campagne VFX | Sol · high · M | V1, V2 | A/B baseline, labels honnêtes, rollback mode off |

### Phase M — modèle de surface

| ID | Intention | IA · effort · taille | Dépendances | Sortie obligatoire |
|---|---|---|---|---|
| M0 | Spike TSL r185 surface, découpé M0a/M0b | Sol · xhigh · M | RV6, N0 | preuve accès sample/storage/render sans handles privés, revue Astra high |
| M1 | Graphe de voisinage Worker | Terra · high · L | M0 | borné, annulable, déterministe, cache hashé |
| M2 | Ressources surface A/B | Sol · xhigh · L | M0, F6 | ownership, clear, dispose, repack, mémoire publiée |
| M3 | Update thermique GPU locale | Sol · xhigh · L | M2, F6 corrigé | M3a/M3b ; parité oracle sur fixture, cadence temps simulé ; M1 exigé avant transfert voisin |
| M4 | Pyrolyse → émission | Sol · xhigh · L | M3 | émission liée au fuel ; fuel nul arrête la pyrolyse |
| M5 | Carbonisation et matériau | Terra · high · L | M3 | char/glow, matériau historique exact en off |
| M6 | Lifecycle causal surface | Sol · xhigh · M | M4 | cold/heating/pyrolyzing/charring/depleted/cooled |
| M7 | Diagnostic matière explicite | Terra · high · M | M3, M6 | petit readback déclenché utilisateur, jamais continu |
| M8 | Reset, repack et changement qualité | Sol · xhigh · L | M2–M7 | aucun état ancien réinjecté, rollback par objet |
| M9a | Gate premier objet causal, alpha limitée | Terra · high · M | M3–M8, UX5, Q0, RV6 | bois sec, inerte, épuisement, reset et rollback ; pas d’eau/film/propagation promis ; revue Astra high |
| M9 | Gate Matériau complète macOS | Sol · xhigh · L | M9a, W4, C4, P3, Q0 | bois sec/humide, eau, combustible, propagation, non combustible, soak et A/B ; revue Astra xhigh |

### Phase W — eau

| ID | Intention | IA · effort · taille | Dépendances | Sortie obligatoire |
|---|---|---|---|---|
| W0 | Parcours outil Eau | Terra · high · M | UX3, V2 | brume/jet, preview, hits invalides |
| W1 | Dépôt humidité borné | Sol · xhigh · L | M3, W0 | eau non négative, saturation et conservation annoncée |
| W2 | Refroidissement et évaporation surface | Sol · xhigh · L | W1, F6 | chaleur retirée bornée, pyrolyse réduite |
| W3 | Vapeur et éclaboussures | Terra · high · L | W2 | vapeur distincte visuellement, budgets par profil |
| W4 | Campagne Eau | Terra · high · M | W1–W3 | faible/forte dose, reprise, objet humide, non combustible |

### Phase C — combustible liquide

| ID | Intention | IA · effort · taille | Dépendances | Sortie obligatoire |
|---|---|---|---|---|
| C0 | Film liquide de surface | Sol · xhigh · L | M1, M3 | quantité finie, saturation, diffusion bornée |
| C1 | Parcours Verser/Projeter | Terra · high · M | UX3, C0 | stroke ciblé et feedback accessible |
| C2 | Film → pyrolyse/émission | Sol · xhigh · L | C0, M4 | ignition thermique, consommation finie, pas d’explosion |
| C3 | Apparence du film et brûlure | Terra · high · M | C1, C2 | wet look, flamme locale, char |
| C4 | Campagne Essence | Terra · high · M | C0–C3, W4 | froid/chaud, épuisement, eau, bords du domaine |

### Phase P — propagation

| ID | Intention | IA · effort · taille | Dépendances | Sortie obligatoire |
|---|---|---|---|---|
| P0 | Diffusion sur graphe | Sol · xhigh · L | M1, M3 | positivité, symétrie, point isolé, stabilité dt |
| P1 | Front de chauffe et pyrolyse | Sol · xhigh · L | P0, M4, C2 | propagation indépendante de la tessellation dans la tolérance |
| P2 | Barrière humide et variation matière | Sol · xhigh · M | P1, W2 | eau ralentit ou arrête localement le front |
| P3 | Fixtures et gate combinée | Terra · high · L | P1, P2, C4 | bande bois, tissu, trail essence, huit objets |

### Phase R — Réactif/Labo

| ID | Intention | IA · effort · taille | Dépendances | Sortie obligatoire |
|---|---|---|---|---|
| R0 | Oracle réaction globale, contrat puis code | Astra · xhigh · M puis Sol · xhigh · M | M9 | stœchiométrie, réactif limitant, chaleur, positivité ; deux intentions séparées |
| R1 | Spike bindings/capacités | Sol · xhigh · M | R0 | limites Three r185 prouvées, rollback documenté |
| R2 | `species` A/B, clear et changement de qualité | Sol · xhigh · L | R1 | allocation Réactif seulement, O₂ initialisé, dispose ; qualité = reset explicite, sans faux stretch/conservative |
| R2a | Migration versionnée du layout `dye.a` | Sol · xhigh · L | R1 | clear, advection, MacCormack, resolve, grille, snapshots et diagnostics cohérents ; ancien alpha jamais pris pour une source |
| R3 | Advection species | Sol · xhigh · L | R2 | schéma borné, semi-lagrangien rollback |
| R4 | Réaction et resolve | Sol · xhigh · L | R0, R2a, R3 | consommation liée aux produits/chaleur, aucun fuel créé |
| R5 | Expansion low-Mach réduite | Sol · xhigh · L | R2a, R4 | ADR Astra xhigh préalable ; source versionnée, diagnostics pression non régressés |
| R6 | Couplage solide↔gaz | Sol · xhigh · L | R4, M4 | pyrolyse produit fuel gazeux, aucun double comptage |
| R7 | Eau réactive lagrangienne | Sol · xhigh · L | R5, W4 | gouttes, SDF, warp selected-rigid, gardes d’échelle, binning, masse/vapeur/chaleur latente |
| R8 | Rendu suie/réaction/vapeur | Terra · high · L | R4, R7 | beauty lit dye, species réservé compute/debug |
| R9 | Diagnostics Réactif | Sol · xhigh · L | R4–R8 | vues et readbacks explicitement déclenchés |
| R10 | Snapshot dynamique en bundle v2 | Sol · xhigh · L | formats R2–R9 figés | chunks optionnels versionnés et checksumés dans le conteneur v2, lecteur v1/v2, corruption testée |
| R11 | Campagne et promotion alpha | Terra · high · L ; revue Astra · xhigh + expert humain | R9, R10 | cas comparés, claims bornés, opt-in uniquement ; pas d’équivalence entre effort IA et preuve physique |

### Phase Q — performance, QA et release

| ID | Intention | IA · effort · taille | Dépendances | Sortie obligatoire |
|---|---|---|---|---|
| Q0 | Instrumentation matières | Sol · high · L | V1, M3 | ticks, dispatches, queue, octets, requested/active |
| Q1 | Dégradation et allocation failure | Sol · xhigh · L | Q0, M8 | fallback explicite, pas de retry boucle |
| Q2 | E2E UX Electron | Terra · high · L | UX6, W0, C1 | clavier, trackpad, focus, cancel, Split View |
| Q3 | A/B Performance cinq runs | Sol · high · L | Q0, P3 | off/Visuel/Matériau Safe+Balanced |
| Q4 | Soak lifecycle | Terra · high · L | Q1–Q3 | reset, réalisme, backend, resize, veille, device |
| Q5 | Manifeste source vs release | Terra · high · S | avant RC | artefacts générés exclus du manifeste source |
| Q6 | Smoke `.app` et offline | Terra · high · M | Q4, Q5 | protocole packagé, menu, import/export et WebGPU |
| Q7 | DMG/ZIP, signature et notarisation | Terra · high · M + humain | Q6 | Gatekeeper, staple, SHA256SUMS séparé |
| Q8 | Rapport de release | Luna · high · M | Q7 | contexte, métriques, captures, tests non exécutés |

---

## 9. Détails d’acceptation par phase

### 9.1 F — fondations

#### F0 — ADR

Livrables :

- équations réduites et domaines ;
- identifiants versionnés ;
- unités `reduced` ou physiques explicites ;
- matrice des passes par niveau ;
- termes UI autorisés ;
- règle requested/active ;
- politique de fallback ;
- choix de snapshot initial/dynamique.

Stop :

- si Matériau nécessite une revendication fuel/O₂ gazeuse ;
- si Visuel utilise le mot extinction physique ;
- si l’équipe ne tranche pas le comportement de sauvegarde mi-simulation.

#### F1 — baseline

Scénarios :

1. volume vide ;
2. émission stationnaire ;
3. émission forte et turbulence ;
4. arrêt d’émission et fumée résiduelle ;
5. obstacle fermé ;
6. obstacle rigide sélectionné ;
7. huit émetteurs ;
8. reset et switch backend.

Protocole :

```text
caméra, seed, DPR, fenêtre et profil fixes
5 s de warmup
20 s de mesure
5 répétitions
Safe puis Balanced
Electron visible et app au premier plan
```

L’empreinte de référence est gelée avant V0. F2/F3 et le châssis UX CPU sont
déjà livrés, sans ressource ni dispatch GPU d’interaction : cette campagne est
donc une baseline **pré-V0 GPU**, et non une prétendue mesure antérieure à toute
feature. À méthode donnée, les répétitions d’une même variante doivent avoir
la même identité de build. Un A/B entre versions conserve scénario, qualité,
caméra, warmup, durée, viewport, DPR, adapter et runtime hôte ; il déclare les
deux identités et la seule modification étudiée. Exiger le même hash de code
entre deux versions empêcherait précisément de mesurer une optimisation.

Publier p50/p95/p99, GPU compute/rendu, frame interval, mémoire estimée,
dispatches, dropped simulation et device loss. Un smoke caché ne devient pas
une baseline FPS.

##### F1.1 — banc livré et première mesure

**Note de review du 2026-09-05 applicable à toutes les mesures historiques de
cette section et de V0–V3 :** les colonnes « frame p95/p99 » ci-dessous sont
des percentiles de frames échantillonnées environ à 2 Hz, pas de toutes les
frames. Le hash dit « runtime » est un hash de sources non lié au `dist`
exécuté. Les chiffres et verdicts v1 sont conservés pour traçabilité ; ils ne
certifient plus la gate de fluidité ni l’identité du build. RV1 et RV2 ont
versionné provenance et frametime ; RV6 a recampagné le stationnaire Safe
et V3 Safe. Aucun ancien JSON n’est réécrit.

Le banc visible Electron est versionné par :

```text
flame-lab-interaction-performance-baseline-run-v1
flame-lab-interaction-performance-baseline-summary-v1
```

Il isole le profil Electron de validation, fixe la fenêtre à 1600×1000 et le
DPR à 1, désactive l’adaptation automatique, prépare le scénario via l’API de
test existante, puis agrège les fenêtres déjà publiées par le profiler. Il
n’ajoute aucun readback GPU par frame. Le SHA-256 du runtime couvre `src/`,
`electron/`, `index.html`, `package.json`, `package-lock.json`, `tsconfig.json`
et `vite.config.ts`.

Première campagne réelle, cinq répétitions de 20 s après 5 s de warmup :

| Profil / état | FPS p50 | frame p95 | frame p99 | compute GPU p95 | rendu GPU p95 | mémoire estimée |
|---|---:|---:|---:|---:|---:|---:|
| Safe candidat, empreinte `da1a35382cdb1583` | 59,95 | 18,48 ms | 18,70 ms | 9,95 ms | 21,40 ms | 55,09 Mio |
| Balanced avant correction, même empreinte | 38,71 | 34,10 ms | 34,40 ms | 27,15 ms | 92,69 ms | 107,27 Mio |
| Balanced candidat, empreinte `da1a35382cdb1583` | 59,95 | 17,60 ms | 17,70 ms | 12,70 ms | 28,89 ms | 107,27 Mio |

Le scénario volume vide est également complet sur l’empreinte candidate :

| Profil | FPS p50 | frame p95 | frame p99 | compute GPU p95 | rendu GPU p95 |
|---|---:|---:|---:|---:|---:|
| Safe | 59,95 | 17,60 ms | 17,70 ms | 9,31 ms | 18,74 ms |
| Balanced | 59,95 | 17,60 ms | 17,70 ms | 12,51 ms | 28,30 ms |

La turbulence forte est complète avec la même empreinte :

| Profil | FPS p50 | frame p95 | frame p99 | compute GPU p95 | rendu GPU p95 |
|---|---:|---:|---:|---:|---:|
| Safe | 59,94 | 18,60 ms | 18,70 ms | 13,28 ms | 26,27 ms |
| Balanced | 33,89 | 34,20 ms | 49,80 ms | 30,35 ms | 64,56 ms |

Le banc encode deux contrats distincts : `safe-interactive-60hz-v1` impose
55 FPS p50 et 20 ms de frame p95 ; `balanced-measure-only-v1` n’impose aucun
seuil FPS ou frame-tail et publie tous les percentiles observés. Une série
soutenue a confirmé Safe à 59,95 FPS, tandis que Balanced stationnaire pouvait
varier d’environ 30 à 52 FPS selon la fenêtre. Cette distinction suit le rôle
produit : Safe est interactif, Balanced est un profil de validation.

Le diagnostic univarié de la turbulence Balanced a observé : vitesse simulée
1,0 ≈ 46 FPS, pression 2 ≈ 50 FPS, échelle de rendu 0,42 ≈ 30 FPS et vorticité
0 ≈ 30 FPS sur les fenêtres courtes correspondantes. La charge vient surtout
de la grille Balanced et des sous-pas/itérations ; réduire pression ou vitesse
changerait le scénario ou sa fidélité. Aucun de ces overrides n’est donc devenu
un défaut caché.

Le test rouge court a reproduit le défaut Balanced à 36,50 FPS et 42,1 ms
p95. Des sondes univariées ont écarté l’échelle 0,70, les 56 pas, le
débruitage, le bloom et la pression comme cause suffisante. Le passage complet
d’ombre volumétrique — un second raymarch du volume — était le différenciateur
dominant. Balanced utilise désormais l’ombre interne interactive ; Référence et
Cinéma conservent l’ombre volumétrique complète. Grille, pas, pression,
débruitage et bloom Balanced sont inchangés.

Cette correction améliore le FPS médian Balanced d’environ 55 % et réduit le
p95 de frame d’environ 48 % sur ce Mac. C’est une observation locale Apple
Metal, pas un SLA. Les artefacts comparables sont archivés sous :

```text
validation-artifacts/interaction-performance-baseline/36f7df2e87bac377/
validation-artifacts/interaction-performance-baseline/da1a35382cdb1583/
```

Matrice finale pré-V0 GPU :

| Scénario | Safe FPS / p95 | Balanced FPS / p95 |
|---|---:|---:|
| Volume vide | 59,95 / 17,60 ms | 59,95 / 17,60 ms |
| Émission stationnaire | 59,95 / 18,48 ms | 59,95 / 17,60 ms |
| Turbulence forte | 59,94 / 18,60 ms | 33,89 / 34,20 ms |
| Fumée résiduelle | 59,95 / 17,58 ms | 49,17 / 49,51 ms |
| Obstacle fermé | 59,95 / 18,50 ms | 40,82 / 49,90 ms |
| Obstacle rigide sélectionné | 59,94 / 18,60 ms | 35,42 / 49,30 ms |
| Huit émetteurs | 59,95 / 18,41 ms | 34,84 / 34,40 ms |
| Reset + switch backend | 59,95 / 17,68 ms | 53,42 / 33,40 ms |

L’agrégateur refuse toute cellule manquante ou dupliquée, toute divergence de
SHA runtime, viewport, DPR, adapter, user agent, warmup ou durée. Son résultat
est `pass`, avec 80 fenêtres mesurées, huit cellules Safe dans le budget,
aucune perte de device et aucune erreur renderer. Artefact :

```text
validation-artifacts/interaction-performance-baseline/da1a35382cdb1583/matrix.json
```

F1 avait été déclaré fermé sur ce résultat v1. La review rouvre sa
certification, pas l’existence des 80 fenêtres archivées ni l’implémentation
de V0. Cette matrice ne ferme ni la gate physique Windows/NVIDIA ni une
compatibilité multi-GPU.

#### V0 — transport fixe des capsules

V0 est livré sous `interaction-capsule-buffer-v1` et
`volume-interaction-capsule-runtime-v1` :

- huit capsules au maximum, soit 16 `vec4<f32>` / 256 octets ;
- `vec4 0 = position monde xyz + rayon` ;
- `vec4 1 = quantité/s + type + seed16 + temps simulé` ;
- sélection round-robin entre les strokes, pour qu’un geste long ne prive pas
  les autres ;
- données non finies ignorées, débordement compté comme points reportés ;
- `interactiveMaterialsEnabled = false` par défaut : zéro ressource et zéro
  dispatch ;
- activation brute du master flag sans allocation ; l’UX V3 demande un
  préchauffage explicite au choix de l’outil, tandis qu’un appel moteur direct
  conserve le premier geste valide comme fallback de création paresseuse ;
- geste rejeté, cible absente ou master flag inactif = aucune allocation ;
- désactivation et destruction du moteur vident la file et émettent `dispose` ;
- compteur de dispatch V0 fixé à zéro.

Le test `interaction-capsules:behavior` couvre layout, bornes, équité,
invalides, état historique, allocation paresseuse, drain et libération. Pris
isolément, il ne compile pas de shader et ne prouve pas l’exécution WebGPU ;
cette preuve est fournie par V1. Le pont objet entier demeure le rollback.

Un smoke Electron visible après V0, flag inactif, publie sous l’empreinte
`3a43657413659b72` : Safe stationnaire à 59,95 FPS p50, 18,45 ms de frame p95,
11,67 ms compute p95 et 23,59 ms rendu p95, sans issue signalée. C’est une seule
fenêtre 3 s + 5 s : une garde de non-régression locale, pas un remplacement de
la matrice pré-V0 de 80 fenêtres.

#### V1 — resolve des interactions Visuel

V1 est livré sous `local-visual-interaction-resolve-v1` et
`volume-interaction-capsule-runtime-v2` :

- le préchauffage demandé par l’UX construit le storage et compile la variante
  du resolve avant le premier geste ; un appel moteur direct conserve la
  construction au premier geste comme fallback, et le graphe historique reste
  inchangé lorsque le flag est off ;
- un pack en attente **remplace** le resolve normal pendant le sous-pas, il ne
  lui ajoute donc pas un deuxième dispatch plein volume ;
- sans geste, aucun resolve V1, upload, allocation par frame ou dispatch
  supplémentaire ;
- chaque sous-pas consomme au plus huit points puis prépare le round suivant ;
  un stroke de 64 points se vide donc sans allocation et sans famine ;
- Allumer ajoute localement un noyau chaud et une faible densité ;
- Eau retire localement température et densité, uniquement comme
  refroidissement VFX ;
- Combustible ajoute surtout une densité froide et très peu de chaleur, sans
  auto-inflammation ;
- le masque solide existant reste appliqué avant l’écriture du dye ;
- le reset abandonne les gestes pendants ; disable et dispose libèrent la
  ressource ;
- `VITE_INTERACTIVE_MATERIALS=0` restaure le pont historique objet entier au
  build, sans activer le master flag.

`visual-interactions:behavior` fixe l’oracle CPU réduit des contributions et
`volume-simulation-step:behavior` vérifie le remplacement, le drain post-encode
et l’absence de resolve V1 au repos. La QA Electron visible a réellement
déclenché Eau, exigé le message « refroidissement visuel appliqué localement »,
terminé sans erreur renderer et sans perte de device. Après le parcours UI et
les redimensionnements, elle publiait 60,09 FPS, 11,53 ms compute p95 et
23,53 ms rendu p95 en Safe ; ce n’est pas une baseline contrôlée.

Le smoke inactif contrôlé sous l’empreinte `6fe62e1b0111e54c` passe à 59,95 FPS
p50, 17,95 ms de frame p95, 12,68 ms compute p95 et 25,82 ms rendu p95. Il
confirme le budget Safe sur une fenêtre courte sans geste ; il est désormais
complété par la campagne V3 multi-phase ci-dessous.

#### V2 — pool de particules Visuel

V2 est livré sous `bounded-interaction-particle-pool-v1` :

- un seul pool de 512 sprites, créé par le préchauffage à l’activation de
  l’outil ou, pour un appel moteur direct, au premier geste accepté ;
- un unique `InstancedMesh` de quads orientés caméra, plus fiable et lisible
  que les points mono-pixel du backend WebGPU ;
- étincelles et braises orange pour Allumer, jet court et gouttes cyan pour
  Eau, gouttes ambrées pour Combustible ;
- génération déterministe depuis le seed du stroke, sans `Math.random` ;
- 256 particules maximum par stroke, même avec 64 points ; lorsque le pool est
  plein, les slots anciens sont recyclés sans allocation ;
- densité de salve progressive selon le rôle de qualité
  Interactif/Validation/Fidélité ;
- positions, vitesses, couleurs, âges et matrices mutés dans des buffers
  préalloués ; aucune ressource n’entre dans le state React ;
- temps visuel indexé sur le temps simulé et gelé par Pause ;
- un draw lorsque le pool contient au moins une particule, puis `visible=false`
  et `count=0` dès qu’il est vide ;
- reset vide le pool ; disable et dispose libèrent mesh, géométrie, matériau et
  sprite 16×16 ;
- le rollback `VITE_INTERACTIVE_MATERIALS=0` empêche toujours l’activation du
  chemin local depuis l’UX.

`interaction-particles:behavior` vérifie déterminisme, chute du jet, capacité,
recyclage, cap par stroke, expiration et reset. Le test de lifecycle V0/V2
vérifie en plus l’absence d’allocation par frame, le zéro draw à vide et la
libération de la géométrie.

La QA Electron/Metal déclenche réellement Eau, observe 12 gouttes dans le
feedback UX, capture `interactions-water-particles.png`, ne relève ni erreur
renderer ni perte du device. Après ajout du préchauffage, le parcours complet
termine à 59,98 FPS en Safe avec CPU frame p95 1,10 ms, compute p95 13,89 ms
et render p95 23,46 ms. Cette QA avec redimensionnements n’est pas une
baseline ; la campagne V3 ci-dessous fournit la mesure contrôlée.

Ce pool est uniquement décoratif. Les gouttes ne collisionnent pas avec le SDF,
ne conservent aucune masse d’eau, ne mouillent pas une surface et ne causent pas
une extinction physique.

#### V3 — préchauffage et campagne VFX contrôlée

V3 est livré sous `flame-lab-interaction-vfx-campaign-run-v1` et
`flame-lab-interaction-vfx-campaign-summary-v1` :

- choisir Allumer, Eau ou Combustible désactive brièvement la surface de geste,
  crée le pack fixe et le pool, puis compile le mesh instancié ;
- le resolve compute est compilé avec un dispatch légal de zéro workgroup :
  aucun voxel n’est exécuté ou modifié pendant le préchauffage ;
- l’état `idle/warming/ready/error` est observable et la préparation est
  idempotente ; changer d’outil ne recompile pas les ressources ;
- le test unitaire vérifie compilation de rendu, soumission compute zéro,
  attente de queue, absence de draw et absence de capsule active ;
- la campagne Electron mesure successivement 5 s au repos, le premier geste,
  5 s de rafale Allumer à 10 Hz, l’expiration de toutes les particules puis 5 s
  de repos ; elle utilise les métriques existantes et les compteurs CPU, sans
  readback GPU de champ ;
- chaque répétition refuse une latence de premier geste supérieure à 500 ms,
  une allocation croissante, un geste non appliqué, un draw restant actif à
  vide, une erreur renderer, une perte de device ou la violation du budget
  Safe 55 FPS p50 / 20 ms p95 ;
- l’agrégateur exige exactement cinq rapports de même empreinte, viewport, DPR,
  adapter, user agent et protocole, puis limite le surcoût p95 de rafale à 10 %.

Campagne réelle visible sur Electron 44 / Chromium 152 / Apple Metal 3,
empreinte `bc7bd713f14fd140` :

| Mesure agrégée | Résultat |
|---|---:|
| Gestes de rafale | 250 / 250 appliqués |
| Activation / préchauffage p50 | 122 ms |
| Premier geste p50 | 46 ms |
| FPS rafale p50 | 59,95 |
| Frame rafale p95 / p99 | 18,50 / 18,64 ms |
| Variation frame p95 vs repos avant | +0,38 % |
| GPU compute / rendu p95 | 12,66 / 22,63 ms |
| Pic maximal de particules | 78 / 512 |

Les cinq runs et le résumé sont archivés sous :

```text
validation-artifacts/interaction-vfx-campaign/bc7bd713f14fd140/safe/
```

Le résultat archivé est `pass`, sans erreur renderer, sans device loss, sans
seconde allocation et avec retour à zéro particule/zéro draw dans les rapports.
Il ne ferme plus la certification V3 : CR-01/02/03 exposent respectivement un
build non attesté, un sous-échantillonnage des frames et une agrégation qui
peut masquer un échec. RV6 a rejoué la campagne Safe 5× en exact-raf sur le
build `05c194bfb7737eca…` : **NO-GO** (repos après rafale, répétition 4,
FPS p50 48,7, p95 33,96 ms). Les seuils ne sont pas relâchés. Aucun de
ces résultats n’est une validation physique de l’eau ou du combustible.

#### F5 — scène v2 puis extension v3

Le schéma 2 désormais livré contient seulement l’intention de réalisme :

```text
realism.requested
realism.modelVersion
```

Sa signification est figée. F5b est implémenté dans le schéma 3 avec migration
v1/v2→v3 déterministe. CR-04 identifiait une interprétation erronée des
clés futures ; RV4 fait respecter le contrat suivant :

État auteur uniquement :

```text
emitter.material.presetId
emitter.material.overrides
emitter.material.initialFuelLoad
emitter.material.initialMoisture
```

Ne pas sérialiser dans le JSON :

- buffers ou textures ;
- handles Three/WebGPU ;
- états par sample ;
- `activeRealism` ;
- fallback dépendant de la machine.

Migration :

```text
v1/v2 → v3
v1 : requestedRealism = visual-vfx-v1
v2 : requestedRealism conservé
material = non-combustible-v1, fuel 0, humidité 0
aucun comportement combustible automatique
```

Tests obligatoires du schéma 3 actuel et des lecteurs historiques :

- round-trip v3 ;
- v1/v2→v3, avec et sans clés matière futures ;
- version future refusée ;
- enum inconnu ;
- latest-wins ;
- historique et asset GC ;
- validation complète avant mutation.

Tests de F5b exécutés pour le schéma 3 :

- NaN/Inf ;
- fuel ou humidité négatifs ;
- overrides trop volumineux ;
- ID dupliqué ;

### 9.1.1 Pont Visuel objet et complément local V1

La première intégration ne prétend pas être spatiale : le raycast CPU cible un
émetteur, le stroke v1 mémorise des points monde bornés, puis l’action agit sur
la source VFX entière. `Allumer` démarre son lifecycle, `Eau` lance sa
décroissance et `Combustible` augmente débit/température/fumée dans les bornes
existantes sans allumer l’objet. V1 superpose maintenant une réponse locale
réduite dans le dye, sans transformer ce pont en combustion causale.

Cette étape apporte un parcours testable sans revoxelisation ni readback. V1
conserve le même stroke versionné et le fallback objet entier lorsque le master
flag ou le build flag est désactivé. Les gestes locaux sont des sources VFX
transitoires, pas un état de matière persistant.

### 9.1.2 Oracle de surface CPU livré avant M0

`reduced-surface-material-oracle-v1` fixe un modèle local à unités réduites :
température, humidité, fuel solide, film liquide, taux de pyrolyse, dégagement
de chaleur et char. Les presets `non-combustible-v1`, `wood-v1`, `fabric-v1`,
`simplified-plastic-v1` et `custom-v1` sont explicitement non calibrés.

Le pas CPU borne `dt`, les forçages et tous les champs ; limite consommation et
évaporation à la quantité disponible ; garantit char monotone ; n’allume pas un
film froid et conserve `dt = 0` comme identité. Il sert uniquement de référence
à une future fixture GPU après N0, sans promesse scientifique.

### 9.2 UX — interactions

La machine pointeur possède un owner unique. Chaque trait termine sur :

```text
pointerup
pointercancel
lostpointercapture
Escape
backend change
tool change
device loss
component unmount
```

Tests minimum :

- clic puis annulation ;
- drag hors canvas ;
- Option-drag caméra ;
- clic secondaire ;
- outil indisponible ;
- changement de réalisme pendant un trait ;
- pause ;
- saturation de file ;
- aucun événement après unmount ;
- objet non déplacé pendant un spray ;
- focus rendu au déclencheur après fermeture du popover/dialogue.

### 9.3 V — Visuel

Le mode off doit produire :

```text
0 buffer d’interaction persistant
0 dispatch d’interaction
0 draw de particules
0 changement du resolve historique
```

Le mode Visuel accepte une approximation, mais la rend visible dans l’aide et
les messages. L’eau peut réduire visuellement la température ; elle ne publie
pas `fire.extinguished`.

Rollback complet :

```text
interactiveMaterialsEnabled = false
```

Ce master flag est interne/Labo. Il provoque une allocation paresseuse à la
réactivation et une libération vérifiée à la désactivation ; il ne remplace pas
les trois choix produit du dropdown Réalisme.

### 9.4 M — Matériau

Oracle CPU minimum :

```text
dt = 0 → identité
fuel >= 0
moisture ∈ [0, 1]
char ∈ [0, 1]
char non décroissant
fuel non croissant hors dépôt
water évaporée <= water disponible
pyrolyse <= fuel disponible
aucune valeur non finie
un point isolé reste stable
1 pas 1/60 ≈ 2 pas 1/120 dans une tolérance annoncée
```

Parité GPU :

- petite fixture manufacturée ;
- un ou plusieurs pas déterministes ;
- readback déclenché par le test uniquement ;
- tolérance dérivée de `f32`/`f16`, jamais inventée après observation ;
- rapport avec bornes, écarts, masse, énergie réduite et passes ;
- état restauré ou scratch détruit dans un `finally`.

La publication UI de l’état reste qualitative par défaut. Un diagnostic exact
est explicitement déclenché par l’utilisateur tant qu’un résumé asynchrone
borné n’a pas démontré son absence d’impact.

### 9.5 W — Eau

Fixtures :

- jet manqué ;
- impact court ;
- faible et forte dose ;
- objet sec et déjà humide ;
- objet non combustible ;
- flamme résiduelle ;
- reprise après arrêt du jet ;
- champ collision non prêt ;
- objet partiellement hors domaine.

GO :

- l’humidité augmente seulement sur une cible valide ;
- l’eau ne devient jamais négative ;
- l’évaporation est bornée ;
- la chaleur retirée est bornée par le modèle ;
- la pyrolyse diminue ou s’arrête causalement en Matériau ;
- la vapeur s’éteint ;
- le pool retourne à zéro ;
- aucune flaque ou collision goutte-goutte cachée.

### 9.6 C — Essence

Fixtures :

- dépôt froid sans ignition ;
- dépôt sur surface saturée ;
- ignition par zone chaude ;
- consommation complète ;
- eau après dépôt ;
- dépôt sur non combustible ;
- bords du domaine ;
- deux traits simultanés ordonnés ;
- huit objets.

GO :

- aucune création de fuel hors commande ;
- fuel déposé = quantité bornée et traçable ;
- fuel nul arrête sa contribution ;
- le film ne crée pas un neuvième émetteur ;
- l’outil ne propose pas Explosion ;
- la diffusion ne dépend pas directement du nombre de triangles.

### 9.7 P — propagation

Tests :

- graphe régulier symétrique ;
- sample isolé ;
- deux composantes déconnectées ;
- même plaque à trois tessellations ;
- bois sec ;
- barrière humide ;
- trail essence ;
- changement de nombre de samples ;
- repack des huit émetteurs.

Le cache d’adjacence est invalidé par :

```text
asset
surfaces sélectionnées
sample count
seed
révision de l’algorithme
```

Il n’est pas invalidé par la caméra, le look ou une translation/rotation
rigide.

### 9.8 R — Réactif

Oracle cellule bien mélangée :

```text
reacted <= fuel disponible
reacted <= O₂ / ratio stœchiométrique
fuel, O₂, produits, suie, eau, vapeur >= 0
produits et chaleur liés à reacted
réaction = 0 sans condition d’ignition
eau évaporée <= eau disponible
aucun clamp ne crée de fuel
```

Gates successives :

1. oracle CPU ;
2. ressources compilées sur Electron/Metal ;
3. advection bornée ;
4. réaction locale ;
5. source d’expansion ;
6. pression et petites cellules non régressées ;
7. surface/gaz sans double comptage ;
8. eau/vapeur/chaleur ;
9. snapshots ;
10. comparaisons externes ;
11. promotion alpha.

Politique initiale de changement de qualité en Réactif : reset explicite des
champs dynamiques, après confirmation, tout en conservant le document logique.
`stretch` et `conservative` restent distincts et indisponibles tant que des PR
dédiées n’ont pas défini leurs oracles ; toute variante conservative ajoute un
test de masse. Le snapshot reste dans le conteneur `.flame-scene` bundle v2 ;
les chunks dynamiques ont leurs propres identifiants de schéma versionnés.

La campagne eau inclut un obstacle `selected-rigid` en translation et rotation,
le warp current→reference, la vitesse de paroi relative et le refus après
changement d’échelle. Si ce contrat n’est pas implémenté, l’eau réactive est
explicitement indisponible dans ce mode.

Une comparaison Cantera/FDS/PeleLMeX reste offline et versionnée. Son échec
n’empêche pas Visuel ou Matériau d’exister, mais bloque tout claim Réactif
concerné.

### 9.9 Q — QA et release

Matrice UX minimale :

```text
1280×800 compact
900×700 compact
fenêtre minimale autorisée
Safe × Visuel
Safe × Matériau
Balanced × Matériau
Balanced × Réactif
fallback demandé/actif
device recovery
import scène v1
import scène v2
clavier seul
VoiceOver
trackpad Option-drag
```

Soak :

- Visuel Safe : 30 minutes ;
- Matériau Balanced : 30 minutes ;
- Réactif Reference : 10 minutes, opt-in ;
- 20 resets ;
- 20 bascules de réalisme ;
- 20 switches 2D↔3D ;
- resize ;
- arrière-plan et retour ;
- veille/réveil ;
- dispose pendant initialisation asynchrone.

NO-GO immédiat :

- device loss ou OOM inexpliqué ;
- NaN/Inf ;
- croissance linéaire des ressources ;
- file d’événements non bornée ;
- opération tardive réinjectant un état ancien ;
- rafale de sous-pas au retour ;
- fallback silencieux ;
- bundle partiellement appliqué ;
- divergence du build packagé par rapport au build vérifié.

---

## 10. Tests et commandes à créer

```text
npm run interaction:check
npm run interaction:behavior
npm run material:check
npm run material:behavior
npm run material-gpu:behavior
npm run water:check
npm run water:behavior
npm run fuel-film:check
npm run fuel-film:behavior
npm run propagation:behavior
npm run reactive:check
npm run reactive:behavior
npm run material-campaign:electron
npm run material-performance:electron
npm run material-soak:electron
npm run desktop:release:verify
```

Avant la première modification de chaque PR :

```text
npm run validate:project
```

Après la dernière modification de chaque PR :

```text
npm run validate:project
npm run typecheck
```

PR UI :

```text
npm run responsive-layout:check
npm run workbench:behavior
npm run controls:check
npm run desktop:layout:qa
```

PR moteur/GPU :

```text
npm run volume:check
npm run emitter:check
npm run multi-emitter:check
npm run rigid-motion:check
npm run rigid-motion:behavior
npm run rigid-motion-campaign:check
npm run rigid-motion-campaign:behavior
npm run desktop:build
npm run desktop:smoke
```

PR sérialisation :

```text
npm run scene:check
npm run scene:behavior
npm run scene-document:behavior
npm run scene-history:behavior
npm run checksum:behavior
npm run asset-gc:behavior
npm run field-migration:behavior
```

---

## 11. Fichiers probables

### Nouveaux modules proposés

```text
src/interactions/interactionTypes.ts
src/interactions/interactionToolModel.ts
src/interactions/interactionStroke.ts
src/interactions/realism.ts
src/interactions/materialPresets.ts
src/hooks/useVolumeInteractionTools.ts
src/components/VolumeInteractionToolbar.tsx
src/components/VolumeInteractionSettingsPopover.tsx
src/components/RealismSwitchDialog.tsx
src/volume/surfaceMaterialModel.ts
src/volume/surfaceMaterialAdjacency.ts
src/volume/surfaceMaterialAdjacency.worker.ts
src/volume/engine/volumeInteractionOps.ts
src/volume/engine/volumeMaterialOps.ts
src/volume/engine/volumeReactiveOps.ts
src/volume/reactiveCombustionModel.ts
```

### Fichiers d’intégration

```text
src/types.ts
src/App.tsx
src/app-shell/AppShell.tsx
src/app-shell/AppViewportStage.tsx
src/app-shell/buildAppShellProps.ts
src/components/WorkbenchAppBar.tsx
src/components/WorkbenchStatusStrip.tsx
src/components/WorkbenchHelpDialog.tsx
src/components/CommandPalette.tsx
src/components/ViewportToolbar.tsx
src/components/volume-panel/VolumeEmitterLayers.tsx
src/components/volume-panel/VolumeSelectionInspector.tsx
src/components/volume-panel/VolumeEmittersCategory.tsx
src/components/volume-panel/VolumeLabCategory.tsx
src/scene/sceneDocument.ts
src/scene/scenePersistence.ts
src/scene/sceneHistory.ts
src/volume/SurfaceEmitterSampler.ts
src/volume/VolumeFireEngine.ts
src/volume/engine/volumeEngineHost.ts
src/volume/engine/volumeEmitterSceneOps.ts
src/volume/engine/volumeSimulationStepOps.ts
src/volume/engine/volumeRenderOps.ts
src/volume/quality.ts
src/vite-env.d.ts
src/styles.css
package.json
```

Préférer les nouveaux modules aux ajouts massifs dans `VolumeFireEngine.ts` et
`VolumeSolidsCategory.tsx`.

---

## 12. Feature flags et rollback

Flags ou contrôles versionnés proposés :

```text
interactiveMaterialsEnabled
interactionToolsEnabled
surfaceMaterialModel
waterInteractionModel
fuelFilmModel
surfacePropagationModel
gasReactionModel
reactiveWaterModel
```

Rollback minimum :

| Sous-système | Rollback |
|---|---|
| Global | `interactiveMaterialsEnabled = false`, ressources optionnelles libérées, chemin historique |
| UX | masquer la capsule, retour Sélection |
| Visuel | `interactionToolsEnabled = false` |
| Matériau | `surfaceMaterialModel = none` |
| Eau | jet visuel seul ou off |
| Essence | film off, aucun emitter créé |
| Propagation | voisinage zéro, points indépendants |
| Réactif | `gasReactionModel = none`, libération species |
| Advection species | semi-lagrangien |
| Snapshot dynamique | document initial seulement |

Après un fallback :

- conserver `requestedRealism` ;
- publier `activeRealism` et la raison ;
- ne pas réessayer automatiquement une allocation échouée dans la session ;
- ne pas restaurer automatiquement un tier supérieur avant une période stable
  mesurée ;
- proposer l’action à l’utilisateur.

---

## 13. Conditions d’arrêt

Arrêter et rapporter le blocage si :

- API storage/render TSL absente de Three r185 ;
- shader ou pipeline non reproductible ;
- handles privés Three nécessaires pour continuer ;
- second `GPUDevice` nécessaire ;
- limite de storage textures dépassée ;
- perte de device ou fuite GPU reproductible ;
- fuel, O₂, eau, vapeur ou énergie négatifs/non finis ;
- clamp ou diffusion créant du fuel ;
- bilan sans tolérance définie avant mesure ;
- repacking surfacique non déterministe ;
- voisinage dépassant ses bornes ;
- collision non prête laissée active pour les gouttes réactives ;
- revoxelisation ou readback ajouté par frame ;
- fallback de réalisme silencieux ;
- démarrage de M0 avant clôture de N0 ou amendement
  explicite de `ROADMAP_ACTIVE.md`/`project-status.json` ;
- migration non transactionnelle ;
- snapshot dynamique sans checksum ou test de corruption ;
- licence/provenance incertaine ;
- la demande nécessite une vraie flaque ou un ruissellement : ouvrir un projet
  liquide séparé.

---

## 14. Gates GO / NO-GO

| Gate | GO | NO-GO |
|---|---|---|
| N0 Normatif | campagne rigide externe réelle ou sources normatives amendées | résultat supposé depuis macOS |
| G0 Contrat | modes, variables, unités et claims figés | vocabulaire physique sans variable |
| G1 Statique | validate, typecheck, schemas, notices | contrat ou migration divergent |
| G2 GPU | compilation Electron/Metal, un device | pipeline refusé, second device |
| G3 Numérique | oracles, bornes, parité | NaN, négatif, création de quantité |
| G4 UX | outils pointeur/clavier, états lisibles | caméra cassée, effet inaccessible |
| G5 Performance | cinq répétitions et budget accepté | >10 % non accepté, adaptation cachée |
| G6 Lifecycle | soak et ressources stables | fuite, device loss, latest-wins cassé |
| G7 Package | `.app`, offline, menus et WebGPU | différence dev/package |
| G8 Public | signature, notarisation, Gatekeeper | artefact local présenté comme public |
| G9 Réactif | cas externes et limites publiés | claim scientifique sans preuve |

La gate produit de cette roadmap est macOS Electron ARM64. Elle ne ferme pas
automatiquement la gate historique navigateur Windows/NVIDIA de
`ROADMAP_ACTIVE.md`.

---

## 15. Ordre d’exécution recommandé

### Lot 0 — reste immédiat, exécutable sur ce Mac

```text
RV1 livré → arrêt utilisateur / reprise Grok → RV2 livré → RV3 livré → RV4 livré → RV5 livré → RV6 partiel → RV7 livré
```

Ordre par défaut séquentiel pour un seul opérateur. RV4 et RV5 peuvent avancer
en parallèle, sans changer les fichiers du profiler.
Une campagne GPU est exclusive sur la machine. Done : contre-exemples rouges
puis verts, source/build liés, vrais intervalles, verdict sans faux succès.
La fermeture de RV6 dépend de mesures, pas du nombre de tickets accomplis.
RV6 reste partiel sur la matrice 8×2. V3 Safe 5× est recertifié après le
cap. RV7 aligne les claims.

### Lot 1 — fondation historique, ne pas tout recommencer

```text
F0 → F1 : geler le ref et la baseline pré-feature
F2, F3, F4 et F6 ensuite en parallèle borné
F4 → F5
UX0 → UX1/UX2 → UX3/UX4/UX5 → UX6
N0 peut avancer dans l’environnement externe en parallèle
```

Sortie : niveaux visibles, scène v3, aucune nouvelle physique activée.

### Lot 2 — Visuel implémenté, preuve requalifiée partiellement par RV6

```text
V0 → V1
V2 en parallèle
V3
```

Sortie : Allumer/Eau/Combustible visuels, mode off parfaitement réversible.

### Décision N0 — éviter une dépendance Windows indéfinie sur un produit macOS

État normatif inchangé dans cette livraison :
`0.6.6-browser-scripted-rigid-motion-campaign-validation` reste la prochaine
gate. Cette roadmap n’accorde pas silencieusement l’autorisation de la sauter.

**Amendement recommandé à instruire par Astra · high, M :** ouvrir une branche
produit macOS/Metal pour un spike puis un objet causal **statique**, sans
changer le solveur de pression ni les conditions selected-rigid. Garder la
qualification Windows/NVIDIA et le couplage matière/solide mobile comme gates
distinctes non exécutées. Le premier produit ne promet alors ni plusieurs
solides mobiles, ni paroi mobile thermochimique, ni compatibilité Windows.

Livrable N0 : décision versionnée acceptée, portée et exclusions précises,
modification cohérente d’AGENTS, `ROADMAP_ACTIVE.md`, `project-status.json` et
des tests de contrat normatifs concernés. Sans cette décision, M0 attend ;
RV, UX, tests CPU et documentation restent autorisés et utiles. Une ancienne
gate manquante ne bloque pas la correction d’un faux positif de test.

### Lot 3a — premier objet causal, petite alpha utile

Ne pas attendre W4/C4/P3 pour montrer une première valeur matière. Découpage
d’implémentation obligatoire des grosses intentions, avec flags off conservés :

| Sous-ticket | Auteur · effort · taille | Revue | Dépendance | Preuve de sortie |
|---|---|---|---|---|
| M0a | Astra · high · S | Sol · high | N0, RV6 | contrat sample/storage/render r185, limites, test de réfutation et décision GO/NO-GO |
| M0b | Sol · xhigh · M | Astra · high | M0a | micro-fixture Electron/Metal réelle, pas de handle privé, un device, scratch libéré |
| M2a | Sol · xhigh · M | Sol · high | M0b | buffers A/B, clear et dispose, annulation d’init ; aucun matériau visible encore |
| M2b | Sol · xhigh · M | Astra · high | M2a, RV4/RV5 | repack stable, identité émetteur, compte de samples et mémoire bornés |
| M3a | Sol · xhigh · M | Astra · xhigh | M2b, F6 corrigé | mise à jour locale indépendante par sample, fixture CPU/GPU et tolérances définies |
| M3b | Terra · high · M | Sol · high | M3a | banc de parité explicite, état restauré, readbacks hors boucle frame |
| M4 | Sol · xhigh · L | Astra · high | M3b | consommation finie → une seule émission, source VFX distinguée, épuisement observé |
| M5 | Terra · high · L | Sol · high | M3b | carbonisation/glow, matériau historique exact en off, coût rendu mesuré |
| M6 | Sol · high · M | Sol · high | M4 | lifecycle causal sans faux label extinction gazeuse |
| M7 | Terra · high · M | Sol · high | M3b, M6 | diagnostic utilisateur minimal, aucune jauge nécessitant un readback continu |
| Q0a | Sol · high · M | Astra · high | M3b | compte CPU des ticks/octets/dispatches, requested/active, rapport versionné |
| M8a | Sol · xhigh · M | Sol · high | M2b, M6 | reset/suppression/remplacement pendant init et restore, latest-wins |
| M8b | Sol · xhigh · M | Astra · high | M8a, M5, M7 | switch qualité/backend, repack huit objets, rollback sans état ressuscité |
| UX1b | Terra · high · M | Sol · high | M8b | confirmation de reset au changement de réalisme avec ressources actives |
| UX6b | Luna · high · S | Terra · high | UX1b, M6/M7 | guide « chauffer / pyrolyse / source VFX », clavier et limites du mode |
| M9a | Terra · high · M | Astra · high | tous les précédents | cinq runs comparables, off/on, sec/inerte, fuel épuisé, reset et soak borné |

M3a peut utiliser la partie locale de l’oracle **sans graphe de diffusion**.
M1/P0 restent exigés avant tout transfert entre voisins. Si la preuve M0 montre
que l’indexation locale exige un prétraitement, isoler ce prétraitement de M1,
sans introduire prématurément la propagation. M9a est une alpha explicitement
limitée, pas la fermeture de M9 ni un changement de réalisme par défaut.

Sortie UX : choisir Bois → chauffer → voir char/épuisement → reset. Tant que
W/C/P ne sont pas validés, Eau et Combustible gardent une explication VFX ou
restent indisponibles dans cette alpha ; aucun geste visuel ne devient une
preuve de physique par son seul libellé.

### Lot 3b — eau, puis film combustible, puis propagation

```text
M9a + W0 → W1 → W2 → W3 → W4 : palier Eau
M1 + M9a → C0 → C1/C2 → C3 → C4 : palier Film
M1 + P0 → P1 → P2 → P3 : palier Propagation
M9a + W4 + C4 + P3 + Q0 → M9 : validation combinée
```

M1 reste un ticket Worker Terra `high`, revue Sol `high`, taille L. P0/P1 et
W2/C2 sont des implémentations Sol `xhigh` avec revue Astra `high` sur les
bilans. Les parcours W0/C1 et rendus W3/C3 restent Terra `high`. Les campagnes
W4/C4/P3 sont exécutées par Terra `high` puis relues par Sol ; Astra intervient
si un bilan ou une tolérance reste contesté. Chacun conserve son rollback et
une démonstration utilisateur avant de passer au palier suivant.

Sortie : mode Matériau complet, causal en surface et mesuré sur macOS. La
compatibilité selected-rigid exige toujours sa gate propre ; ne pas la déduire
des fixtures statiques d’une éventuelle voie N0 macOS.

### Lot 4 — recherche contrôlée

```text
R0 → R1 → R2/R2a → R3 → R4 → R5/R6 → R7/R8 → R9 → R10 → R11
```

Sortie : mode Réactif alpha, uniquement si chaque gate est verte.

### Lot 5 — release

```text
Q0 dès M3
Q1/Q2 en parallèle
Q3 → Q4 → Q5 → Q6 → Q7 → Q8
```

Sortie : version macOS Electron vérifiée, puis éventuellement signée et
notarisée.

---

## 16. Charge globale

La charge ci-dessous porte sur le **reste après review**, pas sur une
réécriture du châssis déjà livré. Une PR = une intention ; une campagne peut
être un artefact de validation sans changement de runtime.

| Palier | Tranches restantes indicatives | Charge / chemin critique | Incertitude |
|---|---:|---|---|
| Fiabilisation RV6–RV7 | 0 | livré 2026-09-05 ; V3 Safe 5× recertifié ; matrice 8×2 restante | seuils inchangés |
| Décision N0 | 1 | 2–4 sessions + décision normative ; aucune attente Windows inventée | dépendance de périmètre, pas de code |
| Premier objet causal | 16 sous-tickets du lot 3a | environ 34–68 sessions auteur, plus revues ; M0b → M2 → M3 → M4 → M8 → M9a | forte avant spike GPU |
| Eau + film + propagation | 15 intentions W/C/P/M1, puis M9 | tailles du §8 ; recalibrer après M9a, ne pas chiffrer en jours avant mesures | élevée pour transferts et stabilité |
| Réactif alpha optionnel | au moins 14 intentions, à redécouper après M9 | R0 → R4 → R5/R6 → R7 → R11 | recherche ; aucune échéance engagée |
| Release macOS | Q0b, Q1–Q8, en continu | QA en parallèle logique des paliers, campagnes GPU séquentielles | signature/notarisation = prérequis humains |

Q0a couvre le premier objet ; Q0b complète les compteurs eau/film/propagation
avant M9. Le nombre de sessions du lot 3a découle de 2 S + 12 M + 2 L avec
fourchettes adaptées aux tickets ; le replanifier dès M0b plutôt que traiter
cette somme comme un devis. Ajouter les revues séparément, sans les compter
une seconde fois dans un total de sessions auteur.

Politique de maîtrise de charge : Luna/Terra ne réécrivent pas un contrat
incertain ; Sol ne passe pas toutes les tâches en `max` ; Astra reçoit une
question précise, ses contraintes et ses contre-exemples. Toute tranche L
qui accumule deux inconnues de GPU ou deux formats persistés est scindée.
Le mode Matériau reste le point d’arrêt produit recommandé ; Réactif n’est pas
nécessaire pour livrer des objets visuellement convaincants.

---

## 17. Définition de done du mode Matériau

Le palier recommandé est terminé seulement si :

- Visuel et Matériau sont sélectionnables sans doublon UI ;
- `requestedRealism` est visible et sérialisé ; `activeRealism` et
  `fallbackReason` sont visibles mais restent des états runtime non persistés ;
- un objet Bois peut chauffer, brûler, noircir et épuiser son fuel ;
- l’eau augmente l’humidité, retire de la chaleur et peut arrêter la pyrolyse ;
- l’essence ajoute une quantité finie de fuel et brûle localement ;
- la propagation respecte le graphe et une barrière humide ;
- Non combustible ne produit pas de pyrolyse ;
- les huit émetteurs, le repacking et l’obstacle rigide sélectionné restent sûrs ;
- mode off n’ajoute aucun dispatch ;
- aucun readback/rebuild par frame ;
- reset, undo logique, changement qualité et backend ne restaurent pas un état
  obsolète ;
- scènes v1 restent lisibles ;
- les tests de corruption passent ;
- cinq baselines comparables sont archivées ;
- les budgets de régression sont acceptés explicitement ;
- les soaks macOS sont verts ;
- Guide et UI distinguent source VFX, pyrolyse de surface et réaction
  volumique Réactif ;
- aucun claim non validé n’apparaît dans l’interface, la documentation ou la
  release.

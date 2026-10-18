# Flame Lab — laboratoire de liquides 2D dans le projet commun

Date : **25 septembre 2026**. Base observée : `0.6.6-alpha.3`,
HEAD `22179c2eb04c1c5f05c3b21fb8dace889b7a4da3`, avec de nombreuses modifications
locales suivies et non suivies. Ce HEAD seul ne représente donc pas l’état de
travail étudié.

**Décision révisée le 25 septembre 2026 : conserver 2D et 3D ensemble dans
le dépôt `JLG-WOCFR-DEV/Flame-Lab`, avec leurs modules partagés.** La séparation
est annulée à la demande de l’utilisateur. Les deux essais d’extraction restent
isolés et non intégrés ; aucun dépôt GitHub supplémentaire n’a été créé.
Les travaux numériques préparatoires continuent pour le mode 2D. La version
active et la gate 3D Windows/NVIDIA restent celles du
[statut courant](../project-status.json).
Le laboratoire liquide froid dispose maintenant de trois courtes campagnes
Chrome réussies après warm-start PCG. Une campagne d'interactions et un smoke
GPU thermique à eau ambiante ont ensuite réussi. L'interface « Chaleur et
combustion » et son port GPU restent **expérimentaux** : une reprise de chauffe
montre une consommation de carburant, mais les températures de trace empêchent
encore une validation thermique complète ou une conclusion sur l'extinction.
La première campagne de repos froid visant 60 s simulées est **NO-GO** : arrêt
au premier checkpoint après 0,208333 s et 25 pas. Après correction du flux,
une reprise sur le bac froid 64 × 48 atteint **60,064 s et 7 207 pas** sans
arrêt. Ce cas respecte les bornes de masse et de fractions ; il ne certifie
pas l'hydrostatique, les autres grilles ni la chauffe.
La première chauffe réactive avec carburant et allumeur est **NO-GO** à
210 pas / 1,550766 s ; le replay instrumenté révèle un refus local d'oxygène
gazeux. Une reprise après correction d'enthalpie réussit ses 171 contrôles
numériques, avec consommation observée après arrêt de l'allumeur ; des
températures extrêmes subsistent, sans verdict de combustion stable ou
d'extinction.
Une source suivante abaisse le maximum historique à environ 2 056 K et une
première paire eau/témoin appariée observe l'extinction du modèle réduit.
Après échange thermique borné, la paire finale n'a plus le même état avant
intervention ; un contrôle d'interactions s'arrête aussi sur CFL excessive.
La source finale reste en cours de correction, sans validation globale.
Voir les [rapports navigateur](./LIQUID_BROWSER_VALIDATION.md).

Références : [état de l’art sourcé](./ETAT_ART_FLAMME_2D_2026_09_25.md),
[roadmap générale](./ROADMAP_ACTIVE.md).

## 1. Résultat attendu

Une application et un dépôt GitHub conservent les deux modes :

- **Volume3D** poursuit ses scènes, assets et validations propres.
- **Planar2D** devient un laboratoire vu en coupe : verser de l’eau ou du
  carburant, remplir un bac, allumer, observer la consommation du stock et agir
  sur la combustion avec l’eau.
- Le shell, les contrôles, les diagnostics et les utilitaires restent partagés
  lorsque cela est pertinent. Les opérateurs propres aux liquides sont des
  modules internes au projet.

La première livraison complète 2D comporte un bac statique, un carburant modèle
et de l’eau. Le liquide doit tomber, s’accumuler, se déplacer et déborder.
La combustion est alimentée par le carburant disponible ; la luminosité du
rendu ne pilote pas sa consommation. Les autres liquides arrivent après ce
scénario vertical complet.

Le niveau de fidélité initial est **un modèle réduit interactif**, avec ses
approximations et bilans documentés. Il ne s’agit pas encore d’un outil de
prédiction incendie ni d’un modèle calibré d’essence ou d’alcool réel.

## 2. Décisions recommandées

| Sujet | Direction proposée | Condition de confirmation |
|---|---|---|
| GitHub | Conserver le dépôt unique `JLG-WOCFR-DEV/Flame-Lab` | Décision utilisateur confirmée ; aucune création ni renommage |
| Historique | Conserver le worktree et le checkpoint commun déjà sauvegardé | Ne pas intégrer les suppressions des essais d’extraction |
| Partage de code | Conserver les modules communs ; ajouter les opérateurs liquides dans un module 2D interne | Éviter les duplications et protéger les usages 3D |
| Moteur 2D | Garder WebGPU natif, MAC et Slang → WGSL | Baseline 2D et changement de mode 2D/3D conservés |
| Liquide | Étudier VOF/PLIC conservatif en premier ; PIC/FLIP comme alternative comparée | Gate A1 fondée sur conservation, stabilité, complexité et budget GPU |
| Combustion | Vapeur combustible issue du liquide, réaction bornée, énergie comptabilisée | Oracles numériques avant intégration GPU |
| Eau + carburant | Deux matières distinctes, miscibilité explicite | Première paire immiscible simplifiée ; pas de promesse d’extinction universelle |
| Rendu | Conserver le rendu de flamme comme couche indépendante, puis améliorer lumière et surface | Une modification du rendu ne change pas les bilans |
| Publication | Une CI et un livrable communs ; diagnostics par mode | Build commun et vérification des deux modes ; preuves physiques 2D distinctes |

La préférence VOF est une conclusion d’architecture, pas un résultat de
benchmark. [Fire-X](https://helgewrede.github.io/firex/) éclaire le couplage
eau–feu ; ses limites ne permettent pas de considérer notre paire de liquides
comme déjà résolue. [Basilisk](https://basilisk.fr/src/vof.h) et
[APIC](https://www.math.ucla.edu/~cffjiang/research/apic/paper.pdf) alimentent la
comparaison A1.

## 3. Affectation à Sol, Astra et Grok

Les analyses préparatoires ont été réellement confiées à **Sol** et **Astra**.
Le tableau ci-dessous affecte les travaux futurs ; il ne les marque pas comme
exécutés. Effort par défaut `high` pour les lots complexes. `xhigh` seulement
pour une difficulté précise démontrée. S/M/L/XL expriment une taille relative,
pas un délai garanti.

| Lot | Livrable | Responsable / revue | Taille | Dépendances | Critère de sortie |
|---|---|---|---|---|---|
| S0 | État de départ récupérable et inventaire du projet | **Sol high**, revue Astra | M | — | Fichiers modifiés/non suivis identifiés, sauvegarde relisible, point de base et licences consignés |
| I1 | Préparer le module liquide dans le projet commun | **Sol high**, revue Astra | M | S0 | Shell et modules partagés conservés ; lifecycle et frontières 2D/3D explicites |
| Q3D | Préserver le mode 3D pendant l’évolution 2D | **Sol high**, revue Astra | M | Changements partagés | Aucune régression des scènes, du changement de mode et du lifecycle ; gate Windows/NVIDIA suivie séparément |
| A1 | Choix numérique, unités, horloge et budgets | **Astra high**, prototype Sol high | L | S0 ; intégration dans I1 | ADR et cas CPU ; candidat liquide arrêté ; tous les transferts utilisent le temps effectif |
| L1 | Liquide froid : verser, bac, gravité, débordement | **Sol high**, opérateurs/revue Astra high | XL | I1, A1 | Bilan de masse et hydrostatique ; outils utilisables ; parois étanches dans les cas définis |
| T1 | Température, énergie et évaporation sans feu | **Astra high**, intégration Sol high | L | L1 | Perte liquide = gain vapeur ; coût latent et tests thermiques documentés |
| F1 | Combustion gazeuse à réserve finie | **Astra high**, intégration Sol high | XL | T1 | Consommation bornée par fuel/O₂ ; réaction cesse après épuisement, avec résidus transitoires explicites |
| W1 | Eau et carburant simultanés | **Astra high**, GPU Sol high | XL | L1, T1, F1 | Partition des phases, eau/fuel comptés séparément ; mélange ou stratification selon contrat |
| E1 | Refroidissement et extinction du scénario cible | **Astra high**, intégration Sol high | L | W1 | Extinction définie par réaction ; carburant restant et réallumage distingués ; effets mécaniques testés |
| P1 | Scènes, catalogue limité et finition de l’interaction | **Sol high**, contenus Grok optionnel | M–L | Schéma dès A1 ; finalisation après E1 | Save/load des scènes, gestes fiables, deux matières lisibles, limites exposées |
| Q2D | Campagne GPU, conservation, livraison du laboratoire 2D | **Sol high**, verdict numérique Astra high | L | E1, P1 | Matrice réelle par appareil, rapports liés au build, zéro résultat emprunté à la 3D |

Les tests locaux accompagnent chaque lot ; Q2D est la campagne d’intégration
finale 2D, pas le premier moment où l’on vérifie la simulation. Q3D accompagne
les changements partagés ; la gate scientifique 3D reste indépendante.

```mermaid
flowchart LR
  S0["S0 · préserver l'état"] --> I1["I1 · module liquide interne"]
  I1 --> Q3D["Q3D · préserver le mode 3D"]
  S0 --> A1["A1 · contrat numérique"]
  I1 --> L1["L1 · liquide froid"]
  A1 --> L1
  L1 --> T1["T1 · évaporation"]
  T1 --> F1["F1 · réserve combustible"]
  F1 --> W1["W1 · deux liquides"]
  W1 --> E1["E1 · extinction"]
  A1 --> P1["P1 · scènes et interaction"]
  E1 --> Q2D["Q2D · validation et livraison 2D"]
  P1 --> Q2D
```

Le scénario complet demandé est livré après E1/P1/Q2D. L1 constitue une première
démo utile ; F1 une seconde avec carburant consumé. Ces démos intermédiaires ne
sont pas présentées comme l’achèvement de l’eau + carburant.

### Usage de Grok

Grok est **optionnel**, et n’a pas été sollicité dans cette session. Aucun lot
numérique critique ne dépend de sa disponibilité. Les tâches suivantes sont
prêtes à lui être confiées après stabilisation des contrats :

| Lot simple | Entrée imposée | Sortie attendue | Revue |
|---|---|---|---|
| G1 Documentation | Arborescence commune et commandes validées | README, guide de démarrage, liens vérifiés, notices inventoriées | Sol |
| G2 Contenu des scènes | Schéma et plages de paramètres approuvés | Noms, descriptions et fixtures JSON : bac vide, bac rempli, débordement | Sol ; Astra pour valeurs physiques |
| G3 QA descriptive | Build identifié, scénario et formulaire de rapport | Étapes de reproduction, captures, résultat observé/attendu, sans verdict scientifique | Sol |

Grok ne choisit pas la pression, le transport, les réactions, les migrations,
les tolérances ni les critères de certification. Un schéma, un shader ou un
checksum à modifier revient à Sol/Astra. Il n’est pas utile d’ajouter une
délégation pour simplement recopier cette roadmap.

## 4. S0/I1 — préserver le projet commun

### Sauvegarde acquise et séparation annulée

Les 650 fichiers source du worktree ont été archivés et vérifiés par SHA-256,
avec patch, inventaire et sauvegarde de l’historique Git. Le checkpoint
`711b4639c0ad7ae5fda9b4bf130db07d1859a76e` inclut les modifications locales
retenues. Le projet d’origine n’a pas été remplacé par les essais d’extraction.

Les travaux dans les clones `Flame-Lab-2D` et `Flame-Lab-3D` sont arrêtés.
Ils restent dans les artefacts locaux comme essais abandonnés, sans intégration
ni publication. Ne pas reprendre leurs suppressions ou leurs racines App
réécrites dans le projet commun.

### Architecture cible

| Zone | Traitement |
|---|---|
| `src/App.tsx`, `src/app-shell/` | Conserver la racine commune et le choix 2D/3D |
| `src/types.ts`, contrôles, outils et diagnostics | Réutiliser les contrats partagés ; typer explicitement les nouvelles données liquides |
| `src/simulation/`, `shaders/`, `src/shaders/generated/` | Préserver le mode gaz historique ; intégrer les passes liquides dans une tranche distincte |
| `src/components/FlameViewport.tsx` | Conserver viewport, captures et lifecycle ; empêcher les resets implicites de liquide dus au focus |
| `src/volume/`, scènes et assets 3D | Préserver comportement et formats existants |
| npm, Vite, Electron, CI, serveur Portly | Une chaîne commune, contrôles ciblés par mode |

Un seul `GPUDevice` par backend actif, partagé entre son solveur et son rendu.
Le passage entre modes doit libérer les ressources de l’ancien runtime et
protéger toute opération asynchrone en cours. Le module liquide conserve un
rollback vers le mode gaz historique.

### Scènes et données

Les contrôles Planar2D v1 et les scènes Volume3D document v4/bundles v1–v2
conservent leurs lecteurs. Le document logique liquide `flame-lab-2d-scene`
est actuellement en **version 2**, avec `thermalMode: cold` par défaut ; les
documents v1 sont migrés vers `cold` lors de la lecture. Il ne réinterprète pas
un bundle 3D. L'import logique recrée les conditions initiales, sans reprendre
les champs dynamiques. Aucune migration vers une nouvelle origine navigateur
ou une nouvelle identité Electron n’est nécessaire pour cette décision.

**Gate I1 :** module interne borné, API du viewport définie, ressources hors
React state, compatibilité du shell et des formats existants, chemin d’activation
réversible. Les contrôles des deux modes accompagnent tout changement partagé.

## 5. A1 — fixer le modèle avant les shaders complexes

### Contrats indispensables

1. Définir un monde **2D plan avec profondeur effective**. Fixer unités de longueur,
   temps, masse, énergie et température ; convertir les volumes versés avec cette
   profondeur. Un litre ne se déduit pas d’une aire de pixels sans convention.
2. Garder séparés masse liquide, vapeur combustible, oxygène, produits, eau et
   énergie. Définir les champs et formats GPU selon précision/budget ; ne pas
   ajouter l’eau dans un canal déjà occupé du RGBA16F existant.
3. Transporter la quantité liquide par flux conservatifs dédiés. BFECC borné
   ne devient pas conservatif simplement parce que ses valeurs sont clampées.
4. Définir les frontières : solides, sorties ouvertes, entrées d’air et drains.
   Toute perte par sortie est comptabilisée ; l’oxygène n’est pas rétabli
   gratuitement dans toutes les cellules du modèle réactif.
5. Définir les échanges de masse, chaleur sensible et chaleur latente une fois,
   puis les partager entre oracle CPU et passes GPU.
6. Distinguer pression du liquide, projection gazeuse et sources de divergence.
   Une approximation initiale à gaz incompressible/Boussinesq peut être retenue
   si ses limites sont explicites. Un traitement low-Mach complet constitue un
   sous-lot propre, pas une conséquence automatique de l’ajout de chaleur.
7. Fixer le comportement des changements de grille et d’obstacles. Le focus 2D
   actuel peut recréer le solveur et effacer les champs ; le SDF peut aussi être
   reconstruit pendant l’exécution. Dès I1, identifier ces chemins ; dès L1,
   empêcher toute disparition implicite du contenu lors de ces opérations.

### Horloge et interactions

Le pas demandé par le CPU peut être réduit par le CFL sur GPU. Injection,
transport, évaporation et réaction doivent employer **le même temps effectif**.
Prévoir un cumul GPU du temps intégré ; sa lecture reste réservée aux captures
et diagnostics explicites. La cadence du pointeur ne doit pas déterminer la
quantité versée : le GPU intègre un débit sur les sous-pas effectifs.

Une file bornée de commandes transmet matériau, position, largeur et débit.
Pause, perte de focus, `pointercancel`, reset et restauration arrêtent ou
invalident proprement les commandes. Les commandes pendant une pause suivent
une règle documentée, sans accumulation surprise au redémarrage.

### Prototype comparatif borné

Étudier VOF/PLIC sur grille régulière et un PIC/FLIP minimal sur trois cas
identiques : bac au repos, versement dosé, écoulement avec obstacle. Comparer
bilan, fuite, stabilité, coût des passes, mémoire et facilité de couplage.
APIC est une extension possible du second candidat, pas un troisième grand
prototype obligatoire. Le code scientifique et les démos étudiées servent de
références ; tout emprunt exige une provenance vérifiée.

La gate arrête le choix et enregistre les raisons. Un échec ne déclenche pas
une réécriture de tous les solveurs à la fois. Un heightfield de bac peut aider
à prototyper l’interface, mais ne satisfait pas les jets libres et débordements
du produit cible.

## 6. L1 à E1 — scénario liquide, carburant et eau

### L1 : un liquide froid

Un bac rectangulaire ouvert, constitué de parois statiques d’épaisseur définie,
précède les récipients arbitraires. Livrer versement, remplissage, chute et
débordement avec pression et collision adaptées. Conserver un mode « liquide
froid » comme référence pendant toutes les étapes suivantes.

Pour cette première version liquide, le zoom reste une opération d’affichage ;
les changements de résolution, de domaine et de bac qui invalident les champs
sont verrouillés tant que la scène est chargée, ou passent par un reset explicite.
Un remapping conservatif avec déplacement du liquide hors des nouvelles parois
constitue une extension ultérieure. Tester aussi le fallback de mémoire
insuffisante et la perte de device : aucun reset silencieux présenté comme une
conservation de la scène.

### T1 : énergie et évaporation

Commencer par un transfert prescrit pour vérifier les bilans, puis une fermeture
d’évaporation dépendant de l’état thermique. À chaque transfert : retirer une
masse du liquide, ajouter exactement la masse correspondante au gaz et débiter
le coût énergétique. La fermeture, ses unités et ses bornes sont documentées.
Le test de transfert prescrit ne valide pas une prédiction du taux d’évaporation.

A1 choisit explicitement une vapeur diluée avec expansion négligée, ou un
couplage comportant la source volumique du changement de phase ; T1 teste les
hypothèses retenues. L’égalité des masses transférées ne prouve pas à elle seule
la cohérence entre densité, volume et vitesse d’interface.

### F1 : stock fini et combustion

Le liquide alimente la vapeur ; la réaction gazeuse consomme vapeur et oxygène
disponibles et crée produits/chaleur suivant le mécanisme réduit choisi.
L’allumeur apporte une énergie ou une source bornée. La vieille source de fuel
continue ne reste pas cachée sous le bac.

À stock liquide nul, la vapeur et les gaz chauds résiduels peuvent persister.
Définir séparément réserve épuisée, réaction arrêtée et visibilité de la flamme.
L’arrêt du pinceau n’est pas l’extinction. Le mécanisme doit réussir ses tests
fermés avant d’être évalué sur une scène ouverte.

### W1 : deux liquides simultanés

Introduire eau et carburant modèle distincts, en présence du gaz. Les fractions
doivent former une partition cohérente de l’espace fluide disponible ; plusieurs
clamps indépendants ne suffisent pas. Définir densité, viscosité, traitement de
l’interface et fermeture de mélange. Commencer par une paire immiscible
simplifiée ; alcool miscible, dissolution et émulsions sont différés.

Les cas à vérifier comprennent deux couches au repos, versement d’eau dans du
carburant et débordement. Ne pas confondre disparition de fuel de l’écran et
consommation : le fuel déplacé ou sorti doit rester dans le bilan.

### E1 : extinction et réallumage

Le refroidissement et les transferts avec l’eau peuvent réduire ou arrêter la
réaction selon l’état et le matériau. Définir quels mécanismes sont actifs :
échanges thermiques, évaporation de l’eau, transport des vapeurs et déplacement
du carburant. Les effets absents restent explicitement exclus du verdict.

Prévoir deux scénarios : extinction obtenue dans les conditions fixées, et
apport d’eau insuffisant ou mal localisé qui ne l’obtient pas. Le carburant
restant doit pouvoir être distingué d’un stock consommé, et un scénario de
réallumage doit vérifier cette distinction. Le produit ne garantit pas que
l’eau éteint tout carburant dans toutes les configurations.

## 7. P1 — interaction, scènes et matières

Le document 2D est introduit dès A1 : domaine, profondeur, obstacles, sources,
matières, paramètres et conditions initiales. P1 le complète avec les usages
du scénario final. Son identifiant est `flame-lab-2d-scene`, son schéma courant
est v2 et il ne réinterprète pas le format 3D. `thermalMode` choisit `cold` ou
`reactive-v1` ; ce second mode reste expérimental avant validation GPU.

Distinguer sauvegarde logique et snapshot des champs dynamiques. Le premier
recrée les conditions initiales ; le second reprend les quantités présentes.
Si la reprise exacte est livrée, versionner le layout, borner les allocations,
vérifier les checksums et garantir qu’un import ancien ne remplace pas une
opération plus récente. Les snapshots restent déclenchés par l’utilisateur.

Outils initiaux : sélectionner, verser, allumer, pause/pas/reset. Le choix Eau
ou Carburant est visible avant le geste, avec taille et débit bornés. Les
réglages numériques restent séparés des outils courants. Les quantités exactes
sur GPU sont rendues directement ou consultées par diagnostic explicite ; un
compteur CPU estimé ne doit pas être étiqueté comme une mesure intégrée.

Le catalogue initial comporte deux matières. Les presets futurs modifient des
propriétés définies et testées ; les variations de couleur seules restent des
styles de rendu. L’export, le clavier, le focus et les gestes interrompus font
partie du contrat d’interaction.

## 8. Gates et mesures proposées

**Les seuils ci-dessous sont des cibles de départ, pas des résultats obtenus.**
Astra/Sol les figent avec les fixtures et normalisations dans A1, avant de juger
le GPU. Tout changement ultérieur est motivé et versionné, avec conservation des
échecs précédents. Exécuter au moins deux résolutions et deux pas de temps pour
les cas numériques pertinents.

| Cas | Critère candidat |
|---|---|
| Bac froid fermé, 60 s simulées | `abs(M(t) − M0) / M0 ≤ 0,1 %`, avec `M0 > 0` ; quantités finies et non négatives ; fuite solide mesurée séparément |
| Versement avec débordement | `abs(M(t) − M0 − Min + Mout) / max(M0 + Min, Mfloor) ≤ 0,5 %` ; `Mfloor` fixé dans la fixture |
| Fraction de phase | Bornes et somme des fractions contrôlées avec tolérance liée au format ; corrections numériques comptabilisées |
| Hydrostatique | Pression et vitesse parasite comparées à la solution au repos ; erreur décroissante au raffinement dans la plage étudiée |
| Évaporation prescrite | Erreur liquide perdu − vapeur créée ≤ 0,1 % de la masse transférée ; tolérance absolue explicite près de zéro |
| Énergie, fixture fermée | `abs(résidu) ≤ εabs + 0,01 Eref` ; énergie de référence physique et tolérance absolue fixées par fixture, indépendantes du zéro d’enthalpie |
| Réacteur fermé réduit | Réactifs non négatifs ; invariants du mécanisme conservés ; chaleur liée à la masse réellement brûlée |
| Extinction opérationnelle du modèle | Puissance de réaction sous le seuil absolu de la fixture ET sous 1 % de la moyenne pré-intervention définie, durant 2 s simulées ; masses restantes enregistrées |
| Pause / reset / restore | Aucun débit après annulation ; pas d’état GPU ancien réactivé ; snapshot corrompu refusé avant mutation |
| GPU et navigateur | Build, appareil, résolution, sous-pas, mémoire et p50/p95/p99 consignés ; aucun device lost sur la campagne définie |

Les fractions à proximité des interfaces, la positivité et les bilans ne sont
pas corrigés silencieusement pour réussir les seuils. Toute matière retirée par
un limiteur est comptée ; une correction importante bloque la gate.

Un bilan de combustible peut s’écrire :

```text
fuel initial + fuel introduit
  = fuel liquide + fuel vapeur + fuel consommé cumulé + fuel sorti
```

`fuel consommé` désigne la masse de combustible réagie, pas la masse totale des
produits, qui comprend aussi l’oxygène. Le bilan d’eau distingue eau introduite
et eau éventuellement produite par la réaction. Chaque bilan utilise la même
durée réellement intégrée et les mêmes frontières.

Le bilan énergétique comprend énergie initiale, échanges, sorties et pertes
déclarées. La chaleur chimique est une source si l’énergie chimique du combustible
n’est pas incluse dans l’état suivi. Le zéro d’enthalpie et l’énergie ambiante ne
doivent pas artificiellement réduire l’erreur relative sur les transferts.

### Budget interactif

Cible produit initiale : viser 60 Hz sur un appareil de référence à désigner,
avec marge pour l’interface. **Aucun SLA ni nombre de particules/cellules n’est
promis avant A1/L1.** Mesurer profils 128², 256² et 512² si les budgets le
permettent, temps GPU par famille de passes, mémoire et saturation des files.
Comparer cinq fenêtres de 20 s après warmup, puis une séance de 10 min pour la
stabilité. Capturer la cadence rAF réelle et le temps simulé, sans masquer un
ralentissement de la physique derrière de bons FPS.

La matrice de livraison comprend les navigateurs WebGPU retenus sur ce Mac et
Windows/Chrome/Edge/NVIDIA lorsqu’un appareil est disponible. Toute plateforme
non exécutée reste marquée non validée. Les certificats Volume3D historiques
ne sont pas transférés à Planar2D. Les campagnes GPU s’exécutent séquentiellement.

## 9. Invariants, risques et rollback

- Un seul GPUDevice actif, ressources GPU hors React state, lifecycle explicite.
- Aucune lecture des champs GPU vers le CPU par frame. Diagnostics de masse,
  énergie et état déclenchés explicitement ; timestamps facultatifs selon le
  contrat existant.
- Mémoire et files bornées ; sources saturées traitées de manière visible et
  comptabilisées.
- Pas de données anciennes réinterprétées silencieusement après une migration.
- Une tranche par intention : intégration interne, transport, thermique, réaction,
  multiphase, rendu ; aucun port Slang 3D mélangé à ce chantier.
- Mode gaz historique et mode liquide froid accessibles comme références
  pendant le développement ; activation des nouveaux chemins réversible.

| Risque principal | Réponse |
|---|---|
| Intégration accidentelle des extractions abandonnées | Conserver les essais hors runtime et préserver le worktree original |
| Régression des modules partagés | Contrôles 2D/3D ciblés, interfaces typées et lifecycle explicite |
| Divergence entre temps CPU et GPU | Horloge effective commune dès A1 |
| Liquide qui fuit ou se crée | Transport conservatif et diagnostics indépendants du rendu |
| Instabilité aux rapports de densité et changements de phase | Cas simples, convergence, opérateurs validés ; ne pas masquer par clamps |
| Eau qui efface simplement le feu | Critère de réaction, budgets thermiques, stock restant et cas de réallumage |
| Apparence obtenue avant bilan fiable | Captures et mesures examinées séparément |
| Emprunt de code sans droits/provenance clairs | Étude uniquement jusqu’à audit de la révision concernée |
| Portly indisponible | Diagnostiquer le gestionnaire avant les démos ; signaler la gate runtime bloquée |

## 10. Prompts de reprise

### Sol — commencer par I1

> Lis cette roadmap révisée, AGENTS.md et le worktree. Conserve 2D et 3D dans
> le dépôt commun, leur shell et leurs modules partagés. N’intègre pas les
> suppressions des extractions abandonnées. Prépare l’API du module liquide,
> son lifecycle et un chemin réversible, sans modifier la physique Volume3D.
> Préserve scènes, contrôles, diagnostics, changement de mode et ressources.

### Astra — commencer par A1

> À partir de l’état de l’art et du code Planar2D existant dans le projet commun, formalise unités,
> profondeur 2D, horloge effective GPU, bilans et opérateurs nécessaires au bac.
> Compare VOF/PLIC et un PIC/FLIP minimal sur les fixtures définies. Distingue
> interface, masse, énergie, source de divergence et approximations. Arrête une
> architecture et des tolérances avant l’intégration GPU, avec oracle CPU et
> critères d’échec. Ne présente aucun résultat scientifique ou GPU non mesuré.

### Sol — intégration d’un lot validé par Astra

> Implémente uniquement le lot et les contrats numériques approuvés. Respecte
> les ressources bornées, l’horloge effective et l’absence de readback de champs
> par frame. Ajoute les tests comportementaux nécessaires et un diagnostic
> explicitement déclenché. Documente dispatches, budget mémoire, migration et
> rollback ; soumets les opérateurs et bilans modifiés à Astra.

### Grok — relais documentaire optionnel G1/G2/G3

> Travaille uniquement à partir des commandes, schémas, valeurs approuvées et
> résultats fournis. Prépare les guides et descriptions de scènes ou rapporte
> des observations reproductibles. Ne modifie pas les shaders, formats,
> seuils ou valeurs physiques. Sépare résultat observé, attente et limite.
> Remets le diff documentaire ou le rapport à Sol pour revue.

## 11. État constaté le 25 septembre 2026

- Recherche web/GitHub/science/social et analyses Astra/Sol : réalisées.
- Sauvegarde source/historique et checkpoint : réalisés ; original préservé.
- Validation initiale du projet : réussie via Portly `tmp_16aaa48d` avant les travaux.
- Ouverture de référence Chrome WebGPU : modes 2D et 3D prêts ; aucune mesure de performance déduite.
- Séparation en deux applications/dépôts : **annulée** ; essais locaux non intégrés, aucun nouveau dépôt GitHub.
- Oracles numériques CPU : 20 cas réussis (`tmp_5e875884`) pour le candidat MAC/VOF à flux PLIC bornés ; cela ne valide pas sa précision f32 ni sa convergence GPU.
- Format logique liquide v2 : `thermalMode: cold` par défaut, migration v1 vers froid, import/export du document logique sans restauration des champs. Les commandes eau/carburant/allumeur sont bornées ; l'allumeur n'est exposé que dans le modèle réactif expérimental.
- Interface : choix Flamme/Liquides dans Planar2D, eau et carburant, rayon et débit, pause/pas/reset, cible clavier, import/export logique et bilans sur demande ; les modes 2D/3D restent dans le shell et le dépôt communs. Changer de modèle, grille ou scène recrée les champs explicitement.
- Build commun antérieur au port thermique : réussi via Portly `tmp_07ba419c`. Validation projet antérieure : réussie via `tmp_e9e9d7de`. Le typecheck de l'intégration UI thermique a réussi via `tmp_0e765ad2`. Ces contrôles ne prouvent pas la physique GPU thermique.
- L'échec initial de pression au bac vide a été conservé comme diagnostic historique. Trois campagnes Chrome **froides** ultérieures après warm-start PCG ont réussi : [128 × 96 eau](../artifacts/liquids/browser-128-warm-start/report.json) (72/72 checks, 224 pas, 0,613823 s), [64 × 48 eau](../artifacts/liquids/browser-64-warm-start/report.json) (72/72, 123 pas, 0,671442 s), [64 × 48 eau + carburant et transitions 2D/3D](../artifacts/liquids/browser-64-both-switches/report.json) (74/74, 246 pas, 1,209593 s). `flag=0`, pas d'arrêt, solides secs et pause stable aux checkpoints. Les trois rapports enregistrent le même SHA de sources au début et à la fin ; voir le [détail des bilans et seuils](./LIQUID_BROWSER_VALIDATION.md).
- Performance observée uniquement sur ces courts passages Chrome : rAF médian/p95 de 75,4/82,9 ms à 128 × 96, 16,7/18,3 ms à 64 × 48 eau, 16,7/18,2 ms à 64 × 48 avec deux matières. Ces intervalles de présentation ne sont ni des timestamps GPU ni une garantie de cadence ou une comparaison à temps physique égal.
- [Campagne d'interactions 64 × 48](../artifacts/liquids/browser-64-interactions/report.json) réussie en Chrome headless : 76/76 checks pour pause, pas unique, cible clavier, rayon, annulation de geste, imports et reset. Ce parcours court ne valide pas le repos de longue durée.
- Port thermique GPU et interface « Chaleur et combustion » intégrés comme **expérimentaux**. Un [smoke thermique 64 × 48](../artifacts/liquids/browser-64-thermal-headless/report.json) réussit 82/82 checks, compile et verse de l'eau à 293,15 K pendant 0,222943 s simulée ; `burnedFuel`, évaporation et énergie d'allumeur sont nuls. Il ne valide aucune réaction ni extinction. Les bilans de combustion, la conservation longue, l'extinction et le réallumage restent des gates ouvertes.
- [Premier essai de repos froid 64 × 48 sur 60 s visées](../artifacts/liquids/browser-64-rest-60s/report.json) : **NO-GO historique**, `ok: false`, `flag = 35`, `halt = true` dès le premier checkpoint à 25 pas / 0,208333 s ; dépassement de fraction `1,0728836 × 10⁻⁶` pour une borne `10⁻⁶`. Cet essai ne prouve ni repos sur 60 s ni comportement hydrostatique.
- [Reprise après correction du flux final, bac froid 64 × 48](../artifacts/liquids/browser-64-rest-flux-repair/report.json) : **425/425 contrôles**, `flag = 0`, 7 207 pas / 60,063923 s ; dérive du volume d'eau présent `−0,264862 mL` sur 14,84375 L initiaux, aucune fraction ou occupation solide hors borne aux checkpoints. La vitesse de face maximale observée est 0,008492 m/s, sans critère hydrostatique accepté. Ce résultat borne la masse et les fractions pour cette fixture, pas la flamme ou les autres grilles.
- [Smoke des forces thermiques passives 64 × 48](../artifacts/liquids/browser-64-thermal-force-passive/report.json) : **82/82 checks** en Chrome headless, 27 pas / 0,221626 s, eau à 293,15 K, `flag = 0`. Ce succès couvre la compilation et l'eau ambiante en mode réactif, sans combustion, évaporation ni allumage ; il ne préjuge pas de la chauffe réactive.
- [Première chauffe réactive 64 × 48](../artifacts/liquids/browser-64-thermal-heating-first/report.json) (`tmp_271d255e`) et [replay instrumenté](../artifacts/liquids/browser-64-thermal-heating-diagnostic/report.json) (`tmp_04bb2fba`) : **NO-GO** à 210 pas / 1,550766 s, `flag = 1027`, `halt = true`. Le replay localise le premier refus rapporté à la validation thermique finale (`stage = 5`, `reason = 203`) : oxygène gazeux `GO = −7,105427 × 10⁻¹⁵ kg` dans la cellule 352, sous la borne zéro. Les snapshots bruts et sources avant essai sont archivés. La [revue du défaut thermique](../scripts/liquids/reference/THERMAL_FAILURE_REVIEW.md) distingue des traces de carburant à très haute température sans démontrer leur rôle causal dans ce refus. Ni combustion stable ni extinction ne sont validées.
- [Reprise thermique après correction d'enthalpie](../artifacts/liquids/browser-64-thermal-enthalpy-repair/report.json) (`tmp_510b8050`) : **171/171 contrôles**, `flag = 0`, 486 pas / 2,794386 s, bilans masse/énergie et pause vérifiés. Carburant consommé : 196,4 mg cumulés, dont 116,1 mg pendant 1,076 s après l'arrêt de l'allumeur. Le snapshot chauffé garde une trace de carburant à 45 980 K et le maximum historique atteint 62 311 K ; la correction du transport d'énergie et les campagnes étendues restent nécessaires. Les gates combustion stable, extinction et réallumage n'étaient pas activées dans le script.
- [Chauffe après correction thermique spécifique](../artifacts/liquids/browser-64-thermal-ftz-guard/report.json) (`tmp_701518e1`) : **171/171 contrôles**, maximum historique ≈ 2 056 K. Sur cette source, [eau](../artifacts/liquids/browser-64-water-suppression-first/report.json) (`tmp_63029419`, 289/289) et [témoin sans eau](../artifacts/liquids/browser-64-water-free-control/report.json) (`tmp_0baf1e9a`, 288/288) passent ; leur [comparaison](../artifacts/liquids/water-control-first-comparison.json) (`tmp_a0ea3786`, 17/17) confirme le même état avant intervention. L'extinction du modèle réduit est observée avec **78,67 %** du carburant liquide initial encore présent, sans revendication de feu réel calibré ni de convergence à temps égal.
- Après ajout d'un échange thermique borné, [eau finale](../artifacts/liquids/browser-64-water-suppression-final/report.json) (`tmp_8dbe907e`, 289/289) et [témoin final](../artifacts/liquids/browser-64-water-free-control-final/report.json) (`tmp_5d2618eb`, 288/288) passent chacun. Leur [comparaison exacte](../artifacts/liquids/water-control-final-comparison.json) (`tmp_d380d27c`) est **NO-GO**, 8/9 contrôles : horloge et champs avant intervention divergents malgré les mêmes budgets rAF natifs. La preuve appariée précédente ne se transfère pas à cette source.
- Build, `validate:project` et typecheck : **PASS** via Portly `tmp_3ebf0179`. Le [dernier essai d'interactions](../artifacts/liquids/browser-64-interactions-final/report.json) (`tmp_f3754a5c`) est **NO-GO**, 75/76 contrôles, arrêt avant reset à `CFL = 0,453019 > 0,45` (`flag = 131`). Calcul du pas en correction ; aucune validation globale de la source finale.

## 12. Cible visuelle Fire-X et relais Grok

Demande utilisateur du 25 septembre : poursuivre avec Grok et se rapprocher
visuellement de [Fire-X](https://helgewrede.github.io/firex/). Le relais Grok
Expert porte d’abord sur le pilotage reproductible des campagnes eau/témoin ;
le diagnostic reçu identifie les courses reprise React / commandes / rAF.
Le correctif revu est intégré : interactions 126/126, eau 294/294 et comparaison
eau/témoin 18/18 réussissent ; voir LIQUID_BROWSER_VALIDATION.md.

### Écart observé

La capture `browser-64-water-suppression-final/heated.png` présente une flamme
sur quelques cellules avec frontières de grille visibles. `liquidRenderWgsl`
échantillonne une cellule par pixel, ajoute une teinte orange des produits
chauds et une teinte de vapeur : c’est un affichage de diagnostic. Le filtrage
seul ne créera ni les détails ni les mouvements absents des champs simulés.

L’[article Fire-X, section 5](https://helgewrede.github.io/firex/data/FireXExtinguishingFireWithStoichiometricHeatRelease.pdf)
décrit émission thermique et chimiluminescence, absorption par les résidus,
diffusion/ombres dans les volumes, bloom pour les rendus sans path tracing,
et path tracing pour les scènes complexes. Cela fournit des axes de travail,
pas une garantie de parité dans un laboratoire WebGPU 2D.

### Lots proposés après l’appariement des campagnes

1. **Rendu 2D continu** : mode visuel distinct du diagnostic, reconstruction
   lisse des champs, exposition et couleur contrôlées, halo modéré ; mêmes
   champs et bilans avant/après, sans modifier la chimie pour embellir l’image.
2. **Forme et mouvement** : cadrage et résolution effective du panache, coût
   GPU mesuré ; revoir ensuite le transport/dynamique pour les langues de feu
   et tourbillons. Une hausse de résolution n’est pas encore garantie viable.
3. **Fumée et vapeur** : représentation cohérente avec les espèces disponibles.
   Le modèle actuel ne suit pas de suie dédiée ; une extension physique serait
   un lot séparé avec bilan et validation, jamais une suie prétendument mesurée.
4. **Interactions visibles** : baisse de luminosité avec la réaction, vapeur
   lors du refroidissement, diminution du stock fini, comparaison au témoin.

Comparer les captures/animations sur trois scènes simples (bac allumé,
combustion sans allumeur, ajout d’eau), à cadrage et temps simulé documentés.
Distinguer ressemblance visuelle, stabilité numérique et validation physique.
L’objectif est une apparence inspirée de Fire-X en 2D ; reproduire ses scènes
3D détaillées et son rendu path-tracé demanderait une autre étape.

### Revue de la proposition visuelle Grok

La proposition reçue confirme l’intérêt d’une reconstruction continue, d’un
composite émission/absorption, d’une exposition HDR et d’un bloom limité.
Ces idées restent à implémenter et à mesurer. Aucun résultat visuel amélioré
n’est revendiqué à ce stade.

Deux corrections de cadrage sont retenues avant implémentation : les produits
gazeux ne doivent pas être assimilés automatiquement à de la suie, et la
vapeur gazeuse ne prouve pas à elle seule la présence de gouttelettes visibles.
Tout voile artistique dérivé de ces champs sera identifié comme approximation
visuelle. Les bilans globaux lus aux checkpoints ne piloteront jamais le
rendu par frame. Le bleu éventuel sera un proxy visuel explicitement nommé,
pas une simulation des radicaux chimiques absents.

### Tranche visuelle du 26 septembre

Le cœur GPU Visuel/Diagnostic est intégré ; voir le [contrat, la notice et le protocole](./LIQUID_VISUAL_RENDERING.md). Les shaders de calcul restent inchangés. Grok Expert a fourni la documentation, revue et intégrée par Codex ; légendes, planches et scénarios complémentaires lui sont confiés. La série complète de captures et la mesure du coût GPU restent à réaliser.

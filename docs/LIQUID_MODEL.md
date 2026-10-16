# Modèle liquide 2D — contrat A1 et oracles thermiques T1/F1

Date : 2026-09-25. Périmètre : oracles CPU autonomes, sans modification du runtime
original. Statut : **choix de candidat provisoire, A1 partiellement étayé ; aucune
gate GPU ni livraison L1–E1 validée par cet ADR**. La séparation des applications
a été annulée : la cible est un module liquide dans le **monolithe**, partageant
le GPUDevice du backend actif. Le nom historique du dossier d'artefacts ne change
pas cette décision. Les sources versionnables sont dans
`scripts/liquids/reference/`. Les nouvelles sorties sont exclusivement dans
`artifacts/liquids/reference-results.json`, `reference-dynamic-results.json` et
`reference-thermal-results.json`. Les essais ayant échoué sont
conservés séparément, avec empreintes du code et seuils.

## Décision et limites

Retenir comme candidat **MAC à densité variable + fractions volumiques sur grille**.
L'opérateur couplé retenu pour poursuivre les essais est VOF à flux géométriques
PLIC, avec correction conservative bornée par les capacités eau/carburant/air.
Son identifiant est `mixture-incompressible-vof-bounded-plic-v1`.
Le transport donneur seul
`mixture-incompressible-vof-donor-v1` reste la référence de comparaison.
La reconstruction PLIC porte sur **la fraction liquide totale** ; les parts
eau/fuel du donneur divisent ensuite le flux. L'interface interne n'a pas deux
reconstructions géométriques. Cette variante passe les quatre petites fixtures
dynamiques décrites ci-dessous ; sa convergence et sa fidélité physique globale
restent à établir. Les modes donneur et correction centrée restent comparables
via l'option `transport` de `advanceBasin`.

Le test du jet avait fixé au moins 50 % de la dose dans la zone basse à 1,25s.
Donneur seul : 32,98 %, échec conservé. Correction centrée bornée : 44,68 %,
échec conservé. Flux géométriques bornés : **99,987 %**, sans modifier ce seuil.
Le dernier cas contient 20 cellules mixtes, au lieu de 242 avec la correction
centrée ; il conserve les 0,75 L versés, moins les sorties comptabilisées.
Cela justifie le candidat pour poursuivre L1, pas une certification de liquide.

La projection mélange traite toutes les cellules non solides, air compris :
elle fournit directement une vitesse cohérente de part et d'autre de la surface.
Une projection limitée aux cellules liquides, suivie du transport sur tout le
domaine, échoue à satisfaire l'hypothèse de divergence du transport. L'oracle
`projectLiquid(mode: 'liquid')` reste utile pour les tests de surface alignée ;
le couplage emploie `mode: 'mixture'`.

PIC/FLIP conserve naturellement les masses portées par les particules. Nos tests
de transfert montrent sa dissipation réglable, pas son échec comme solveur.
Une injection à parcelles de masse fixe exige toutefois un reliquat explicite :
le petit essai laisse 11,11 % de la dose dans ce réservoir. Des masses variables
résolvent ce problème mais ajoutent des choix de reconstruction/transfert.
Le choix VOF est motivé par l'inventaire à deux phases et le couplage thermique
local, ainsi que l'absence de binning/reseeding dans le chemin GPU. Il ne repose
sur aucune comparaison de performance GPU. Le prototype PIC/FLIP est limité
au transfert linéaire 1D et à l'advection 2D prescrite ; il ne constitue pas un
solveur concurrent complet avec pression et surface libre.

## Contrat de quantités

Monde plan : mètres, secondes simulées, kg, joules, kelvins, pression en Pa.
Profondeur effective `b = 0.1 m`, stockée dans la scène, jamais liée au zoom.
La grille proposée par le document de scène est `2 × 1.5 m`, `128 × 96`, donc
`dx = dy = 0.015625 m`. Un volume cellule vaut `V = dx dy b` ;
`1 L = 1e-3 m³`. Un débit d'outil est en L/s et la masse acceptée est
`rho × Q_L/s × 1e-3 × dt_effectif`. Les petites fixtures CPU peuvent utiliser
une autre grille explicitement consignée.

Champs liquides : `alphaW, alphaF`, deux énergies sensibles `EW, EF`.
`0 <= alphaW`, `0 <= alphaF`, `alphaW+alphaF <= 1`, à l'erreur numérique mesurée
près. L'air occupe `alphaG = 1-alphaW-alphaF`. Deux fractions dans une cellule
signifient une interface non résolue ; elles ne constituent pas un modèle de
miscibilité moléculaire. Pas de dissolution, émulsion, mouillage, tension de
surface ni film sous-maille. L'interface eau/fuel diffuse numériquement.

Paramètres du carburant **modèle**, sans revendication essence/alcool calibré :

| Quantité | Eau | Carburant |
|---|---:|---:|
| Densité liquide kg/m³ | 1000 | 750 |
| Capacité thermique J/(kg K) | 4180 | 2200 |
| Coût latent J/kg | 2 260 000 | 300 000 |

Densité de l'air mécanique : `1.2 kg/m³`. Référence énergétique :
`Tref = 293.15 K`. Chaleur chimique du fuel **liquide**, `Q = 30 MJ/kg`.
Besoin en oxygène du modèle `s = 3 kg O₂/kg fuel`. Ces constantes font partie
du modèle versionné ; les modifier impose de réexécuter les oracles concernés.

## Horloge, commandes et transactions

Un sous-pas possède un unique `dt_effectif`, utilisé par toutes les sources,
flux, réactions et compteurs. L'ancien `inject-mac` précédant le calcul CFL
n'est pas un ordre admissible pour le stock fini. Pas de plancher positif de dt.
Pause donne exactement zéro injection, zéro réaction et zéro temps intégré.

`r = max(|u|/dx + |v|/dy)` ; `a` borne les accélérations divisées par les
dimensions de maille. Choisir le pas satisfaisant `r dt + a dt² <= 0.45`,
`dt <= 1/120 s`, et le plafond diffusif si activé. L'oracle utilise la racine
positive calculée sans soustraction instable. Le dt demandé n'est jamais
publié comme temps physique si le CFL l'a réduit.

Le CPU de référence travaille par transaction : copie de l'état, injection,
forces, projection, contrôle du CFL projeté, transport puis commit. Au maximum
huit réductions/reprises du pas ; aucun transfert ni horloge n'est compté pour
une tentative rejetée. Ce protocole CPU **ne doit pas être porté comme huit
readbacks GPU par sous-pas**.

GPU proposé : quatre sous-pas par frame au plus, chacun avec CFL/réductions,
passes et commit conditionnel sur GPU. Le buffer temps contient `dt`, cumul
simulé compensé, compteur de pas et drapeaux de validité. Un dépassement après
projection ou une fraction hors seuil invalide le sous-pas et conserve le
dernier état complet. Le rendu peut lire ce drapeau pour afficher une erreur.
Lecture CPU seulement au diagnostic utilisateur. Un mécanisme GPU de retry
borné peut venir ensuite ; il n'est pas implémenté ici. Échec visible plutôt
qu'accumulation infinie de temps demandé ou perte silencieuse de dose.

Maximum 32 commandes actives, identifiant/génération, matériau, position, largeur,
débit ou puissance. Le dernier état d'une commande tenue remplace le précédent.
Un événement pointeur ne constitue pas une dose. Pause, perte de focus,
`pointercancel`, reset et restauration vident les commandes ; aucune file de
doses n'est rattrapée à la reprise. Une cellule pleine refuse le volume, compté
dans `rejected`, sans le convertir en injection. `accepted + rejected = requested`.
L'injection interne de cet oracle remplace le même volume d'air :
`displacedAirKg` le documente. Un véritable inlet à débit normal imposé est une
extension ; ne pas prétendre que le mélange total est conservé pendant cette
source sans compter ce réservoir d'air déplacé.

## Pression et vitesse

Le mélange mécanique est incompressible avec
`rho_i = alphaW rhoW + alphaF rhoF + alphaG rhoG`.
Il ne représente pas une pression thermodynamique ni un gaz low-Mach.
Une seule vitesse MAC est partagée par les phases dans la cellule.
La gravité est intégrée sur les faces ; les sources de jet apportent une
quantité de mouvement externe. Son énergie mécanique n'est pas fermée par le
prototype : advection semi-lagrangienne du momentum, donc dissipation.

Projection : `u_new = u_star - dt beta_face grad(p)`,
`A p = -div(u_star)/dt`, `A = -div(beta_face grad)`.
À une face intérieure `beta = 2/(rho_left+rho_right)`.
Les mêmes coefficients et distances construisent A et corrigent la vitesse.
Une face solide a un flux normal nul et une condition de pression Neumann.
Le haut ouvert impose `p=0` à la face : distance demi-maille depuis le centre.
Dans le mode liquide seul, la séparation air/liquide est aussi supposée sur
la face (theta=.5), ce qui n'est pas une surface sous-maille exacte.

L'oracle utilise PCG avec préconditionnement diagonal. Une composante fermée
est refusée par défaut. Avec `sealedGauge: 'pin'`, son RHS est contrôlé pour
compatibilité, seule la moyenne d'arrondi admissible est retirée et enregistrée,
et un centre est fixé à p=0. La masse n'est pas corrigée par cette jauge.
Ne pas reprendre le multigrille à coefficients constants du gaz inchangé.
Le ratio eau/air ~833 impose une qualification de convergence sur GPU.

## Flux conservatifs et capacités

Une face est évaluée une fois, et sa valeur est utilisée avec signes opposés
dans les deux cellules. Pour matériau k et flux volumique normalisé `c_face`,
le flux bas ordre est `F_low,k = c_face alpha_upwind,k`.
Le gather cellule donne `alpha_new = alpha_old - somme_sortante(F)`.
En divergence nulle, avec somme des Courant sortants <=1, la mise à jour est
une combinaison convexe. Les matériaux et l'air gardent leur partition.
Les sorties ont un donneur intérieur, les entrées d'air ont zéro eau/fuel.
Chaque flux de frontière est cumulé dans `out`, distinct de l'évaporation.

Le correcteur borné construit un flux candidat centré avec correction temporelle
1D par face : `F_high = c[(a+b)/2 - c(b-a)/2]`. Cela n'en fait pas un PLIC ni
un schéma 2D d'ordre deux démontré. `deltaF = F_high-F_low` est limité après
la mise à jour bas ordre. Pour chaque cellule et chaque phase, additionner les
augmentations `P+` et diminutions `P-` proposées par les corrections de ses faces.
Fixer `R+ = min(1,(1-alpha_low)/P+)`, `R- = min(1,alpha_low/P-)`.
Le facteur d'une face est le minimum des facteurs adéquats de ses deux voisins,
pour **les trois phases**. La correction gaz est `-deltaFw-deltaFf`.
Un facteur unique corrige eau/fuel/gaz, préserve la partition et rend chaque
budget respecté par construction. Les énergies advectées devront réutiliser
ces flux de masse et leur limiteur, sans interpolation indépendante.

Dans le candidat géométrique final, `F_high` est remplacé par l'aire de
l'intersection du polygone PLIC avec la bande de largeur `|c_face|` adjacente à
la face sortante. La normale est l'opposé du gradient centré de la fraction
totale ; les voisins solides prolongent la valeur du donneur. Si le gradient
est indéterminé (`|n| < 1e-10` dans l'oracle), employer le flux donneur pour
préserver un mélange uniforme. La fraction est reconstruite en 48 bissections
en f64 ; cette implémentation CPU n'est pas un budget GPU acceptable prouvé.
Réutiliser une reconstruction par cellule et mesurer une inversion géométrique
f32 bornée constitue un travail GPU restant. Les flux aux frontières restent
donneurs, sans correction qui inventerait du liquide dans l'air entrant.

Pour éviter une annulation arrondie négative, le facteur de face réserve
`64*epsilon` de son amplitude. Ce retrait porte sur l'anti-diffusion de la
face, **jamais sur les masses des cellules** ; chaque paire conserve sa somme.
Diagnostics : nombre de faces corrigées/limitées et norme L1 des corrections.
Une erreur de fraction provoque un échec ; aucun clamp final ni remise à
l'échelle globale des masses.

La preuve de capacité suppose un état bas ordre valide. Un résidu de projection
GPU f32 peut violer cette hypothèse. Le protocole GPU doit donc contrôler
directement les minima/maxima et `dt*div` sur GPU avant commit. Tolérances GPU
proposées avant mesure : fractions dans `[-1e-6,1+1e-6]`, `max|dt div| <=1e-5`,
dérive de masse matière <=1e-4 relativement à initial+accepté après 10 s simulées.
Les écarts restent visibles dans les rapports ; ne pas modifier les masses
pour les cacher. Ces seuils sont **des critères d'échec à qualifier**, pas des
résultats ni la promesse qu'un nombre fixe de Jacobi suffira. Au-delà, arrêter
le commit et signaler l'échec. Le correcteur ne répare pas à lui seul une
projection divergente. Un limiteur supplémentaire des flux bas ordre serait
un opérateur distinct à prouver avant de revendiquer positivité stricte f32.

## Frontières et inventaires

Premier bac : rectangles statiques alignés grille, au moins une maille épaisse,
normales fermées exactement. Parois et sol du domaine fermés, haut atmosphérique.
Déborder d'un bac intérieur reste dans le domaine tant qu'une frontière ouverte
n'est pas franchie. Géométrie, grille et profondeur verrouillées pendant le
run ; reset explicite pour leur modification. Le zoom est exclusivement visuel.

Pour chacun des deux liquides :
`initial + accepté = présent + évaporé + sorti`.
Pour le fuel global : liquide + vapeur + fuel brûlé cumulé + fuel sorti.
Oxygène, produits, vapeur d'eau et air porteur sont des inventaires distincts.
Aucun réapprovisionnement local en oxygène. Les frontières ouvertes utilisent
des concentrations d'entrée ambiantes explicites et comptent les sorties.
L'air mécanique de l'oracle froid n'est pas encore l'inventaire gazeux réactif.

## Énergie, évaporation et réaction

`E_sensible = m cp (T-Tref)`, et non une température directement mélangée.
L'oracle thermique courant suppose `T >= Tref`; l'extension sous Tref demandera
des énergies signées et d'autres bornes de phase. Un flux d'énergie externe est
en W, intégré avec dt_effectif. La lumière et l'exposition n'entrent dans aucune
équation de consommation.

Évaporation prescrite : retirer `dm` du liquide, ajouter exactement `dm` à la
vapeur, transférer son énergie sensible spécifique `e`, débiter en plus `Lv dm`
au donneur. `dm <= min(stock, demande, E_liquide/(Lv+e))`. Le budget énergétique
se ferme en incluant le potentiel latent de la vapeur. Cette fonction est un
oracle énergétique, **pas une loi d'évaporation thermique validée**.

Convention de fermeture unique : énergie de formation liquide fuel `Q`,
vapeur fuel `Q+LvF`, vapeur d'eau `LvW`, autres espèces zéro dans le modèle.
Donc `E_total = somme(E_sensible) + Q*mFuelLiquide + (Q+LvF)*mFuelVapeur
+ LvW*mEauVapeur`. La réaction gazeuse retire `dm` de fuel, `s dm` d'O₂,
ajoute `(1+s)dm` de produits et libère `(Q+LvF)dm`. Ne pas libérer seulement
Q en perdant le potentiel latent lors de la disparition de la vapeur.

Le pas réaction exact local du modèle est
`dm = min(mF, mO/s, mF*(1-exp(-k dt)))` si T>=600K, zéro sinon.
Le seuil est celui d'un modèle réduit, pas l'ignition d'un vrai carburant.
L'échange de chaleur à capacités constantes utilise la solution exponentielle
à deux corps et conserve l'énergie. Le test eau froide arrête cette réaction
par refroidissement tout en gardant du fuel, puis la relance après réchauffement
prescrit. Il ne valide pas une extinction de nappe ni l'efficacité universelle
de l'eau. La fermeture d'évaporation de surface, la diffusion thermique et le
transport gazeux à masse finie restent à intégrer et tester séparément.

## Ressources GPU proposées, non allouées ici

Un device par backend, buffers hors React state, aucun champ relu par frame.
Tous les inventaires conservatifs en f32 (textures/storage buffers), jamais
RGBA16F pour la comptabilité. Le rendu peut lire une copie RGBA16F.

| Stockage ajouté | Octets approximatifs/cellule |
|---|---:|
| Liquides alphaW/alphaF/EW/EF ping-pong RGBA32 | 32 |
| Espèces gaz F/O/produits/vapeur eau ping-pong RGBA32 | 32 |
| Énergie gaz + air porteur ping-pong RG32 | 16 |
| MAC u/v ping-pong | 16 |
| Pression/rhs/résidu/direction/préconditionnement/scratch | 28 |
| Flux eau/fuel/énergies sur deux axes | 32 |
| Normales/interface | 16 |
| Solides | 4 |
| Réductions | 8 |
| Copie de rendu | 8 |
| Budgets de correction trois phases + facteurs | 48 |
| **Total ajouté indicatif** | **240** |

À 128×96 : ~2,81 MiB, hors arrondis de ressources et moteur existant.
Cap ajouté initial 32 MiB ; contrôler tailles réelles avant allocation.
La capacité RAM GPU finale est à mesurer avec le backend 2D du monolithe, pas à déduire
de ce tableau. Échec d'allocation explicite ; aucune baisse de résolution
silencieuse ni perte automatique de scène. Scratch et essais détruits dans un
finally ; annulation async et perte device conservent le document logique.

Dispatches proposés : préparation forces/CFL, réductions et gel dt ; injection
et classification ; advection momentum/forces ; pression variable et contrôle
résidu ; flux bas ordre et candidats ; gather bas ordre ; budgets correcteurs ;
facteurs de faces ; gather final et inventaires ; évaporation/échanges/réaction
(lots ultérieurs) ; validation et commit horloge ; composition. Pression et
réductions sont à budgéter séparément : ne pas annoncer un nombre de passes
ou une cadence GPU provenant des temps CPU.

## Validation et conditions de passage

`behavior.mjs` vérifie géométrie PLIC, transport prescrit, fuite obstacle,
frontières, horloge, injection, hydrostatique/projection et bilans thermiques.
`dynamic-behavior.mjs` vérifie le couplage gravité/projection/transport avec les
seuils fixés dans son fichier. Les JSON contiennent runtime, architecture,
durées CPU et SHA-256 des sources. Les durées ne sont pas des benchmarks GPU.

Résultats f64 observés sur grille 24×32, dx=dy=.015m, profondeur=.1m :

| Cas couplé | Observation |
|---|---|
| Eau 1,44L + fuel .72L au repos .25s | Vitesse max 3,50e-13m/s, zéro volume dans solides |
| Jet eau 1L/s pendant .75s, repos jusqu'à1.25s | .749900L zone basse ; centre de masse y=.062803m ; résidu masse ~1,63e-18m³ |
| Bac bas prérempli .72L eau + .75L fuel | .325416L hors du bac, restant dans domaine sauf sorties enregistrées ; stocks séparés conservés |
| Composante remplie fermée, impulsion interne | Une jauge explicite ; divergence max 9,42e-13s⁻¹ |

Le débordement est agité ; le centre global du fuel n'est pas au-dessus de
celui de l'eau dans ce test. Ne pas en déduire une stratification dynamique
immiscible validée. L'essai de repos montre seulement la stabilité de couches
initialement stratifiées. Le correcteur a d'abord échoué sur un résidu négatif
d'arrondi ; la réserve d'amplitude de face a résolu ce défaut, sans clamp des
masses. Le rapport de cet échec est également conservé.

Non exécutés : shader Slang/WGSL, précision f32, WebGPU navigateur, Windows/NVIDIA,
grille produit 128×96 dynamique prolongée, convergence spatiale/temporelle,
comparaison dynamique PIC/FLIP complète, convergence PLIC déformant multiphase, énergie
mécanique, tension superficielle, évaporation couplée au mouvement MAC,
scénario dynamique complet ignition/eau/extinction, device-loss/allocations GPU.

Les oracles CPU autorisent l'implémentation d'un candidat ; ils ne valident pas
les gates navigateur. Avant acceptation finale A1/L1 : masse/fractions/pression
qualifiées f32, bac au repos 10s, dose mesurée, jet, débordement, deux densités,
résolution x2 et dt/2 comparés, exports de diagnostics explicites, budget réel.
Rollback : basculer explicitement vers le mode froid de référence ou remettre
le document initial ; ne pas convertir sans annonce les champs dynamiques
entre modèles de transport. Aucun changement sérialisé du dépôt original.

Provenance : algèbre et code originaux pour cette tranche, aucune copie de code
tiers. Les sources de recherche déjà examinées restent dans
`docs/ETAT_ART_FLAMME_2D_2026_09_25.md` à la racine du dépôt source.

## T1/F1 — fermeture thermique spatiale CPU

Identifiant : `passive-gas-capacity-thermal-finite-fuel-v1`. L'oracle
`scripts/liquids/reference/thermo.mjs` fait évoluer des champs 2D de masse et
d'énergie sur une géométrie de liquide fixe, dont les fractions diminuent par
évaporation et augmentent par dose explicite. Il ne fait pas simultanément
avancer la quantité de mouvement du liquide. Ce couplage thermique spatial va
au-delà de l'échange à deux corps du premier oracle, mais ne valide pas le
scénario hydrodynamique complet eau/carburant/combustion.

Champs par cellule : alpha eau/fuel, deux énergies sensibles liquides ; masses
gazeuses fuel, O₂, produits, vapeur d'eau, air porteur inerte ; énergie sensible
gazeuse. `T = Tref + E/C`, avec C calculé depuis les masses et leurs capacités
thermiques. Tous les inventaires sont en kg et J par cellule, pas en intensité
graphique ou en concentration implicite. Les capacités gazeuses constantes du
modèle valent respectivement 2000, 918, 1500, 1860 et 1040 J/(kg K).

**Domaine imposé à la fermeture gazeuse.** Pour le volume gazeux disponible
`Vg = (1-alphaW-alphaF) dx dy depth`, le modèle impose à chaque pas :

- `mFuelVapour + mSteam <= 0.1 rhoAir Vg` ;
- `mGasTotal <= 1.1 rhoAir Vg`, avec rhoAir=1.2kg/m³ ;
- énergie et masses finies/non négatives, à la tolérance d'arrondi rapportée.

Ces limites sont appliquées à l'évaporation et au transport ; elles ne sont
pas seulement des avertissements. Une vapeur excédentaire reste dans le
liquide faute de capacité réceptrice. Le transport garde un facteur commun
par face pour toutes les espèces et l'énergie. Un limiteur de capacité réduit
les transferts entrants en tenant compte des sorties proposées ; au maximum
64 balayages CPU, puis échec explicite si les deux capacités ne sont pas
satisfaites. Il ne supprime pas de masse pour respecter la densité maximale.
La réaction conserve la masse gazeuse et diminue la vapeur combustible.

Le gaz peut être sous-dense par transport ; aucune loi d'état ne rétablit sa
pression. La mécanique froide garde rhoAir fixe. La température d'une flamme
viole l'hypothèse de faible variation `|T-Tref|/Tref << 1` d'un Boussinesq
strict. Ce système est donc nommé **gaz passif ventilé à capacité bornée**, pas
Boussinesq validé ni low-Mach. La limite de densité encadre les sources, sans
rendre cette approximation prédictive à haute température.

**Transport et frontières.** Le test applique une ventilation horizontale
prescrite et une vitesse verticale empirique bornée à2m/s dépendant de la
température. Les vitesses ne résultent pas d'une projection thermodynamique.
Les faces solides sont fermées. Une entrée ouverte apporte uniquement O₂ et
inerte aux fractions massiques .233 et .767, à Tref. Les sorties exportent
les cinq masses et leur énergie sensible/de formation. L'O₂ n'est jamais
relaxé localement. Un compartiment fermé garde son stock initial d'oxygène,
et la réaction s'arrête là où ce stock s'épuise.

**Surface et évaporation.** L'aire de contact liquide/gaz est estimée depuis
les voisins gazeux et une aire interne bornée dans une cellule partielle.
Les parts eau/fuel répartissent l'aire exposée. Un liquide recouvert de cellules
entièrement liquides n'a pas de surface gazeuse dans cette fermeture. Cette
approximation ne reconstruit pas deux interfaces immiscibles sous-maille.
La demande vaut `k_m A max(Tliq-Tonset,0) max(1-rhoVap/rhoSat,0) dt`.
Tonset vaut340K pour le fuel modèle et373.15K pour l'eau ; k_m vaut .002 et
.001kg/(m² s K), paramètres de modèle non calibrés. Les rhoSat de2 et.6kg/m³
définissent la pente de cette fermeture ; les caps gazeux plus stricts ci-dessus
restent toujours prioritaires. Ne pas interpréter rhoSat comme une autorisation
d'atteindre ces densités.

Après acceptation de dm par les receveurs, le liquide restant et la vapeur
produite partagent un excès de température
`theta=(Eliq-Lv*dm)/(cp_liq*mRestant+cp_vap*dm)`.
Le liquide conserve `cp_liq*mRestant*theta`, les receveurs gagnent
`cp_vap*dm*theta` ; Lv reste référencé à Tref. Cette répartition ferme le bilan
et reste finie lorsque mRestant tend vers zéro. L'ancienne fermeture imposant
la température donneuse initiale à la vapeur pouvait concentrer une énergie
finie dans une trace de fuel au-dessus de 1793,15 K ; elle est remplacée.
Limiter dm par le stock, la demande, les places gazeuses et l'énergie disponible
**au-dessus de Tonset**. La cellule restante ne refroidit donc pas sous Tonset
par un seul pas explicite d'évaporation. Il n'y a ni condensation ni transport
de chaleur latente non compté.

**Échanges et pertes.** Les contacts locaux et entre voisins échangent la
chaleur par la solution exponentielle à capacités constantes ; le même nombre
de joules est retiré d'un côté et ajouté de l'autre. Les conductivités eau/fuel/
gaz valent .6/.13/.03W/(m K). Le film liquide/gaz vaut200W/(m² K), le contact
liquide/liquide interne100W/(m² K). Ces paramètres peuvent expliquer un
refroidissement lent : ils ne sont pas ajustés pour forcer l'extinction.
En f32, le transfert signé q est vérifié fini puis borné par l'énergie de son
donneur avant d'appliquer le même −q/+q. Ce contrôle évite qu'un arrondi de
la solution exponentielle dépasse une petite réserve d'énergie. Il ne clampe
aucun stock final. Stage 10 / raisons 1100 et 1101 signalent respectivement
un transfert non fini ou une énergie source invalide, avec payload en joules.
Les deux faces avant/arrière de la profondeur effective perdent de la chaleur
vers Tref par un film2W/(m² K) et un rayonnement gris d'émissivité .15.
Les pertes sont bornées par l'énergie disponible et cumulées dans `heatLoss`.
Ce rayonnement est un puits vers l'ambiance, pas un solveur radiatif gaz/flamme.

**Allumeur et eau.** Un allumeur externe fournit une puissance entre0 et5000W,
répartie selon les capacités présentes dans son empreinte. Seule l'énergie
`P dt_effectif` effectivement distribuée entre dans le ledger. Une dose d'eau
porte sa masse et sa chaleur sensible ; elle évacue explicitement le gaz déplacé
et son enthalpie. Aucun bouton ne met directement la réaction ou le fuel à zéro.
Le drainage des tests retire la masse d'eau et son énergie dans un ledger de
sortie liquide. Il est une action explicite du scénario, jamais une opération
automatique servant à réussir le réallumage.

**Horloge et couplage futur.** Le pas thermique autonome est limité par son
CFL et1/120s. L'option `frozenDt` refuse, avant mutation, une durée commune
supérieure à cette limite. Pour intégrer avec le MAC, calculer le minimum des
contraintes mécaniques et thermiques avant les sources, puis fournir le même
dt gelé à tous les opérateurs. Un pas thermique réduit silencieusement après
le commit mécanique serait incorrect. Les tentatives doivent utiliser du
scratch et un commit commun dans l'intégration GPU ; l'oracle CPU est une suite
de mutations contrôlées, pas ce lifecycle GPU complet.

## Essais thermiques, résultats et contre-exemples

`thermo-behavior.mjs` exécute sept cas f64 : froid/pause/frontières, évaporation
thermique avec saturation des caps, chambre fermée sans O₂ ajouté, partage de
capacité entre vapeur eau et fuel, réserve fuel
finie, couverture d'eau statique puis drainage/réallumage, et bilan de déplacement
gazeux avec commande invalide. Grille8×10, dx=dy=.01m, profondeur.1m. Les JSON
donnent les résultats exacts de la dernière exécution et les SHA-256 des sources.

Les seuils sont relatifs à la masse/énergie entrées (1e-9 en f64). L'objectif
« réserve presque épuisée » est <1% de fuel total restant, pas un clamp à zéro.
Le compteur de fuel brûlé est distinct du fuel sorti sans brûler. L'extinction
du cas couvert exige une réaction sous1% de la seconde témoin, avec >20% du
fuel liquide initial conservé. Le réallumage exige >1mg brûlé après le drainage
et quatre secondes d'allumeur500W. Voir le rapport pour les valeurs mesurées.

**Contre-exemple conservé :** une dose de20mL dans la même empreinte réduit la
réaction mais ne l'éteint pas : environ46,6% du témoin à6s et48,1% à30s lors
des essais exploratoires archivés. Ni les coefficients ni le seuil1% n'ont été
abaissés. Le cas cible final demande40mL et remplit l'empreinte, avec un volume
accepté/rejeté calculé. Ce changement de scénario est explicite ; le résultat
porte sur le refroidissement **et le blocage de surface** par une couverture
fixe. Il ne prouve pas qu'une dose partielle ou l'eau sur un carburant flottant
éteigne un feu réel. Avec mécanique immiscible active, la couverture peut se
déplacer : E1 dynamique demeure non validée.

## Port thermique WGSL expérimental dans le slab

`src/liquids/shaders/LiquidThermalKernels.ts` exporte `THERMAL_FIELDS`,
`THERMAL_META`, `THERMAL_META_COUNT`, `THERMAL_ENTRIES`,
`THERMAL_POST_TRANSPORT`, `THERMAL_GAS_LIMIT_SWEEPS` et
`liquidThermalWgsl({ stride, fieldOffset, metaOffset, ambientK })`.
Le texte WGSL se concatène **après** `liquidComputeWgsl`. Il réutilise exactement
les trois bindings `slab`, `stateMeta`, `commands` et le GPUDevice actif.
Aucune texture thermique ou seconde instance de device n'est ajoutée.
Le port écrit dans un fichier séparé ; son existence ne prouve ni compilation
navigateur, ni exécution, ni parité de la flamme dynamique.

### Allocation et commandes

Allouer `THERMAL_FIELDS.length * stride` f32 après les champs froids. Les états
0/1/2 de `EW, EF, GF, GO, GP, GS, GN, EG` désignent engagé, après injection,
et candidat. Les unités sont J sensibles pour E et kg pour G ; EW/EF
n'incluent pas l'énergie chimique. Les cinq espèces sont fuel, oxygène,
produits, vapeur d'eau et air porteur inerte. `INITIAL_W_K` et `INITIAL_F_K` sont fournis séparément pour
chaque cellule au reset, puis `th_initialize` initialise les inventaires
et remet les metas thermiques à zéro. Pour plusieurs rectangles de même
matière partageant une cellule, leur température est pondérée par la fraction
volumique de chacun, donc par sa masse/capacité à densité et cp constants.
Une écriture « dernier rectangle gagnant » perdrait de l'énergie. Les phases
absentes utilisent la température ambiante ; le gaz initial utilise toujours
`ambientK` (défaut 293,15 K). Le modèle a maintenant 92 champs thermiques.
Le même ambientK gouverne les entrées d'air et les pertes vers l'ambiance ;
Tref reste la référence des joules sensibles. Une entrée ambiante chaude porte
son enthalpie dans `inEnergy`. Ce candidat n'accepte que T ≥ 293,15 K.

Réserver 50 mots meta après les 37 mots froids actuels : **348 octets utiles**,
soit 352 octets en arrondissant à 16. Les 27 premiers sont des ledgers cumulatifs f32, suivis des deux résidus du
pas, trois maxima thermiques et `gasLimiterActivations` (entier u32,
compteur de cellules limitées cumulé sur les sweeps). Les 17 derniers portent
le premier refus : stade/raison/cellule u32, valeur/borne f32 et douze valeurs
f32 de contexte de transport. Les clés exportées sont
normatives ; ne pas dupliquer leurs offsets dans un second tableau manuel.
Le reset remet les maxima et le compteur à zéro. Les inventaires globaux
courants se calculent lors des snapshots explicites depuis le slab.

Chaque commande conserve deux vec4 : `c=(type,x,y,radius)` et
`q=(litresPerSecond,normalisation,igniterWatts,temperatureK)`.
Eau et fuel exigent `q.w` fini, au moins Tref. L'allumeur est le type ≥ 1,5,
avec `q.z` dans [0,5000] W et une normalisation géométrique `q.y` calculée
sur les cellules non solides. Il distribue la puissance par poids spatial
puis par capacité locale. Une part visant une cellule sans capacité n'est
pas délivrée ; le ledger enregistre seulement les joules délivrés.
Cela diffère du test CPU historique, qui normalise globalement par capacité.

### Ordre des dispatches et transaction

1. Après `inject` froid : `th_prepare`. Rejouer les commandes dans le même
   ordre donne les joules des doses réellement acceptées. Le gaz déplacé
   sort proportionnellement avec ses cinq masses et son énergie totale,
   dans un ledger distinct des frontières advectives.
2. Après `gatherValidate` froid : `th_liquidSpecific`, `th_liquidFluxX/Y`, `th_donorBudget`,
   `th_gasFluxX/Y`.
3. Répéter exactement **64 fois** `th_gasBudget`, `th_limitGasX`,
   `th_limitGasY`, puis `th_gather`, `th_checkTransport`.
4. `th_ignite`, `th_heatLocal`, `th_heatX0/X1/Y0/Y1`. Les quatre couleurs
   évitent toute écriture concurrente sur un échange de face ; l'ordre
   diffère de la boucle séquentielle du premier oracle thermique.
5. `th_evapDemand`, `th_evapBudget`, `th_evapResolve`, `th_evapApply`, `th_reactLoss`.
6. `th_validate`, puis `th_balance` avec **une seule workgroup**.
   Toute anomalie pose le bit 1024 dans le flag froid et interdit les commits.
7. `th_commit`, commit froid, puis les deux ledgers ; `th_ledger` exige
   **une seule workgroup**. Le froid doit comptabiliser les kg évaporés
   divisés par leur densité dans un poste distinct du liquide sorti au bord.

Les autres passes utilisent la convention aplatie 8×8 du froid ; les passes
X/Y couvrent UN/VN, les passes cellule N. Le dt reste le dt froid gelé,
au maximum 1/120 s. Aucun retry CPU et aucun readback par sous-pas.
Il y a **216 dispatches thermiques par sous-pas**, dont 192 pour le limiteur,
et un dispatch d'initialisation au reset. `THERMAL_POST_TRANSPORT` contient déjà les 64 triples développés : ne pas
les répéter une seconde fois. Le nombre est un coût provisoire,
pas une promesse de performance. Le compteur d'activité aide à mesurer une
optimisation future sans supprimer les caps ; il ne prouve pas convergence.

### Flux, caps et précision

Les flux EW/EF prennent d'abord le flux liquide final signé et l'énergie
sensible par fraction de leur propre donneur. Le mode réactif borne maintenant
la somme des sorties de chaque phase au stock ancien ×(1−0,001), avec un
facteur commun aux deux flux de face. Les entrées ne financent plus les sorties
du donneur pendant ce pas. Cette correction conservative des flux modifie le
transport des traces ; le chemin froid reste inchangé. Le flux d'énergie est
évalué sous la forme `q*specific`, où une passe séparée `th_liquidSpecific`
matérialise E/alpha dans LIQUID_SPECIFIC_W/F. La frontière entre dispatches
empêche la remise en facteur en `q*E/alpha`, dont le produit intermédiaire
peut passer sous la plage f32 lorsque alpha est minuscule. Le simple
parenthésage n'a pas suffi lors du rejeu instrumenté sur Chrome/Metal.

L'ancien budget d'énergie seul est conservé comme contrôle : si son facteur
serait inférieur à 1 malgré le cap de masse, le pas est refusé (stage 9,
raison 1030+phase). Il ne corrige plus silencieusement le transport réactif.
Le ledger historique `limitedEnergyTransport` reste distinct d'une perte
physique et doit rester nul sur un pas réactif accepté. Le test MAC de
contre-courants à énergie seule est conservé explicitement comme cas historique,
pas comme preuve du nouveau transport.

Avant chaleur/réaction, `th_checkTransport` vérifie que E/alpha reste dans
l'enveloppe de la cellule donneuse et des voisins dont le flux final entre
effectivement. La marge relative est
`8*2^-23/max(0,001,(alphaAncienne-sorties)/alphaAncienne)` ; ici 2^-23 est
un ULP à 1, non le demi-ULP d'arrondi au plus proche. Une énergie positive
sans phase restante, une spécifique non finie ou une sortie de cette enveloppe
refuse le pas. Il n'y a ni limite Kelvin absolue ni clamp d'énergie.

La comparaison de l'enveloppe s'effectue en **joules** : bornes alphaCandidate
×spécifiqueMin/Max, plus la marge relative ci-dessus. Elle inclut désormais
une borne FTZ absolue explicite `16*2^-126 J + 9*2^-126*maxSpecific`.
Le premier terme vaut 1,88079096131566e-37 J ; le second convertit neuf
événements de FTZ de fraction en énergie via la spécifique amont en J/fraction.
Les seize événements énergie couvrent quatre lectures donneuses, quatre flux,
une lecture locale, quatre opérations gather, deux produits de bornes et
l'arithmétique finale de comparaison. Les neuf événements de fraction sont
quatre faces, la fraction ancienne et quatre opérations gather. Cette marge
ne modifie aucun stock/flux, ne crée aucune chaleur compensatrice et ne
relâche pas la positivité ni la règle d'énergie orpheline. Les payloads des
raisons 1000/1010 donnent maintenant valeur et limite en J. Le cas normal
1,73e-34 J remplacé par zéro reste refusé ; le vrai sous-normal 4,49e-39 J
peut être accepté à zéro au titre de cette seule précision numérique.

Le volume gazeux transféré par face vaut
`(u dt / dx - fluxWaterFinal - fluxFuelFinal) * cellVolume`, idem Y.
C'est le complément des flux finaux, y compris leur correction. Il traite
explicitement les volumes rendus libres par les liquides ; aucune cellule
n'est réinitialisée à l'air ambiant. Une cellule libérée sans flux gazeux
reste sous-dense, limite assumée de ce modèle passif sans loi d'état.
Seul le haut ouvert apporte O₂/inerte à `ambientK` ; côtés, fond et solides sont
fermés. Les cinq espèces et EG partagent toujours le même facteur de face.
Un budget donneur évite les stocks négatifs, puis les budgets récepteurs
imposent les caps de densité et de vapeur sur la géométrie candidate.
Les 64 sweeps sont bornés ; le contrôle final refuse une capacité non résolue.

La marge f32 des facteurs est 1e-6 et ne modifie que les flux partagés.
La tolérance de capacité absolue vaut `2e-6 * rhoAir * cellVolume` ; aucune
masse excédentaire n'est supprimée. Toute énergie ou masse négative est
refusée, y compris une fraction liquide légèrement négative tolérée par le
froid. Un flag thermique pendant une scène froide peut donc révéler une
incompatibilité de tolérance à résoudre, pas autoriser un clamp caché.
Le bilan global du pas utilise une réduction f32 : résidu masse ≤
`max(cellVolume*1e-5, masseEngagée*5e-5)`, énergie ≤
`max(1e-5 J, énergieTotaleEngagée*5e-5)`. Ces seuils f32 sont explicites et
provisoires ; les oracles f64 gardent leurs seuils 1e-9. Les pertes, sources,
frontières et changement d'énergie de formation sont comptés avant commit.

La fermeture d'évaporation rassemble **tous les donneurs des deux liquides**
avant de partager la place gazeuse. Les demandes, températures donneuses et
facteurs sont figés dans des champs scratch ; le gather final ne nécessite
aucune atomique f32. Les cellules libérées par évaporation ne reçoivent pas
immédiatement un stock d'air : seul le transport ultérieur peut le fournir.

`th_evapResolve` rassemble les cinq transferts acceptés de chaque donneur et
fige theta dans EV_TW/TF. Le dénominateur utilise la fraction restante f32 qui
sera effectivement écrite. `th_evapApply` reconstruit son énergie sensible
directement, puis rassemble la vapeur depuis ces theta immuables. Un dm nul
ne réécrit ni fraction ni énergie liquide. Les tests refusent tout budget
négatif ; aucune remise à zéro d'une énergie négative n'est ajoutée.

La réaction emploie un avancement commun borné par fuel, oxygène et cinétique.
Le budget oxygène multiplie GO par le f32 immédiatement inférieur à 1/3,
puis l'avancement positif est réduit d'un ULP avant les transferts. Produits,
chaleur et ledger utilisent ce même avancement ; aucun stock n'est clampé.
Ce traitement évite le petit GO négatif constaté par le rejeu diagnostic
(stage 5, raison 203, cellule 352, -7,1054e-15 kg).

### Preuves du port et limites restantes

`thermal-mac.mjs` fournit un oracle f64 transactionnel à U/V prescrits et
aux mêmes flux liquides finaux. `thermal-mac-behavior.mjs` teste identité,
entrée d'air au haut, volume libéré sans oxygène créé, advection de deux
énergies liquides, facteur commun espèces/enthalpie, refus sans mutation,
contre-courants chauds/froids à sorties compensées, et contrat de génération
du WGSL. Le résultat est
`artifacts/liquids/thermal-mac-results.json`. La ventilation empirique du
premier oracle et son scénario de couverture ne prouvent pas la parité du port.

La compilation WGSL et un cas passif ambiant ont été observés sur GPU ; restent
à exécuter : snapshots CPU/GPU à champs identiques en chauffage actif,
convergence f32, températures hétérogènes, sources et bilans cumulés longs,
coût des sweeps et cas d'extinction/réallumage avec mécanique mobile. En mode
`reactive-v1`, une force thermique réduite agit maintenant sur V après
injection, avec borne de pas commune. Sa première compilation GPU ne qualifie
pas encore une flamme interactive entretenue.

## Revue numérique du noyau GPU froid

La formule PLIC initiale par différences de quatre carrés présentait une
annulation catastrophique f32 près des normales axiales. Le miroir CPU
`gpu-geometry-review.mjs` compare ce calcul au clipping polygonal indépendant,
ainsi qu'une formule stable par morceaux, y compris des bandes étroites.
Les preuves sont dans `artifacts/liquids/gpu-geometry-f32-review.json`.
Cette revue arithmétique a conduit à une correction du noyau par son propriétaire.
Elle ne compile ni n'exécute le shader et ne remplace pas les tests navigateur.

Le décalage hydrostatique air de la pression a aussi été vérifié par
`gpu-pressure-review.mjs` : trois cas f64 (air, couches, impulsion), écart
maximal de vitesse 5,87e-13 m/s et de pression 2,32e-11 Pa. Le rapport
`artifacts/liquids/gpu-pressure-shift-review.json` vérifie l'équivalence
algébrique ; il ne certifie ni convergence f32 ni coût GPU.

### Journal de validation de cette tranche

- `tmp_ab36ee37` : 20/20 oracles froids promus, exit 0.
- `tmp_855d78ab` : 7/7 oracles thermiques spatiaux, exit 0.
- `tmp_6f345758` : 7/7 cas MAC et TypeScript projet, exit 0.
- `tmp_8db8b3e9` : 7/7 thermiques et 7/7 MAC ; TypeScript projet échoue
  sur quatre erreurs dans les composants UI modifiés en parallèle, aucune
  dans le module thermique. Ne pas présenter ce job complet comme vert.
- Aucun navigateur ou GPU exécuté par l'auteur de cette tranche. Les
  campagnes froides réalisées par l'intégration ont leur propre rapport.

- `tmp_6ea582c7` : 7/7 MAC ; invocation TypeScript ciblée refusée parce que
  TypeScript 7 exige `--ignoreConfig` avec un chemin source explicite.
- `tmp_54d707ab` : **8/8 MAC**, dont la nouvelle fixture énergie positive,
  et TypeScript ciblé avec `--ignoreConfig`, exit 0. Rapport et SHA des sources
  dans `artifacts/liquids/thermal-mac-results.json`.


## Force thermique réduite — active uniquement en `reactive-v1`

`src/liquids/shaders/LiquidThermalForces.ts` fournit des fonctions pures CPU
et `liquidThermalForcesWgsl({ ambientK })`. Le WGSL ne déclare ni binding,
ni entrée compute. `LiquidGpuSolver` l'ajoute uniquement en `reactive-v1` :
`thf_cellForce` lit W1/F1 et les inventaires gaz1 après `th_prepare`, puis
`advectV` applique la force sur chaque face verticale non bloquée. Le mode
`cold` conserve son shader et sa borne de pas antérieurs. La sélection vient
du document de scène v2 et requiert une réinitialisation du solveur.

### Fermeture et unités

À partir des masses gazeuses, calculer `Cgas = Σ(m_species cp_species)` en
J/K, puis `Tgas = 293.15 + EG/Cgas`. Tref est uniquement le zéro des joules
sensibles. **La température ambiante de la scène**, fournie au générateur,
fixe la neutralité de la force. Le choix n'est pas la température initiale du
liquide ni la température maximale du gaz.

Pour une cellule valide :

```
contrast = clamp(1 - Tambient / Tgas, -1, 1)
fThermal = g * rhoAir * alphaGas * contrast             [N/m³]
betaFace = 2 / (rhoLower + rhoUpper)                    [m³/kg]
aThermalFace = betaFace * (fLower + fUpper) / 2          [m/s²]
```

Au bord haut ouvert, utiliser la valeur intérieure extrapolée et
`beta=1/rhoLower`. Une face solide, un côté ou le fond fermé reste à vitesse
normale nulle. `alphaGas=0` donne une force nulle. `Cgas=0, EG=0` donne aussi
une force nulle, même si le volume gazeux géométrique est positif : il n'y a
aucune création d'air pour rendre une cellule libérée flottante.

Pour `Tgas >= Tambient`, la formule correspond à la candidate proposée et
reste strictement inférieure à `g*rhoAir*alphaGas`. Pour un gaz plus froid,
la force est dirigée vers le bas ; le contraste sature à −1 lorsque
`Tgas <= Tambient/2`. Cette extension bornée est explicite. Elle limite la
force du modèle, sans modifier masse ou chaleur. La fraction de gaz et la
même densité mécanique de mélange suppriment naturellement son effet dans
le liquide dense. Toute donnée non finie, négative ou densité mécanique
inférieure à rhoAir produit `ok=0`. L'échantillon de force accepte seulement
une erreur de fraction f32 de ±1e-6 déjà tolérée par le solveur froid ; il
borne `alphaGas` localement à [0,1] sans modifier W/F ni aucun inventaire.
Une violation plus grande refuse le sous-pas.

Le résultat des helpers WGSL est `ThfValue { value, ok }`. `ok=0` exige un
flag d'échec et le refus du sous-pas par l'appelant. Les fonctions sont
`thf_volumeForce(alphaGas, EG, Cgas)`,
`thf_faceAcceleration(lowerSample, upperSample, rhoLower, rhoUpper)` et
`thf_topAcceleration(lowerSample, rhoLower)`. Toutes les valeurs et champs
utilisés sur une face doivent venir du **même état après injection** W1/F1
et gaz1. Le pas précédent a engagé la chaleur ; le chauffage/réaction du pas
courant agit sur la mécanique au pas suivant (splitting explicite).

Ajouter `dt * aThermalFace` au prédicteur vertical avant projection, à côté
de la gravité déjà décalée par l'hydrostatique air. Ne pas rajouter une seconde
gravité complète. À air pur ambiant, les deux forces perturbatives restent
nulles. La projection conserve exactement le même coefficient beta que celui
de la force ; aucune densité dépendant de T n'est injectée dans sa matrice.

### Borne gelée du pas

Puisque `rhoFace >= rhoAir` et `|fCell| <= g*rhoAir`, on a
`|aThermalFace| <= 9.81 m/s²`. Utiliser la somme conservative des bornes de
la gravité froide et de la force thermique : **19.62 m/s²**. Avant toute
injection/force, remplacer le coefficient de la borne quadratique par
`a = 19.62 / dy` lorsque le feedback est actif :

```
dt = min(MAX_DT, 2*CFL / (rate + sqrt(rate² + 4*a*CFL)))
```

`thermalForceDt` fournit ce calcul CPU ; les constantes WGSL exportées sont
`THF_MAX_THERMAL_ACCELERATION` et `THF_MAX_COMBINED_ACCELERATION`.
Une réduction tardive après injection ne convient pas. Les contrôles CFL et
divergence après projection demeurent obligatoires : la borne de force ne
prouve pas à elle seule une borne des vitesses après résolution de pression.
Le mode `cold` rétablit la borne froide g. Aucun calcul de Tmax par readback
n'est nécessaire.

### Vérification et limites

`thermal-forces-behavior.mjs` couvre huit cas CPU : équilibre ambiant,
absence de gaz, limite ΔT faible, limite très chaude/froide, mélange dense et
interface, borne globale sur une grille de paramètres, dt commun et données
invalides, ainsi que génération sans activation. À faible anomalie,
`a = g*ΔT/(Tamb+ΔT)` et son écart relatif à `g*ΔT/Tamb` vaut
`ΔT/(Tamb+ΔT)`. Le rapport est
`artifacts/liquids/thermal-forces-results.json`.

Cette force est empirique dans un gaz passif à capacité bornée : **ni loi
d'état, ni dilatation low-Mach, ni Boussinesq strict à température de flamme**.
Elle convertit un contraste thermique en travail mécanique sans débiter EG ;
le ledger thermique conserve les échanges de chaleur/chimie, mais ne comprend
ni énergie cinétique ni potentiel gravitationnel. Il ne doit donc pas être
présenté comme un bilan énergétique fermé du système thermomécanique entier.
Le rendu `reactive-v1` visualise les températures et les produits depuis les
champs **engagés** seulement ; la lueur orange n'est pas une mesure directe
du taux de réaction. Un pas refusé conserve donc le dernier état physique
visible et ajoute la bordure d'échec.
Le transport d'oxygène et de chaleur peut être entretenu par la circulation
résultante ; cela reste à montrer par une campagne couplée GPU. Aucun de ces
tests algébriques ne prouve l'existence, la stabilité ou le réalisme d'une
flamme interactive.

`tmp_334f867e` a exécuté 9/9 tests MAC/init, 8/8 tests forces et TypeScript
ciblé avec succès. Le cas initial mixte produit eau à 440 K, fuel à 400 K,
gaz à 310 K dans la même cellule, avec conservation des énergies pondérées.

Validation finale `tmp_5634c1fa` : **10/10 MAC/init/frontières**, **8/8 forces**,
TypeScript ciblé vert. Dans la fixture d'entrée à 300 K, la frontière apporte
2,33e-7 kg d'O₂, 7,67e-7 kg d'inerte et 0,0069292819 J sensibles ; fuel/vapeur
entrants nuls, résidu de masse 1,36e-20 kg et résidu énergétique nul en f64.
La limite de force mesurée sur le balayage CPU est 9,81 m/s² ; le CFL prédit
reste ≤0,45 à l'arrondi f64 avec la borne combinée de 19,62 m/s².

# Prochaine tranche de forme et mouvement — 27 septembre 2026

Analyse Astra sur lecture des sources, sans exécution. Proposition : **comparer
une advection corrigée et bornée des vitesses MAC au transport actuel, en
`reactive-v1`, à 64 × 48**. Son objectif mesurable est de réduire l'amortissement
des structures déjà présentes. L'élargissement de la flamme et l'apparition
de langues restent des hypothèses à vérifier, pas des résultats promis.

## Pourquoi le panache actuel peut être étroit et symétrique

| Constat dans la source | Conséquence et degré de certitude |
| --- | --- |
| La [fixture](../scripts/liquids/fixtures/finite-fuel-5ml.json), lignes 8–16, représente 2 × 1,5 m, profondeur 0,1 m, sur 64 × 48. Le fuel mesure 0,25 m × 0,0002 m. | Calcul direct : `dx = dy = 0,03125 m`, huit colonnes de fuel et une seule rangée contenant initialement `alphaF = 0,0064`. Le volume vaut bien 5 mL, soit 3,75 g. Cette couche de 0,2 mm est très inférieure à la maille ; elle n'est pas une surface de nappe résolue. |
| L'initialisation utilise l'intersection rectangle/cellule dans [LiquidGpuSolver.ts](../src/liquids/LiquidGpuSolver.ts), lignes 246–263. | La masse initiale n'est pas perdue par arrondi à zéro ; elle est répartie en faibles fractions. La hauteur géométrique sous la maille n'est plus une forme distinctement transportée. Le contrat exclut le modèle de film sous-maille : [LIQUID_MODEL](./LIQUID_MODEL.md), lignes 64–69. |
| L'allumeur est centré en `(1 ; 0,18)`, rayon 0,12 m : [campagne](../scripts/liquids/run-liquid-thermal-campaign.mjs), ligne 297. Sa gaussienne utilise `sigma=max(radius/2,0,7*max(dx,dy))` : [solveur](../src/liquids/LiquidGpuSolver.ts), lignes 410–432. | Ici sigma = 0,06 m = 1,92 maille ; largeur à mi-hauteur ≈ 0,1413 m = 4,52 mailles. Le support tronqué atteint trois sigma, mais la chauffe est surtout centrale. La réserve, le bac et la commande sont symétriques autour de x=1. Cette configuration n'impose aucune perturbation latérale. |
| [LiquidKernels.ts](../src/liquids/shaders/LiquidKernels.ts), lignes 156–188 et 191–215 : retour de caractéristique et interpolation bilinéaire des vitesses ; ajout thermique sur V seulement. | Le transport du momentum peut amortir les petites structures. La poussée verticale alimente une colonne ; la projection peut créer une circulation horizontale, donc U n'est pas nécessairement nul. La contribution précise de la dissipation à l'image n'a pas été mesurée. |
| [LiquidThermalKernels.ts](../src/liquids/shaders/LiquidThermalKernels.ts), lignes 93–107 : flux gazeux depuis la concentration du donneur ; lignes 427–450 : évaporation locale/voisins limitée par les capacités ; lignes 512–530 : réaction locale et pertes. | Le gaz emploie un transport donneur, distinct du PLIC liquide. Les sources et le mélange thermique restent locaux et bornés. Aucune fermeture de turbulence, diffusion moléculaire des espèces ou dilatation low-Mach n'est présente dans cette chaîne. Les caps de vapeur peuvent limiter l'alimentation ; leur rôle dans cette silhouette exige les champs capturés. |
| [LiquidVisualShaders.ts](../src/liquids/shaders/LiquidVisualShaders.ts), lignes 25–37, 65–70 et 89–104 : interpolation, seuils température/produits, flou symétrique. | La partie lumineuse est une sélection non linéaire du panache : des gaz périphériques existent éventuellement sans émettre. Le rendu peut accentuer la finesse apparente et lisser les détails, mais il ne fournit aucune dynamique ni rupture de symétrie. Le suréchantillonnage 4× reste de l'affichage. |

La symétrie est donc compatible avec la scène et les opérateurs ; elle ne prouve
pas un bug. Les arrondis et l'ordre des échanges thermiques peuvent introduire
de petits écarts : une symétrie bit à bit n'est pas attendue. Les données de la
fixture expliquent mieux l'absence de largeur résolue qu'un défaut supposé de
bloom. Un cadrage plus serré agrandirait la colonne à l'écran sans augmenter
ses huit colonnes de combustible.

Le moteur gaz historique possède déjà des passes aller/retour/correction de
vitesse ([FlameMacSolver.ts](../src/simulation/FlameMacSolver.ts), lignes
453–500). Le laboratoire liquide a sa propre chaîne ; cette capacité ne lui
est pas transmise par le simple fait de partager le dépôt.

## Une tranche : advection MAC corrigée, optionnelle et comparable

Construire une variante à prédiction semi-lagrangienne, retour avec la même
vitesse de transport figée, correction d'erreur et borne locale des composantes.
Définir précisément le schéma choisi et son stencil avant le port ; les noms
BFECC/MacCormack ne dispensent pas de préciser les équations. Utiliser le
chemin actuel comme référence et comme repli aux stencils non fiables près
des solides ou de la frontière ouverte. Les corrections portent sur U/V.

Séparer l'advection des forces pour appliquer gravité, poussée thermique et
impulsion de versement **une seule fois**, avant la même projection. Conserver
le dt gelé, les contrôles CFL après projection et le commit transactionnel.
La borne locale de vitesse n'est pas une preuve du respect du CFL projeté.

Périmètre : `LiquidKernels.ts`, ordonnancement/allocation de `LiquidGpuSolver.ts`,
oracle ciblé et sélection explicite de variante dans la campagne. Garder le
chemin courant sélectionnable à l'initialisation et par défaut jusqu'au verdict.
L'option expérimentale peut rester locale au lancement et être inscrite dans
le rapport ; toute persistance ultérieure impose un contrat sérialisé explicite.
Le passage à l'autre variante réinitialise l'état, puis rejoue les mêmes commandes.

Budget proposé : deux paires de champs MAC de scratch au maximum, sans allocation
par frame, et au plus huit dispatches pour advection + forces remplaçant les deux
actuels. Leur coût réel et leur destruction sur annulation/échec doivent être
documentés. Aucun second device ni readback par frame.

**Différence visuelle attendue :** conservation plus longue des déformations et
du mouvement latéral déjà induits par la scène. Une source parfaitement centrée
peut conserver une colonne symétrique avec cette variante. Une flamme large,
turbulente ou physiquement prédictive ne constitue pas le critère de livraison.
Les seuils thermiques, caps gazeux et lois d'évaporation restent des limites
connues ; leur révision formerait une autre intention technique.

**Risques :** correction près des parois, extrema, énergie cinétique accrue,
CFL plus contraignant, changement indirect de mélange et de consommation,
coût supplémentaire. Une borne des composantes ne conserve pas la quantité de
mouvement ni l'énergie mécanique. Tout arrêt numérique doit être conservé dans
le rapport ; retour explicite à la variante actuelle en cas de rejet de la tranche.

## Preuves à réunir avant de retenir la variante

1. Oracle ciblé : translation d'un profil lisse et évolution d'un tourbillon
   prescrit, comparaison de l'erreur/amortissement avec le chemin actuel ; cas
   constant, voisinage solide et bord haut ouvert. Parité CPU/GPU sur petits
   champs capturés explicitement. Ne pas confondre oracle CPU et compilation WGSL.
2. A/B à 64 × 48 sur la fixture inchangée, mêmes commandes, rendu et puissance.
   Ajouter deux replays où seul l'allumeur est décalé de ± une maille en x pour
   sonder la réponse à une asymétrie déterministe et sa réflexion. Aucun bruit
   temporel ni force de confinement ajouté pour obtenir une image plus animée.
3. Aux checkpoints explicites : champs U/V, énergie, espèces, bilans, dt, CFL,
   divergence, pression, flags et empreintes de source. Mesurer largeur du
   panache thermique en mètres/mailles à des hauteurs déclarées, déplacement
   de son centre et amortissement du mouvement ; joindre Visuel et Diagnostic
   issus du même état. Le snapshot explicite possède déjà U/V
   (`LiquidGpuSolver.ts`, lignes 514–544) : exploiter cette lecture existante.
4. Comparer à temps simulé égal avec l'écart de checkpoint consigné. Les mêmes
   nombres de sous-pas ne garantissent pas cette égalité après évolution du CFL.
   Une simple capture chauffée ne démontre pas une amélioration du mouvement.
5. Rejouer les contrôles numériques eau/témoin et interactions applicables sur
   la nouvelle source, puis mesurer le surcoût local à 64. Les succès des
   campagnes existantes ne se transfèrent pas à un transport modifié.

La qualification thermique 128, sa performance, le réallumage, l'épuisement et
les gates Windows/3D restent séparés. Ni changement de chimie, ni augmentation
de résolution, ni bruit artistique ne sont nécessaires à cette comparaison.
Les documents [modèle](./LIQUID_MODEL.md), [rendu](./LIQUID_VISUAL_RENDERING.md),
[roadmap](./ROADMAP_FLAME_LAB_2D_2026_09_25.md) et
[état de l'art](./ETAT_ART_FLAMME_2D_2026_09_25.md) encadrent cette proposition.

**Travail exécuté ici :** lecture et rédaction de cette note uniquement.
Aucun test, build, serveur, capture ni campagne exécuté ; `validate:project`
avant/après reste à faire par l'intégration principale. Aucun résultat GPU,
gain de performance ou amélioration visuelle nouvelle n'est revendiqué.

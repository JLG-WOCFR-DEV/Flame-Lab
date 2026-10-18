# Jet ancré et receveurs neutres — R2d, 11 octobre 2026

**Réponse numérique du cache vérifiée ; promotion refusée.** La recette
Jet animé possède désormais une ancre de scène, contrairement au jet interactif
sans émetteur de la preuve historique. Son RGB GPU suit les contrôles et reste
chaud après coupure de source à champs figés. Le rendu sans aucune lampe
analytique en Safe révèle en revanche un contexte dégénéré : le composite
change même avec un cache RGB nul. Une lampe visible d’intensité nulle retire
cet écart. Le moteur, le shader, le défaut et les formats ne sont pas modifiés.

## Protocole reçu

Chrome 154 visible, Apple Metal 3 non fallback, sources **6d4b** inchangées
avant/après. Ce sont des fixtures de développement, sans attestation native
du renderer. La matrice native du défaut reste celle de
[R0b sur 64a3/6d4b](./BASELINE_ROADMAP_2026_10_11.md).

Jet animé à 1/3/8 s, fumée froide à 3 s, Safe et Équilibré : huit cas,
144 PNG et 72 paires A/A. Contrôle Safe jet/fumée à 3 s avec SpotLight visible
et intensité forcée à zéro : 32 PNG, 16 A/A. **176 PNG reçus et décodés,
88 paires A/A exactes**, tous les retours off/on/off exacts.

Grilles/budgets de profil : Safe 64×64×128, 40 pas / 0,42 ; Équilibré
80×80×160, 56 pas / 0,7. Trois cartes grises 1,25×1,25, rugosité 1,
métal 0, emissive 0, envMapIntensity 0, à x −2,8/0/2,8, y 2,4, z −1,2.
Les autres lampes de scène sont masquées ; le contrôle conserve la clé à
zéro. Le contexte environnemental de la scène reste fixe. Les cartes ne
participent ni à la source ni aux collisions.

Le composite emploie la pipeline de production. La prise des cartes seules
emploie directement la texture de la passe de scène, sans compositing du
volume. Masquer le mesh volumique puis conserver sa passe vide donnait une
image noire ; ces premières prises ne sont pas utilisées pour la qualification
visuelle. Frames Three réelles via FrozenRendererFrames, graine fixée,
réchauffe du graphe exclue des paires, horloge figée. Les 176 frames reçues
sont distinctes dans leur fixture.

## Champs, réponse et lifecycle

VelocityA/dyeA/flameA niveau 0 sont relus et hachés avant/après les toggles,
et après les changements de teinte, coupure et pose du jet : exacts. Les
readbacks appartiennent aux phases explicites. Le reset est une phase finale
séparée qui efface les champs ; aucune continuation portable n’est revendiquée.

45 réponses de cache relues : 38 du corpus et sept du contrôle. Le lecteur
indépendant recalcule les sommes des 16 384 floats des partiels, les 32 768
samples et la réponse depuis ces sommes GPU. Erreur normalisée maximale
2,541×10⁻⁷, seuil inchangé 2×10⁻⁵. Ce n’est pas un oracle indépendant de
l’intégration radiométrique ni une puissance en watts.

Palette effective −6° → 84°, source coupée avec gaz conservé chaud, déplacement
d’ancre et reset vers RGB nul passent. La palette change aussi immédiatement
avant la frame de rafraîchissement ajoutée comme contrôle. Le cache garde
65 792 octets de payload ; aucun autre device ni volume n’est créé. Les
cartes/pipeline temporaires sont retirées, la boucle est rendue, le cache
désactivé puis ses buffers libérés au dispose des dix fixtures. Pas de mesure
de VRAM pilote ni de preuve exhaustive de fuite.

Les 240 avertissements du corpus et 60 du contrôle sont conservés. Le journal
n’est pas segmenté par activation : aucune assertion d’absence de nouveaux
avertissements d’activation n’est déduite. Aucune erreur page/GPU rapportée.

## Ce que montrent réellement les images

Les six planches composites Jet, les deux fumées Safe et le Jet Safe de
contrôle ont été inspectés, ainsi que le receveur Safe du pilote. Sur les
cartes seules, le maximum off/on est **deux codes RGB 8 bits** ; l’apport est
faible et ne prouve pas une meilleure lumière ou une cohérence radiométrique.

| Contexte | Différence moyenne RGB de l’image | Maximum canal |
| --- | ---: | ---: |
| Safe fumée, aucune lampe analytique | 25,538 | 203 |
| Safe fumée, clé visible d’intensité zéro | 0 | 0 |
| Safe jet 3 s, aucune lampe analytique | 22,911 | 239 |
| Safe jet 3 s, clé visible d’intensité zéro | 0,0584 | 34 |
| Équilibré jet 3 s | 0,0249 | 4 |

Le cache de fumée vaut exactement zéro et ses cartes seules ne changent pas
dans les deux contextes. L’écart composite Safe est donc distinct de la
radiance ajoutée par une lampe chaude. Le contrôle établit la dépendance à
la présence d’une lampe analytique ; le mécanisme shader et sa correction
restent à diagnostiquer. Les grands écarts Safe initiaux ne sont pas retenus
comme gain d’éclairage. La lampe clé du runtime normal est présente, même
lorsque son intensité est nulle : cette fixture ne certifie pas une régression
dans le défaut de l’application.

Off/on/off, de haut en bas, pixels originaux 1:1. Sans lampe analytique :

![Fumée Safe sans lampe analytique](images/r2d-smoke-safe-no-light-2026-10-11.png)

Même fumée avec clé visible d’intensité zéro :

![Fumée Safe avec clé zéro](images/r2d-smoke-safe-zero-light-2026-10-11.png)

## Reçus et décisions

- `tmp_652a6b12`, avant : validate:project et provenance, exit 0.
- `tmp_b9e91411`, pilote r1, exit 1 : assertion palette, aucun PNG reçu.
- `tmp_40f0a5fb`, pilote r2, exit 1 : 12 PNG reçus, teinte demandée 84° mais
  active −6°. Le pilote réutilisait le même objet de contrôles ; le moteur
  optimise par référence. Des objets nouveaux corrigent l’envoi, sans changer
  l’application. Ce n’était pas un retard GPU de palette.
- `tmp_14762c44`, pilote r3, exit 0 numérique ; cartes seules noires,
  qualification visuelle refusée pour cette prise.
- `tmp_cfe5aeff`, pilote r4, exit 0 : 20 PNG et vraie passe de scène.
- `tmp_5fc34bdc`, corpus r1, exit 0 ; `tmp_e54223db`, corpus r2, exit 0,
  rejoué pour conserver aussi les hashes après toggles dans le rapport.
- `tmp_c4b3b206`, premier lecteur, exit 0 ; `tmp_8e710641`, contrôle zéro,
  capture et lecteur, exit 0.
- `tmp_c45f85f2`, lecteurs finaux scellés avant/après, exit 0.
- `tmp_92476207`, après : validate:project et provenance, exit 0 à
  21:55:43 UTC. Le build 64a3/6d4b reste inchangé.

Le coût NO-GO de la [preuve historique](./PROTOTYPE_ECLAIRAGE_R2D_2026_10_10.md)
reste attaché à ses sources ; aucun coût courant n’est mesuré ici. Défaut
false, aucune nouvelle option UI. R2d conserve la qualification native,
exports/restauration du cache, animation/coût complet, autres profils et
positionnement par le champ. Prochaine intention locale : isoler le rendu
émissif/transmittance sans lampe analytique, avant une correction GPU. Toute
modification runtime rouvrira la baseline. R0c Windows, R6/R7 et le mandat
complet R0–R7 restent ouverts.

`output/playwright/anchored-jet-light-2026-10-11/held-r2/report.json` : `b79e08c9af7f127a3362e1c390c0aaca550423d67fab0e127e98d53809206878`.

`output/playwright/anchored-jet-light-2026-10-11/held-r2/review.json` : `139b583831a7cbd2306349f9a37821bd62c7d7b36ae7ea3d9f075cf5d15dfeac`.

`output/playwright/anchored-jet-light-2026-10-11/zero-key-r1/report.json` : `3f03e289c4f24edf9673e957a8a9c0e6df8e05fe48d46781b8be3f0a5aa186de`.

`output/playwright/anchored-jet-light-2026-10-11/zero-key-r1/review.json` : `1ff099b453f00feb6ca6c9e2b917631f0f201013e6922ea52092ea412380e8c7`.


Archive de preuve : `artifacts/anchored-jet-light-2026-10-11/evidence-qualified-r1`,
229 fichiers hors index, dont les 176 PNG reçus et 20 planches. Index SHA-256
`03b8b813872b92b6dfe36c3efd6137328e54207251e2d4ef2e9229cd1c6a0e78` ;
job `tmp_f6c31d6f`, exit 0. Les protocoles exacts du corpus et du contrôle
sont distincts. L’archive référence les 357 sources runtime gelées de R0b,
dont le fingerprint et les 468 hashes d’archive ont été revérifiés. Elle
n’est pas un paquet autonome. Ses copies document/statut précèdent l’ajout
du présent pointeur ; les images et les protocoles restent immuables.

Suivi du 12 octobre : le guard vide de NodeMaterial est identifié et une
[correction transmittance ciblée](./VOLUME_SANS_LAMPE_R2_2026_10_12.md) passe
le rouge/vert, le rollback et le corpus moteur. Les reçus ci-dessus restent
attachés à 6d4b ; aucune promotion de R2d n’est déduite.

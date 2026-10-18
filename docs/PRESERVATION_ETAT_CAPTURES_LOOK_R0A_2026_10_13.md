# Captures Look et conservation de l'état du domaine

Preuve attachée au build historique **eb36/1597** ; le [correctif de barre courant ace9/6334](./MOUVEMENT_OPTIONS_ET_BARRE_STABLE_R1_R0A_2026_10_13.md) change le CSS et impose ses qualifications propres.

Le build **eb36/1597** sépare un refresh d'affichage d'un changement de métrique
physique. Comparer un look ou exporter un still ne réinitialise plus pression,
turbulence, film de sol et collisions lorsque le domaine est identique.

La preuve GPU de développement couvre cinq profils, quatre chemins de capture,
**280 comparaisons exactes de textures au niveau 0 et 100 comparaisons du film**.
Le build compilé passe séparément Torche/Jet Safe/Équilibré : **44 PNG reçus,
16 A/A exactes, quatre A/B distinctes et quatre stills**. La qualification du
look, le coût en plein viewport et les matrices générales restent ouverts.

## Reproduction et correction

Sur les sources historiques 602d, la capture A/A donne deux images identiques,
mais les readbacks avant/après montrent la modification de `divergence`,
`pressureA`, `pressureB`, `curlNoise` et des tableaux eau/carburant/chaleur/scratch
du film de sol. L'horloge simulée et la clé physique du domaine sont identiques.
Des sentinelles non nulles contrôlées rendent ce défaut observable même si une
fixture naturelle avait une pression proche de zéro.

La chaîne réelle `applyControls(..., true) → applyDomainControls(..., true)`
considérait `force` comme un changement de métrique. Elle marquait pression et
curl comme sales, invalidait les collisions et réinitialisait le film. La
boucle en pause consommait ensuite les marqueurs GPU. Un verdict A/A sur les
pixels ne suffisait donc pas à prouver la conservation de ces états.

Le test CPU exerce le caller et la méthode réels, jusqu'au premier uniforme de
matériau. Le refresh ordinaire à dimensions identiques conserve l'état ; le
refresh forcé échoue avant correction. La clé physique reste identique, ce qui
écarte une modification due à la normalisation des dimensions. L'état initial
est explicitement propre, ce qui écarte un marqueur déjà en attente.

`metricChanged` dépend maintenant uniquement de la métrique normalisée. Le
refresh forcé conserve sa mise à jour des objets de présentation et son
comportement historique de caméra hors Look ; la garde de caméra du build
8756 reste active pendant Look. Les véritables changements de dimensions ou
de centre conservent leurs invalidations. Les grilles sont fixées à la
construction du moteur ; leur remplacement n'est pas un refresh de look.

Le rollback réintroduit `force ||` dans `metricChanged` et rétablit l'ancien
prédicat de caméra. Aucun shader, format, migration, allocation de simulation
ou readback par frame n'est ajouté.

## Preuve GPU bornée

Une fixture chaude avec une source et un cube primitif sélectionné utilise les
collisions statiques SDF, mode fermé. Le pas, les dimensions et les budgets
restent fixes par cas. Les captures utilisent 40 pas de rayon et un renderScale
0,42 : cette campagne ne qualifie pas tous les budgets des profils.

Quatorze textures GPU sont relues au niveau 0 : vitesse A/B, dye A/B,
divergence, pression A/B, curl, flamme A/B/source et les trois champs solides.
Les cinq tableaux CPU du film sont conservés également. Les lignes de padding
GPU sont retirées et les octets logiques reçus sont archivés en gzip, puis
relus par un lecteur indépendant.

Chaque profil exécute A/A, A/B avec un look différent, still et refus réel d'un
encodage PNG nul. Après chaque chemin, les octets, l'horloge, la caméra, les
contrôles, les clés et la révision collision restent identiques. A/A est exact,
A/B produit une image différente et les verrous sont relâchés.

| Profils | Chemins | Paires GPU exactes | Paires film exactes | PNG reçus |
| --- | ---: | ---: | ---: | ---: |
| Économe, Safe, Équilibré, Référence, Élevé | 4 × 5 | 280 | 100 | 25 |

Les sept observations par profil comprennent aussi un changement de largeur et
une restauration logique froide. Le changement réel désactive immédiatement
l'ancien champ collision, puis une reconstruction explicite rétablit un champ
courant. Il vide pression et film, et recalcule le curl. La restauration froide
rétablit le domaine, les trois textures solides et les canaux persistants du
film ; elle vide volontairement les dix textures fluides concernées par le
reset. Le scratch thermique est transitoire et n'est pas restauré.

Le cube est occupé dans chaque profil. Les profils Économe et Safe ont zéro
voxel intérieur dans cette fixture ; le statut ready et la parité ne sont pas
une preuve de confinement ou de fermeture topologique. Les flux SDF ne sont
pas des flux cut-cell conservatifs.

**490 payloads GPU et 175 payloads CPU** sont relus, plus 25 PNG, soit 690
payloads. Les 490 buffers de staging sont détruits ; un seul est vivant à la
fois. Les lectures sont limitées aux phases explicites. Cette preuve porte sur
14 textures au niveau 0 et cinq tableaux, avec des sentinelles synthétiques ;
elle ne couvre pas tous les états du moteur, les autres mipmaps ou une
validation physique.

Une campagne Safe supplémentaire restaure sans changer la métrique : six
payloads GPU décodés Float32 et dix payloads CPU sont reçus/relus. La pression
est bien effacée par la restauration explicite ; le curl et les canaux
persistants du film sont conservés. Cela vérifie que supprimer l'invalidation
implicite n'empêche pas le reset volontaire.

## Build compilé et fichiers reçus

Les quatre parcours natifs démarrent les recettes Torche/Jet dans l'interface,
avec les budgets Safe/Équilibré et l'horloge réellement sauvegardée après trois
secondes simulées. Chaque cas reçoit :

- A/A de référence, A/B, puis A/A de retour exact ;
- erreur d'encodage injectée, puis A/A de reprise exact ;
- still 640×480 réellement téléchargé, puis A/A de retour exact.

Le lecteur indépendant vérifie les octets PNG, pixels, horloges, contrôles,
renderer et trois empreintes attendues. Les 44 PNG sont reçus, mais les buffers
GPU internes ne sont pas relus en natif : cette preuve compilée et la preuve
GPU de développement conservent leurs portées distinctes.

## Traçabilité et limites

- Build : `eb368a0fff65c2ef02ad5f288b952ec1c849baadd448c806241509abd02c9569`.
- Sources : `15977361b8175ed883bd9abe226d0d4656bbe84ac284cd922d7fdeb5ff82adb7` ; 360 fichiers.
- Sorties : `310adae25b5a95ccf626c13e7def1d2bfd1109fded37d0e0178478afc915a8c7` ; 61 fichiers.
- Avant modification : `tmp_0e0df418`, `validate:project`, exit 0.
- CPU rouge : `tmp_7a21e604`, puis oracle minimisé `tmp_81c7de57`, exit 1 attendu.
- GPU rouge : `tmp_e7e5d6e0`, exit 1 attendu, sources 602d et A/A exact en pixels.
- CPU vert, caméra, `validate:project`, compilation et provenance : `tmp_279c638e`, exit 0.
- GPU cinq profils : `tmp_c842e06e`, exit 0 ; lecteur `tmp_2f196a25`, exit 0.
- Native : `tmp_b7604f9a`, exit 0 ; lecteur et restauration supplémentaire `tmp_28dfae8e`, exit 0.

La première campagne GPU corrigée passe les quatre captures Économe, puis son
assertion tardive attend à tort un statut dirty alors que le rebuild automatique
est déjà terminé. Le collecteur vérifie désormais l'inactivation immédiatement,
puis demande la reconstruction et vérifie son état courant. Cet échec de
protocole est conservé. Le premier lancement natif échoue sur l'option
TypeScript manquante avant ouverture de l'app ; la commande corrigée est
conservée également. Les seuils de parité ne sont pas relâchés.

La version reste 0.6.6-alpha.3, scène/autosave 9, configuration 1 et bundle 2.
Les preuves 5213/602d, 8756/5d71 et bf4c/fe60 restent historiques. La prochaine
intention est le coût Torche/Jet en plein viewport, sans diminution du canvas
par le profiler, puis le mouvement à vitesse normale et le détail à champs
maintenant contrôlés. Les matrices du défaut courant, les options, les exports,
le SDK et Windows/NVIDIA restent ouverts. La gate normative des obstacles
rigides mobiles ne change pas.

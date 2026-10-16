# Répétabilité des captures Look

Correction R0a du **11 octobre 2026**. Les deux looks sont rendus dans deux
frames Three.js distinctes, sans changer l’état simulé. Le PNG conserve
l’image de sa frame avant la présentation du canvas WebGPU.
Les sources, forces, shaders de simulation et formats restent inchangés.

## Défaut observé

Sur le build historique 1c91/903d, le comparateur Look A/A renvoyait parfois
des pixels différents pour les mêmes paramètres : 19/40 paires dans le
scénario complet de resize, puis 26/40 sans resize. Le cas minimal donne 8/20
sur Vortex et 4/20 sur la scène initiale. Cinq frames stables ne suffisent
pas à éviter le défaut.

Les traces du build instrumenté 9969 montrent quatre écarts sur vingt :
pour chacun, la passe A possède déjà le frameId courant et réutilise ses
textures ; B arrive dans une frame suivante et les recalcule. Caméra et
temps simulé restent identiques. Three.js r185 met à jour les PassNode une
fois par frame. Le premier candidat, qui force les PassNode à chaque rendu,
provoque une récursion native sur 7630 et est écarté.

## Correction

[FrozenRendererFrames](../src/volume/frozenRendererFrames.ts) utilise
`getAnimationLoop()` et `setAnimationLoop()`, disponibles dans la version
pinée. Il conserve le callback d’origine, suspend son appel pendant la
capture, puis programme une frame pour chaque côté. Three met à jour ses
nœuds FRAME avant ce callback : passes, filtres et uniformes disposent ainsi
d’une nouvelle frame. Les politiques de PassNode restent celles de Three.

L’orchestration attend freeze, render et release. Un seul canvas 2D temporaire
copie l’image dans le callback de rendu ; son payload logique est borné à
**64 Mio**. A est encodée avant de réutiliser cette plaque pour B. La plaque
est remise à 1×1 puis libérée lors du release, y compris après erreur.
Ce sont des images de capture explicite ; aucune lecture volumique ou
lecture GPU→CPU automatique n’entre dans la boucle normale.

Le tick est borné à dix secondes. Un resize ou une destruction annule le tick
pendant ; l’orchestration restaure l’état disponible. Le callback original
est restitué après la capture, sauf renderer détruit/perdu possédé par le moteur
ou callback différent installé entretemps par un propriétaire externe.
La capture via un hôte partagé n’est pas qualifiée nativement dans ce lot.
Aucun champ GPU, device supplémentaire ou ressource de simulation dans React
state n’est ajouté. Scène 8, configuration 1 et bundle 2 sont conservés.

## Preuves sur le build figé

Build **cab8f4c648bcbd935fcfaae007ab239c392c89a4c1c0f411bc780c01b4fcc9f9** ; sources **2b21ec254d6d9770a7526021467420c1be8ef47660676165a72efa4125d1ab76**,
**356 fichiers runtime** ; sorties **9fda92cf752daba5d3aead1b3df733b9104dc6c7aa615e87da6bc84f9cf2734d**,
**59 fichiers**.

| Parcours | Résultat | Rapport |
| --- | --- | --- |
| Vortex Équilibré | 100 paires A/A, tous les pixels identiques. | [Rapport](../artifacts/look-resize-aa-2026-10-11/fresh-frame-vortex100-r2/report.json) |
| Scène initiale Équilibré | 20 paires A/A identiques. | [Rapport](../artifacts/look-resize-aa-2026-10-11/fresh-frame-default20-r2/report.json) |
| Vortex Safe, Gaussian demandé | 20 paires A/A identiques. | [Rapport](../artifacts/look-resize-aa-2026-10-11/fresh-frame-safe-gaussian20-r2/report.json) |
| Vortex Équilibré, Gaussian demandé | Cinq paires A/B différentes, maxAbs 17 chacune. | [Rapport](../artifacts/look-resize-aa-2026-10-11/fresh-frame-ab-gaussian5-r2/report.json) |
| Parcours complet prises et resize | 40 paires A/A identiques, zéro refus dans la série ; restitution et reprise PASS. | [Rapport](../artifacts/look-resize-aa-2026-10-11/fresh-frame-full-r1/report.json) |

Les **290 PNG** des quatre séries minimales sont réellement reçus et décodés
indépendamment dans Node ; dimensions, SHA-256 et différences correspondent
aux résultats de l’API. Le temps simulé reste inchangé à chaque paire.
Les 40 paires supplémentaires passent la comparaison de pixels de l’API.
Au total : **180 paires A/A**, cinq A/B.

Le parcours complet rejoue Jet Safe → Vortex Équilibré, prises par clic et
clavier, ZIP reçu et CRC/PNG/paramètres vérifiés, erreur et Escape conservant
la prise précédente, focus et disposition à 560 pixels. Il ajoute une erreur
réelle de `toBlob` sur la capture Look, puis un resize natif pendant l’encodage
de A. Les deux sont refusés proprement, avec temps simulé inchangé. La capture
HQ du live B reste exactement celle reçue avant ces opérations. Enfin,
relancer la simulation fait réellement avancer son horloge.

Jobs Portly : séries minimales **tmp_d71729f1**, parcours complet
**tmp_0bdb25a1**, exit 0. Un premier replay minimal est refusé pendant une
variation du layout initial ; il reste archivé. Les séries qualifiées observent
la stabilité initiale des dimensions, sans attente corrective entre les paires.
La répétabilité du PNG n’est pas une qualification esthétique ou physique.

## Tests et limites

`validate:project` avant : **tmp_08982675**, exit 0. Le test d’attente de frame
était rouge sur **tmp_58e2cf2b** : la deuxième capture commençait avant la
résolution de la première frame. Après correction, attente de frame et sept
cas CPU passent : répétition/restauration, erreur, annulation, timeout, callback
remplacé, moteur détruit et renderer non initialisé. Le typecheck et le build
attesté passent sur **tmp_42eb1620**, exit 0. Le premier essai de compilation
est corrigé pour respecter la syntaxe TypeScript effaçable de Node 22.

Le lifecycle CPU ne prouve pas une perte réelle de GPU. Les parcours natifs
couvrent erreurs d’encodage, resize, restauration et reprise, sur Apple Metal.
La matrice native 8×2, les cinq profils complets, Windows/NVIDIA et la nouvelle
qualification des exports directionnels/intégration restent ouverts.
Aucun gain de FPS ni coût de frame entière n’est certifié ici.

Les logs `[DEBUG-look-aa]`, lectures privées de NodeFrame et politiques
expérimentales de passes sont retirés. Les deux runners restent des harnesses
de régression explicitement déclenchés, hors runtime. Les sources qualifiées
sont archivées avec leur empreinte ; elles ne constituent pas un paquet autonome.
Le retour aux sources 1c91/903d réintroduirait le défaut de capture connu,
mais n’exige pas de migration de formats.

La prochaine intention locale est l’expérience de grain/détail du jet à
champs figés, avec coût complet et rollback. Le mandat R0–R7 reste actif.

`validate:project` après correction et documentation, puis provenance :
**tmp_7c10d4d6**, exit 0. L’[archive des sources](../artifacts/look-resize-aa-2026-10-11/source-qualified-r1/)
contient 362 fichiers, dont les 356 runtime recomptés à 2b21. Manifeste
d’archive SHA-256 f670d830fa3e050dc4449d41f3dc8737e7245a9b3b8d8bd55676e59595ee300c,
Portly tmp_00c868a0, exit 0. Cette archive ne contient pas les dépendances
et n’est pas un paquet autonome.

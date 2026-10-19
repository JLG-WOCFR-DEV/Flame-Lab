# Lots intégrés sans journal dédié — synthèse au 19 octobre 2026

Cette synthèse rétrospective rend lisibles les rapports finaux C3–C7,
C9–C11, C13 et R1–R8, qui n’ont pas de journal Markdown dédié dans Git.
Elle ne remplace pas les journaux originaux des autres lots et n’annonce
aucune nouvelle exécution de leurs tests. Les résultats ci-dessous sont
**ceux déclarés par les rapports d’origine**, consultés par C19 ; les commits
de fusion cités sont tous ancêtres de `ebe01f4`.

Les rapports et preuves sous `artifacts/` sont locaux, ignorés par Git et
peuvent manquer dans un clone neuf. Les objets, états et limites sont donc
repris ici. « Fusionné » atteste l’intégration du code, sans étendre sa
qualification navigateur, ses mesures de performance ni sa portée visuelle.

## C3

**Studio React — fusionné (`90fd2b2`, implémentation `b261078`).**
Six recettes, outils, Expert, HUD et préchauffage annulable. Le
[rapport C3](../../../artifacts/refonte/codex/C3-rapport.md) déclare cœur,
typage, validation, tests app et navigateur PASS, ainsi qu’un build multipage.
Tiers L/XL, tactile réel, autres navigateurs et performance non vérifiés.
Le raccord au build standard, alors hors périmètre, est livré ensuite par C8.

## C4

**Outils visuels — fusionné (`3773bea`, implémentation `852e27f`).**
Sessions temporelles, explosion, gaz, eau et budgets de brosses. Le
[rapport C4](../../../artifacts/refonte/codex/C4-rapport.md) déclare cœur et
typage PASS ; validation globale arrêtée sur une preuve documentaire legacy
absente. Navigateur/GPU et performance non vérifiés dans C4 ; raccord ultérieur
dans la façade et le studio. Le cône et le souffle radial restent approximés.

## C5

**Obstacles statiques depuis des meshes — fusionné (`4cbb3a7`, `ae1a8f5`).**
Masque R8 en Worker, annulation et budgets explicites. Le
[rapport C5](../../../artifacts/refonte/codex/C5-rapport.md) déclare contrôles
obligatoires et démonstration GLB avec rollback réussis ; build produit et
pénétration GPU quantitative non vérifiés. [API et limites](../../../src/core/obstacles/README.md).

## C6

**Persistance, partage et photo — fusionné (`8a110ba`, `18767c6`).**
Document logique v1 strict, autosave, fragment partagé et PNG ponctuel.
Le [rapport C6](../../../artifacts/refonte/codex/C6-rapport.md) déclare contrôles
obligatoires et essais navigateur réussis. Photo en pause et intégration
produit étaient alors non vérifiées ; le raccord est livré par C9.
[Contrat du document](../../../src/core/persistence/README.md).

## C7

**Documentation et commandes — fusionné (`88687b6`, `ebf7c2a`).**
README recentré, index unique, archive conservée et alias npm.
Le [rapport C7](../../../artifacts/refonte/codex/C7-rapport.md) déclare cœur,
typage, documentation et validation globale PASS. Aucun build, lancement
réel de serveur, navigateur ou relevé GPU dans ce lot.

## C9

**Intégration du studio — fusionné (`778b617`, `c6c2209` et `1db43cc`).**
Persistance, caméra, partage, photo, reset confirmé, erreurs et cadrage reliés
à la façade ; dosage visuel de l’explosion réduit. Le
[rapport C9](../../../artifacts/refonte/codex/C9-rapport.md) déclare tests CPU
et parcours navigateur réussis, lien restauré et PNG décodable. Build produit,
FPS, autres navigateurs et explosion hors du cas capturé non vérifiés.

## C10

**Son — fusionné (`b29fef9`, `fe72bf9`).**
Activation après geste, volume/coupure mémorisés et silence en pause/masquage.
Le [rapport C10](../../../artifacts/refonte/codex/C10-rapport.md) déclare cœur,
typage, app, validation et essai audio Chrome PASS. Timbre subjectif, autres
navigateurs et `pagehide` natif non vérifiés (événement simulé).

## C11

**Scènes décorées — fusionné (`2e1a36e`, `6a2bf11`).**
Pièce avec cheminée et bougie sur table, URL de scène, masque annulable et
libération des ressources. Le
[rapport C11](../../../artifacts/refonte/codex/C11-rapport.md) déclare contrôles
obligatoires, app et campagne Chrome WebGPU PASS. Contact fumée/plafond
non confirmé dans C11 ; finition de cheminée livrée dans C13.
Build produit et performance non vérifiés.

## C13

**Hotte et conduit de cheminée — fusionné (`89f213e`, `18f81e9`).**
Hotte creuse, linteau ouvert et conduit raccordés au décor et au masque.
Le [rapport C13](../../../artifacts/refonte/codex/C13-rapport.md) déclare contrôles
obligatoires, app et parcours Chrome PASS ; fumée observée dans le conduit en
S/M à 18 s simulées. L/XL sur GPU, Windows/NVIDIA, performance et build produit
non vérifiés ; cela ne qualifie pas une ventilation physique.

## R1

**Reset en pause et validation app — fusionné (`1ce6615`, `8985c8d` et `f0e6115`).**
Clear immédiat sans avancer le temps ; `app:check` intégré à la validation.
Le [rapport R1](../../../artifacts/refonte/codex/R1-rapport.md) déclare régression
rouge puis verte, cœur/app/typage/validation et manifeste PASS.
Build, `quality:all`, navigateur, GPU et performance non exécutés.

## R2

**Pause conservée aux reconstructions — fusionné (`6a5bca9`, `a342aa3`).**
Pause et message cohérents après reconstruction et réessai. Le
[rapport R2](../../../artifacts/refonte/codex/R2-rapport.md) déclare cœur,
app, typage, validation et manifeste PASS, sans nouvelle alerte React Doctor.
Build complet, parcours Electron/navigateur et WebGPU natif non vérifiés.

## R3

**Pause réelle avec rendu actif — fusionné (`2283786`, `16c428a`).**
Temps simulé et outils figés, rendu conservé et pause maintenue après réessai.
Le [rapport R3](../../../artifacts/refonte/codex/R3-rapport.md) déclare cœur,
app, typage, validation et manifeste PASS ; diagnostics React Doctor hérités.
Electron/navigateur, GPU réel, performance et build produit non vérifiés.

## R4

**Liens profonds du bureau — fusionné (`8bd695c`, `eb4cf2d`).**
Enregistrement, validation et réception des liens `flame-lab://` par le studio.
Le [rapport R4](../../../artifacts/refonte/codex/R4-rapport.md) déclare contrôles
desktop/cœur/app/typage/validation/manifeste et smoke Electron réussis, avec un
partage Bougie/S sur Metal. Ouverture par le système de l’app empaquetée et
exécution native Windows/Linux non vérifiées.

## R5

**Query stricte des partages — fusionné (`2e60127`, `2763594`).**
Admission, URL canonique et rechargement alignés avec les catalogues du studio.
Le [rapport R5](../../../artifacts/refonte/codex/R5-rapport.md) déclare régression
rouge puis verte et contrôles desktop/cœur/app/typage/validation/manifeste PASS.
Routage vérifié avec fenêtres simulées ; Electron natif non lancé.

## R6

**Recette conservée en quittant une scène — fusionné (`5c8a72b`, `7310caa`).**
Reconstruction en mémoire après flush de caméra ; réglages et recette
conservés, décor/masque libérés, URL actualisée sans rechargement.
Le [rapport R6](../../../artifacts/refonte/codex/R6-rapport.md) déclare régression
rouge puis verte et cœur/app/typage/validation/manifeste PASS.
Aucun serveur ni essai navigateur/GPU. Ce lot est distinct du R6 causal legacy.

## R7

**Navigation compatible avec la CSP Electron — fusionné (`f59fa49`, `c828f85`).**
Logo vers `./`, alias conservant query/hash, marqueur du banc externalisé ;
CSP conservée. Le [rapport R7](../../../artifacts/refonte/codex/R7-rapport.md)
déclare contrôles desktop/cœur/app/typage/validation/manifeste, build et smoke
Electron PASS, avec navigation alias/logo/marqueur.
Ce lot est distinct du R7 causal legacy ; aucune mesure de performance fournie.

## R8

**Liens profonds en développement — fusionné (`e24154c`, `f1d3cf8`).**
Traduction vers l’origine locale autorisée, query/fragment conservés, file
d’attente et rechargement corrigés. Le
[rapport R8](../../../artifacts/refonte/codex/R8-rapport.md) déclare tests de
routage simulés, desktop/cœur/app/typage/validation/manifeste PASS.
Aucun serveur ni lancement Electron natif ; pas de nouvelle preuve système
d’ouverture d’un lien profond.

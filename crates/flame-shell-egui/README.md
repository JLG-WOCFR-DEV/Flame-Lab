# Comparateur eframe C39

La bibliothèque `scene.rs` et les deux shaders sont utilisés **sans duplication**
par les deux exécutables. Elle ne dépend pas de C38. La feature `app` ajoute
uniquement eframe/egui. Eframe 0.36.0 et egui-wgpu 0.36.0 utilisent wgpu 30.0.0 ;
0.37.0 est incompatible avec l'épingle unicode-properties 0.1.3 de GPUI web
lors de la résolution dans ce workspace. Le verrou fixe les transitives.

Construction : [instructions communes](../flame-shell-gpui/README.md).

## Charge identique

- Compute : une texture 3D RGBA16F **64×128×64**, bruit animé par fonctions
  trigonométriques, workgroups 4³. Une seule storage texture.
- Raymarch : **1024×640 pixels**, pas uniformes réglables de 32 à 2048,
  sans sortie anticipée dépendante de la recette ; résultat RGBA8Unorm.
- Composition : un triangle plein écran échantillonne le résultat GPU.
- Paramètres : 32 octets écrits par `Queue::write_buffer` ; aucune copie CPU
  d'image/volume, aucune attente ou lecture GPU par frame.
- Le callback egui encode la charge dans `prepare`, puis compose dans `paint`
  sur le renderer/device/queue d'eframe. Un seul renderer wgpu.
- L'orbite et le zoom changent la longueur des rayons ; le coût peut donc varier
  pendant l'interaction, même à nombre de pas constant.

Les six boutons changent seulement la largeur d'un effet visuel factice. Ils
ne prétendent pas reproduire les recettes du studio.

## Campagne bornée

Mettre l'app au premier plan avec l'outil d'automatisation native. Ne pas lancer les
compilations du lot en même temps. Exemple après construction :

```sh
python3 crates/flame-shell-egui/scripts/package-apps.py
C39_BUNDLE=1 C39_WAIT_FOR_INPUT=1 node crates/flame-shell-egui/scripts/measure.mjs egui egui-512 512
C39_BUNDLE=1 C39_WAIT_FOR_INPUT=1 node crates/flame-shell-egui/scripts/measure.mjs gpui gpui-512 512
```

Exécuter chaque commande de mesure via `portly temp '<commande>' --path <worktree>
--timeout 3m`, puis `portly wait <id>`. Les wrappers `.app` restent dans les
artefacts, sans installation système. L'application reste sous Portly ; l'outil
natif de computer use pilote souris/clavier et observe la fenêtre.

Le lanceur JS prend le verrou GPU machine du dépôt. `C39_WAIT_FOR_INPUT=1`
attend une première action reconnue avant de lancer la chauffe : l'outil peut
ainsi s'attacher à la bonne fenêtre. Puis 5 s de chauffe et 30 s de mesure,
fermeture automatique. `C39_WARMUP` règle la chauffe de 5 à 60 s si nécessaire. Par défaut les
entrées/captures sont externes (`C39_EXTERNAL_IO=1`). Le runner relève le RSS
chaque seconde et nettoie ses enfants même en cas d'échec. Le nombre d'appels aux handlers du banc
est consigné ; il ne suffit pas qu'un script soit lancé.
Une capture explicite peut perturber une image.

`interact.swift` conserve l'alternative CGEvent ciblée par PID. Elle exige déjà
l'autorisation Accessibility, vérifiée sans demander de changement système.
`C39_EXTERNAL_IO=0` l'active, avec le helper de capture Codex à 15 s. Cette voie
n'a pas injecté d'événements depuis Portly sur le Mac de l'essai ; la campagne
`egui-256` est donc seulement une calibration au repos, pas un test d'entrée.
Ne pas lui attribuer une latence ni une capture réussie.

`C39_REPORT=/chemin/rapport.json C39_STEPS=256 <binaire>` suffit pour une
campagne sans automatisation. Sans `C39_REPORT`, fonctionnement interactif,
pas de timestamps ni de readback ; quitter la fenêtre termine l'essai.

Les intervalles sont pris au début de l'encodage du viewport ; ils ne sont pas
des timestamps de présentation du compositeur. La latence mesurée commence
au handler et finit au début de l'encodage de la frame concernée. Elle exclut
l'OS avant le handler, la queue GPU et le scanout ; **input-to-photon non mesuré**.

Les timestamps encadrent la passe compute et la passe raymarch, toutes les
huit images, uniquement dans la fenêtre de mesure de 30 s. Ils sont résolus et mappés **une seule
fois après la campagne**, sans synchronisation dans la boucle. Leur somme
exclut la composition, l'UI et le compositeur macOS. Les tableaux bruts restent
dans le JSON. Le RSS est celui du processus, pas une mesure exhaustive de la
mémoire GPU/WindowServer. La taille binaire est celle du release non strippé.

Le runner est borné à 55 s, ou 120 s en attente de première entrée (plus
l'éventuel supplément de chauffe), et ne démarre aucun serveur. Il refuse un
rapport ancien qui n'aurait pas été réécrit. Les rapports incluent le SHA-256
du binaire mesuré. Pour une session longue
ou un serveur web, utiliser Portly conformément aux règles du dépôt.

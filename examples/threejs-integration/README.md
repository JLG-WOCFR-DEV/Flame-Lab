# Intégration Three.js de Flame Lab

Ouvrir `/examples/threejs-integration/index.html` sur le serveur du dépôt géré
par Portly. L’exemple charge la Torche en pause. Lire avance le temps simulé ;
Recharger repart de la recette ; Retirer conserve le décor et la caméra.
Charger ensemble le JSON et le `.flame-scene` exportés depuis Flame Lab permet
de remplacer l’effet. Une paire invalide conserve l’effet actuel.

`npm run integration-example:build` produit une version autonome dans
`artifacts/integration-example-dist/`. Son entrée reste
`examples/threejs-integration/index.html`, avec les assets relatifs à ce dossier
de sortie. Servir le dossier complet en HTTP ; le charger directement en
`file:` ne constitue pas le parcours testé. Utiliser Portly pour tout serveur.

Le module `src/integration/SharedFlameEffect.ts` reçoit un `WebGPURenderer`
initialisé, son `GPUDevice`, une `Scene`, une `PerspectiveCamera`, les
capabilities et contrôles par défaut du dépôt, puis les deux Blobs.
Il ajoute un root d’effet, partage le renderer/device et laisse l’hôte gérer
animation, taille, caméra et interactions. L’hôte appelle `update(deltaSeconds)`
puis `render()` dans sa boucle. L’effet est initialement en pause ;
`setPaused(false)` le lance. `advanceSteps(n)` sert aux avances explicites
à pas fixe de 1/120 s. Le rattrapage est borné ; `status` distingue temps simulé
et temps abandonné. `dispose()` attend les soumissions, libère les ressources
propres à l’effet et rend le renderer réutilisable.

Un seul effet ou initialisateur est permis par renderer. Le layer 10 est
réservé au volume. La scène hôte doit avoir une transformation monde identité,
et le renderer doit utiliser le backend WebGPU r185 attendu par le dépôt.
La configuration possède sa caméra exportée ; l’hôte choisit explicitement
s’il applique cette pose. Aucun contrôleur de caméra ou écouteur de saisie
n’est installé par l’effet. L’exemple utilise son propre OrbitControls.

Le format JSON v1 référence le bundle v2 par taille et SHA-256, avec les
contrôles, émetteurs, assets intégrés, réglages de flamme/rendu et une éventuelle
source interactive maintenue. Le redémarrage est à t=0, en pause, avec champs
gazeux/pression/flamme vidés, stocks visuels régénérés depuis la recette et
triggers de timeline remis à zéro. Il n’est pas un checkpoint portable du feu
à l’instant de l’export. Les anciennes scènes/bundles gardent leurs lecteurs.

Le chargement vérifie versions, bornes, checksums, chunks et références avant
allocation de l’effet. L’AbortSignal est contrôlé après chaque phase asynchrone.
L’annulation attend la fin des travaux déjà engagés avant le nettoyage ; aucun
effet partiellement initialisé n’est publié. Les modèles GLTF/GLB et leurs
fichiers associés sont fournis par les chunks du bundle validé, sans nouveau
store persistant ni commande réseau pour acquérir un modèle.

Cet exemple est interne au dépôt 2D/3D commun, avec Three.js et les notices
existantes. Il ne constitue pas un paquet npm séparé. Le dossier
[qualification R5c](../../docs/CONFIGURATION_INTEGRATION_R5C_2026_10_10.md)
donne les essais réellement exécutés et leurs limites.

Le volume utilise les lumières analytiques localisées (`PointLight` ou
`SpotLight`), tandis qu’une `DirectionalLight` éclaire seulement le décor
dans ce modèle. L’exemple possède un spot blanc sans ombres, à intensité 320
et portée 30, visant le centre du domaine. Ces valeurs sont artistiques.
Le layer 10 reste réservé lors du chargement : `renderEffect()` active le
spot sur ce layer uniquement pendant `effect.render()`, puis restaure son
masque dans un `finally`. Une lumière de l’hôte laissée sur le layer 10
ferait refuser le prochain import. Le renderer/device et la boucle restent
la propriété de l’hôte ; le root de l’effet ne possède pas ce spot.

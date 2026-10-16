# Delta local — `webgpu_volume_fire.html` vers `VolumeFireEngine.ts`

## Conservé conceptuellement

- dimensions de monde `12 × 12 × 24` ;
- volumes 3D half-float ;
- advection semi-lagrangienne ;
- flottabilité, poids de fumée et curl-noise ;
- divergence, Jacobi et projection ;
- densité, température et âge ;
- `VolumeNodeMaterial`, ombres, scattering, débruitage et bloom ;
- pas de simulation `1/120 s` et maximum huit sous-pas ;
- théière conservée comme fixture visuelle et scène de régression.

## Modifications locales

- extraction de la page monolithique vers une classe de runtime ;
- intégration React avec panneaux séparés ;
- réutilisation obligatoire d’un `GPUDevice` externe ;
- vérification du device partagé après `renderer.init()` ;
- profils de grilles configurables ;
- appoint artistique des deux lumières de surface existantes lorsque l’IBL
  est désactivée ou indisponible, sans modifier les lumières volumétriques ;
- lifecycle explicite et sûr pendant une initialisation asynchrone ;
- suspension lors de `document.hidden` ;
- métriques CPU et timestamps GPU optionnels remontés à l’interface ;
- arrêt/rallumage de l’émission ;
- reset sans reconstruction des volumes, exécuté par passes compute ;
- diagnostics plein écran `density`, `temperature`, `age`, `velocity`, `pressure`, `divergence` et `curl` selon les plans XY/XZ/YZ ;
- capture PNG et rapport JSON local ;
- reçu CPU de restauration issu du remappeur, sans nouveau readback ; le
  workspace présente le choix d'état avant import et rapporte le transfert
  réellement appliqué ;
- reconstruction de la grille grossière densité/température après upload
  des champs restaurés, par une passe existante sur l’opération explicite ;
- fenêtre artistique de refroidissement sur l’émission corps noir, avec
  LUT de chromaticité inchangée et sans calibration physique du modèle ;
- `domain-slab-segment-v1` dans le fork de lighting model : intersection slab
  du segment avec la boîte du domaine avant la boucle en mode transmittance,
  divisions protégées sur axes parallèles et longueur nulle en cas de miss ;
  mêmes pas et uniformes existants, segment upstream gardé en classique ;
  recette de graphe testée sur cas géométriques et smoke native macOS en pause,
  sans revendication de baseline de performance ou de calibration ;
- import local GLB/GLTF avec Meshopt, sélection multi-fichiers ou dossier et résolution des chemins relatifs imbriqués ;
- catalogue de primitives combustibles et sélection utilisateur ;
- bornes de la source volumétrique de repli et position de sa lumière calculées
  sur les triangles sélectionnés, mises en cache à la reconstruction des
  échantillons ; les bornes du décor restent utilisées pour cadrage et collisions ;
- sélection sans échantillons désactive aussi la source volumétrique de repli ;
- picking CPU des interactions par triangle/groupe sélectionné, empreinte du
  rayon projetée avec la caméra, et nettoyage des marqueurs au chargement de scène ;
- film au sol avancé sur CPU au pas simulé fixe, chaleur locale puis propagation
  temporelle à quatre voisins, dose maintenue au temps simulé et packing après
  les sous-pas ; masque R8 dérivé du stock chaud pour une entrée VFX
  unidirectionnelle de chaleur/fumée dans les variantes paresseuses du resolve,
  avec une seule résolution atomique par sous-pas et aucun readback ; la
  réaction du carburant des capsules reste distincte ;
- atténuation basse moins forte lorsque le film chaud émet, avec un minimum
  artistique de rétention de vitesse 0,35 et retour au graphe historique sur
  prédicat inactif ; un uniforme dérivé par sous-pas, aucun dispatch/readback
  supplémentaire ; effet sur la bande basse commune, sans condition physique
  de paroi nouvelle ;
- rejet ou repli robuste pour géométries et normales non finies ;
- remplacement de l’émission dépendante des sommets upstream par un échantillonnage de surface déterministe pondéré par aire ;
- accumulation parallèle par deux atomiques `uint32` en point fixe, puis résolution vers le volume de densité/température ;
- plafonds explicites de surface et de boost pour limiter le risque de débordement des accumulateurs ;
- voxelisation CPU des meshes statiques, double champ RGBA8, distance euclidienne sur grille, normales, fraction sous-voxel et conditions de collision ;
- style de scène et paramètres par défaut ajustés ;
- filtre bilatéral configuré avec un espacement unitaire dans sa résolution
  de travail, séparé de la largeur du noyau ; les coefficients restent ceux
  du node Three.js piné, sans copie ni modification de sa source ;
- Inspector Three.js remplacé par l’interface React.

## Divergences assumées

- expérience optique `lifetime-emission-absorption-v1` : durée de vie R32F
  partagée, emission et absorption artistiques liées, intégration analytique
  homogène avec série pour petits tau ; uniformes transitoires désactivés
  par défaut, fallback classique après restore/reset et aucun readback de rendu ;

- l’interface native Inspector n’est pas intégrée ;
- la rampe et les lumières restent simplifiées par rapport aux nodes complets de la référence ;
- les diagnostics sont propres à Flame Lab et ne cherchent pas à reproduire exactement les vues Inspector upstream ;
- la théière upstream est une fixture, pas un cas spécial dans le kernel d’émission ;
- aucune prétention de parité pixel exacte avant validation navigateur ;
- l’import ne prend pas encore en charge Draco, KTX2, skins, morphs animés ou instances dynamiques ;
- les obstacles sont statiques et voxelisés ; ils ne disposent pas encore de cut-cells, vitesse de paroi ou animation continue.

### Foyer prescrit à réserve VFX (3 octobre 2026)

Gain uniforme vec4 par primitive sélectionnée et dose artistique locale dans
le kernel surfacique adapté. Le plafond combiné aire × boost de mouvement
reste identique ; la source bois renonce au boost de mouvement et au seed
volumétrique global. Sources historiques unitaires, un resolve, aucun
readback ou texture ajouté. Noircissement et braises par clones standards
réversibles ; géométrie intacte. Le modèle réduit de pyrolyse n’est pas câblé.

### Nappe paramétrée et support monde (3 octobre 2026)

La recette Nappe retient un pic artistique corps noir de 2600 plutôt que
3800. Seul ce contrôle existant change ; pas de modification du shader,
de la LUT ou de la simulation. Les autres scènes guidées conservent 3800.

La restauration de scène attend maintenant la reconstruction collision
existante lorsqu’elle est activée, avant publication du document prêt.
Le décor de pièce v2 et la conservation de l’alpha des matériaux importés
ajoutent une coupe de présentation sans changer l’extraction des triangles
solides. Le foyer reste prescrit ; les opérateurs GPU de frontière/projection
et leurs limites SDF ne sont pas changés par ce lot.

Évolution du look : le même RGBA8 devient un état linéaire prémultiplié stock/chaleur/eau/
couverture, consommé par `MeshPhysicalNodeMaterial`. Rugosité et palette
dépendent de cet état ; `bumpMap` r185 ajoute deux échantillons pour les normales
de bord, sans déplacer le support. Un node d’environnement original fournit
deux lobes de studio via le contexte `getUV/getTextureLevel` de l’EnvironmentNode
piné. Aucun code Three.js modifié, map, PMREM, capture ou lumière ajouté ;
look artistique, pas une validation de physique.

Préparation explicite des paramètres de film déjà sérialisés, sans modifier
les kernels de simulation. La présentation originale Flame Lab utilise une
plaque monde de deux triangles, initialement un matériau standard node, et la
texture sRGB existante. Les proxies surfaciques restent masqués et réversibles,
y compris après la commande générale de visibilité des objets. Aucun readback,
device ou dispatch ajouté ; la plaque ajoute un draw de présentation.

### R2c — prototype camera-forward-opaque-segment-v1

Le fork volumétrique possède un uniforme opt-in de direction et de bornage
opaque avant la marche : départ caméra, projection view-Z, puis slab du domaine.
Un segment nul ne marche pas. Historique conservé ; CPU et shader/captures
locaux passent, coût refusé, profils/export et contours restent ouverts.
Aucune nouvelle texture ni lecture GPU par frame, aucune reprise WGSL Fire Pro.

### Export explicite annulable (10 octobre 2026)

Le bake utilise des ticks et un encodage annulables, avec restauration dans
`finally`. Le signal reste hors du document/sidecar. Les contrôles de bake et
de retour ne forcent plus la réinitialisation d’un domaine inchangé, afin de
conserver le stock du film au sol. Aucun readback n’entre dans le rendu normal.

### Collecte amortie R4a du 10 octobre 2026

Le corps historique dye est factorisé entre deux nœuds : le second ajoute
une réduction originale Flame Lab des champs courants en mémoire de groupe.
Le transport, le push-out et le masking restent partagés. Buffers de bornes
existants, aucune lecture GPU par frame ; prototype désactivé, coût NO-GO
sur le plein. Aucun code Fire Pro adapté ni nouvelle provenance tierce.

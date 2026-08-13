# Import GLTF/GLB et émetteur surfacique

## Statut

Implémenté dans `0.4.0-alpha.4`, validé statiquement et par test statistique sans navigateur. Le fonctionnement WebGPU réel doit encore être exécuté sur une machine compatible.

## 1. Import local

`src/volume/LocalGltfAssetLoader.ts` utilise `GLTFLoader.parseAsync()` et un `LoadingManager` avec `setURLModifier()`.

### Entrées acceptées

- un seul fichier racine `.glb` ou `.gltf` par import ;
- pour `.gltf`, les `.bin` et images externes doivent être sélectionnés en même temps ;
- le bouton **Importer un dossier** conserve `webkitRelativePath` lorsque le navigateur le fournit ;
- URI `data:` intégrées ; les URI `blob:` fournies par le modèle sont refusées ;
- Meshopt ;
- PNG, JPEG, WebP et AVIF pris en charge par le navigateur/loader.

### Garde-fous

- plusieurs racines sont refusées ;
- l’import est limité à `256` fichiers et `256 MiB` cumulés ;
- les noms de ressources ambigus sont signalés ;
- tous les schémas externes et les URL protocol-relative sont bloqués, notamment HTTP(S), FTP, `file:`, `blob:`, `ws:` et schémas personnalisés ;
- la base `flame-local:///…` reprend le dossier relatif de la racine afin de résoudre les sous-dossiers et `../` sans accès réseau ;
- une ressource relative manquante produit un message explicite ;
- Draco et KTX2/BasisU requis sont refusés avant parsing ;
- les object URLs sont révoquées après la fin du parsing ;
- l’import est générationnel : un résultat terminé après un changement de backend ou un second import est détruit.

## 2. Normalisation de scène

Les caméras et lumières importées sont retirées. Le modèle est :

1. encapsulé dans un groupe racine dédié ;
2. mis à l’échelle pour que sa plus grande dimension mesure environ `2.8` unités ;
3. centré sur `X/Z` ;
4. aligné par son point bas sur le sol ;
5. placé dans le domaine volumétrique.

Les matériaux d’origine restent visibles. Les meshes reçoivent les ombres, mais ne deviennent pas encore des obstacles du solveur.

## 3. Catalogue de primitives

`src/volume/SurfaceEmitterSampler.ts` traverse les meshes statiques et crée une entrée par groupe de géométrie et indice de matériau.

Pour chaque primitive :

- identifiant stable fondé sur le chemin de scène, le groupe et le matériau ;
- nom du mesh et du matériau ;
- plage `drawRange`/groupe ;
- nombre de triangles non dégénérés ;
- aire après transformations relatives à la racine normalisée ;
- état compatible ou raison du rejet.

Les `SkinnedMesh` et `InstancedMesh` sont affichés comme non compatibles dans ce jalon. Le prétraitement refuse plus de `10 000` objets, `2 048` primitives ou `500 000` triangles candidats afin d’éviter un blocage CPU/React incontrôlé.

## 4. Échantillonnage pondéré par aire

Pour chaque triangle compatible :

\[
A_t = \frac{1}{2}\lVert(p_1-p_0) \times (p_2-p_0)\rVert
\]

Les aires cumulées construisent une CDF. Un RNG Mulberry32 déterministe, seedé par `0x5f3759df`, choisit un triangle par recherche binaire. Le point est uniforme sur le triangle grâce à :

```text
s  = sqrt(r1)
b0 = 1 - s
b1 = s * (1 - r2)
b2 = 1 - b0 - b1
p  = b0*p0 + b1*p1 + b2*p2
```

Les normales sont interpolées avec les mêmes barycentriques. Si la géométrie ne possède pas de normales, une normale de face est calculée.

Le nombre de points surfaciques dépend du profil et du réglage utilisateur. Les mêmes points restent en mémoire jusqu’à un changement de sélection, d’émetteur ou de nombre d’échantillons ; il n’y a donc pas de reconstruction CPU par frame.

## 5. Accumulation GPU

Chaque point est transformé par la matrice de l’émetteur, décalé selon sa normale et légèrement jitteré. Sa contribution dépend de :

```text
aire sélectionnée
× débit par unité d’aire
× dt fixe
× densité ou température
÷ nombre d’échantillons
```

Plusieurs points peuvent viser le même voxel. WebGPU ne fournissant pas d’atomiques flottantes portables, le moteur convertit les contributions positives en point fixe avec un multiplicateur `250 000`, puis utilise deux `uint32` atomiques par voxel :

```text
density
temperature
```

Une passe de résolution :

1. charge les deux valeurs atomiques ;
2. les reconvertit en flottants ;
3. remet les atomiques à zéro ;
4. additionne les contributions au champ advecté ;
5. écrit le champ courant.

Pour limiter les risques de wrap `uint32`, le boost de mouvement est plafonné à `16` et l’aire simulée à `256` unités carrées après normalisation. L’aire géométrique complète reste visible dans les diagnostics et un avertissement signale le plafonnement. Les constantes d’implémentation correspondantes sont `MAX_EMISSION_MOVEMENT_FACTOR = 16` et `MAX_EMISSION_SURFACE_AREA = 256`. Avec huit émetteurs simultanés aux maxima de l’interface (`débit = 2`, `densité = 20`, `température = 12`, `dt = 1/120`), la somme pessimiste dans un seul voxel reste respectivement à environ `2,731 × 10^9` et `1,638 × 10^9`, sous la limite `uint32`.

## 6. Fixture de régression

[`../public/fixtures/surface-emitter-regression.gltf`](../public/fixtures/surface-emitter-regression.gltf) contient :

- un panneau de 2 triangles ;
- un panneau de 126 triangles à pas très non uniforme ;
- la même aire pour les deux surfaces ;
- un buffer binaire embarqué.

`npm run emitter:check` génère aussi deux maillages équivalents en mémoire, effectue `80 000` tirages par maillage et vérifie centroïdes et fractions par quadrants. Ce test détecte une régression vers une sélection uniforme par triangle ou sommet. Dans l’interface, **Ajouter la fixture 2 / 126 triangles** récupère ce fichier avec `import.meta.env.BASE_URL`, le convertit en `File`, puis utilise exactement le même pipeline d’import que les fichiers choisis par l’utilisateur.

## 7. Limites

- pas de Draco ni KTX2 ;
- pas de skins, morphs animés ou instances dynamiques ;
- pas de masque texture combustible ;
- pas de propagation sur la surface ;
- jusqu’à huit émetteurs dans une scène partagée ;
- aucun obstacle volumétrique issu du mesh ;
- l’aire est recalculée lors de l’import, pas lors d’une déformation animée ;
- la physique reste VFX et incompressible.

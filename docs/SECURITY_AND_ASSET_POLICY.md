# Sécurité, assets et supply chain

## 1. Menaces pertinentes

- dépendance npm ou source upstream non pinée ;
- shader ou fichier GLB non fiable ;
- allocation GPU excessive ;
- boucle infinie/compilation coûteuse ;
- fuite de ressources ;
- URL distante chargée implicitement ;
- télémétrie non consentie ;
- code tierce sous licence incompatible.

## 2. Assets GLTF/GLB

Avant import :

- taille maximale configurable ;
- nombre maximal de meshes, primitives, sommets, triangles, matériaux et textures ;
- dimensions et formats de textures contrôlés ;
- rejet des buffers externes distants par défaut ;
- pas de scripts exécutables ;
- triangles dégénérés filtrés ;
- bounding box et échelle inspectées ;
- estimation mémoire avant allocation ;
- annulation et timeout du prétraitement.

Le décodage lourd peut être placé dans un Worker, mais les objets GPU restent créés dans le contexte approprié.

## 3. Shaders

- pas de compilation Slang fournie à un asset utilisateur dans le navigateur ;
- WGSL custom utilisateur hors MVP ;
- modules internes versionnés et vérifiés ;
- error scopes ;
- limites de workgroup/bindings ;
- pas de `eval` ou génération de code depuis un preset.

## 4. Upstream

Le fetch Three.js :

- suit uniquement les URLs du lock ;
- vérifie Git blob SHA ;
- limite la taille ;
- écrit atomiquement ;
- n’exécute pas le contenu ;
- conserve la licence.

## 5. Déni de service GPU

- profils qualité bornés ;
- allocation testée avant swap ;
- confirmation pour Ultra ;
- limite de DPR ;
- pause onglet caché ;
- cap de sous-pas ;
- watchdog applicatif sur erreurs répétées ;
- fallback vers profil inférieur après échec d’allocation, pas boucle de retry infinie.

## 6. Confidentialité

- aucune télémétrie externe par défaut ;
- rapports exportés localement ;
- noms de fichiers utilisateur non envoyés ;
- consentement explicite avant analytics futurs ;
- logs nettoyés des chemins locaux si partagés.

## 7. Licence et provenance

Aucune copie de code tierce n’est admise sans :

```text
repository
tag/commit
fichier source
hash
licence
notice
modifications locales
```

## 8. Reporting

Un problème de sécurité est décrit dans `SECURITY.md` sans publier de données sensibles ou d’exploit actif dans une issue publique.

## Import GLTF/GLB local

Le chargeur alpha.4 applique une allowlist : URI `data:` intégrées et fichiers explicitement sélectionnés. Les schémas externes (`http:`, `https:`, `ftp:`, `file:`, `blob:`, `ws:` et schémas personnalisés) ainsi que les URL `//…` sont refusés. Les object URLs créées par Flame Lab servent uniquement de résultat du résolveur local et sont révoquées après parsing.

## SHA-256 des bundles

Le SHA-256 par chunk protège contre la corruption accidentelle et les modifications non reflétées dans le manifest. Il ne prouve pas l’identité de l’auteur et ne rend pas un bundle de confiance. La validation de chemins, de tailles, de grilles, de couverture du payload et de références d’assets reste appliquée avant mutation du store.

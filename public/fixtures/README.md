# Fixture d’émetteur surfacique

`surface-emitter-regression.gltf` contient deux panneaux de même aire géométrique :

- un panneau grossier de 2 triangles ;
- un panneau dense de 126 triangles et à pas non uniforme.

Ils servent à vérifier que le débit d’émission dépend de l’aire sélectionnée et non du nombre de sommets ou de triangles. Importer le fichier dans Volume3D, activer un panneau à la fois et comparer les rapports JSON et les captures après un reset identique.

Le buffer binaire est intégré en URI `data:` ; aucun fichier annexe n’est requis.

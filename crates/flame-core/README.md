# Flame S1 — cœur visuel expérimental

Port de la recette Bois M de Flame Core v2, destiné à la porte C38, sans
modification du moteur TypeScript de référence. Le workspace utilise wgpu
30.0.1 (Metal natif, WebGPU navigateur), et son `Cargo.lock` est suivi.

`src/cpu.rs` contient les miroirs indépendants de réaction visuelle,
multigrille et émission lumineuse, ainsi que les générateurs déterministes
de bruit, solides et LUT. `scripts/s1/export-reference.mjs` produit les
fixtures depuis les miroirs TS ; les volumes exportés servent aux tests
bit à bit, jamais de raccourci d'initialisation du moteur Rust.

`src/gpu.rs` possède le device, les textures, les pipelines et leurs bind
groups. Les shaders `sim.wgsl`, `multigrid.wgsl`, `render.wgsl` suivent
l'ordre du moteur TS : 49 dispatches par pas, trois passes de lumière et
occupation C18, raymarch à 640×450 puis composition à 1280×900.
Les formats sont RGBA16F pour les champs, R32F pour la pression et
l'occupation, R8 pour les solides, RGBA8 pour le bruit. Aucune passe
compute ne lie plus de deux storage textures.

Le prototype a une scène et une grille fixes, un pas de 1/60 s et une
caméra de recette. Il ne fournit pas un studio ni une API de presets
arbitraires. Tous les effets sont visuels. Bloom et accumulation temporelle
sont absents ; le banc TSL les contourne également. Les trois solides
restent actifs, avec un fond constant et sans maillage de décor.

`frame()` encode et soumet uniquement. Les 600 images disposent chacune
de douze indices timestamp distincts, répartis sur deux query sets sous
la limite de 4096. Après la fenêtre, le banc attend son achèvement,
résout les requêtes, puis effectue une seule lecture CPU. Il conserve les
bornes brutes : sur Metal, les passes peuvent se chevaucher ; le total
est leur union, comme C17, jamais la somme des durées de passe.

`dispose()` est idempotent et détruit ressources et device. La liaison web
accepte un `AbortSignal` à l'initialisation et vérifie l'annulation aux
frontières asynchrones. Les captures de champs et d'images sont des
opérations explicites du banc, hors mesure. Le natif et la campagne web
prennent le verrou exclusif de boucle locale 47391.

Commandes reproductibles et résultats réels :
[Journal C38](../../docs/refonte/journal/C38.md).
Le serveur de développement s'enregistre exclusivement dans Portly.
La route `/s1.html?engine=tsl` ou `?engine=wasm` est servie par un middleware
dans `scripts/s1/serve.mjs`, sans fichier HTML racine ni entrée de build.

Les shaders sont adaptés des sources internes Flame Lab mentionnées dans
le brief. Dépendances : wgpu/naga et wasm-bindgen (MIT ou Apache-2.0),
serde/serde_json (MIT ou Apache-2.0), bytemuck (Zlib, Apache-2.0 ou MIT),
png (MIT ou Apache-2.0), pollster (MIT ou Apache-2.0) ; versions et
résolution transitive dans `Cargo.lock`. Documentation API consultée :
https://docs.rs/wgpu/30.0.1/wgpu/struct.Device.html.

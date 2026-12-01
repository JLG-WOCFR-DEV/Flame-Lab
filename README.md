<!-- readme-explicatif-fr -->

# Flame Lab · Fabriquer une flamme numérique

Créer des flammes et de la fumée, jouer avec les recettes et mesurer le coût d’un effet dans Flame Core v2.

*Version documentée sur la branche `main`, révision `2f40fb54`.*

![Visuel d’ouverture de Flame Core v2, affiché pendant le chargement du studio.](docs/readme/01-apercu.webp)

*Visuel d’ouverture de Flame Core v2, affiché pendant le chargement du studio.* [Source](https://github.com/JLG-WOCFR-DEV/Flame-Lab/blob/2f40fb5405824229fedd25937a9bb0abd837cbd6/core.html)

## L’idée centrale

La simulation fournit des champs et le rendu les transforme en émission et en extinction. La fumée visible dépend à la fois des volumes obtenus et du transfert de lumière dans ces volumes.

## Suivre le code

- [`src/core-app/main.ts`](https://github.com/JLG-WOCFR-DEV/Flame-Lab/blob/2f40fb5405824229fedd25937a9bb0abd837cbd6/src/core-app/main.ts)
- [`crates/flame-core/shaders/render.wgsl`](https://github.com/JLG-WOCFR-DEV/Flame-Lab/blob/2f40fb5405824229fedd25937a9bb0abd837cbd6/crates/flame-core/shaders/render.wgsl)
- [`crates/flame-core/src/pipeline.rs`](https://github.com/JLG-WOCFR-DEV/Flame-Lab/blob/2f40fb5405824229fedd25937a9bb0abd837cbd6/crates/flame-core/src/pipeline.rs)
- [`docs/README.md`](https://github.com/JLG-WOCFR-DEV/Flame-Lab/blob/2f40fb5405824229fedd25937a9bb0abd837cbd6/docs/README.md)

## Stack technique

TypeScript, React pour certaines interfaces, WebGPU/WGSL, cœur Rust et WASM avec variantes natives de laboratoire.

## Un pas de fluide puis une image

Le solveur suit des champs dans une grille. L’advection transporte les quantités selon la vitesse. Une injection ajoute les sources. La projection utilise la divergence de la vitesse pour calculer une correction de pression. Le registre Rust organise les passes de calcul et les liaisons WebGPU. Le solveur planaire a ses propres kernels et ne doit pas servir à déduire le comportement du volume 3D.

Dans le rendu volumique, une portion de rayon atténue ce qui se trouve derrière elle. Pour une extinction constante `σ` sur le segment, la transmittance suit `T = exp(−σ·Δs)`. Pour voir pourquoi un nuage devient opaque, comparer une modification du champ de densité et une modification du réglage d’extinction. Ces deux gestes peuvent assombrir la même région par des chemins différents.

## Essayer

Partir d’une recette connue, modifier l’émission à caméra constante puis comparer visuellement la flamme et la fumée. Relever séparément le coût simulation et le coût rendu.

## Pour aller plus loin

- [Guide d’origine](README-GUIDE.md)
- [Tutoriel Nodevember de yapitw, modèle éditorial](https://github.com/yapitw/nodevember/blob/main/2026/day02-furniture-v3-corner/tutorial/README.md)
- [Autre tutoriel Nodevember sur le sujet · Fumée volumique](https://github.com/yapitw/nodevember/blob/main/2026/day20-smoke-v10-cream-plume/tutorial/README.md)

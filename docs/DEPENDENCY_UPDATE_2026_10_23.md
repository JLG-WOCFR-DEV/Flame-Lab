# Dépendances — 23 octobre 2026

Mise à jour demandée par l'utilisateur. Versions npm consultées le 23 octobre ;
versions exactes conservées dans `package.json` et `package-lock.json`.
Version produit inchangée : `0.7.0-alpha.1`.

| Paquet | Avant | Après |
| --- | --- | --- |
| dialkit | 1.4.3 | 2.0.2 |
| motion | 13.1.1 | 14.6.0 |
| react / react-dom | 19.2.8 | 19.3.1 |
| three | 0.185.1 | 0.186.1 |
| @types/react | 19.2.18 | 19.3.0 |
| @types/react-dom | 19.2.5 | 19.3.0 |
| @types/three | 0.185.4 | 0.186.0 |
| @vitejs/plugin-react | 6.1.1 | 6.1.2 |
| @webgpu/types | 0.1.72 | 0.1.74 |
| electron | 44.0.0 | 45.0.0 |
| electron-builder | 26.15.7 | 26.15.7 |
| playwright | 1.62.1 | 1.64.1 |
| typescript | 7.0.2 | 7.1.0-beta |
| vite | 8.2.2 | 8.3.5 |

`electron-builder` reste en 26.15.7 : le tag npm `latest` désigne 26.15.3,
qui serait une régression de version. Les dépendances transitives vulnérables
ont été actualisées dans les plages compatibles par `npm audit fix`, sans
`--force` ni override : 11 paquets modifiés, puis zéro vulnérabilité signalée.

## TypeScript 7.1

La [publication officielle du 20 octobre](https://devblogs.microsoft.com/typescript/announcing-typescript-7-1-beta/)
est une bêta ; le tag stable reste 7.0.2. La bêta exacte est épinglée,
sans adopter les nightlies.

`tsconfig.json` utilise les types `ES2026`. Les cibles TypeScript et Vite
restent ES2023 : les déclarations récentes n'ajoutent aucun polyfill.

- **Appliqué** : les codecs `Uint8Array.toBase64()` / `fromBase64()` simplifient
  le transport dans [share.ts](../src/core/persistence/share.ts). Leur présence
  est vérifiée séparément et l'ancien chemin `btoa` / `atob` reste disponible.
  Les liens v1 restent identiques octet pour octet, avec contrôle des bits de
  padding, validation UTF-8 stricte et limites existantes.
- **Appliqué dans le complément ci-dessous** : `Uint8Array.toHex()` simplifie
  la sortie de [checksum.ts](../src/scene/checksum.ts), avec détection de la
  méthode et maintien du codec historique.
- **Appliqué dans le complément** : une déclaration ambiante avec attribut
  `type: "text"` type les 20 imports WGSL. L'adaptateur Vite les abaisse vers
  son chargeur `?raw` avant émission pour les navigateurs.
- **Appliqué à l'outillage** : `typescript/sync` analyse ces imports par AST ;
  ses snapshots permettent de tester leur contrat sémantique. Aucun compilateur
  TypeScript n'est chargé par l'application dans le navigateur.

### Complément : adoption des autres pistes

La sortie SHA-256 reste une chaîne de 64 chiffres hexadécimaux minuscules ;
seul son encodage final utilise `toHex()` si la méthode existe. Les vecteurs
connus, les frontières de blocs, le streaming et les entrées Blob sont comparés
à `node:crypto` avec la méthode présente puis masquée. Les formats de scène,
bundle v2 et liens partagés restent inchangés.

Les imports des trois solveurs Planar2D indiquent désormais
`with { type: 'text' }`. La déclaration
[text-imports.d.ts](../src/shaders/text-imports.d.ts) ne couvre que les WGSL
avec cet attribut. Vite 8.3.5 seul échoue à charger la fixture WGSL avec cette
syntaxe ; le [plugin local](../scripts/shader-text-imports.mjs) analyse les
imports et réexports statiques avec l'AST natif TypeScript 7.1, puis retire les
attributs et conserve le chargeur texte Vite existant. Les imports WGSL sans
l'attribut attendu et les imports dynamiques directs sont refusés explicitement.
Les sources shader et kernels restent inchangés.

`npm run shader:imports:check`, intégré à `shader:check`, vérifie la transformation
avec commentaires et attributs multilignes, la fidélité des octets après un vrai
build ES2023, le refus d'un fichier absent et le typage sémantique. Des snapshots
en mémoire contrôlent que l'export est une chaîne, que les attributs absents ou
incorrects ne correspondent pas à la déclaration et qu'un ancien snapshot reste
valide. Les leases AST, snapshots et processus du compilateur sont libérés
explicitement ; aucune syntaxe `using` n'est imposée au runtime Node 22.
Le plugin entre aussi dans l'empreinte des sources de build, avec un test
d'invalidation de provenance après sa modification.

La cible ES2023 est conservée. Le JavaScript servi et compilé utilise des
modules de chaînes ordinaires : il ne dépend pas du support natif des modules
texte ou des nouveaux attributs d'import par le navigateur.

Vérifications du complément :

- `npm run validate:project` avant modification : réussi.
- Contrats des imports, checksums et typecheck : réussis sous Node 26.12.1 et
  Node 22.16.0, dont le double indépendant `Buffer` lorsque le runtime n'a pas
  encore `toHex()`.
- `npm run validate:project` après modification : réussi. La première
  tentative échoue dans le test existant d'annulation Worker
  `test-core-obstacles.mjs:179` (annulation programmée après 10 ms, rejet
  `AbortError` non observé). Une seconde exécution complète réussit sans
  modification du test ni du code obstacles. Les contrôles de provenance,
  scènes, corruptions et collisions mobiles passent aussi.
- Build multipage `npm exec -- vite build` : réussi après la validation et
  le typecheck. Les avertissements de taille de chunks et d'import dynamique
  de `bakeCancellation.ts` restent présents.
- Chrome, Edge et WebKit Playwright : **6/6 combinaisons** développement /
  module compilé ES2023 réussies. Les trois classes de solveur se chargent,
  les 20 sources WGSL sont identiques aux fichiers générés et les SHA-256
  correspondent à `node:crypto`, avec puis sans `toHex()`. Aucune exception
  de page. Rapport :
  `output/playwright/ts71-followup-2026-10-23/browser-report.json`.
  Le binaire WebKit correspondant à Playwright a été installé pour ce contrôle.
- Smoke Planar2D Chrome en développement : compilation et état prêt à MAC
  768², puis état prêt à MAC 1024² après 20 gestes de zoom/déplacement,
  huit niveaux multigrille et aucune exception de page. Le script complet
  échoue ensuite sur son délai de 30 s au rebasculement après rechargement ;
  cette dernière étape n'est donc pas qualifiée. Rapport conservé sous
  `output/playwright/ts71-followup-2026-10-23/planar-dev/`.

Ces contrôles de chargement et d'encodage ne qualifient pas les performances,
Safari réel, Firefox, le mobile réel ou le comportement physique des solveurs.

## Migrations nécessaires

L'inspection du paquet Three.js r186 montre que `WebGPURenderer.dispose()`
attend désormais le backend et ses requêtes temporelles. `FlameCore.dispose()`
retourne donc une promesse idempotente ; l'hôte attend sa résolution avant le
renderer suivant, y compris après annulation ou échec de compilation.
Les ressources restent libérées après le dernier accès de préchauffage.
Les tests utilisent les vraies méthodes du cœur avec des ressources CPU
différées ; ils vérifient aussi qu'un hôte suivant attend cette libération.

Les forks et le source lock r185 conservent leur provenance historique.
Le `VolumetricLightingModel.js` des deux paquets inspectés est identique.
Le [guide r185 → r186](https://github.com/mrdoob/three.js/wiki/Migration-Guide#185--186)
a été vérifié ; aucun kernel local n'est modifié dans ce lot.

DialKit conserve les exports React et les sélecteurs CSS utilisés par le dépôt.
Le filtre de police distante Vite reste applicable. Le
[guide Motion 14](https://motion.dev/docs/react-upgrade-guide#140)
n'annonce aucune rupture publique pour React.

Le preload Electron utilise seulement `electron`, `process` et les API Web,
compatibles avec la suppression des anciens shims dans
[Electron 45](https://www.electronjs.org/blog/electron-45-0).
Le minimum du paquet macOS est aligné sur macOS 13.
Le binaire Electron se télécharge à la première utilisation ;
`npm run desktop:install` permet de le préparer explicitement avant une session
hors ligne ([documentation](https://www.electronjs.org/docs/latest/tutorial/installation#binary-download-step)).

## Vérifications

- Validation initiale `npm run validate:project` : réussie avant modification.
- Typecheck initial puis TypeScript 7.1 bêta : réussis.
- Tests ciblés `test-app-lifecycle.mjs` et `test-core-persistence.mjs` : réussis.
  Les codecs sont exercés avec les deux API, chacune seule et aucune ; sous
  un runtime dépourvu des API, un double indépendant vérifie leur contrat.
- `npm audit fix` : zéro vulnérabilité signalée après mise à jour.

- `npm run validate:project` après mise à jour : réussi, y compris les contrôles
  de collisions mobiles, documents, provenance et intégrité des fixtures.
- Sous Node 22.16.0 épinglé : typecheck, persistance et lifecycle réussis.
- Installation propre `npm ci --ignore-scripts` dans un dossier temporaire :
  réussie, 321 paquets installés, zéro vulnérabilité signalée. Le binaire
  Electron est installé et testé séparément.
- Build multipage : réussi avec `npm run package:check`, `npm run typecheck`
  puis `npm exec -- vite build`. Le premier `npm run build` a révélé une
  assertion historique sur `THREE.REVISION === '185'`, alignée sur r186 sans
  modifier les assertions AgX. La seconde exécution a été arrêtée pour éviter
  de doubler la validation statique déjà en cours. Tous les contrôles de ce
  script sont couverts par la validation complète et ces commandes de build.
  Avertissements conservés : chunks >500 kB et import dynamique inefficace de
  `bakeCancellation.ts` déjà importé statiquement.
- Chrome 155.0.8059.86 en développement : six recettes, tiers S/M, outils,
  setters Expert, mobile émulé, BFCache, absence de WebGPU ; aucune erreur,
  pic d'un seul device vivant. Rapport :
  `output/playwright/dependencies-2026-10-23/studio/browser-report.json`.
- Electron 45.0.0 / Chromium 156.0.8078.48 / Node 24.22.0, macOS arm64,
  développement : **19/19 cas réussis**, notamment liens profonds et
  aller-retour studio/legacy. Aucun crash de renderer ou processus GPU,
  aucune exception ; le seul message console d'erreur est le refus attendu
  de navigation vers `file:`. Rapport :
  `output/playwright/dependencies-2026-10-23/electron/native-report.json`.
- Legacy Chrome : démarrage WebGPU réussi en développement et sur le bundle
  compilé ; le curseur DialKit de densité en développement passe de 8 à 10 et
  le contrôle natif reflète 10. Les trois curseurs de la section Émission
  sont aussi visibles en production, avec un runtime prêt sans device loss.
  Les avertissements TSL de retours dans un
  `Fn()` inline sont conservés ; l'implémentation concernée de
  `ConditionalNode.js` est identique dans les paquets r185 et r186 inspectés.
- Studio compilé, Bois S : phase prête, un canvas, aucune exception ni erreur
  console au démarrage. Captures studio/legacy inspectées dans
  `output/playwright/dependencies-2026-10-23/` ; le smoke test ne qualifie pas
  leur apparence à temps stabilisé ni leurs performances.

Les campagnes de performances, Windows/NVIDIA, Safari réel, Firefox et mobile
réel, la signature et l'empaquetage desktop ne sont pas exécutés dans ce lot.
Les qualifications historiques ne sont
pas transférées automatiquement aux nouvelles versions.

## Retour arrière

Pour le seul complément TypeScript, rétablir ensemble les imports `*.wgsl?raw`
des trois solveurs et leur ancienne déclaration, retirer le plugin Vite et son
contrôle sémantique, puis restaurer l'encodage hexadécimal historique. Retirer
aussi le plugin des cibles d'empreinte et de leur fixture de provenance. Aucun
kernel, format de scène ou niveau minimal de navigateur ne dépend de ce lot.

Revenir ensemble aux versions de `package.json` et `package-lock.json`, à la
bibliothèque TypeScript précédente et aux adaptations de lifecycle de ce lot,
puis exécuter `npm ci` et redémarrer le serveur via Portly. Les formats de scène,
bundle et lien partagé ne changent pas.

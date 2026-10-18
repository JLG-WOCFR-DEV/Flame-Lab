# Application Electron macOS

Depuis C8, Electron ouvre le studio Flame Core v2 (`index.html`). Le menu Fichier
« Ouvrir le labo legacy » charge `legacy.html` dans la même fenêtre ;
« Ouvrir le studio » permet le retour. Les campagnes gelées utilisent le
sélecteur d’URL `--entry=legacy.html`, sans changer leurs API ni leurs métriques.

Version active : **`0.6.6-alpha.3`**. La cible desktop utilise Electron
**44.0.0** et electron-builder **26.15.7**, épinglés exactement dans le
lockfile npm.

## Périmètre

- macOS Apple Silicon (`arm64`) ;
- même renderer React/Vite et mêmes backends WebGPU que la version navigateur ;
- sortie locale `.app`, puis DMG et ZIP pour la distribution ;
- pas d’auto-update, télémétrie ni accès système privilégié ;
- canal desktop unidirectionnel limité aux commandes de menu explicitement listées ;
- cette cible produit ne remplace pas la gate navigateur Windows/NVIDIA.

## Architecture de sécurité

Le build Vite est servi depuis `dist/` par le protocole standard et sécurisé
`flame-lab://app/`. Le chemin demandé est résolu sous `dist/` et toute sortie de
ce répertoire est refusée.

La fenêtre Electron conserve :

- `contextIsolation: true` ;
- `nodeIntegration: false` ;
- `sandbox: true` ;
- `webSecurity: true` ;
- CSP restrictive sur le protocole packagé, avec la seule évaluation WebAssembly requise par le runtime WebGPU ;
- import Google Fonts de DialKit retiré au build, avec conservation des polices système locales ;
- permissions navigateur refusées par défaut ;
- navigation hors de l’application et création de WebView interdites ;
- ouverture externe limitée aux URL HTTPS explicitement cliquées.

Le preload expose uniquement `window.flameLabDesktop` avec la plateforme,
l’architecture, les versions Electron/Chromium/Node et l’abonnement
`onCommand`. Ce dernier reçoit seulement les identifiants de commandes présents
dans une liste blanche partagée par le main et le preload. Le renderer ne peut
ni envoyer ni invoquer de message IPC et aucun accès au système de fichiers
n’est exposé.

Le shell refuse une seconde instance, recentre la fenêtre existante et propose
un rechargement borné si le renderer devient non répondant ou disparaît. Un
second échec ne déclenche pas de boucle automatique.

## Intégration macOS

Le menu natif expose les actions déjà implémentées par le workbench : nouvelle
scène, sauvegarde locale, restauration, export portable, pause, preset 60 Hz,
reset, capture, modes Création/Labo, profiler, palette et guide. Les mêmes
actions restent disponibles dans l’interface et la palette de commandes.

La largeur minimale de la fenêtre est de 840 px. Sous 900 px, le viewport et le
panneau se placent verticalement et le document devient scrollable, ce qui rend
Flame Lab utilisable en Split View sur macOS.

WebGPU ne demande aucun flag Chromium expérimental. L’accélération matérielle
reste active et le smoke test vérifie un adaptateur réel dans un contexte sûr.

## Développement

Les serveurs persistants restent sous Portly, conformément à la politique du
projet :

```bash
portly status --json
npm run desktop:dev
```

`desktop:dev` se connecte à `http://127.0.0.1:5199`. Il ne démarre pas Vite et
ne crée donc pas un second serveur concurrent. Pour détacher les DevTools :

```bash
FLAME_LAB_ELECTRON_DEVTOOLS=1 npm run desktop:dev
```

## Build et vérification

```bash
npm run desktop:check
npm run desktop:build
npm run desktop:smoke
npm run desktop:package
```

`desktop:build` produit des URL d’assets relatives (`vite build --base ./`).
`desktop:smoke` charge ce build via `flame-lab://`, monte l’interface cachée,
demande un adaptateur WebGPU haute performance puis attend le runtime actif.
Il échoue si le contexte n’est pas sûr, si WebGPU est absent, si le preload
n’est pas isolé, si le runtime n’atteint pas `ready`, si aucun FPS n’est publié
ou si le device est perdu. Le rapport journalise aussi CPU p95, GPU compute /
render p95 et le goulot détecté, sans lancer de readback supplémentaire.
Il inclut aussi le temps d'accès à l'état prêt (`readinessMs`), après le
préchauffage ponctuel des pipelines Volume3D.

`desktop:package` génère l’application locale :

```text
release-electron/mac-arm64/Flame Lab.app
```

## DMG, signature et notarisation

```bash
npm run desktop:dist
```

La sortie attendue est un DMG et un ZIP ARM64 dans `release-electron/`. Sans
certificat Apple Developer ID, ces artefacts sont des builds locaux non
notarisés et Gatekeeper peut les signaler. Pour une distribution publique,
installer le certificat dans le trousseau puis fournir à electron-builder l’une
des configurations de notarisation supportées :

- `APPLE_API_KEY`, `APPLE_API_KEY_ID`, `APPLE_API_ISSUER` ; ou
- `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`.

Les entitlements macOS autorisent le JIT V8 et la mémoire exécutable requise par
Electron sous hardened runtime. Ils n’activent ni App Sandbox macOS ni accès
matériel supplémentaire.

## Limites de validation

Une réussite Electron valide le shell, le protocole local et le chemin WebGPU
du Chromium embarqué sur Metal. Elle ne prouve ni Chrome/Safari/Firefox natifs,
ni Windows 11/NVIDIA, ni le comportement d’un futur build Intel/universal.

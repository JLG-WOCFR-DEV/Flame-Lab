# Comparaison de prises R5a — 11 octobre 2026

Disponible dans **Rendu → Comparer les prises** et dans la palette de commandes.
Mettre la scène en pause à l’instant choisi, capturer A, fermer pour préparer
l’autre variante, puis capturer B. Les noms, images, paramètres et temps de
chaque prise restent disponibles pendant la session. Un bouton reprend le
cadrage de A ; les instants, caméras, canvas et profils différents sont signalés.
La table montre les paramètres de scène modifiés, sources et forces comprises.

## Contrat

Méthode `paused-scene-takes-image-comparison-v1`, rapport indépendant v1 avec
un document de scène courant 8 par prise. Le ZIP contient `a.png`, `b.png`,
`takes.json` et `comparison.json`. SHA-256 et taille de chaque PNG figurent dans
le rapport ; lecture et texte réellement exporté bornés à 2 Mio, PNG bornés à 2 Mio chacun, noms de 80
caractères maximum. Le parser refuse les versions futures, données corrompues,
scènes non validées et protocoles incompatibles. Aucun format de scène,
autosave, configuration ou bundle n’est modifié : 8/1/2 restent actifs.

Protocole de capture commun : 640 × 360, composition contain, seed 17996,
96 pas, échelle 1, sans débruitage et fond `#050508`. Les paramètres de scène
originaux restent dans le document ; ces options de capture sont enregistrées
séparément dans `protocol`. Le profil de simulation et les autres réglages
visuels, notamment le bloom, restent ceux de chaque prise.

Ces prises sont des photos d’états indépendants ; elles ne prétendent pas
partager les mêmes champs GPU. Instants ou profils différents restent visibles
et rendent toute comparaison causale contrôlée non acquise. Le Look A/B
historique conserve son protocole de rendu sur les mêmes champs et ses gates.

Chaque action capture deux documents CPU sans champs, autour du still HQ
existant. La scène, la caméra et le temps doivent rester identiques avant/après.
La coordination `look-comparison` interdit les opérations concurrentes.
Annulation ou erreur écarte la nouvelle image et conserve l’ancienne prise.
Le texte exporté est compact et relu avant écriture ; un dépassement affiche
un refus et conserve les prises. Les écarts sont mémorisés par les prises,
sans nouvelle comparaison des paramètres à chaque publication de métriques.
Deux Blobs PNG et leurs URL maximum ; remplacement/effacement/unmount les
libèrent. Aucun GPUDevice, texture ou readback de volume ajouté par frame.
Les contrôles dynamiques restent des données CPU dans l’interface.

Le ZIP contient les images et leurs réglages descriptifs, sans champs, stock
transitoire ou fichiers de modèles. Il ne constitue pas un checkpoint ni un
bundle de scène ; aucune restauration de continuité ou migration d’assets
n’est promise. Les prises ne créent ni branche d’historique ni cache d’assets
persistant. Recharger l’application efface les prises de session.

## Preuves exécutées

Build `1c91f6b0163784653dd5b6a4c237a3d92ae9a30f939ffbfd48ef3e8131eb02f3` ; sources `903d74670ac79f43713f7ddfd7a0858fb356443d26b1a012f8627416a687b615`
(355 fichiers runtime) ; sorties `9fb6047128f1d8241617910a0015db6d0b97d8bb5eda0928cceaebf00007bc65`
(59 fichiers). Adaptateur natif Apple Metal 3, non fallback.

- Avant : Portly `tmp_1e415232`, `validate:project`, exit 0.
- Après : `tmp_68d7f522`, validation projet, TypeScript, build natif et
  provenance, exit 0. Le parser est intégré à `controls:check` via
  `scene-takes:behavior` : clone indépendant, scène 8, comparaison sources /
  forces / temps / caméra / profil, roundtrip rapport 1 et 20 corruptions /
  limites refusées. Ces tests sont CPU, sans prétention de compilation GPU.
- React Doctor final : 84/100 et trois avertissements antérieurs. Le nouvel
  avertissement de complexité d’AppShell du premier passage a été retiré en
  isolant la présentation des dialogues ; aucune régression restante du scan.
- Native `tmp_bf92f8a5`, exit 0 : capture A à la souris, B au clavier, nommage,
  cadrage de A, jet Safe à 1.350 s
  et vortex Équilibré à 2.633 s.
  Les 21 écarts incluent sources et forces.
  Le ZIP réellement reçu est ouvert avec `zipfile`, CRC vérifiés, les deux
  PNG décodés à 640 × 360 et SHA/tailles appariés. A égale exactement le still
  de référence ; après erreur et annulation, le still courant égale B.
- Erreur d’encodage injectée après rendu GPU réel et annulation Échap pendant
  l’encodage : ancienne B, temps exact et deux URL conservés. Une comparaison
  Look concurrente est refusée. Effacer A/B libère toutes les URL de prises.
- Fenêtre native de test abaissée à 560 px : colonnes empilées, largeur sans
  débordement, Tab reste dans le dialogue et Échap rend le focus. Minimum
  produit inchangé : 840 px. Régression Look A/A : pixels identiques.

Rapport : `artifacts/scene-takes-2026-10-11/native-r5/report.json`, SHA-256
`e372ed8e8c295c610bd64bd0ace6a9072a53d339ea88b0941f4c79ad38f77e8b`. Screens : `take-a.png`, `pair-wide.png`, `pair-560.png` ;
ZIP et fichiers extraits dans le même dossier. Le passage r1 fonctionnel
reste sur son build `6586628c038d58aa…`, avant la retouche de lisibilité.
La correction de bornes a un rejeu complet r5. r3 avait reçu et vérifié les
prises, puis observé un écart Look A/A juste après resize ; r4 attendait à tort
une égalité exacte entre hauteur CSS et buffer (783 contre 782 pixels).
Ces deux échecs sont conservés. r5 attend cinq observations stables du canvas
879 × 782 et obtient A/A maxAbs 0. Aucun code moteur changé entre r3/r4/r5 ;
la cause de l’écart sans stabilisation n’est pas prouvée et reste au suivi.

L’empreinte du runner et les identités build/renderer sont vérifiées avant
fin du rapport ; sources figées pendant chaque campagne native.

## Suite et rollback

La comparaison demandée par R5a est maintenant disponible localement. Le
checkpoint portable complet, les validations de toutes les scènes/profils,
le détail du jet, R0b final, R0c Windows et les gates R6/R7 restent ouverts.
Aucune preuve de gain de fluidité ni qualification physique n’est déduite.
Rollback : retirer l’entrée et le dialogue de prises et le hook associé ; le
comparateur Look historique et le moteur restent utilisables.

Sources archivées dans `artifacts/scene-takes-2026-10-11/source-qualified-r2` :
360 fichiers, dont les 355 sources runtime recomptées à l’empreinte 903d.
Manifeste d’archive SHA-256 `60d65a4a6f40b8f1f94397cfcf06413e2d28f7bbfd2a91ea4d52ee320043a25b` ;
Portly `tmp_c4ed0b44`, docs/provenance/archive/intégrité, exit 0. Il s’agit
d’une archive de sources qualifiées, sans dépendances ou paquet autonome.

# Option expérimentale de lissage de l’émission — R2

12 octobre 2026. La variante linéaire de l’[étude du jet](./PRECLASSIFICATION_EMISSION_JET_R2_2026_10_12.md) est intégrée à Volume3D. Le choix « Lisser l’émission · expérimental » se trouve dans **Rendu → Paliers manuels**. Il reste **désactivé par défaut**. Le [suivi natif bf4c/fe60](./QUALIFICATION_NATIVE_LISSAGE_EMISSION_R2_2026_10_12.md) qualifie ensuite le contrôle sur sept recettes Safe/Équilibré. La matrice générale, les autres profils et les exports/intégrations courants restent ouverts. Les preuves GPU et le build détaillés ici restent ceux de cette livraison initiale.

## Contrat

`world-emission-linear-half-hdr-fallback-v1` évalue la loi d’émission originale aux centres d’une grille monde `RGBA16F`, puis interpole ses RGB au point du rayon. Ce n’est pas une préintégration des segments du rayon. Le warp par la vitesse et le bruit sont évalués une fois aux centres. La fumée, l’absorption, les ombres, les pas, la résolution demandée et le solveur gardent leurs chemins existants. La fonction canonique d’émission reste disponible, notamment pour les lampes GPU.

La première activation alloue une texture : 4 MiB en Safe et 7,8125 MiB en Équilibré. Une désactivation conserve cette ressource jusqu’à la destruction du moteur, mais rétablit le shader historique et n’ajoute aucun dispatch. Elle n’alloue rien au lancement avec le défaut off. L’option ajoute un dispatch complet avant chaque rendu du pipeline ; chaque rendu reconstruit le champ, couvrant reset, restitution de champs, temps, domaine et palette sans clé partielle d’invalidation. Aucun readback par frame. Le callback couvre aperçu, captures et hôte partagé ; ces chemins doivent encore recevoir leur campagne native propre.

L’alpha de cette texture est un **drapeau de validité**, distinct de l’alpha d’export. Une composante non finie ou hors de ±65 504 écrit RGB zéro et drapeau un. Une contribution invalide dans le stencil filtré restitue la loi originale au rayon, sans clamp HDR. Le mode optique de durée de vie utilise aussi cette loi originale et saute le dispatch. Un champ d’entrée non fini peut donc rester non fini dans la loi historique : ce fallback conserve son comportement, il ne répare pas le solveur.

Le propriétaire détruit explicitement texture et ComputeNode une seule fois. Il ne crée ni device supplémentaire ni ressource GPU dans React state.

## Persistance et migration

Le document logique et l’autosave passent à **9**. `controls.emissionReconstruction` est un booléen explicite, faux par défaut ; les documents 1–8 forcent faux, même si une clé future y est présente ou si les defaults du lecteur sont activés. La clé d’autosave v9 est écrite avant retrait des clés v8 et antérieures. Le bundle conserve le conteneur **2**, SHA-256 par chunk et lecteur 1 ; la configuration conserve son conteneur **1**. Le champ d’émission dérivé n’est pas exporté.

Les empreintes de Look A/B v1 reçoivent une extension additive : booléen absent → faux. Le validateur reconnaît ce booléen, les anciens slots restent lisibles et la comparaison relève son changement. Aucun autre contrôle manquant n’est accepté par cette migration.

## Vérifications et limites

- Vérification préalable du projet : `tmp_e5f72286`, exit 0.
- Contrats TypeScript/scène/bundle : `tmp_20d748b3`, exit 0. Migrations 1–8, JSON v9, roundtrip du choix et rejet d’une scène future v10 dans un bundle.
- GPU de développement : source stable, Safe et Équilibré au jet 3 s ; huit PNG, deux paires A/A et deux rollbacks exacts ; 14 paires de hashes des sept champs et temps inchangés. Les PNG défaut et linéaire correspondent exactement aux quatre images homologues de l’étude historique c9f0/4465, à cadrage et seed fixés. Ce rapprochement ne transfère pas sa baseline de performance.
- Trois probes synthétiques, grille 16×16×32 : RGB signé −250/120/3 conservé, HDR ±100 000 restitué dans un buffer float32, non-fini signalé et fallback original observé. Ces lois synthétiques ne sont pas une validation physique.
- Cinq destructions de textures et de passes observées ; double `dispose()` sans seconde destruction. Pas de mesure exhaustive de VRAM ou de fuite.

Les lancements GPU R1 et R2 conservent leurs rapports en échec : import bare non résolu dans `page.evaluate`, puis loi synthétique rendue vacante par un masque grossier. R3 sépare la loi constante du sampler et passe ; aucun seuil du test de production n’a été desserré. Les passes R4 à R7 et leurs relectures indépendantes portent sur les sources successives ; R7 porte sur les sources finales après compatibilité des looks et nom accessible du contrôle. Les reçus de compilation et de validation finale se trouvent dans `artifacts/emission-reconstruction-option-2026-10-12/operations/`.

Le gain visuel et le surcoût de l’étude précédente ne certifient pas le runtime avec ses gardes HDR. Le suivi natif documente les parcours du contrôle, la persistance et les captures sur sept recettes ainsi que son étude de frame entière. Restent la qualification visuelle complète, les autres profils et la recertification applicable du défaut et des exports/consommateurs sur le build courant. La gate Windows 11/Chrome/Edge/NVIDIA et le reste R0–R7 restent ouverts.

## Build et preuves finales

Build **55e59f6e432135588fbe2857070b6d49c362652f0e120862e03283115f6fa88c**, sources **cea6a9b385be3ea9add3a5d1fe219e1f3dc60ed92ec480e11fc8022e1a82730d** : 359 fichiers runtime ; 61 sorties hors manifeste. `npm run desktop:build` et vérification de provenance PASS dans `tmp_0484fa11`, après validation complète et contrats CPU. R7 (`tmp_866fc8a8`) et sa relecture indépendante passent sur ces sources.

L’ajout du contrôle modifie le SHA du fichier de defaults et invalide les empreintes des vignettes. Le premier build complet refuse donc la bibliothèque obsolète. Un build de bootstrap **2e4d/5b9c**, strict TypeScript et base `./`, est utilisé uniquement pour recapturer réellement les six effets (48 frames par atlas) en Electron. Recapture et lecteur PASS (`tmp_0d4900ac`), puis validation/build complets. Le bootstrap et ses sources/sorties sont conservés. La première commande de recapture sans strip-types échoue avant lancement d’Electron et reste archivée. Aucun hash de vignette n’est réécrit en réutilisant son ancien fichier.

Les vérifications repèrent aussi un mock Look sans le booléen, une corruption de test qui utilisait v9 devenue valide et le contrat documentaire encore à 8. Le lecteur de provenance accepte maintenant les sources publiées v8 et les migre à v9/off ; le writer reste v9. Ces corrections et leurs reçus sont conservés. Une nouvelle alerte React Doctor dans un test de clone JSON est corrigée avec `structuredClone` ; les alertes antérieures restent distinctes.

Archive : `artifacts/emission-reconstruction-option-2026-10-12/evidence-qualified-r1`, index SHA-256 et reçu d’intégrité dans les opérations. Elle conserve runtime/dist courants et bootstrap, protocoles, échecs et photoshoot natif. Ce n’est pas un paquet autonome installable. Les matrices c9f0/4465 ne sont pas transférées à ce build.

# Exports natifs des scènes guidées — R5

Lot du 12 octobre 2026, sur le runtime principal figé **db3b/a188**.
La qualification porte sur Nappe, Bois et Pièce, leurs assets et les sorties
PNG/configuration. Le rendu par défaut est conservé. Les options de flamme,+d’optique, de fusion et de cache lumineux restent désactivées.

## Protocole

`serial-native-guided-export-profile-matrix-v2` : trois scènes × cinq profils,
exécutés séquentiellement dans l’application Electron. Les scènes sont
chargées depuis Bibliothèque → Scènes et allumées par leur commande native.
Chaque profil garde sa grille, son budget Jacobi et ses valeurs de rendu
par défaut. Une séquence contient **64 images à 2 FPS**, soit une lecture de
32 secondes et des prises de 0 à 31,5 secondes. Ce calendrier dépasse les
coupures prescrites des trois scènes ; il ne prouve pas une extinction physique.

Chaque cas reçoit neuf téléchargements : trois images de restauration,
la séquence ZIP et son atlas historique avec sidecar, une seconde séquence
API et la paire JSON/bundle. Les PNG sont décodés, les ZIP relus avec contrôle
CRC, et le lecteur HTML vérifie lecture, pause/reprise, cadence et composition
sur fonds clair/sombre. Bouton, Échap et échec du troisième encodage doivent
laisser zéro téléchargement partiel.

La paire de configuration est décodée indépendamment. Les paramètres, la
sélection des primitives et le fichier glTF reçu sont comparés à la source
versionnée : taille, nom et SHA-256. Les images avant/après export et après
erreur sont comparées exactement. Pièce doit conserver ses collisions statiques
actives et prêtes. Les readbacks et captures appartiennent à ces actions
explicites, sans modification de la boucle normale du moteur.

Les anciens outils des quatre sources directionnelles sont conservés octet
pour octet. Les quatre nouveaux outils sont `run-png-guided-sequence-qa-electron`,
`run-native-guided-export-matrix`, `review-native-guided-exports` et
`review-native-guided-export-matrix`, dans `scripts/`. Le lecteur HTML existant
est réutilisé. La revue globale exige les quinze couples uniques et contrôle
douze corruptions de couverture, d’identité, de portée et de métadonnées.

## État de l’exécution

Validation avant : `tmp_cd7ccc7c`, exit 0 ; `validate:project` et
`build-provenance:check` PASS.

Pilote Nappe/Safe : `tmp_5d46c399`, exit 0, **PASS**. Neuf téléchargements,
64 images, modèle `nappe-v1.gltf` vérifié, trois stills exacts et annulations
sans fichier partiel. Le bake prend 66 356 ms dans cet essai ; ce temps mural
inclut l’export et ne constitue pas une baseline de performance.
[Rapport du pilote](../artifacts/native-guided-export-matrix-2026-10-12/pilot-r1/report.json).

Premier passage complet : `tmp_e31fa9fc`, **exit 1** après cinq couples reçus
et relus : Nappe/Bois/Pièce Léger, puis Nappe/Bois Safe. Pièce/Safe reçoit
ses neuf fichiers et restaure exactement les stills, mais échoue sur le contrôle
du diagnostic de collision : `afterSuccess.collisionStatus = dirty`, puis
`ready` après les annulations et l’erreur d’encodage. Aucun message d’erreur GPU
ou perte de device n’est rapporté. Ce cas n’est pas promu en PASS.
La sonde de séquence `tmp_259dc6c4` passe sur deux sessions fraîches ;
les deux relevés initiaux sont ready. La capture seule ne reproduit pas dirty
sur les deux observations de 600 ms de `tmp_2084d69f`, exit 0. Un premier
probe de still (`tmp_20aec523`, exit 1) échoue sur un téléchargement encore
pending ; le second attend sa réception sans déplacer le début de l’observation.
La cause exacte du relevé R1 demeure non reproduite dans ces sondes isolées.
Le protocole v2 conserve les relevés bruts, attend au moins 600 ms et trois
samples ready consécutifs, dans une borne de cinq secondes, après le still
de restauration, l’erreur d’encodage et la configuration. Le temps simulé
doit rester inchangé. Le pilote Pièce/Safe `tmp_dd5ba3a1` passe, exit 0 : trois observations
de 613–617 ms, toutes ready, stills exacts, neuf téléchargements.
Le passage complet v2 `tmp_218798c6` passe, exit 0 le 12 octobre à
02:42:20 UTC, dans `campaign-r2` : **15 couples**, **135 téléchargements**,
**960 PNG**, quinze modèles et douze contrôles de corruption. Les quinze
triplets de stills avant/après/erreur sont exacts. Les diagnostics de Pièce
reviennent et restent ready dans les observations bornées. Le relevé dirty
R1 ne se reproduit pas dans le passage final ; aucune correction moteur
n’est revendiquée.
[Revue globale](../artifacts/native-guided-export-matrix-2026-10-12/campaign-r2/review.json).
Cette synchronisation QA ne constitue pas une correction runtime.
Les protocoles et résultats en échec sont conservés.
La qualification est limitée aux sorties par défaut décrites ici. Les champs
GPU complets, la fidélité du matte et les autres fonctionnalités restent distincts.
[Dossier de campagne](../artifacts/native-guided-export-matrix-2026-10-12/campaign-r1).

## Portée et suites

Ce lot ne qualifie pas tous les champs GPU, la portabilité d’un checkpoint,
l’esthétique finale, les options expérimentales, un SLA de fluidité ou Windows.
L’alpha des séquences reste dérivé de la luminosité RGB par
`deriveStraightAlphaPixels`, avec seuil et normalisation ; il n’est pas une
mesure de couverture opaque ou de transmittance physique. Le résidu sombre
de Nappe apparaît donc presque transparent sur fond clair. La visite des deux
fonds vérifie le lecteur et révèle ce comportement ; elle ne prouve pas une
parité de composition avec le viewport ni un matte fidèle des décors.
Le redémarrage logique d’une configuration reste distinct d’un checkpoint
intramoteur et d’un checkpoint portable complet. Les réserves de Nappe/Bois
sont VFX. Le mandat R0–R7 et la gate Windows/NVIDIA restent ouverts.

Runtime : `a188e48c703b41c66e74839be6a2e070e71c5b4211f67ae87fe039f2641381c4`.
Build : `db3b82f32f6de02cd888fb44c77cc564de61e5e5e3517c278446cc256daba4e6`.
Sorties : `398eac52089f5ce631972c4c0475192b23c048a584c64201f63d6c274f01126d`.
Les modifications portent sur les outils QA et la documentation, hors du
fingerprint runtime. Les preuves natives antérieures gardent leur portée.

SHA-256 du rapport final : `eb5704b4171a087316bdb8bf48b69249a67bdd6ab4d6540c66d432556e1a270a`.
SHA-256 de la revue : `12549c5143f77a70b51abbff10ab3bc79b132e033a736b355056393e61636e2d`.
Lecteur : `71129700a3c0a3b95dbdd222cc5a33433ff788ef0fb8a0f5cf87a09704aa2b0d`.

Validation après : `tmp_5d49cd5a`, exit 0 à 02:48:54 UTC ;
`npm run validate:project` et `npm run build-provenance:check` PASS.

Portly a expiré les opérations avant/pilote R1/passage R1 avant la collecte
finale. Leurs rapports applicatifs et protocoles sont conservés ; les sorties
terminales observées auparavant sont transcrites avec une méthode explicite,
sans prétendre à une nouvelle réception du superviseur. Les journaux de ces
trois opérations sont indisponibles. Les six opérations plus récentes ont
leurs réceptions terminales et journaux effectifs. L’archive initiale r1
contient les tentatives de collecte vides ; la livraison utilise r2, qui
les distingue des réceptions JSON.

Archive livrée : [evidence-qualified-r2](../artifacts/native-guided-export-matrix-2026-10-12/evidence-qualified-r2/archive-manifest.json),
2459 fichiers hors index, tous relus ; SHA-256 de l’index
`e88cc12f381431ab612d943bb62a595addc2f3195d2dfcc8a2e3b2676e3728a9`.
Portly `tmp_aa5ea4ef`, exit 0. Les 763 fichiers de la référence runtime
sont relus. Snapshot antérieur au pointeur, sans paquet autonome.

# Qualification native de l’option de lissage — R2

12 octobre 2026. L’option **Rendu → Paliers manuels → Lisser l’émission · expérimental** passe les sept recettes en Safe et Équilibré dans l’application Electron compilée. Elle reste désactivée par défaut. La [baseline du défaut bf4c/fe60](./BASELINE_DEFAUT_LISSAGE_R0B_2026_10_12.md) est ensuite qualifiée séparément sur 80 fenêtres ; les autres profils/options et exports/SDK courants restent ouverts. Cette campagne complète les [contrats et probes GPU de l’option](./OPTION_LISSAGE_EMISSION_R2_2026_10_12.md) ; elle ne remplace pas la matrice générale de performance ni les exports/consommateurs.

## Build et portée

Build **bf4ca0f30b77e9d71fb08c69d3a407b751c77f7a7d0a2e8971d25b2d149d76ad**, sources **fe60252d60eccd22ee69970a7410785ad89f9c45d7c2af3a09fbcb287da3218f** : 360 fichiers runtime ; sorties **d03903832683113eac9b34700bc1ae3462f6e6a9102fe988d53b5e05cc7da463**, 61 fichiers hors manifeste. Compilation stricte, validation du projet et provenance PASS dans `tmp_3a9c1ab8`. Chaque parcours atteste l’identité réellement chargée et vérifie à nouveau les sources/sorties à sa fin.

Depuis 55e5/cea6, seuls `src/hooks/useFlameLabTestApi.ts` et le nouveau helper `src/diagnostics/waitForLookCollision.ts` changent dans `src`. Le rendu, les shaders, le solveur et les formats restent identiques. Scène/autosave **9**, bundle **2**, configuration **1**, API de test **10**. Les preuves historiques conservent leur identité propre.

## Parcours reçus

`tmp_88e6c2eb`, exit 0 : **Jet animé, Vortex, Impulsion, Fumée soufflée, Nappe, Bois, Pièce × Safe/Équilibré**, quatorze profils utilisateur temporaires indépendants, fenêtre native 1280×900/DPR 1. La recette est lancée par son interface, attend au moins trois secondes de temps simulé, puis reste en pause et à budget fixe pour les captures. Ce temps de départ dépend de l’exécution : ce n’est pas un replay à état initial identique entre les quatorze parcours.

Chaque cas reçoit deux paires A/A pour chacune des phases défaut, linéaire et rollback : **84 paires / 168 PNG**. Le lecteur indépendant décode tous les PNG reçus, vérifie leur SHA et les pixels, le rapport A/A, le temps figé et les documents sauvegardés. Les deux prises de chaque phase sont identiques ; tous les rollbacks restituent exactement les pixels du défaut du même cas. Les six recettes de feu changent d’image avec le lissage ; la fumée froide garde les mêmes pixels dans les deux profils.

L’activation et la désactivation passent par le clavier, case effectivement focalisée, avec trois changements vérifiés par cas. Pas/résolution demandés, politique, forces, domaine, pression et vitesse restent identiques à la recette avant activation. Sauvegarde v9, rechargement, restauration locale explicite et reprise de la simulation avec le choix activé passent dans les quatorze cas, sans adapter fallback ni perte de device observée. La restauration logique réinitialise les champs GPU ; aucune continuité des champs à travers le rechargement n’est revendiquée.

Rapport et relecture : `artifacts/emission-option-native-2026-10-12/campaign-r3/{report,review}.json`. Quinze captures natives de panneau sont conservées, dont une première capture à 560 px. La planche des quatorze panneaux a été inspectée : recettes, décor, onglet Rendu et contrôle accessibles. La première capture 560 px est prise avant stabilisation du déplacement de page et ne montre pas la case. Une vérification séparée (`tmp_fd881d9a`, exit 0) attend huit frames de layout stable, scrolle vers le contrôle et vérifie ses bornes avant/après `capturePage` : la nouvelle image `narrow-r1/enabled-560-settled.png`, inspectée, montre la case activée et son focus à 560 px. Cette inspection ne qualifie pas le détail artistique sur le cycle complet des scènes.

## Refus diagnostiqués et correction

Le premier pilote sur 55e5 refuse la seconde capture de Pièce : les métriques HUD indiquent encore « ready », tandis que la vue fraîche du moteur est « dirty » après restauration des contrôles. L’admission explicite attend désormais cette vue fraîche, seulement pour `dirty`/`building`, pendant huit secondes maximum. Elle conserve les erreurs et statuts inconnus pour leur refus existant ; un remplacement de viewport interrompt l’attente. Aucun champ ni readback GPU par frame n’est ajouté. Le pilote Jet/Pièce passe ensuite sur bf4c.

Les contrats CPU couvrent vue fraîche face à HUD périmé, timeout borné, statuts de refus inchangés et remplacement du viewport. Ils sont intégrés au test de transaction Look existant. Contrats API/capture et React Doctor PASS (`tmp_bbb747a2`) : 85/100, trois alertes antérieures inchangées.

Deux premières matrices du protocole natif échouent sur une action clavier suivant une sauvegarde. Redonner le focus seul ne suffit pas : le script pouvait poursuivre avant fermeture de la palette et lire une sauvegarde antérieure contenant déjà la valeur attendue. Il attend maintenant la fermeture du dialogue et un nouveau `savedAt`, puis vérifie le focus et l’état de la case. Un pilote de diagnostic supplémentaire échoue sur un accès à `getState().volumeControls`, absent de l’API ; cette supposition du script est retirée. Le pilote ciblé Impulsion/Nappe et sa relecture passent (`tmp_d35d1407`), puis la matrice complète passe. Tous les échecs et les versions exactes de leurs protocoles sont conservés ; aucun seuil de rendu n’est desserré.

## Mesure native de frame entière

Pilote de protocole (`tmp_e648d8a2`, exit 0), puis **quatre répétitions × défaut ouvrant / linéaire / défaut fermant × Safe/Équilibré**, huit secondes mesurées par fenêtre (`tmp_d9fbc6bf`, exit 0). **24 fenêtres / 11 176 intervalles rAF**, toutes complètes, sans overflow ni erreur renderer reçue. Le lecteur indépendant vérifie les JSON individuels, quantiles du recorder, budgets réellement demandés/effectifs et identité du build. Les warnings TSL non fatals restent conservés dans le rapport.

Fenêtre Electron 1600×1000/DPR 1, profiler visible : canvas client **1199×523**, buffer **1199×522**. Safe : 40 pas / résolution 0,42 / pression 2 ; Équilibré : 56 / 0,70 / pression 4. Politique fixe, simulationQuality 1, vitesse 1, sans adaptation ni temporal. Les deux shaders sont chauffés hors mesure ; le cache déjà alloué reste également présent pendant les fenêtres off. Chaque fenêtre repart de la même recette réinitialisée, puis attend au moins trois secondes simulées. Les champs évoluent librement : ce ne sont pas des champs figés identiques entre fenêtres.

| Profil | Intervalle moyen, défaut ouvrant / linéaire / défaut fermant | p95 agrégé, même ordre | Ratio moyen linéaire / moyenne des deux défauts, quatre répétitions |
| --- | --- | --- | --- |
| Safe | 16,680 / 16,681 / 16,681 ms | 18,1 / 18,1 / 18,0 ms | 0,99993–1,00007 |
| Équilibré | 17,510 / 17,999 / 17,910 ms | 18,745 / 33,3 / 33,3 ms | 1,01093–1,02018 |

Safe reste près de 60 Hz dans cette scène et ce viewport ; la cadence plafonnée ne mesure pas la marge GPU restante. Équilibré montre un intervalle moyen supérieur de **1,1–2,0 %** dans les comparaisons encadrées, et des fenêtres à p95 proche de 33 ms également dans le défaut. Le ratio de vitesse simulée estimé aux extrémités est 0,945–0,982 en Équilibré ; ces extrémités proviennent des métriques échantillonnées, pas d’un chronométrage exact du solveur. L’évolution des champs et la dispersion interdisent d’en déduire un coût GPU pur ou une amélioration générale de fluidité.

Rapport et relecture : `artifacts/emission-option-native-2026-10-12/cost-r1/{report,review}.json`. Verdict : **mesure recevable, aucune promotion du défaut**. Aucun SLA, benchmark Fire Pro sur matériel identique, preuve de présentation écran ou qualification générale des huit fixtures n’est revendiqué.

## Limites et prochaine tranche

Le choix reste expérimental et manuel. Les captures en pause ne qualifient pas démarrage/régime/arrêt d’émission/panache résiduel, et un arrêt d’émission n’est pas une extinction physique. Les trois autres profils, exports avec option active, intégration SDK/hôte partagé, cache d’éclairage natif et matrice générale avec options actives restent ouverts. La gate Windows 11/Chrome/Edge/NVIDIA et le mandat R0–R7 restent ouverts.

## Conservation

Archive `artifacts/emission-option-native-2026-10-12/evidence-qualified-r1` : runtime et sorties bf4c/fe60 vérifiés, PNG/JSON natifs, fenêtres rAF brutes, captures, protocoles, versions en échec, correction précédente et reçus Portly. Index SHA-256 et reçu dans `operations/archive-result.json`. Le manifeste source est régénéré avant archivage. Ce n’est pas un paquet autonome installable.

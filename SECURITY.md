# Sécurité de Flame Lab

Les documents de scène v1 sont strictement validés avant allocation GPU.
Les liens profonds Electron sont bornés et limités au studio ; le renderer
reste sandboxé, isolé et sans intégration Node. Ne pas élargir la passerelle IPC.
Les ressources importées et les obstacles restent bornés et annulables.
Consigner un problème reproductible avec la version et les étapes minimales,
sans joindre de données privées. Voir [AGENTS](AGENTS.md) et [la persistance](src/core/persistence/README.md).

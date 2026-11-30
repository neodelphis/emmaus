# Travaux restants — suivi

Liste consolidée de ce qui reste à améliorer, pour reprendre le sujet plus tard sans
relire toutes les revues. Chaque point indique son origine et sa priorité.

Documents liés : [version-de-travail.md](version-de-travail.md) (règles et décisions),
[revue-claude.md](revue-claude.md) (revue détaillée),
[revue-de-code-2026-11-30.md](revue-de-code-2026-11-30.md) (revue précédente),
[mise-en-production.md](mise-en-production.md) (à faire avant la production).

Dernière mise à jour : 30/11/2026.

## Déjà traité (pour mémoire)

- Mots de passe administrateur : longueur minimale unique de 12 caractères.
- Sauvegardes concurrentes d'une période : verrou de ligne sur le bénévole.
- Garde-fou de la base de test : `pytest` refuse une base ne finissant pas par `_test`.
- STARTTLS SMTP négocié avant toute authentification.
- Limitation des tentatives de connexion (5 échecs / 15 minutes, par compte et par IP).
- Courriel de réinitialisation envoyé en arrière-plan (fin de l'énumération par temps).
- Clés distinctes pour les sessions et les liens (HKDF).
- CI sur pull request (lint et tests backend, lint et build frontend).
- Interface : comparaison stricte `/b`, prénom composé exposé, rechargement après minuit.

## Priorité haute

### 1. Vérifier la correction des défauts d'interface en navigateur

**Fait le 30/11/2026** dans Chrome (pile Docker reconstruite) :

- Prénom composé : un bénévole « Jean-Pierre De La Roche » affiche bien
  « Bonjour Jean-Pierre » (titre de l'onglet : nom complet).
- `/bidule` n'est plus traité comme une page bénévole : l'application appelle
  `/api/admin/auth/me` (401) au lieu de sauter la vérification de session.
- Après un 409 forcé sur la sauvegarde, la page recharge ses données (3 `GET
  /api/volunteer`) et affiche le message d'erreur une seule fois.

**Vérification mobile (30/11/2026)**, viewport 390×844 émulé (iPhone) dans Chrome :

- Prénom composé : « Bonjour Jean-Pierre » s'affiche correctement, titre complet.
- Ligne à trois colonnes préservée (Toute la journée / Matin-Après-midi / Indisponible),
  sans débordement horizontal (`scrollWidth` ≤ 390).
- Après un 409, la page recharge (`GET /api/volunteer`) et affiche le message dans un
  encart lisible, sans chevauchement avec la barre « Enregistrer » fixe.
- `/bidule` appelle bien `/api/admin/auth/me` (401).

Le point est donc clos : les trois corrections sont validées en bureau et en mobile émulé.
Seule limite : l'émulation ne remplace pas un appareil physique (tailles de police système,
clavier virtuel).

### 1bis. Deux créneaux par jour (matin et après-midi)

**Origine :** besoin exprimé par le demandeur le 30/11/2026.
**Spécification :** [spec-deux-creneaux.md](spec-deux-creneaux.md) — décisions validées.
**Backend : fait** (colonne `half_day`, migration idempotente, API par demi-journée,
propositions et planning adaptés, 141 tests verts).
**Reste :** frontend bénévole **à concevoir conjointement** (prochaine étape), puis refonte
visuelle du planning d'administration.
**Note :** la ligne d'AGENTS.md décrivant l'interface en trois colonnes est encore celle de
l'ancien modèle (un jour atomique) ; elle sera réécrite avec le frontend.

## Priorité moyenne

### 2. Jour sur l'autre site — **clos, comportement voulu**

**Origine :** revue Claude, section D.
**Décision (30/11/2026) :** le planning est filtré par site et ce sont les bénévoles qui
choisissent leur site et leur créneau. Un bénévole disponible sur l'autre site ne doit pas
apparaître : aucune indication « sur l'autre site » n'est ajoutée. Règle consignée dans
AGENTS.md et dans [spec-deux-creneaux.md](spec-deux-creneaux.md).

### 3. Cas produit : administrateurs

**Origine :** revue Claude, section B.
**Constat :** un administrateur ne peut être ni désactivé ni supprimé, et l'API ne permet pas
de changer son mot de passe hors réinitialisation.
**À décider :** est-ce voulu pour la V1 ? Si un administrateur quitte l'association, comment
lui retirer l'accès ?

### 4. Reproductibilité de l'image backend

**Origine :** revue Claude, section B.
**Constat :** l'image embarque le groupe `[dev]` (pytest, ruff) et les tests ; il n'existe
aucun lockfile Python, donc les dépendances sont résolues à chaque build.
**À faire :** build multi-étapes (image d'exécution sans outils de test) et versions figées.
À traiter avant la production, mais utile dès maintenant pour la reproductibilité.

## Priorité basse

### 5. Durcissements écartés pour l'instant

**Origine :** revue Claude, section A. Jugés superflus à ce stade.
- HSTS et fermeture de `/api/docs` en staging (repris dans la feuille de production).
- Contrôle de `Origin` sur les routes d'écriture (défense en profondeur ; `SameSite=lax`
  suffit aujourd'hui).
- Ports du Compose local publiés sur toutes les interfaces : préfixer par `127.0.0.1:`.
  Changement trivial si l'on veut réduire l'exposition locale.

### 6. Tests frontend automatisés

**Origine :** revue précédente, question restée ouverte.
**Constat :** la feuille de route initiale ne demandait que `lint` et `build`. Aucun test
automatisé ne couvre l'interface (Vitest/Playwright évoqués).
**À décider :** en ajouter ou s'en tenir aux vérifications manuelles.

### 7. Nettoyage de la documentation de revue

**Origine :** constat pendant le suivi.
**Constat :** `revue-claude.md` et `revue-de-code-2026-11-30.md` se recoupent, et certaines
cases restent décochées alors que le point est corrigé (sections A et C).

## Décisions métier en attente

Ces points ne sont pas des bugs : ils attendent une décision (voir
[version-de-travail.md](version-de-travail.md), « Points d'attention restants »).

1. Périodes visibles le samedi.
2. Historique des propositions (la période en cours doit-elle servir d'historique ?).
3. Vue historique : faut-il remonter plus loin que quatre périodes ?
4. Coupure matin / après-midi (fixée à 13:00).
5. Horaire du repas (fixé à 12:30–13:30, configurable ou non).
6. Identité visuelle : palette et mise en page à valider.

## Reporté à la mise en production

Tracé en détail dans [mise-en-production.md](mise-en-production.md) : Alembic, factory
d'application (à évaluer à ce moment-là), retrait des données de démonstration, `SECRET_KEY`
fixée une seule fois, sauvegardes, HSTS, fermeture de `/api/docs`, récolement.

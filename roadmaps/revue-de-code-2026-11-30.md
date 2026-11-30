# Revue de code — état du dépôt après la PR #7

Date de la revue : 2026-11-30 · Périmètre : `main` jusqu'à `440921a` (tout l'historique du dépôt)

> Revue réalisée et vérifiée manuellement fichier par fichier. `Open Code Review` (`ocr`) n'a servi que
> de premier balayage : ses 241 commentaires bruts ont été confrontés au code, et la majorité s'est
> révélée fausse. Complète la [feuille de route de travail](version-de-travail.md) ; les règles métier
> de référence restent celles de [AGENTS.md](../AGENTS.md).

## Ce qui est solide

Le socle est de bonne qualité et respecte les règles du projet.

- **Liens bénévoles** : jeton de 256 bits (`secrets.token_urlsafe(32)`), stocké et recherché par empreinte
  SHA-256, chiffré avec Fernet pour permettre le renvoi sans régénération. Le jeton circule dans le
  fragment d'URL et un en-tête `X-Volunteer-Token`, donc jamais dans les journaux d'accès. La révocation
  supprime le secret et la régénération en crée un nouveau.
- **Sessions administrateur** : JWT HS256 dont `sub`, `ver`, `iat` et `exp` sont imposés à la lecture,
  cookie `HttpOnly`/`SameSite=Lax`. Le compteur `session_version` invalide immédiatement les sessions
  lorsqu'un mot de passe est réinitialisé.
- **Mots de passe** : Argon2 aux paramètres OWASP, hachage factice comparé quand le compte n'existe pas
  pour éviter les attaques par temps de réponse. Depuis la PR #7, la longueur minimale est unique
  (12 caractères) et partagée par le compte initial, la création et la réinitialisation.
- **Autorisation** : `require_super_admin` applique le rôle **côté serveur**, pas seulement dans
  l'interface. Les routes de comptes et d'horaires sont bien restreintes.
- **Règles métier** : la validation d'un jour (vide / toute la journée / créneau continu, pas de
  30 minutes, bornes d'ouverture) est centralisée dans `domain/availability.py`, et les propositions
  historiques suivent fidèlement le regroupement des créneaux proches décrit dans la feuille de route.
- **Clôture et périodes** : `today_paris()` et `is_day_editable` appliquent correctement la règle du
  fuseau `Europe/Paris` et la fermeture à 23 h 59 la veille.
- **Concurrence** : la PR #7 sérialise les sauvegardes d'un même bénévole avec un verrou de ligne, ce qui
  évite les réponses doubles.
- **Déploiement staging** : `docker-compose.staging.yml` utilise des variables obligatoires
  (`${SECRET_KEY:?...}`), donc aucun secret par défaut n'est présent ; le workflow n'utilise ni
  `pull_request_target` ni les secrets de PR, et `concurrency` empêche les déploiements simultanés.

## Ce qu'il reste à faire

### 1. Épingler les actions GitHub par SHA — durcissement

`.github/workflows/deploy-staging.yml`

Les actions sont épinglées sur un tag majeur mobile : `actions/checkout@v7`, `setup-python@v7`,
`docker/build-push-action@v7`, et surtout `appleboy/ssh-action@v1.2.5` et `appleboy/ssh-action@v1.0.0`
pour `scp`. Ces deux dernières sont des actions tierces qui manipulent la clé SSH du serveur : une
version compromise pourrait exfiltrer les accès staging.

Action : figer chaque `uses:` sur un SHA complet avec un commentaire de version
(`uses: appleboy/ssh-action@<sha> # v1.2.5`), et activer Dependabot pour les mises à jour.

### 2. Ajouter un `timeout-minutes` aux jobs

Même fichier, jobs `tests`, `images` et `deploy`. Sans limite, un job bloqué (par exemple une connexion
SSH qui n'aboutit pas) immobilise un runner jusqu'à la limite de 6 heures et retarde les déploiements
suivants, puisque `concurrency` n'annule pas le job en cours.

### 3. Étendre le garde-fou de `seed_demo.py` au staging — à décider

`backend/scripts/seed_demo.py`

Le contrôle actuel n'interdit le script qu'en production :

```python
if settings.app_env.lower() in {"production", "prod"}:
    raise SystemExit("Le jeu de démonstration est interdit en production.")
```

Or le script **supprime** tous les bénévoles dont l'adresse contient `@demo.emmaus.fr`, puis en crée une
vingtaine avec un compte administrateur de démonstration. Lancé par erreur contre la base staging
(`APP_ENV` différent de `production`), il y injecterait ces données.

Action : interdire aussi `staging`, ou exiger une variable explicite (`ALLOW_DEMO_SEED=1`) en plus du
refus en production. Décision à prendre, car un jeu de démonstration peut être souhaitable sur le
staging.

### 4. Rejouer les vérifications du dépôt

La revue n'a pas pu les exécuter (pas de Docker, ni `node_modules`, ni environnement Python virtuel dans
l'espace de travail). `pytest`, `ruff check`, `npm run lint` et `npm run build` restent à confirmer sur
`440921a`, en particulier après la PR #7 dont la CI n'a exécuté que le job staging.

### 5. Points déjà ouverts dans la feuille de route

- [ ] Vérifier la rotation de `SECRET_KEY` (les liens restent valides par leur empreinte, mais la copie
      et le renvoi exigent une régénération).
- [ ] Introduire des migrations Alembic avant tout déploiement distant : le schéma est encore créé par
      `Base.metadata.create_all` et les colonnes ajoutées par `ALTER TABLE ... IF NOT EXISTS`.
- [ ] Décider des limites de sécurité pour un usage hors réseau local (limitation des essais de
      connexion, en-têtes HTTP supplémentaires, sauvegardes).
- [ ] Éventuellement ajouter des tests frontend automatisés (Vitest/Playwright).

### 6. Questions métier en attente

Voir « Points d'attention restants » et « Rapport final › En attente » dans
[version-de-travail.md](version-de-travail.md) : périodes visibles le samedi, historique des
propositions, coupure matin/après-midi à 13:00, horaire du repas 12:30–13:30, identité visuelle.

## Points examinés et écartés

Ces sujets ont été regardés puis jugés corrects : ne pas les rouvrir sans raison.

| Sujet | Verdict |
| --- | --- |
| Expiration de session non vérifiée | Faux : PyJWT valide `exp`, `options={"require": [...]}` impose sa présence. |
| SHA-256 pour dériver la clé Fernet | Correct : le secret est long, SHA-256 sert de dérivation et non de stockage de mot de passe. |
| `require_super_admin` « doublon » | Faux : il ajoute le contrôle de rôle. |
| Créneau hors horaires d'ouverture accepté | Faux : bornes contrôlées dans `domain/availability.py`. |
| Sauvegarde d'une période non visible | Faux : `ensure_visible_period` est appelé dans `save_period`. |
| Identifiants SMTP manquants | Faux : `emails.py` lève `EmailDeliveryError` si un seul des deux est renseigné, et gère les erreurs réseau. |
| `ADMIN_EMAIL` absent de la base | Faux : `backfill_admin_roles` et `ensure_first_admin` testent les valeurs nulles. |
| Conteneur exécuté en root | Faux : le Dockerfile crée `appuser` et bascule dessus. |
| `pull_request_target` / secrets de PR | Faux : le workflow ne déclenche que `push` sur `main` et `workflow_dispatch`. |
| Secrets en clair dans le Compose staging | Faux : toutes les valeurs sensibles sont obligatoires et lues dans `.env.staging`. |
| `window.location.hash` sans garde | Négligeable : application cliente uniquement, pas de rendu serveur. |
| Messages d'erreur en français | Hors sujet : l'interface est française par décision. |

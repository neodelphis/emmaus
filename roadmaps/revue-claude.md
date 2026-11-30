# Revue de code par Claude Opus — Emmaüs

**Périmètre :** lecture complète du backend `app/` (config, sécurité, deps, routers, services, domaine, modèles, schémas), de l'infra (Compose local et staging, nginx, Dockerfiles, workflow CI) et du cœur du frontend (`api.ts`, `auth.tsx`, `App.tsx`, `VolunteerPage`).
Les pages d'administration, les composants UI, les tests et `seed_demo.py` n'ont pas été relus en détail.

**Vérifications à la date de la revue :**
- `ruff check` backend : OK.
- `npm run lint` et `npm run build` frontend : OK.
- `pytest` : non exécuté à l'époque (sandbox sans PostgreSQL ni Docker). Voir la mise à jour du 30/11 ci-dessous.

Le code est globalement soigné : Argon2, jetons hachés en SHA-256, jeton bénévole dans le fragment d'URL, cookie `HttpOnly` / `SameSite=lax`, invalidation des sessions par `session_version`, réponse générique sur « mot de passe oublié », permissions appliquées côté serveur, règles métier isolées dans `domain/`.

## Mise à jour du 30/11/2026 — constats vérifiés dans le code actuel

Depuis la rédaction initiale, les PR #4, #5, #7, #9 et #12 ont été fusionnées. Les constats
ci-dessous ont été **revérifiés fichier par fichier** : ceux qui étaient périmés sont regroupés
en fin de document et ne demandent plus d'action.

### Traité ou périmé (ne plus traiter)

| Constat initial | Statut | Preuve |
| --- | --- | --- |
| Erreur 500 sur les noms longs | **Corrigé** | `Volunteer.name` est une `@property` calculée, plus de colonne `String(120)` ; `first_name`/`last_name` limités à 50 (`VOLUNTEER_NAME_MAX_LENGTH`), validés par l'API et la base |
| Exclusions du repas périmées | **Corrigé** | `services/availability.py` supprime les `MealExclusion` des jours qui ne sont plus `all_day` (`stale_meal_days`) |
| `password_min_length` ignoré | **Corrigé** (PR #7) | Plus aucune occurrence ; constante unique `PASSWORD_MIN_LENGTH = 12` |
| Sauvegarde concurrente (500) | **Corrigé** (PR #7) | `SELECT … FOR UPDATE` sur le bénévole dans `save_period` |
| Garde du `drop_all` des tests | **Corrigé** (PR #7) | `tests/database_guard.py` : `pytest` refuse une base ne finissant pas par `_test` |
| Redondance `name` / `first_name` | **Corrigé** | Plus de colonne `name` ; `_split_name` a disparu |
| Actions GitHub épinglées par tag | **Corrigé** (PR #9) | Toutes épinglées par SHA, y compris `appleboy/scp-action` et `ssh-action` |
| Pas de workflow sur pull request | **Corrigé** | `.github/workflows/ci.yml` : lint/tests backend et lint/build frontend sur chaque PR vers `main` |

## Reste à faire

### A. Sécurité (priorité haute)

- [ ] **Limitation de débit absente** — **corrigé pour la connexion** : après 5 échecs sur
      15 minutes, `/login` répond 429 (compteurs en mémoire par compte et par IP, remis à
      zéro après une connexion réussie). Volontairement limité à `/login` : les autres
      routes s'appuient déjà sur des jetons, et nginx reste la bonne réponse pour un abus
      de charge.
- [ ] **Énumération de comptes par le temps de réponse** — **corrigé** : l'envoi de
      `forgot-password` est différé en tâche d'arrière-plan, le statut et le corps de la
      réponse sont identiques que le compte existe ou non.
- [ ] **SMTP sans STARTTLS** — **corrigé** (branche `fix/smtp-starttls`) : `starttls()` est
      négocié automatiquement avant `login()` quand le serveur l'annonce, et une
      authentification sans chiffrement disponible est refusée. Le staging, lui, utilisait
      déjà SMTPS sur le port 465 : le défaut était latent, pas actif.
- [ ] **Une seule `SECRET_KEY`** — **corrigé** : signature de session et chiffrement des
      liens dérivent désormais deux clés distinctes par HKDF (domaines `emmaus.session.v1`
      et `emmaus.link.v1`). Une rotation de `SECRET_KEY` invalide toujours les liens
      chiffrés : ils sont régénérés, aucun n'a à être conservé en développement.
- [ ] **Pas de HSTS** dans nginx (à vérifier côté Traefik) et `/api/docs` reste exposé en
      staging.
- [ ] **CSRF** : `SameSite=lax` suffit aujourd'hui ; un contrôle de `Origin` sur les routes
      d'écriture ajouterait une défense en profondeur.
- [ ] **Compose local** : `5433`, `1025`, `8025`, `8000` et `8080` publiés sur toutes les
      interfaces. Préférer `127.0.0.1:…`.

### B. Architecture et maintenance

- [ ] **Migrations ad hoc dans `lifespan`** (`main.py`) : `ALTER TABLE … IF NOT EXISTS` plus
      backfills à chaque démarrage, risqué avec plusieurs workers. **Décision : Alembic juste
      avant la mise en production**, tracé dans
      [mise-en-production.md](mise-en-production.md) (section 1).
- [ ] **`app = create_app()` au niveau du module** : l'import exige un environnement complet,
      d'où les contournements de `conftest.py`. Passer à une factory explicite.
- [ ] **Image Docker backend** : embarque `[dev]` (pytest, ruff) et les tests ; dépendances
      non verrouillées (aucun lockfile Python).
- [ ] **Cas produit à confirmer** : un administrateur ne peut être ni désactivé ni supprimé, et
      l'API ne permet pas de changer le mot de passe hors réinitialisation. À valider pour la V1.

### C. Frontend

- [ ] **`AuthProvider`** (`auth.tsx`) : `pathname.startsWith('/b')` matche aussi `/bidule`.
      Comparer à `/b` exactement (ou à `/b/…`).
- [ ] **Prénom composé** (`pages/VolunteerPage.tsx`) : `access.volunteer_name.split(' ')[0]`
      est faux pour « Jean-Pierre » ou « Marie  Claire ». Exposer `first_name` dans la réponse
      dédiée à la page bénévole.
- [ ] **Page ouverte après minuit** : la sauvegarde renvoie 409 sans recharger les données ;
      proposer un rafraîchissement automatique ou un message explicite.

### D. Point métier à clarifier

- [ ] **Jour sur l'autre site** (`build_week_view`) : un bénévole disponible sur l'autre site
      apparaît « indisponible » sur le site consulté, sans indication. Comportement peut-être
      voulu : à documenter dans la feuille de route ou à expliciter côté administration.

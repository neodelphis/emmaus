# Revue de code — Open Code Review (`ocr`)

Date de la revue : 2026-11-30 · Périmètre : historique jusqu'à `ece5139` · Modèle : Mistral `codestral-latest`

> Complète la [feuille de route de travail](version-de-travail.md). Les règles métier de référence
> restent celles de [AGENTS.md](../AGENTS.md).

## Périmètre et méthode

- Historique revu : depuis le commit initial jusqu'à `ece5139` (91 fichiers, +13 339 / −136).
- Revue découpée en 5 lots de commits (le contexte complet dépassait la limite de 8 000 caractères de l'outil).
- Le lot B5 a échoué sur 3 éléments sur 22 ; il a été repris avec `--resume` jusqu'à couverture complète.
- **241 commentaires bruts** produits (74 `high`, 119 `medium`, 48 `low`), dont beaucoup descriptifs ou génériques.
- Chaque constat plausible a été **vérifié manuellement dans le code** avant d'être retenu.
- Les outils ont été exécutés avec un `HOME` temporaire (l'écriture dans `~/.opencodereview` est bloquée par le bac à sable).

## Résultat

En première lecture, l'outil signale plusieurs points `high` en sécurité : expiration JWT, Argon2,
conteneur root, `pull_request_target`, validation des entrées. **Vérification faite, ce sont des faux
positifs** : PyJWT impose `exp` (`security.py:66-75`), Argon2 est conforme OWASP, le Dockerfile crée et
utilise `appuser`, le workflow n'utilise ni `pull_request_target` ni les secrets de PR, et les
validations `kind` / horaires existent (`domain/availability.py`, `services/availability.py`).

### Signaux réels ou à valider

| # | Fichier | Constat | Gravité |
| --- | --- | --- | --- |
| 1 | `.github/workflows/deploy-staging.yml` | Actions tierces épinglées à un tag majeur (`@v7`), pas à un SHA — risque de chaîne d'approvisionnement pour un workflow qui détient les secrets SSH. | Faible / durcissement |
| 2 | `.github/workflows/deploy-staging.yml` | Aucun `timeout-minutes` sur les jobs. | Faible |
| 3 | `docker-compose.staging.yml` | Vérifier qu'aucune valeur sensible par défaut n'est écrite dans le fichier (tout doit venir de `.env.staging`). | À confirmer |
| 4 | `backend/scripts/seed_demo.py` | Le garde-fou `app_env in {"production", "prod"}` ne couvre pas le staging : exécuté contre la base staging, il injecterait 21 bénévoles de démo. | À décider |
| 5 | `backend/app/services/bootstrap.py` | `backfill_admin_roles` ne gère pas explicitement un `ADMIN_EMAIL` absent de la base. | Faible |
| 6 | `backend/app/services/emails.py` | Pas de garde explicite si les identifiants SMTP sont absents (MailHog ok, OVH en staging). | Faible |
| 7 | `frontend/src/lib/token.ts` | Lecture directe de `window.location.hash`, sans garde `typeof window`. | Négligeable (SPA) |

### Faux positifs notables (ne pas traiter)

- Expiration de session non vérifiée → faux (`security.py:72` + `options={"require": [...]}`).
- SHA-256 utilisé pour dériver la clé Fernet → usage correct (dérivation), pas un hachage de mot de passe.
- `require_super_admin` « doublon » de `require_admin` → faux, il ajoute le contrôle de rôle.
- Créneau hors horaires d'ouverture accepté → faux (`domain/availability.py`).
- `save_period` sans contrôle de période visible → faux (`ensure_visible_period`).
- Valeurs de démo non protégées → garde-fou présent pour `production`/`prod`, insuffisant pour le staging.
- Comparaison souple `==` dans `toast.tsx` → faux, le fichier n'utilise que `===` / `!==`.
- Emails/mots de passe en clair dans le compose → construction par variables d'environnement.
- Messages d'erreur en français « source de confusion » → hors sujet : l'interface est française (AGENTS.md).
- Suggestions `date-fns-tz`, `validator.js`, Vitest, etc. → hors périmètre V1.

## Conclusion

Le code est globalement sain du point de vue sécurité et métier : les points sensibles signalés par
l'IA sont déjà couverts. Les seules améliorations réellement pertinentes sont des durcissements
mineurs, listés ci-dessous.

## Reste à faire

### A. Constats de la revue

- [ ] Épingler les actions GitHub du workflow staging par SHA plutôt que par tag majeur.
- [ ] Ajouter `timeout-minutes` aux jobs de `deploy-staging.yml`.
- [ ] Auditer `docker-compose.staging.yml` : aucune valeur sensible par défaut.
- [ ] Étendre le garde-fou de `seed_demo.py` au staging (ou exiger une confirmation explicite).
- [ ] Ajouter des gardes explicites dans `backfill_admin_roles` et dans l'envoi SMTP.
- [ ] Protéger la lecture de `window.location.hash` dans `frontend/src/lib/token.ts`.

### B. Points déjà ouverts dans la feuille de route

- [ ] Rejouer les vérifications du dépôt (`pytest`, `ruff`, `npm run lint`, `npm run build`) : la revue
      n'a pas pu les exécuter (pas de Docker, `node_modules` ni environnement Python virtuel).
- [ ] Vérifier la rotation de `SECRET_KEY` (copie et renvoi des liens avant régénération).
- [ ] Introduire des migrations Alembic avant tout déploiement distant.
- [ ] Décider des limites de sécurité hors réseau local (limitation des essais, en-têtes, sauvegardes).
- [ ] Éventuellement ajouter des tests frontend automatisés (Vitest/Playwright).

### C. Questions en attente de décision

Voir la section « Points d'attention restants » et « Rapport final › En attente » de
[version-de-travail.md](version-de-travail.md) : périodes visibles le samedi, historique des
propositions, coupure matin/après-midi, horaire du repas, identité visuelle.

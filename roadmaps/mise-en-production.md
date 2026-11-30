# Feuille de route — première mise en production

Ce document rassemble ce qui doit être fait **avant** de lancer la V1 en production réelle,
avec de vraies données de bénévoles. Il ne décrit pas le fonctionnement quotidien : les
règles métier et les décisions d'implémentation restent dans
[version-de-travail.md](version-de-travail.md), et les constats de revue dans
[revue-claude.md](revue-claude.md).

Le staging (voir [DEPLOYMENT_STAGING.md](../docs/DEPLOYMENT_STAGING.md)) sert de répétition
générale : chaque point ci-dessous doit être validé sur le staging avant la production.

## Principe directeur

En développement, la base est jetable : `seed_demo.py` la recrée à volonté. En production,
les réponses des bénévoles et les liens personnels sont **irremplaçables** — un bénévole
n'a pas de compte, son lien est son seul accès. Toutes les décisions ci-dessous découlent
de cette différence.

## 1. Migrations de schéma (Alembic) — priorité haute

**Décision : à mettre en place juste avant la mise en production**, et à utiliser pour toute
évolution du schéma ensuite.

Aujourd'hui, `backend/app/main.py` exécute une série de `ALTER TABLE … IF NOT EXISTS` et des
backfills à chaque démarrage. Cela devient dangereux avec de vraies données :

- **Pas d'historique ni de retour arrière** : aucun `downgrade()` n'existe pour annuler
  une migration fautive.
- **Course au démarrage** : plusieurs workers ou instances appliquent les `ALTER` et les
  backfills simultanément.
- **Aucune trace du niveau de schéma** : impossible de savoir quelle version une base
  exécute, ni de bloquer un déploiement incompatible.
- **Dette croissante** : chaque nouvelle colonne ajoute un `ALTER` supplémentaire dans
  `lifespan`.

**À faire :**

- [ ] Ajouter `alembic` aux dépendances backend et un `alembic.ini`.
- [ ] Créer `migrations/` avec une révision initiale qui reflète le schéma actuel.
- [ ] Retirer les `ALTER TABLE` et backfills de `main.py` (`lifespan`).
- [ ] Appliquer `alembic upgrade head` au démarrage du conteneur **avant** l'API, ou dans
      le workflow de déploiement.
- [ ] Ajouter un contrôle de version au démarrage (refuser de servir sur un schéma trop
      ancien).
- [ ] Documenter la procédure dans le README et `DEPLOYMENT_STAGING.md`.
- [ ] Répéter la migration complète sur le staging avant la production.

### À évaluer au même moment : factory d'application

`app/main.py` appelle `create_app()` au niveau du module, donc l'import construit
l'application et exige l'environnement complet. C'est l'origine des contournements dans
`tests/conftest.py`, et cela gênerait un outil de migration qui doit importer les modèles.

**Pertinence à décider seulement lors de la mise en production**, pas maintenant : ce n'est
pas un défaut fonctionnel. Si l'introduction d'Alembic rend le contournement pénible, faire
de `create_app()` une vraie factory (`uvicorn --factory app.main:create_app`, point d'entrée
explicite, commande de conteneur et `conftest.py` mis à jour) ; sinon, laisser tel quel.

## 2. Données de production

- [ ] **Retirer la création automatique des identifiants de démonstration** : le compte
      initial et les bénévoles de `seed_demo.py` ne doivent pas exister en production.
      Prévoir un compte administrateur principal aux identifiants réels, changés après la
      première connexion.
- [ ] **Vérifier qu'aucune donnée de démonstration** ne subsiste (`seed_demo.py` est
      réservé au développement et au staging).
- [ ] Partir d'une base **vide**, jamais d'un volume de staging copié.

## 3. Secrets et configuration

- [ ] Générer une `SECRET_KEY` **propre à la production** (`openssl rand -hex 32`), distincte
      du staging.
- [ ] **Conséquence à anticiper** (point 29 de `version-de-travail.md`) : changer
      `SECRET_KEY` invalide les sessions et rend illisibles les liens déjà chiffrés. En
      production, régénérer les liens demanderait de les renvoyer aux bénévoles — la clé doit
      donc être générée **une seule fois**, fixée avant la mise en service, et sauvegardée
      hors du serveur.
- [ ] Configurer le SMTP réel (OVH) avec `SMTP_USE_SSL=true` ou STARTTLS, et vérifier un
      envoi de bout en bout.
- [ ] Vérifier que `.env.production` n'est **jamais** versionné et que ses droits sont
      restreints.

## 4. Sécurité et exploitation

- [ ] `COOKIE_SECURE=true` (HTTPS obligatoire).
- [ ] Vérifier le HSTS et la redirection HTTPS côté Traefik.
- [ ] Décider du sort de `/api/docs` (le fermer en production).
- [ ] Mettre en place une **sauvegarde régulière** de PostgreSQL, avec une restauration
      testée au moins une fois.
- [ ] Vérifier l'absence de connexion réseau sortante non nécessaire sur le VPS.
- [ ] Vérifier la rotation des journaux et l'absence de données personnelles dans ceux-ci.

## 5. Récolement avant mise en service

- [ ] `pytest`, `ruff`, `npm run lint`, `npm run build` verts sur `main`.
- [ ] `python backend/scripts/smoke_test.py` vert sur une pile reconstruite depuis un volume
      vierge.
- [ ] Parcours complet vérifié sur mobile : connexion, création d'un bénévole, envoi du
      lien, déclaration d'une période, lecture du planning.
- [ ] Repas de midi et propositions vérifiés avec des données réelles.

## Décisions encore ouvertes

Ces questions sont listées dans `version-de-travail.md` (section « Points d'attention
restants ») et doivent être tranchées avant la production :

- Périodes visibles le samedi, historique des propositions, coupure matin/après-midi,
  horaire du repas, identité visuelle.
- Un administrateur ne peut être ni désactivé ni supprimé, et l'API ne permet pas de changer
  son mot de passe hors réinitialisation : confirmer que c'est voulu pour la V1.

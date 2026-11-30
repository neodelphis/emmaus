# Spécification — deux créneaux par jour (matin et après-midi)

Statut : **backend implémenté** (branche `feat/deux-creneaux-backend`). Le volet frontend
reste volontairement ouvert : l'ergonomie sera travaillée avec le demandeur.

Document lié : [version-de-travail.md](version-de-travail.md) (décisions),
[AGENTS.md](../AGENTS.md) (règles métier de référence).

## Besoin exprimé

Aujourd'hui, un bénévole choisit soit « toute la journée », soit **un seul** créneau continu,
sur **un seul site**. Il arrive qu'il vienne le matin sur un site puis l'après-midi sur un
autre : cette situation n'est pas exprimable.

Décision : **deux créneaux maximum par jour**, un le matin et un l'après-midi, chacun pouvant
être sur un site différent.

## Principe : deux demi-journées indépendantes

Un jour possède deux demi-journées indépendantes (`matin`, `apres_midi`). Chacune a son propre
état :

| État d'une demi-journée | Contenu |
| --- | --- |
| vide | pas de disponibilité sur cette plage |
| demi-journée entière | horaires par défaut de la demi-journée |
| créneau horaire | début et fin au pas de 30 minutes, dans les horaires d'ouverture |

Chaque demi-journée **non vide** porte son propre site. Une demi-journée vide n'a pas de site.

## Décisions validées

1. **Deux créneaux maximum par jour** : au plus un le matin, au plus un l'après-midi. On ne
   peut pas déclarer deux créneaux dans la même demi-journée.
2. **Règle de coupure** : un créneau appartient au **matin s'il commence avant 13:00**,
   à l'après-midi s'il commence à **13:00 ou après**. Un créneau ne peut pas traverser la
   coupure.
3. **Sites différents autorisés** entre les deux demi-journées. La règle « un seul site par
   jour » est **abrogée** (voir AGENTS.md mis à jour) ; la règle « un seul site par
   demi-journée » la remplace.
4. **Repas de midi** : seules les personnes qui font la **journée complète** y ont droit. Il
   faut donc que les **deux** demi-journées soient renseignées et couvrent 12:30–13:30.
   - 10h–11h et 16h–17h → **pas de repas**.
   - 8h–13h et 13h–18h → présent à 12:30, repas possible.
   - **Si les deux demi-journées sont sur des sites différents, il n'y a pas de repas**,
     même si les horaires couvrent 12:30–13:30 (décision explicite : on ne mélange pas les
     sites pour le repas).
5. **Site par défaut** : chaque demi-journée vide reprend le site par défaut du bénévole
   lorsqu'elle est renseignée, comme aujourd'hui.

## Conséquences sur le modèle de données

La contrainte actuelle `uq_day_response_date` (`response_id`, `day_date`) **interdit deux
lignes pour une même date**. Elle doit être remplacée par une unicité sur
(`response_id`, `day_date`, `half_day`), et `day_availabilities` doit porter la demi-journée
concernée.

Points d'attention :

- un jour entièrement vide n'a **aucune** ligne : « indisponible » reste distinct de
  « sans réponse » ;
- l'API `days[]` doit exposer les deux demi-journées ;
- les règles de propositions (`domain/suggestions.py`) raisonnent aujourd'hui sur
  « un jour = une réponse » : elles doivent comparer les demi-journées séparément ;
- le planning d'administration (`build_week_view`) affiche matin et après-midi : le filtrage
  par site s'applique **par demi-journée**.

## Le planning par site reste inchangé

Décision confirmée : quand un administrateur ouvre le planning de Vairé, il ne voit **que**
les bénévoles disponibles sur Vairé. Ce sont les bénévoles qui choisissent leur site et leur
créneau. Le constat de revue « jour sur l'autre site affiché comme indisponible » est donc
**clos sans modification** : le comportement est voulu.

## Interface bénévole — à concevoir ensemble

Reporté volontairement. Contraintes à respecter :

- l'interface doit rester simple et ergonomique sur mobile d'abord ;
- la demande exprime un besoin de **continuité** : ajouter une disponibilité l'après-midi
  après avoir déclaré le matin, sans repartir de zéro ;
- AGENTS.md exige la ligne « Toute la journée | Matin et Après-midi | Indisponible ». Cette
  disposition est à **revoir** puisque le jour n'est plus atomique : à redéfinir avec vous.

Options non retenues ou à discuter :

- « Toute la journée » comme raccourci qui remplit les deux demi-journées sur le même site
  (probablement conservé, mais son sort est à confirmer) ;
- affichage en deux blocs distincts (Matin / Après-midi), chacun avec son état, ses horaires
  et son site.

## Découpage

1. **Spécification et mise à jour de la documentation** — fait.
2. **Backend** — **fait** : colonne `half_day`, unicité remplacée par
   `(response_id, day_date, half_day)`, API `days[]` avec `matin` et `apres_midi`, coupure
   à 13:00, repas limité à la journée complète sur un seul site, propositions par
   demi-journée, planning filtré par demi-journée. 141 tests.
3. **Frontend bénévole** : conception conjointe avec le demandeur — à faire.
4. **Planning d'administration** : l'API reste un statut par jour (la journée entière
   prime, sinon fusion des créneaux) en attendant la refonte visuelle.

## Hors périmètre

- Plus de deux créneaux par jour.
- Un créneau qui traverse 13:00.
- Repas sur deux sites différents.

## Format de l'API (implémenté)

```jsonc
// PUT /api/volunteer/periods/{date}
{
  "days": [
    {
      "date": "2026-11-25",
      "matin": {"kind": "slot", "start": "10:00", "end": "11:00", "site": "vaire"},
      "apres_midi": {"kind": "slot", "start": "16:00", "end": "17:00", "site": "les-essarts"}
    }
  ]
}
```

- une demi-journée absente ou `kind: "unavailable"` vaut indisponible ;
- `kind: "all_day"` sur une demi-journée signifie « jusqu'à/à partir de la coupure » ;
- en lecture, chaque jour expose `answer.matin` et `answer.apres_midi`, à `null` si vide.

import { expect, it } from 'vitest'
import { byFirstThenLastName } from './names'

it('trie les prénoms en français, puis les noms, et place les prénoms manquants en dernier', () => {
  const people = [
    { first_name: 'Zoé', last_name: 'Adam' },
    { first_name: 'Élodie', last_name: 'Martin' },
    { first_name: null, last_name: 'Aubert' },
    { first_name: 'Élodie', last_name: 'Bernard' },
    { first_name: 'Anne-Marie', last_name: 'Zola' },
  ]

  expect(people.sort(byFirstThenLastName)).toEqual([
    { first_name: 'Anne-Marie', last_name: 'Zola' },
    { first_name: 'Élodie', last_name: 'Bernard' },
    { first_name: 'Élodie', last_name: 'Martin' },
    { first_name: 'Zoé', last_name: 'Adam' },
    { first_name: null, last_name: 'Aubert' },
  ])
})

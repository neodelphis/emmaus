/**
 * Initiales d'un nom complet pour l'affichage compact d'un planning.
 * « Jean-Pierre De La Roche » → « JD ».
 */
export function initialsOf(name: string): string {
  const parts = name
    .split(/[\s-]+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
  if (parts.length === 0) return '?'
  const first = parts[0][0] ?? ''
  const last = parts.length > 1 ? (parts[parts.length - 1][0] ?? '') : ''
  return `${first}${last}`.toUpperCase()
}

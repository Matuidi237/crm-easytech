/**
 * Les initiales d'un nom, pour les pastilles d'avatar.
 *
 * La même fonction existe recopiee a l'identique dans six pages. Celle-ci est
 * destinee a les remplacer ; les reprendre d'un coup aurait melange une refonte
 * a une demande qui ne la demandait pas, donc elles partiront au fur et a
 * mesure. Ne pas en ecrire une septieme copie.
 */
export function initiales(nom: string) {
  const mots = nom.trim().split(/\s+/).filter(Boolean);
  if (mots.length === 0) return "?";
  if (mots.length === 1) return mots[0].slice(0, 2).toUpperCase();
  return (mots[0][0] + mots[mots.length - 1][0]).toUpperCase();
}

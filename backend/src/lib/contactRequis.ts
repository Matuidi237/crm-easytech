/**
 * Le contact dans l'entreprise, exigé à la saisie manuelle.
 *
 * Une fiche qui ne porte qu'une raison sociale n'est pas un prospect, c'est
 * une ligne d'annuaire : personne à appeler, personne à relancer, rien à
 * transmettre au collègue qui reprendra le compte. La base en a accumulé
 * beaucoup, faute d'avoir jamais demandé ces trois valeurs au bon moment.
 *
 * L'exigence n'est pas rétroactive et ne s'applique qu'à partir d'une date :
 * les fiches déjà versées restent lisibles et modifiables telles quelles,
 * sans quoi corriger un numéro sur une vieille fiche obligerait d'abord à
 * retrouver un contact qu'on n'a pas sous la main.
 */

/**
 * Entrée en vigueur, alignée sur le dispositif des grands comptes.
 *
 * Une seule constante, et le reste en découle : avancer ou reculer la date se
 * fait ici, et l'écran comme la route suivent sans autre changement.
 */
export const ENTREE_EN_VIGUEUR_CONTACT = new Date("2027-01-01T00:00:00.000Z");

/** Les trois valeurs qui font qu'une fiche est joignable. */
export const CHAMPS_CONTACT = ["nomContactInterne", "emailContact", "telephone"] as const;
export type ChampContact = (typeof CHAMPS_CONTACT)[number];

export function exigenceEnVigueur(maintenant = new Date()): boolean {
  return maintenant >= ENTREE_EN_VIGUEUR_CONTACT;
}

type Fiche = Partial<Record<ChampContact, string | null | undefined>>;

function vide(v: string | null | undefined): boolean {
  return !v || !v.trim();
}

/**
 * Ce qui manque à la création.
 *
 * Rend la liste des champs absents, vide si la fiche est complète ou si la
 * date n'est pas atteinte. Rendre une liste plutôt qu'un booléen permet à
 * l'écran de désigner les champs un par un : « renseignez le contact » laisse
 * chercher lequel des trois.
 */
export function manquesALaCreation(fiche: Fiche, maintenant = new Date()): ChampContact[] {
  if (!exigenceEnVigueur(maintenant)) return [];
  return CHAMPS_CONTACT.filter((c) => vide(fiche[c]));
}

/**
 * Ce qui manque à la modification.
 *
 * Une fiche ancienne et incomplète se corrige sans avoir à la compléter
 * d'abord : bloquer la correction d'un numéro sur une fiche sans contact
 * ferait renoncer à la correction, pas gagner le contact. En revanche une
 * valeur déjà présente ne se vide pas, sinon l'exigence se contourne en deux
 * enregistrements.
 */
export function manquesALaModification(
  avant: Fiche,
  apres: Fiche,
  maintenant = new Date()
): ChampContact[] {
  if (!exigenceEnVigueur(maintenant)) return [];
  return CHAMPS_CONTACT.filter((c) => !vide(avant[c]) && vide(apres[c]));
}

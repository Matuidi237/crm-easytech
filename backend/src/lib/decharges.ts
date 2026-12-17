/**
 * Les décharges de dépôt d'offre de services.
 *
 * Une décharge atteste qu'une offre a été remise à un prospect, à une date.
 * C'est une preuve, pas une étape : la fiche d'un client sans décharge reste
 * une fiche valable, et rien dans l'outil n'oblige à en joindre une. Certains
 * clients imposent un circuit d'accusé de réception, d'autres signent sur
 * place ; l'outil enregistre ce qui existe et ne réclame pas ce qui n'existe
 * pas.
 */

/**
 * Deux mégaoctets.
 *
 * Plus serré que les quinze mégaoctets des pièces de cotation, et
 * délibérément : une décharge est une page signée, scannée ou photographiée.
 * Au-delà, c'est une photo brute de téléphone, qui passera aussi bien une
 * fois réduite. La limite protège une base qui porte déjà ses fichiers.
 */
export const TAILLE_MAX_DECHARGE = 2 * 1024 * 1024;

/**
 * Types acceptés : le PDF et l'image, rien d'autre.
 *
 * Le PDF couvre le scan, l'image la photo prise au téléphone en sortant du
 * rendez-vous, qui est le cas le plus fréquent sur le terrain. Pas de
 * bureautique ici : une décharge est un document signé, pas un tableur. Liste
 * fermée, parce que ces fichiers repartent tels quels vers un navigateur.
 */
export const TYPES_DECHARGE_ACCEPTES = [
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/webp",
  /* Les iPhone produisent du HEIC par défaut. L'accepter évite au commercial
     une conversion qu'il ne saura pas faire depuis le terrain. */
  "image/heic",
  "image/heif",
];

export function typeDechargeAccepte(mime: string): boolean {
  return TYPES_DECHARGE_ACCEPTES.includes(mime);
}

/** Pour l'attribut accept du champ de fichier, côté navigateur. */
export const EXTENSIONS_DECHARGE = ".pdf,.png,.jpg,.jpeg,.webp,.heic,.heif";

/**
 * La date de dépôt, validée.
 *
 * Elle n'est pas celle du téléversement : une décharge signée lundi peut être
 * scannée le vendredi suivant. Elle ne peut pas être dans l'avenir, une offre
 * ne se remet pas demain, ni absurdement ancienne.
 */
export function dateDeDepot(saisie: string | undefined, maintenant = new Date()): Date | null {
  if (!saisie) return maintenant;
  const d = new Date(saisie);
  if (Number.isNaN(d.getTime())) return null;

  const demain = new Date(maintenant);
  demain.setDate(demain.getDate() + 1);
  if (d > demain) return null;

  const limite = new Date(maintenant);
  limite.setFullYear(limite.getFullYear() - 10);
  if (d < limite) return null;

  return d;
}

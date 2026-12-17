import type { ClientFieldKey } from "../clientFields.js";

/**
 * Une fiche telle qu'elle sort d'un fichier, avant toute confrontation à la
 * base. Rien n'est encore décidé ici : ni doublon, ni enrichissement.
 */
export type FicheCandidate = {
  /** Ligne du fichier, l'entête comptant pour 1. Nul pour un document en prose. */
  ligne: number | null;
  champs: Partial<Record<ClientFieldKey, string | number>>;
  /* Une cellule porte parfois deux numéros ou deux adresses. Le premier
     renseigne la fiche, les autres attendent ici : les jeter perdrait le
     contact que le commercial venait justement d'apporter. */
  emailsSupplementaires: string[];
  telephonesSupplementaires: string[];
  /** Extrait du document d'où la fiche a été tirée, pour que l'écran montre la source. */
  extrait?: string;
};

export type Diagnostic = {
  niveau: "info" | "attention" | "erreur";
  /** Clé i18n, pour que le message se lise dans les deux langues. */
  cle: string;
  valeurs?: Record<string, string | number>;
};

export type Extraction = {
  format: string;
  fiches: FicheCandidate[];
  diagnostics: Diagnostic[];
  /** Renseigné pour les fichiers à colonnes : ce que la reconnaissance a décidé. */
  colonnes?: { entete: string; champ: ClientFieldKey | null; motif: "entete" | "contenu" | "deduit" | null }[];
  /** Lignes écartées faute de nom exploitable. */
  lignesSansNom: number[];
};

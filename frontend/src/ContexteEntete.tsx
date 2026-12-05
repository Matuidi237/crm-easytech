import { createContext, useContext, useEffect } from "react";

/**
 * Fil d'Ariane remonté dans la barre du haut.
 *
 * Sur les pages sans recherche client, la moitié gauche de la barre restait
 * vide pendant que la page répétait un lien de retour juste en dessous. Une
 * page qui a un parent le déclare ici, et la barre l'affiche : le retour et
 * l'identité de ce qu'on regarde occupent l'espace disponible au lieu de
 * consommer une ligne de contenu.
 *
 * L'état vit dans Layout, qui dessine la barre. Les pages ne font que le
 * renseigner à l'affichage et le libérer en partant.
 */
export type FilAriane = {
  /** Route du parent, celle qu'ouvre la flèche de retour. */
  vers: string;
  /** Nom du parent, écrit à côté de la flèche. */
  versLibelle: string;
  /** Ce qu'on regarde. Absent tant que la donnée n'est pas chargée. */
  courant?: string;
};

type Contexte = { fil: FilAriane | null; definirFil: (f: FilAriane | null) => void };

export const ContexteEntete = createContext<Contexte>({ fil: null, definirFil: () => {} });

/**
 * Déclare le fil d'Ariane de la page courante.
 *
 * À appeler inconditionnellement, avant tout retour anticipé : c'est un hook.
 * Pendant le chargement, « courant » vaut undefined et seul le retour
 * s'affiche, ce qui laisse quand même une issue si la page échoue.
 */
export function useFilAriane(vers: string, versLibelle: string, courant?: string) {
  const { definirFil } = useContext(ContexteEntete);
  useEffect(() => {
    definirFil({ vers, versLibelle, courant });
    // Libéré au départ, sinon le fil survivrait sur la page suivante.
    return () => definirFil(null);
  }, [vers, versLibelle, courant, definirFil]);
}

/**
 * D'où l'on vient, transmis par le lien qui ouvre une page atteignable depuis
 * plusieurs endroits.
 *
 * La fiche d'un commercial s'ouvre depuis l'équipe commerciale et depuis la
 * fiche d'un marché. Son retour était écrit en dur vers l'équipe : un
 * responsable parti d'un pays y arrivait sur une liste qu'il n'avait pas
 * demandée, et devait refaire tout le chemin par la carte.
 *
 * Posé dans l'état de navigation plutôt que dans l'adresse : ce n'est pas une
 * propriété de la page, c'est le souvenir d'un trajet. Il survit au
 * rafraîchissement, que l'historique du navigateur conserve, et disparaît
 * quand on arrive par un lien partagé, auquel cas le retour par défaut
 * s'applique.
 */
export type RetourNav = { vers: string; libelle: string };

/** Le retour transmis, ou celui par défaut de la page. */
export function retourDe(etat: unknown, parDefaut: RetourNav): RetourNav {
  const r = (etat as { retour?: RetourNav } | null)?.retour;
  return r && typeof r.vers === "string" && typeof r.libelle === "string" ? r : parDefaut;
}

import { useState } from "react";
import { useLangue } from "../i18n";
import { cleJour, enHeure, teinteActivite } from "../lib/activites";
import { IconChevronLeft, IconChevronRight } from "./Icons";

/** Lundi de la semaine : norme ISO, et l'usage au Cameroun. */
function lundiDe(d: Date) {
  const j = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  j.setDate(j.getDate() - ((j.getDay() + 6) % 7));
  return j;
}

/**
 * La grille horaire de l'agenda, en LECTURE seule.
 *
 * Même dessin et mêmes classes que le calendrier du commercial : un encadrant
 * qui regarde la semaine de quelqu'un doit voir ce que l'intéressé voit, sinon
 * les deux parlent de deux écrans différents. Une liste de créneaux, qui est ce
 * qu'affichait le suivi jusqu'ici, ne montre ni les trous ni les journées
 * chargées, c'est-à-dire précisément ce qu'un encadrant vient y chercher.
 *
 * Rien n'est cliquable, et c'est la règle : un responsable ne remplit pas la
 * feuille de temps de son commercial. La saisie reste sur la page de
 * l'intéressé.
 */

/* Les bornes d'une journée de travail, comme sur la page calendrier. Minuit à
   minuit ferait passer les deux tiers de la hauteur en bandes vides. */
const HEURE_DEBUT = 6;
const HEURE_FIN = 21;
const MINUTES_VISIBLES = (HEURE_FIN - HEURE_DEBUT) * 60;
const HAUTEUR_HEURE = 46;

export type CreneauLecture = {
  id: string;
  jour: string;
  debutMinutes: number;
  finMinutes: number;
  activite: string;
  clientNom: string | null;
  statut?: string;
};

/**
 * Place côte à côte les créneaux qui se chevauchent.
 *
 * Les créneaux sont groupés en grappes qui se recouvrent, puis chaque grappe se
 * partage la largeur en colonnes. Sans cela, deux rendez-vous simultanés se
 * superposent et le second devient invisible, ce qui est le cas intéressant.
 */
function disposer(creneaux: CreneauLecture[]) {
  const tries = [...creneaux].sort(
    (a, b) => a.debutMinutes - b.debutMinutes || a.finMinutes - b.finMinutes
  );
  const places: { creneau: CreneauLecture; colonne: number; colonnes: number }[] = [];

  let grappe: CreneauLecture[] = [];
  let finGrappe = -1;

  const vider = () => {
    if (grappe.length === 0) return;
    const colonnes: CreneauLecture[][] = [];
    for (const c of grappe) {
      // Première colonne dont le dernier créneau s'achève avant celui-ci.
      let i = colonnes.findIndex((col) => col[col.length - 1].finMinutes <= c.debutMinutes);
      if (i === -1) {
        colonnes.push([c]);
        i = colonnes.length - 1;
      } else {
        colonnes[i].push(c);
      }
    }
    for (const [i, col] of colonnes.entries()) {
      for (const c of col) places.push({ creneau: c, colonne: i, colonnes: colonnes.length });
    }
    grappe = [];
    finGrappe = -1;
  };

  for (const c of tries) {
    if (grappe.length > 0 && c.debutMinutes >= finGrappe) vider();
    grappe.push(c);
    finGrappe = Math.max(finGrappe, c.finMinutes);
  }
  vider();

  return places;
}

export default function GrilleSemaine({
  debut,
  fin,
  creneaux,
}: {
  /** Premier jour affiché, au format ISO. */
  debut: string;
  /** Dernier jour affiché, inclus. */
  fin: string;
  creneaux: CreneauLecture[];
}) {
  const { t, locale } = useLangue();

  const premier = new Date(`${debut.slice(0, 10)}T00:00:00`);
  const dernier = new Date(`${fin.slice(0, 10)}T00:00:00`);

  /* Sept jours à la fois, et non toute la fenêtre renvoyée par le serveur.
     Celle-ci couvre trois semaines : étalées d'un coup, les colonnes tombent
     à trente pixels et chaque libellé se réduit à « Réu... ». La semaine est
     l'unité que lisent les agendas, ici comme ailleurs. */
  const [ancre, setAncre] = useState(() => {
    const aujourdhui = lundiDe(new Date());
    const premierLundi = lundiDe(premier);
    const dernierLundi = lundiDe(dernier);
    const borne = (d: Date) => (d < premierLundi ? premierLundi : d > dernierLundi ? dernierLundi : d);

    /* La semaine en cours si elle porte quelque chose : c'est celle dont on
       vient parler. Sinon celle du dernier créneau connu. Ouvrir sur sept
       colonnes vides quand l'activité est à une semaine de là donne à croire
       que l'intéressé n'a rien fait. */
    const semaine = borne(aujourdhui);
    const finSemaine = new Date(semaine);
    finSemaine.setDate(finSemaine.getDate() + 7);
    const occupee = creneaux.some((c) => {
      const j = new Date(`${c.jour.slice(0, 10)}T00:00:00`);
      return j >= semaine && j < finSemaine;
    });
    if (occupee || creneaux.length === 0) return semaine;

    const dernierCreneau = creneaux
      .map((c) => new Date(`${c.jour.slice(0, 10)}T00:00:00`))
      .reduce((a, b) => (b > a ? b : a));
    return borne(lundiDe(dernierCreneau));
  });

  const jours: Date[] = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(ancre);
    d.setDate(d.getDate() + i);
    jours.push(d);
  }

  const semainePrecedente = new Date(ancre);
  semainePrecedente.setDate(semainePrecedente.getDate() - 7);
  const semaineSuivante = new Date(ancre);
  semaineSuivante.setDate(semaineSuivante.getDate() + 7);
  /* Bornée à la fenêtre chargée : au-delà, il n'y a rien à montrer et la
     flèche mènerait à sept colonnes vides sans dire pourquoi. */
  const avant = semainePrecedente >= lundiDe(premier);
  const apres = semaineSuivante <= lundiDe(dernier);

  const heures: number[] = [];
  for (let h = HEURE_DEBUT; h <= HEURE_FIN; h++) heures.push(h);

  const parJour = new Map<string, CreneauLecture[]>();
  for (const c of creneaux) {
    const cle = c.jour.slice(0, 10);
    if (!parJour.has(cle)) parJour.set(cle, []);
    parJour.get(cle)!.push(c);
  }

  const aujourdhui = cleJour(new Date());
  const hauteur = (HEURE_FIN - HEURE_DEBUT) * HAUTEUR_HEURE;

  return (
    <>
      <div className="grille-nav">
        <button
          type="button"
          className="icon-btn"
          onClick={() => setAncre(semainePrecedente)}
          disabled={!avant}
          aria-label={t("ag.semainePrecedente")}
        >
          <IconChevronLeft size={17} />
        </button>
        <span className="grille-nav-titre">
          {jours[0].toLocaleDateString(locale, { day: "numeric", month: "short" })} –{" "}
          {jours[6].toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric" })}
        </span>
        <button
          type="button"
          className="icon-btn"
          onClick={() => setAncre(semaineSuivante)}
          disabled={!apres}
          aria-label={t("ag.semaineSuivante")}
        >
          <IconChevronRight size={17} />
        </button>
      </div>

      <div className="cal-temps cal-temps-lecture">
      <div className="cal-temps-entete">
        <span className="cal-gouttiere" />
        {jours.map((j) => {
          const cle = cleJour(j);
          const n = (parJour.get(cle) ?? []).length;
          return (
            <div key={cle} className={`cal-jour-tete${cle === aujourdhui ? " aujourdhui" : ""}`}>
              <span className="cal-jour-nom">{j.toLocaleDateString(locale, { weekday: "short" })}</span>
              <span className="cal-jour-num">{j.getDate()}</span>
              {n > 0 && (
                <span className="cal-jour-total">
                  {n === 1 ? t("suivi.unCreneau") : t("suivi.nCreneaux", { n: String(n) })}
                </span>
              )}
            </div>
          );
        })}
      </div>

      <div className="cal-temps-corps">
        {/* Étiquettes posées en absolu sur la hauteur exacte de la grille.
            Empilées en flux, la dernière ajouterait une bande de plus et
            décalerait toute la colonne d'une heure. */}
        <div className="cal-heures" style={{ height: hauteur }}>
          {heures.map((h) => (
            <span key={h} className="cal-heure" style={{ top: (h - HEURE_DEBUT) * HAUTEUR_HEURE }}>
              {enHeure(h * 60)}
            </span>
          ))}
        </div>

        {jours.map((j) => {
          const cle = cleJour(j);
          const places = disposer(parJour.get(cle) ?? []);
          return (
            <div key={cle} className="cal-colonne" style={{ height: hauteur }}>
              {heures.slice(0, -1).map((h) => (
                <span key={h} className="cal-bande" style={{ height: HAUTEUR_HEURE }} aria-hidden />
              ))}

              {places.map(({ creneau: c, colonne, colonnes }) => {
                const haut = ((c.debutMinutes - HEURE_DEBUT * 60) / MINUTES_VISIBLES) * 100;
                const taille = ((c.finMinutes - c.debutMinutes) / MINUTES_VISIBLES) * 100;
                return (
                  <div
                    key={c.id}
                    className={`cal-event${c.statut === "PREVU" ? " prevu" : ""}`}
                    style={{
                      top: `${Math.max(0, haut)}%`,
                      height: `${Math.max(2.2, taille)}%`,
                      left: `${(colonne / colonnes) * 100}%`,
                      width: `${(1 / colonnes) * 100}%`,
                      background: teinteActivite(c.activite),
                    }}
                    title={`${enHeure(c.debutMinutes)} - ${enHeure(c.finMinutes)} · ${c.activite}${
                      c.clientNom ? ` · ${c.clientNom}` : ""
                    }`}
                  >
                    <span className="cal-event-titre">{c.activite}</span>
                    <span className="cal-event-detail">
                      {enHeure(c.debutMinutes)}
                      {c.clientNom ? ` · ${c.clientNom}` : ""}
                    </span>
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
      </div>
    </>
  );
}

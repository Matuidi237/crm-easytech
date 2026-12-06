import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import {
  PERIODES,
  PeriodeObjectif,
  StatutCotation,
  SuiviCommercial as Suivi,
  VenteCommercial,
  ajouterLigneVente,
  enregistrerObjectif,
  fetchSuiviCommercial,
  modifierVente,
  supprimerVente,
  type NatureVente,
} from "../api";
import { useAuth } from "../AuthContext";
import { bornesDe } from "../periodes";
import { useLangue, type CleTraduction } from "../i18n";
import { dureeLongue } from "../lib/activites";
import GrilleSemaine from "./GrilleSemaine";
import HistoriqueVentes from "./HistoriqueVentes";
import ListeDeroulante from "./ListeDeroulante";
import { IconAlert, IconArrowRight, IconCheck, IconClose, IconInbox, IconPlus, IconSend } from "./Icons";

/** Date du jour au format attendu par un champ date, dans le fuseau local. */
function aujourdhui() {
  const d = new Date();
  const mois = String(d.getMonth() + 1).padStart(2, "0");
  return `${d.getFullYear()}-${mois}-${String(d.getDate()).padStart(2, "0")}`;
}

type Volet = "objectifs" | "agenda" | "cotations" | "portefeuille" | "ventes" | null;

/**
 * Une tuile du suivi : ce qu'elle garde, résumé, et de quoi l'ouvrir.
 *
 * Les pastilles ne décorent pas, elles annoncent le contenu : combien de
 * créneaux, quelles périodes, quels statuts. Sans elles, quatre cartes
 * identiques obligeraient à toutes les ouvrir pour savoir laquelle regarder.
 */
function Tuile({
  ton,
  titre,
  phrase,
  pastilles,
  vide,
  large,
  ouvrir,
  libelleOuvrir,
}: {
  ton: "bleu" | "ambre" | "violet" | "vert" | "gris";
  titre: string;
  phrase: string;
  pastilles: string[];
  vide: boolean;
  /** Occupe les deux colonnes. Pour la cinquième, qui resterait seule. */
  large?: boolean;
  ouvrir: () => void;
  libelleOuvrir: string;
}) {
  return (
    <article
      className={`suivi-tuile suivi-tuile-${ton}${vide ? " vide" : ""}${large ? " large" : ""}`}
    >
      <div className="suivi-tuile-haut">
        <h3 className="suivi-tuile-titre">{titre}</h3>
        <p className="suivi-tuile-phrase">{phrase}</p>
        <div className="suivi-tuile-pastilles">
          {pastilles.map((p) => (
            <span className="suivi-pastille" key={p}>
              {p}
            </span>
          ))}
        </div>
      </div>
      {/* Toute la barre est le bouton, pas seulement la flèche : une cible de
          vingt pixels au coin d'une carte se vise, elle ne se clique pas. */}
      <button type="button" className="suivi-tuile-pied" onClick={ouvrir}>
        <span>{libelleOuvrir}</span>
        <span className="suivi-tuile-fleche" aria-hidden>
          <IconArrowRight size={16} />
        </span>
      </button>
    </article>
  );
}

const FORMULAIRE_VENTE_VIDE = {
  produit: "",
  nature: "MATERIEL" as NatureVente,
  quantite: "1",
  prixVente: "",
  dateVente: "",
};

const FORMULAIRE_VIDE = {
  titre: "",
  periode: "MOIS" as PeriodeObjectif,
  date: aujourdhui(),
  cibleCaXAF: "",
  cibleVentes: "",
  cibleRendezVous: "",
};

/**
 * Ce qu'un encadrant suit chez l'un de ses commerciaux.
 *
 * Quatre questions dans l'ordre où elles se posent : ce qu'on lui a demandé,
 * ce qu'il fait de ses journées, ce qu'il attend des autres, et ce qu'il a en
 * main. Les chiffres de vente ne sont pas ici, ils occupent déjà le haut de
 * la fiche.
 *
 * Seul le premier bloc se modifie. Les trois autres se regardent : un
 * responsable n'a pas à remplir la feuille de temps de son commercial ni à
 * répondre à ses cotations à sa place.
 */
export default function SuiviCommercial({
  id,
  nom,
  ventes,
  onVenteModifiee,
}: {
  id: string;
  nom: string;
  /* L'historique des ventes vient de la fiche et non de cet appel : le suivi
     interroge « /suivi », la page interroge « /commercial/:id », et refaire la
     seconde requête ici pour des lignes déjà chargées aurait doublé le trafic
     pour rien. */
  ventes: VenteCommercial[];
  /** Recharge la fiche : un prix corrigé déplace tous les totaux au-dessus. */
  onVenteModifiee: () => void;
}) {
  const { t, nombre, montant, montantCompact, date, dateHeure, locale } = useLangue();
  const { peut } = useAuth();
  const [suivi, setSuivi] = useState<Suivi | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [succes, setSucces] = useState<string | null>(null);
  const [ouvert, setOuvert] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [form, setForm] = useState(FORMULAIRE_VIDE);
  /* L'erreur du formulaire vit à part de celle du chargement : la première se
     corrige dans la fenêtre, la seconde dit que la page n'a pas de données. */
  const [erreurForme, setErreurForme] = useState<string | null>(null);
  /* Quelle tuile est ouverte en prévisualisation. Une seule à la fois : ces
     quatre vues répondent à quatre questions distinctes, les superposer ne
     servirait qu'à les comparer, ce que personne ne fait. */
  const [volet, setVolet] = useState<Volet>(null);
  /* La ligne en cours de correction. Le formulaire remplace la fenêtre de
     l'historique plutôt que de s'empiler dessus : deux surfaces modales
     superposées, on ne sait plus laquelle se ferme. */
  const [venteEnEdition, setVenteEnEdition] = useState<VenteCommercial | null>(null);
  /* La commande à laquelle on ajoute une ligne, désignée par l'une des siennes :
     le serveur en tire le client, la référence et la date. */
  const [ligneAAjouter, setLigneAAjouter] = useState<VenteCommercial | null>(null);
  const [formVente, setFormVente] = useState(FORMULAIRE_VENTE_VIDE);
  const [erreurVente, setErreurVente] = useState<string | null>(null);

  const peutFixer = peut("objectifs.fixerAutrui");

  const recharger = useCallback(() => {
    fetchSuiviCommercial(id)
      .then(setSuivi)
      .catch((e) => setErreur((e as Error).message));
  }, [id]);

  useEffect(() => {
    setSuivi(null);
    recharger();
  }, [recharger]);

  /* Échap ferme la surface ouverte, comme partout ailleurs dans l'outil. Le
     formulaire passe avant la prévisualisation : il peut porter une saisie,
     c'est donc lui qu'on cherche à quitter quand les deux sont montés. */
  useEffect(() => {
    if (!ouvert && !volet) return;
    function auClavier(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      if (ouvert) fermerFormulaire();
      else setVolet(null);
    }
    window.addEventListener("keydown", auClavier);
    return () => window.removeEventListener("keydown", auClavier);
  }, [ouvert, volet]);

  /* Les heures posées sur la fenêtre de l'agenda, pour l'annoncer sur la
     tuile : « 12 créneaux » ne dit pas si la semaine est pleine. */
  const minutesAgenda = useMemo(
    () =>
      (suivi?.agenda.creneaux ?? []).reduce((s, c) => s + Math.max(0, c.finMinutes - c.debutMinutes), 0),
    [suivi]
  );

  /* « date » du contexte attend une chaîne ISO ; les bornes sont des objets
     Date construits en heure locale. Les convertir en ISO les ferait passer en
     UTC et reculerait d'un jour le premier jour de la période à l'ouest de
     Greenwich. */
  const jour = (d: Date) => d.toLocaleDateString(locale, { dateStyle: "medium" });

  function fermerFormulaire() {
    setOuvert(false);
    setForm(FORMULAIRE_VIDE);
    setErreurForme(null);
  }

  /* Les bornes réelles de la période choisie, et la part déjà passée. Les deux
     s'affichent à la saisie : un objectif posé sur un trimestre entamé n'est
     pas une erreur, mais il doit être un choix. */
  const bornes = useMemo(() => {
    const ref = new Date(`${form.date}T00:00:00`);
    return Number.isNaN(ref.getTime()) ? null : bornesDe(form.periode, ref);
  }, [form.periode, form.date]);

  const ecoule = useMemo(() => {
    if (!bornes) return null;
    const debut = bornes.debut.getTime();
    /* La borne droite rendue exclusive : « fin » est le dernier jour inclus,
       la période court jusqu'à la fin de ce jour-là. */
    const fin = bornes.fin.getTime() + 24 * 60 * 60 * 1000;
    const part = (Date.now() - debut) / (fin - debut);
    return Math.max(0, Math.min(100, Math.round(part * 100)));
  }, [bornes]);

  /* Le montant saisi, relu abrégé. Null tant qu'il n'y a rien à relire. */
  const caLu = useMemo(() => {
    const brut = form.cibleCaXAF.trim();
    if (brut === "") return null;
    const n = Number(brut);
    return Number.isFinite(n) && n > 0 ? montantCompact(n) : null;
  }, [form.cibleCaXAF, montantCompact]);

  /**
   * Retire une ligne.
   *
   * La confirmation dit ce qui va disparaître, et elle change de texte quand
   * c'est la dernière ligne : on ne supprime alors pas une ligne mais la
   * commande et sa référence Zoho. Le serveur refuse ce cas sans l'intention
   * explicite, et c'est elle qu'on lui renvoie.
   */
  /* Une seule fenêtre sert à corriger et à ajouter : ces deux dérivés disent
     laquelle des deux intentions est en cours. */
  const ligneEnForme = venteEnEdition ?? ligneAAjouter;
  const enAjout = ligneAAjouter !== null;

  function fermerLigne() {
    setVenteEnEdition(null);
    setLigneAAjouter(null);
    setErreurVente(null);
  }

  async function retirerLigne(v: VenteCommercial, seule: boolean) {
    const question = seule
      ? t("hv.confirmerCommande", { reference: v.referenceCommande ?? v.produit })
      : t("hv.confirmerLigne", { produit: v.produit });
    if (!window.confirm(question)) return;
    try {
      await supprimerVente(v.id, seule);
      setSucces(seule ? t("hv.commandeRetiree") : t("hv.ligneRetiree"));
      onVenteModifiee();
    } catch (err) {
      setErreur((err as Error).message);
    }
  }

  async function soumettreAjout(e: FormEvent) {
    e.preventDefault();
    if (!ligneAAjouter) return;
    const quantite = Number(formVente.quantite);
    const prixVente = Number(formVente.prixVente);
    if (!formVente.produit.trim()) return setErreurVente(t("hv.produitRequis"));
    if (!Number.isInteger(quantite) || quantite < 1) return setErreurVente(t("hv.quantiteInvalide"));
    if (!Number.isFinite(prixVente) || prixVente < 0) return setErreurVente(t("hv.prixInvalide"));

    setErreurVente(null);
    setEnvoi(true);
    try {
      await ajouterLigneVente(ligneAAjouter.id, {
        produit: formVente.produit.trim(),
        nature: formVente.nature,
        quantite,
        prixVente,
      });
      setSucces(t("hv.ligneAjoutee"));
      setLigneAAjouter(null);
      onVenteModifiee();
    } catch (err) {
      setErreurVente((err as Error).message);
    } finally {
      setEnvoi(false);
    }
  }

  /* Le formulaire d'ajout part vide, sauf la date qui n'est pas de la partie :
     la ligne hérite de celle de la commande. */
  useEffect(() => {
    if (!ligneAAjouter) return;
    setFormVente({ ...FORMULAIRE_VENTE_VIDE, dateVente: ligneAAjouter.dateVente.slice(0, 10) });
    setErreurVente(null);
  }, [ligneAAjouter]);

  /* Le formulaire se remplit de la ligne choisie, et se vide en partant. */
  useEffect(() => {
    if (!venteEnEdition) return;
    setFormVente({
      produit: venteEnEdition.produit,
      nature: venteEnEdition.nature ?? "MATERIEL",
      quantite: String(venteEnEdition.quantite),
      /* Le prix unitaire, pas le montant de la ligne : c'est ce qui se saisit,
         et le montant s'en déduit. Les afficher l'un pour l'autre ferait
         multiplier le total par la quantité à chaque correction. */
      prixVente: venteEnEdition.prixVente !== undefined ? String(venteEnEdition.prixVente) : "",
      dateVente: venteEnEdition.dateVente.slice(0, 10),
    });
    setErreurVente(null);
  }, [venteEnEdition]);

  const totalLigne = useMemo(() => {
    const q = Number(formVente.quantite);
    const p = Number(formVente.prixVente);
    return Number.isFinite(q) && Number.isFinite(p) && q > 0 && p >= 0 ? q * p : null;
  }, [formVente.quantite, formVente.prixVente]);

  async function soumettreVente(e: FormEvent) {
    e.preventDefault();
    if (!venteEnEdition) return;
    const quantite = Number(formVente.quantite);
    const prixVente = Number(formVente.prixVente);
    if (!formVente.produit.trim()) return setErreurVente(t("hv.produitRequis"));
    if (!Number.isInteger(quantite) || quantite < 1) return setErreurVente(t("hv.quantiteInvalide"));
    if (!Number.isFinite(prixVente) || prixVente < 0) return setErreurVente(t("hv.prixInvalide"));

    setErreurVente(null);
    setEnvoi(true);
    try {
      await modifierVente(venteEnEdition.id, {
        produit: formVente.produit.trim(),
        nature: formVente.nature,
        quantite,
        prixVente,
        dateVente: formVente.dateVente,
      });
      setSucces(t("hv.enregistree"));
      setVenteEnEdition(null);
      /* La fiche entière se recharge : corriger un prix change le chiffre
         d'affaires, la marge, la commission et la courbe, pas seulement la
         ligne. Rafraîchir la seule liste afficherait des totaux faux. */
      onVenteModifiee();
    } catch (err) {
      setErreurVente((err as Error).message);
    } finally {
      setEnvoi(false);
    }
  }

  async function soumettre(e: FormEvent) {
    e.preventDefault();
    const nombreOuNull = (v: string) => (v.trim() === "" ? null : Number(v));
    const ca = nombreOuNull(form.cibleCaXAF);
    const ventes = nombreOuNull(form.cibleVentes);
    const rdv = nombreOuNull(form.cibleRendezVous);
    /* Le serveur refuse aussi, mais buter sur une erreur après l'envoi est une
       façon désagréable d'apprendre une règle évidente. */
    if (ca === null && ventes === null && rdv === null) {
      setErreurForme(t("suivi.auMoinsUneCible"));
      return;
    }
    setErreurForme(null);
    setEnvoi(true);
    try {
      await enregistrerObjectif({
        titre: form.titre.trim(),
        description: "",
        periode: form.periode,
        date: form.date,
        cibleCaXAF: ca,
        cibleVentes: ventes,
        cibleRendezVous: rdv,
        note: "",
        pourUtilisateurId: id,
      });
      setSucces(t("suivi.objectifEnregistre", { nom }));
      fermerFormulaire();
      recharger();
    } catch (err) {
      setErreurForme((err as Error).message);
    } finally {
      setEnvoi(false);
    }
  }

  /* Les pastilles de chaque tuile. Calculées ici et non dans la tuile : seul
     ce composant connaît la forme des données et la langue de la page. */
  const resumeObjectifs = useMemo(() => {
    if (!suivi) return [];
    if (suivi.objectifs.length === 0) return [t("suivi.aucun")];
    const periodes = [...new Set(suivi.objectifs.map((o) => o.periode))];
    const encadrement = suivi.objectifs.filter((o) => o.fixeParEncadrement).length;
    return [
      ...periodes.map((p) => t(`periode.${p}` as CleTraduction)),
      ...(encadrement > 0 ? [t("suivi.nParEncadrement", { n: nombre(encadrement) })] : []),
    ];
  }, [suivi, t, nombre]);

  const resumeAgenda = useMemo(() => {
    if (!suivi) return [];
    const n = suivi.agenda.creneaux.length;
    if (n === 0) return [t("suivi.aucun")];
    const activites = [...new Set(suivi.agenda.creneaux.map((c) => c.activite))];
    return [
      n === 1 ? t("suivi.unCreneau") : t("suivi.nCreneaux", { n: nombre(n) }),
      dureeLongue(minutesAgenda),
      /* Deux activités nommées, puis un compte : au-delà, les pastilles
         passent sur trois lignes et la tuile grandit au hasard du contenu. */
      ...activites.slice(0, 2),
      ...(activites.length > 2 ? [`+${activites.length - 2}`] : []),
    ];
  }, [suivi, minutesAgenda, t, nombre]);

  const resumeCotations = useMemo(() => {
    if (!suivi) return [];
    if (suivi.cotations.length === 0) return [t("suivi.aucun")];
    const retard = suivi.cotations.filter((c) => c.enRetard).length;
    const statuts = [...new Set(suivi.cotations.map((c) => c.statut))];
    return [
      suivi.cotations.length === 1
        ? t("suivi.uneCotation")
        : t("suivi.nCotations", { n: nombre(suivi.cotations.length) }),
      ...statuts.slice(0, 3).map((s) => t(`cot.statut.${s}` as CleTraduction)),
      ...(retard > 0 ? [t("suivi.nEnRetard", { n: nombre(retard) })] : []),
    ];
  }, [suivi, t, nombre]);

  const resumePortefeuille = useMemo(() => {
    if (!suivi) return [];
    if (suivi.portefeuille.clients.length === 0) return [t("suivi.aucun")];
    const pays = [...new Set(suivi.portefeuille.clients.map((c) => c.pays).filter(Boolean))] as string[];
    return [
      suivi.portefeuille.total === 1
        ? t("suivi.unClient")
        : t("suivi.nClients", { n: nombre(suivi.portefeuille.total) }),
      ...pays.slice(0, 3),
      ...(pays.length > 3 ? [`+${pays.length - 3}`] : []),
    ];
  }, [suivi, t, nombre]);

  const resumeVentes = useMemo(() => {
    if (ventes.length === 0) return [t("suivi.aucun")];
    const clients = new Set(ventes.map((v) => v.clientNom)).size;
    const aChiffrer = ventes.filter((v) => v.benefice === null).length;
    const derniere = ventes.reduce(
      (a, v) => (a === null || v.dateVente > a ? v.dateVente : a),
      null as string | null
    );
    return [
      ventes.length === 1 ? t("suivi.uneVente") : t("suivi.nVentes", { n: nombre(ventes.length) }),
      clients === 1 ? t("suivi.unClient") : t("suivi.nClients", { n: nombre(clients) }),
      ...(derniere ? [t("pays.derniereLe", { date: date(derniere) })] : []),
      /* Les lignes sans prix d'achat annoncées dès la tuile : c'est ce que la
         direction doit renseigner, et l'ignorer fausse la marge affichée
         partout ailleurs. */
      ...(aChiffrer > 0 ? [t("rc.sansCoutCourt", { n: nombre(aChiffrer) })] : []),
    ];
  }, [ventes, t, nombre, date]);

  if (!suivi) {
    return erreur ? (
      <div className="alert alert-error">
        <IconAlert />
        {erreur}
      </div>
    ) : (
      <div className="panneau panneau-vide">{t("commun.chargementDonnees")}</div>
    );
  }

  const libellePeriode = (p: PeriodeObjectif) => t(`periode.${p}` as CleTraduction);
  const libelleStatut = (s: StatutCotation) => t(`cot.statut.${s}` as CleTraduction);

  /* La fenêtre reprend le titre et la phrase de sa tuile : on doit retrouver
     d'où l'on vient, surtout quand quatre fenêtres se ressemblent. */
  const TITRES: Record<NonNullable<Volet>, { titre: string; sous: string }> = {
    objectifs: { titre: t("suivi.objectifsTitre"), sous: t("suivi.objectifsSousTitre") },
    agenda: {
      titre: t("suivi.agendaTitre"),
      sous: t("suivi.agendaSousTitre", { debut: date(suivi.agenda.debut), fin: date(suivi.agenda.fin) }),
    },
    cotations: { titre: t("suivi.cotationsTitre"), sous: t("suivi.cotationsSousTitre") },
    portefeuille: { titre: t("suivi.portefeuilleTitre"), sous: t("suivi.portefeuilleSousTitre2") },
    ventes: {
      titre: t("fc.historiqueTitre"),
      sous: t("fc.historiqueSousTitre", { n: nombre(ventes.length) }),
    },
  };
  const titreVolet = volet ? TITRES[volet].titre : "";
  const sousTitreVolet = volet ? TITRES[volet].sous : "";

  return (
    <>
      {erreur && (
        <div className="alert alert-error">
          <IconAlert />
          {erreur}
        </div>
      )}
      {succes && (
        <div className="alert alert-success">
          <IconCheck />
          {succes}
        </div>
      )}

      {/* Quatre tuiles plutôt que quatre blocs empilés. Déroulées, elles
          occupaient quatre écrans de hauteur, si bien qu'on ne savait plus ce
          que la fiche contenait sans tout parcourir. En carré, le suivi tient
          d'un regard, et chaque tuile annonce ce qu'elle garde. */}
      <div className="suivi-tuiles">
        <Tuile
          ton="bleu"
          titre={t("suivi.objectifsTitre")}
          phrase={t("suivi.objectifsSousTitre")}
          pastilles={resumeObjectifs}
          vide={suivi.objectifs.length === 0}
          ouvrir={() => setVolet("objectifs")}
          libelleOuvrir={t("suivi.ouvrir")}
        />
        <Tuile
          ton="ambre"
          titre={t("suivi.agendaTitre")}
          phrase={t("suivi.agendaSousTitre", {
            debut: date(suivi.agenda.debut),
            fin: date(suivi.agenda.fin),
          })}
          pastilles={resumeAgenda}
          vide={suivi.agenda.creneaux.length === 0}
          ouvrir={() => setVolet("agenda")}
          libelleOuvrir={t("suivi.ouvrir")}
        />
        <Tuile
          ton="violet"
          titre={t("suivi.cotationsTitre")}
          phrase={t("suivi.cotationsSousTitre")}
          pastilles={resumeCotations}
          vide={suivi.cotations.length === 0}
          ouvrir={() => setVolet("cotations")}
          libelleOuvrir={t("suivi.ouvrir")}
        />
        <Tuile
          ton="vert"
          titre={t("suivi.portefeuilleTitre")}
          phrase={t("suivi.portefeuilleSousTitre2")}
          pastilles={resumePortefeuille}
          vide={suivi.portefeuille.clients.length === 0}
          ouvrir={() => setVolet("portefeuille")}
          libelleOuvrir={t("suivi.ouvrir")}
        />
        {/* La cinquième sur toute la largeur : seule au bout d'une grille à
            deux colonnes, elle aurait laissé un trou à côté d'elle. C'est
            aussi la plus volumineuse, et celle dont le tableau a le plus de
            colonnes. */}
        <Tuile
          ton="gris"
          large
          titre={t("fc.historiqueTitre")}
          phrase={t("fc.historiqueSousTitre", { n: nombre(ventes.length) })}
          pastilles={resumeVentes}
          vide={ventes.length === 0}
          ouvrir={() => setVolet("ventes")}
          libelleOuvrir={t("suivi.ouvrir")}
        />
      </div>

      {/* --- La prévisualisation, une fenêtre par tuile ------------------- */}
      {volet && (
        <div className="modal-backdrop" onClick={() => setVolet(null)}>
          <div
            className="modal modal-forme suivi-fenetre"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal
            aria-label={titreVolet}
          >
            <header className="modal-forme-tete">
              <div>
                <h3>{titreVolet}</h3>
                <p className="suivi-fenetre-sous">{sousTitreVolet}</p>
              </div>
              <div className="suivi-fenetre-actions">
                {volet === "objectifs" && peutFixer && (
                  /* Le formulaire remplace la fenêtre au lieu de s'empiler
                     dessus : deux surfaces modales superposées, on ne sait plus
                     laquelle se ferme quand on appuie sur Échap. */
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => {
                      setVolet(null);
                      setOuvert(true);
                    }}
                  >
                    <IconPlus size={15} />
                    {t("suivi.fixer")}
                  </button>
                )}
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => setVolet(null)}
                  aria-label={t("commun.fermer")}
                >
                  <IconClose size={18} />
                </button>
              </div>
            </header>

            {/* Le corps défile, la tête et le pied restent : une liste de
                quarante lignes ne doit pas emporter le bouton de fermeture
                hors de l'écran. */}
            <div className="modal-forme-corps suivi-volet">
              {volet === "objectifs" &&
                (suivi.objectifs.length === 0 ? (
                  <p className="suivi-vide">{t("suivi.objectifsVide")}</p>
                ) : (
                  <div className="table-scroll">
                    <table>
              <thead>
                <tr>
                  <th>{t("suivi.periode")}</th>
                  <th>{t("suivi.titreObjectif")}</th>
                  <th className="num">{t("suivi.cibleCa")}</th>
                  <th className="num">{t("suivi.cibleVentes")}</th>
                  <th className="num">{t("suivi.cibleRdv")}</th>
                  <th>{t("suivi.origine")}</th>
                </tr>
              </thead>
              <tbody>
                {suivi.objectifs.map((o) => (
                  <tr key={o.id}>
                    <td>
                      <span className="td-strong">{libellePeriode(o.periode)}</span>
                      <span className="suivi-sous">{date(o.debut)}</span>
                    </td>
                    <td>{o.titre ?? <span className="muted-3">—</span>}</td>
                    <td className="num" title={o.cibleCaXAF !== null ? montant(o.cibleCaXAF) : undefined}>
                      {o.cibleCaXAF === null ? "—" : montantCompact(o.cibleCaXAF)}
                    </td>
                    <td className="num">{o.cibleVentes ?? "—"}</td>
                    <td className="num">{o.cibleRendezVous ?? "—"}</td>
                    <td>
                      {/* Qui engage qui : un objectif qu'on s'est donné soi-même
                          et un objectif reçu ne se discutent pas pareil. */}
                      {o.fixeParEncadrement ? (
                        <span className="pill pill-brand">{t("suivi.parEncadrement")}</span>
                      ) : (
                        <span className="muted-3">{t("suivi.personnel")}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
                ))}

              {/* La vraie grille horaire, celle de son propre agenda, et non
                  plus une liste d'heures. Une liste ne montre ni les trous ni
                  les journées pleines, c'est-à-dire ce qu'un encadrant vient
                  regarder. */}
              {volet === "agenda" &&
                (suivi.agenda.creneaux.length === 0 ? (
                  <p className="suivi-vide">{t("suivi.agendaVide")}</p>
                ) : (
                  <GrilleSemaine
                    debut={suivi.agenda.debut}
                    fin={suivi.agenda.fin}
                    creneaux={suivi.agenda.creneaux}
                  />
                ))}

              {volet === "cotations" &&
                (suivi.cotations.length === 0 ? (
                  <p className="suivi-vide">{t("suivi.cotationsVide")}</p>
                ) : (
                  <div className="table-scroll">
                    <table>
              <thead>
                <tr>
                  <th>{t("cot.colReference")}</th>
                  <th>{t("cot.colObjet")}</th>
                  <th>{t("cot.colResponsable")}</th>
                  <th>{t("cot.colEcheance")}</th>
                  <th>{t("cot.colStatut")}</th>
                </tr>
              </thead>
              <tbody>
                {suivi.cotations.map((c) => (
                  <tr key={c.id}>
                    <td className="suivi-ref">{c.reference}</td>
                    <td>
                      <span className="td-strong">{c.objet}</span>
                      <span className="suivi-sous">{c.clientNom}</span>
                    </td>
                    <td>{c.responsableNom ?? <span className="muted-3">{t("cot.nonAffectee")}</span>}</td>
                    <td className={c.enRetard ? "suivi-retard" : undefined}>{date(c.echeanceLe)}</td>
                    <td>
                      <span className={`pill pill-cot-${c.statut.toLowerCase()}`}>
                        {libelleStatut(c.statut)}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
                ))}

              {volet === "portefeuille" &&
                (suivi.portefeuille.clients.length === 0 ? (
                  <p className="suivi-vide">{t("suivi.portefeuilleVide")}</p>
                ) : (
                  <div className="table-scroll">
                    <table>
              <thead>
                <tr>
                  <th>{t("fc.colClient")}</th>
                  <th>{t("suivi.colPays")}</th>
                  <th>{t("suivi.colSecteur")}</th>
                  <th className="num">{t("suivi.colCa")}</th>
                </tr>
              </thead>
              <tbody>
                {suivi.portefeuille.clients.map((c) => (
                  <tr key={c.id}>
                    <td className="td-strong">{c.nom}</td>
                    <td>{c.pays ?? <span className="muted-3">—</span>}</td>
                    <td>{c.secteurActivite ?? <span className="muted-3">—</span>}</td>
                    <td className="num">
                      {c.chiffreAffaires === null ? "—" : montantCompact(c.chiffreAffaires)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
                ))}

              {/* Le detail ligne a ligne. Une commission se conteste, elle doit
                  donc rester verifiable ; mais on ne l'ouvre qu'en cas de
                  doute, ce que la tuile permet enfin. */}
              {volet === "ventes" &&
                (ventes.length === 0 ? (
                  <div className="empty">
                    <div className="empty-icon">
                      <IconInbox />
                    </div>
                    <div className="empty-title">{t("fc.historiqueVideTitre")}</div>
                    <p className="empty-text" style={{ margin: 0 }}>
                      {t("fc.historiqueVideTexte")}
                    </p>
                  </div>
                ) : (
                  <HistoriqueVentes
                    ventes={ventes}
                    onEditer={(v) => {
                      setVolet(null);
                      setVenteEnEdition(v);
                    }}
                    onAjouterLigne={(v) => {
                      setVolet(null);
                      setLigneAAjouter(v);
                    }}
                    onRetirerLigne={retirerLigne}
                  />
                ))}
            </div>
          </div>
        </div>
      )}

      {/* --- Correction ou ajout d'une ligne ----------------------------- */}
      {/* Une seule fenêtre pour les deux : ce sont les mêmes champs, le même
          total recalculé et les mêmes refus. Deux formulaires jumeaux auraient
          divergé à la première retouche. La date n'y figure qu'en correction :
          une ligne ajoutée hérite de celle de sa commande. */}
      {ligneEnForme && (
        <div className="modal-backdrop" onClick={fermerLigne}>
          <form
            className="modal modal-forme vente-correction"
            onClick={(e) => e.stopPropagation()}
            onSubmit={enAjout ? soumettreAjout : soumettreVente}
            role="dialog"
            aria-modal
            aria-label={enAjout ? t("hv.ajouterLigne") : t("hv.corriger")}
          >
            <header className="modal-forme-tete">
              <div>
                <h3>{enAjout ? t("hv.ajouterLigne") : t("hv.corriger")}</h3>
                {/* Ce qui n'est pas modifiable ici, dit tout de suite : le
                    client et la référence identifient le document d'origine,
                    les changer reviendrait à enregistrer une autre vente. */}
                <p className="suivi-fenetre-sous">
                  {ligneEnForme.clientNom}
                  {ligneEnForme.referenceCommande ? ` · ${ligneEnForme.referenceCommande}` : ""}
                </p>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={fermerLigne}
                aria-label={t("commun.fermer")}
              >
                <IconClose size={18} />
              </button>
            </header>

            <div className="modal-forme-corps">
              <div className="field">
                <label htmlFor="hv-produit">{t("fc.colProduit")}</label>
                <input
                  id="hv-produit"
                  value={formVente.produit}
                  onChange={(e) => setFormVente((f) => ({ ...f, produit: e.target.value }))}
                  maxLength={160}
                  autoFocus
                />
              </div>

              <div className="form-grid">
                <div className="field">
                  <label htmlFor="hv-nature">{t("ve.nature")}</label>
                  <ListeDeroulante
                    id="hv-nature"
                    valeur={t(`nature.${formVente.nature}` as CleTraduction)}
                    options={[t("nature.MATERIEL"), t("nature.SERVICE")]}
                    onChange={(l) =>
                      setFormVente((f) => ({
                        ...f,
                        nature: l === t("nature.SERVICE") ? "SERVICE" : "MATERIEL",
                      }))
                    }
                  />
                  {/* La nature fixe le taux de commission : la changer n'est
                      pas un détail de libellé. */}
                  <div className="field-hint">{t("hv.natureAide")}</div>
                </div>
                <div className="field">
                  <label htmlFor="hv-date">{t("fc.colDate")}</label>
                  <input
                    id="hv-date"
                    type="date"
                    value={formVente.dateVente}
                    onChange={(e) => setFormVente((f) => ({ ...f, dateVente: e.target.value }))}
                    /* En ajout, la date est celle de la commande et ne se
                       choisit pas : deux lignes d'un même document datées
                       différemment tomberaient dans deux mois distincts. */
                    disabled={enAjout}
                  />
                  {enAjout && <div className="field-hint">{t("hv.dateHeritee")}</div>}
                </div>
              </div>

              <div className="form-grid">
                <div className="field">
                  <label htmlFor="hv-quantite">{t("fc.colQuantite")}</label>
                  <input
                    id="hv-quantite"
                    type="number"
                    min={1}
                    step={1}
                    inputMode="numeric"
                    value={formVente.quantite}
                    onChange={(e) => setFormVente((f) => ({ ...f, quantite: e.target.value }))}
                  />
                </div>
                <div className="field">
                  <label htmlFor="hv-prix">{t("hv.prixUnitaire")}</label>
                  <div className="champ-montant">
                    <input
                      id="hv-prix"
                      type="number"
                      min={0}
                      step={1}
                      inputMode="numeric"
                      value={formVente.prixVente}
                      onChange={(e) => setFormVente((f) => ({ ...f, prixVente: e.target.value }))}
                    />
                    <span className="champ-suffixe">XAF</span>
                  </div>
                </div>
              </div>

              {/* Le total recalculé en direct : c'est lui qui part dans le
                  chiffre d'affaires, et la seule façon de voir qu'un zéro de
                  trop s'est glissé dans le prix. */}
              <p className="hv-total">
                {t("hv.totalLigne")}
                <strong>{totalLigne === null ? "-" : montant(totalLigne)}</strong>
              </p>

              <p className="objectif-engagement">
                {enAjout ? t("hv.consequenceAjout") : t("hv.consequence")}
              </p>
            </div>

            <div className="modal-forme-pied objectif-fenetre">
              {erreurVente && (
                <span className="objectif-erreur">
                  <IconAlert size={15} />
                  {erreurVente}
                </span>
              )}
              <div className="form-actions">
                <button type="button" className="btn btn-ghost" onClick={fermerLigne}>
                  <IconClose size={15} />
                  {t("commun.annuler")}
                </button>
                <button type="submit" className="btn btn-primary" disabled={envoi}>
                  <IconSend size={15} />
                  {envoi ? t("ag.ajoutEnCours") : t("commun.enregistrer")}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {ouvert && (
        /* En fenêtre et non déplié dans la carte : le formulaire poussait le
           tableau des objectifs hors de l'écran, si bien qu'on fixait une
           cible sans plus voir celles déjà posées. */
        <div className="modal-backdrop" onClick={fermerFormulaire}>
          <form
            className="modal modal-forme objectif-fenetre"
            onClick={(e) => e.stopPropagation()}
            onSubmit={soumettre}
            role="dialog"
            aria-modal
            aria-label={t("suivi.fixerA", { nom })}
          >
            <header className="modal-forme-tete">
              <div>
                <h3>{t("suivi.fixerA", { nom })}</h3>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={fermerFormulaire}
                aria-label={t("commun.fermer")}
              >
                <IconClose size={18} />
              </button>
            </header>

            <div className="modal-forme-corps">
              <section className="bloc-saisie">
                <div className="field">
                  <label htmlFor="suivi-titre">{t("suivi.titreObjectif")}</label>
                  <input
                    id="suivi-titre"
                    value={form.titre}
                    onChange={(e) => setForm((f) => ({ ...f, titre: e.target.value }))}
                    placeholder={t("suivi.titrePlaceholder")}
                    maxLength={120}
                    autoFocus
                  />
                  <div className="field-hint">{t("suivi.titreAide")}</div>
                </div>
              </section>

              <section className="bloc-saisie">
                <h4 className="bloc-titre">{t("suivi.sectionPeriode")}</h4>
                <div className="form-grid">
                  <div className="field">
                    <label htmlFor="suivi-periode">{t("suivi.periode")}</label>
                    <ListeDeroulante
                      id="suivi-periode"
                      valeur={libellePeriode(form.periode)}
                      options={PERIODES.map(libellePeriode)}
                      onChange={(l) =>
                        setForm((f) => ({
                          ...f,
                          periode: PERIODES.find((p) => libellePeriode(p) === l) ?? "MOIS",
                        }))
                      }
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="suivi-date">{t("suivi.aPartirDu")}</label>
                    <input
                      id="suivi-date"
                      type="date"
                      value={form.date}
                      onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))}
                      required
                    />
                  </div>
                </div>
                {/* Ce que le choix recouvre vraiment. « Trimestre » plus une
                    date au 15 décembre donnait un objectif d'octobre à
                    décembre, déjà écoulé aux deux tiers, et rien ne le
                    disait avant de lire le taux d'atteinte. */}
                {bornes && (
                  <p className="objectif-couverture">
                    {t("suivi.couvre", { debut: jour(bornes.debut), fin: jour(bornes.fin) })}
                    {ecoule !== null && ecoule > 0 && (
                      <span className="objectif-ecoule">
                        {" "}
                        {t("suivi.dejaEcoule", { pct: nombre(ecoule) })}
                      </span>
                    )}
                  </p>
                )}
              </section>

              <section className="bloc-saisie">
                <h4 className="bloc-titre">{t("suivi.sectionCibles")}</h4>
                <div className="form-grid form-grid-trois">
                  <div className="field">
                    <label htmlFor="suivi-ca">{t("suivi.cibleCa")}</label>
                    <div className="champ-montant">
                      <input
                        id="suivi-ca"
                        type="number"
                        min={0}
                        step={1}
                        inputMode="numeric"
                        value={form.cibleCaXAF}
                        onChange={(e) => setForm((f) => ({ ...f, cibleCaXAF: e.target.value }))}
                        placeholder="0"
                        aria-describedby="suivi-ca-lu"
                      />
                      <span className="champ-suffixe">XAF</span>
                    </div>
                    {/* Le montant relu en toutes lettres abrégées : c'est le
                        seul garde-fou contre un zéro de trop, que rien dans
                        une suite de chiffres ne signale. */}
                    <div className="field-hint" id="suivi-ca-lu">
                      {caLu ?? t("suivi.cibleCaAide")}
                    </div>
                  </div>
                  <div className="field">
                    <label htmlFor="suivi-ventes">{t("suivi.cibleVentes")}</label>
                    <input
                      id="suivi-ventes"
                      type="number"
                      min={0}
                      step={1}
                      inputMode="numeric"
                      value={form.cibleVentes}
                      onChange={(e) => setForm((f) => ({ ...f, cibleVentes: e.target.value }))}
                      placeholder="0"
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="suivi-rdv">{t("suivi.cibleRdv")}</label>
                    <input
                      id="suivi-rdv"
                      type="number"
                      min={0}
                      step={1}
                      inputMode="numeric"
                      value={form.cibleRendezVous}
                      onChange={(e) => setForm((f) => ({ ...f, cibleRendezVous: e.target.value }))}
                      placeholder="0"
                    />
                  </div>
                </div>
                <p className="field-hint">{t("suivi.ciblesAide")}</p>
              </section>

              <p className="objectif-engagement">{t("suivi.engagement", { nom })}</p>
            </div>

            <div className="modal-forme-pied">
              {/* L'erreur dans le pied, près du bouton qui vient d'échouer.
                  En haut de page, elle passait hors de l'écran dès que le
                  formulaire était déroulé. */}
              {erreurForme && (
                <span className="objectif-erreur">
                  <IconAlert size={15} />
                  {erreurForme}
                </span>
              )}
              <div className="form-actions">
                <button type="button" className="btn btn-ghost" onClick={fermerFormulaire}>
                  <IconClose size={15} />
                  {t("commun.annuler")}
                </button>
                <button type="submit" className="btn btn-primary" disabled={envoi}>
                  <IconSend size={15} />
                  {envoi ? t("ag.ajoutEnCours") : t("suivi.enregistrer")}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </>
  );
}

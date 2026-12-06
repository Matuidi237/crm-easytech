import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  COULEURS_NOTE,
  CouleurNote,
  DemandeCotation,
  FileCotations,
  MemoCotation,
  PieceCotation,
  StatutCotation,
  SuggestionClient,
  Traitant,
  UrgenceCotation,
  creerCotation,
  creerMemoCotation,
  modifierMemoCotation,
  supprimerMemoCotation,
  fetchCotation,
  fetchCotations,
  prendreEnChargeCotation,
  reaffecterCotation,
  receptionnerCotation,
  repondreCotation,
  supprimerCotation,
  telechargerPieceCotation,
} from "../api";
import { useAuth } from "../AuthContext";
import { useLangue, type CleTraduction } from "../i18n";
import ChampClient from "../components/ChampClient";
import ListeDeroulante from "../components/ListeDeroulante";
import CarteIndicateur, { type Carte } from "../components/CarteIndicateur";
import Encarts from "../components/Encarts";
import {
  IconAlert,
  IconArrowRight,
  IconCheck,
  IconClock,
  IconClose,
  IconDownload,
  IconInbox,
  IconLayers,
  IconPaperclip,
  IconPlus,
  IconQuote,
  IconSearch,
  IconSend,
  IconStickyNote,
  IconTrash,
  IconTrend,
  IconUserCircle,
} from "../components/Icons";

/** Date du jour au format attendu par un champ date, dans le fuseau local. */
function aujourdhui() {
  const d = new Date();
  const mois = String(d.getMonth() + 1).padStart(2, "0");
  return `${d.getFullYear()}-${mois}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Initiale d'un nom, pour la pastille de responsable. */
function initiale(nom: string) {
  return nom.trim().slice(0, 1).toUpperCase() || "?";
}

const VIDE = {
  objet: "",
  description: "",
  clientId: null as string | null,
  clientNom: "",
  echeanceLe: "",
  piece: null as File | null,
};

const STATUTS: StatutCotation[] = ["NON_TRAITEE", "EN_COURS", "TRAITEE", "CLOTUREE"];

/**
 * Les trois états que lit le commercial, et comment ils se calculent.
 *
 * Ce sont ceux de ses trois compteurs, et c'est la raison d'être de cette
 * table : un filtre qui propose les quatre statuts internes du circuit alors
 * que la page en affiche trois oblige à traduire de tête, et un chiffre qu'on
 * ne peut pas retrouver dans la liste cesse d'être vérifiable.
 *
 * Le retard n'est pas un statut mais une lecture de l'échéance : il recoupe
 * les demandes en attente au lieu de s'y ajouter.
 */
const ETATS_COMMERCIAL = {
  ATTENTE: (d: DemandeCotation) => d.statut === "NON_TRAITEE" || d.statut === "EN_COURS",
  TRAITEES: (d: DemandeCotation) => d.statut === "TRAITEE" || d.statut === "CLOTUREE",
  RETARD: (d: DemandeCotation) => d.enRetard,
} satisfies Record<string, (d: DemandeCotation) => boolean>;

type EtatCommercial = keyof typeof ETATS_COMMERCIAL;

const ETATS: EtatCommercial[] = ["ATTENTE", "TRAITEES", "RETARD"];
const URGENCES: UrgenceCotation[] = ["CRITIQUE", "HAUTE", "MOYENNE", "BASSE"];

/* La file se rafraîchit toute seule. Un commercial laisse cette page ouverte
   en attendant sa cotation ; s'il doit recharger pour savoir où elle en est,
   le « temps réel » promis n'existe pas. Trente secondes suffisent : la file
   bouge quelques fois par jour, pas à la seconde. */
const PERIODE_RAFRAICHISSEMENT_MS = 30_000;

/**
 * Le circuit des demandes de cotation, du commercial vers le chef de projet.
 *
 * Quatre partis pris, visibles à l'écran.
 *
 * Toute demande porte un nom dès la soumission. La répartition désigne un
 * responsable avant que quiconque ait ouvert le dossier, parce qu'une demande
 * qui n'est à personne attend sans que personne s'en aperçoive.
 *
 * Affecter et prendre en charge sont deux gestes distincts. Consulter un
 * dossier ne vaut plus prise de responsabilité : la prise en charge est un
 * bouton, et c'est entre l'affectation et ce bouton que se loge l'attente
 * qu'on veut mesurer.
 *
 * L'urgence se déduit de l'échéance et ne se saisit pas. Un champ de priorité
 * libre finit coché « haute » par tout le monde et cesse de trier quoi que ce
 * soit ; l'échéance, elle, engage celui qui l'annonce.
 *
 * Une cotation transmise n'est pas une demande finie. Elle reste dans la file
 * jusqu'à ce que le commercial en accuse réception, ou la renvoie pour
 * correction.
 */
export default function CotationsPage() {
  const { t, nombre, date, dateHeure } = useLangue();
  const { utilisateur } = useAuth();
  const [file, setFile] = useState<FileCotations | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [succes, setSucces] = useState<string | null>(null);

  const [form, setForm] = useState(VIDE);
  const [ouvert, setOuvert] = useState(false);
  const [envoi, setEnvoi] = useState(false);

  const [historique, setHistorique] = useState(false);
  const [recherche, setRecherche] = useState("");
  const [filtreStatut, setFiltreStatut] = useState("");
  /* Le filtre du commercial, distinct de celui des statuts : les deux listes
     ne proposent pas la même chose et laisser une seule variable les porter
     ferait réapparaître l'un en changeant de rôle. */
  const [filtreEtat, setFiltreEtat] = useState<EtatCommercial | "">("");
  const [filtreUrgence, setFiltreUrgence] = useState("");
  /* Le retard n'est pas un statut : c'est une échéance dépassée sur un dossier
     encore en attente. Il lui faut donc son propre filtre, actionné par son
     compteur. */
  const [filtreRetard, setFiltreRetard] = useState(false);

  /* Le filtre par responsable vit dans l'adresse, et lui seul : la carte
     « Mes demandes » y mène par un lien, ce qui la rend cliquable sans
     inventer un composant de carte-bouton, et la vue filtrée se transmet
     telle quelle à un collègue. Les autres filtres restent locaux, personne
     n'ayant besoin de partager « les demandes dont le titre contient ate ». */
  const [adresse, setAdresse] = useSearchParams();
  const filtreResponsable = adresse.get("responsable") ?? "";

  const [detail, setDetail] = useState<DemandeCotation | null>(null);
  const [reponse, setReponse] = useState("");
  const [pieceReponse, setPieceReponse] = useState<File | null>(null);
  const [envoiReponse, setEnvoiReponse] = useState(false);

  const [reaffectation, setReaffectation] = useState<DemandeCotation | null>(null);
  const [nouveauResponsable, setNouveauResponsable] = useState("");
  const [motifReaffectation, setMotifReaffectation] = useState("");

  const champBesoin = useRef<HTMLInputElement>(null);
  const champCotation = useRef<HTMLInputElement>(null);

  const recharger = useCallback(
    (avecHistorique = historique, responsable = filtreResponsable) => {
      fetchCotations(avecHistorique, responsable)
        .then(setFile)
        .catch((e) => setErreur((e as Error).message));
    },
    [historique, filtreResponsable]
  );

  useEffect(() => {
    recharger();
  }, [recharger]);

  /* Ouverture directe sur un dossier, « /cotations?demande=... ». C'est ce que
     vise le clic sur une notification : atterrir sur la file sans savoir
     laquelle des quarante lignes a motivé l'avis ne servirait à rien.
     L'identifiant reste dans l'adresse, de sorte que le lien se recharge et se
     transmet ; un drapeau évite seulement de rouvrir le même dossier si la
     personne vient de le fermer. */
  const demandeVisee = adresse.get("demande");
  const dejaOuverte = useRef<string | null>(null);
  useEffect(() => {
    if (!demandeVisee || dejaOuverte.current === demandeVisee) return;
    dejaOuverte.current = demandeVisee;
    fetchCotation(demandeVisee)
      .then(setDetail)
      .catch((e) => setErreur((e as Error).message));
  }, [demandeVisee]);

  /** Ferme la fenêtre de soumission et vide ce qui y avait été saisi. */
  function fermerFormulaire() {
    setOuvert(false);
    setForm(VIDE);
    if (champBesoin.current) champBesoin.current.value = "";
  }

  /* Échap ferme la fenêtre ouverte, quelle qu'elle soit. C'est le réflexe de
     tout le monde devant une fenêtre modale, et ne pas y répondre donne
     l'impression d'être coincé. Les trois ne s'ouvrent jamais ensemble, ouvrir
     l'une refermant les autres. */
  useEffect(() => {
    if (!ouvert && !reaffectation && !detail) return;
    function auClavier(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      if (ouvert) fermerFormulaire();
      else if (reaffectation) setReaffectation(null);
      /* La fiche se ferme en dernier : les fenêtres d'action s'ouvrent
         par-dessus elle, et Échap doit refermer celle du dessus. */
      else fermerDetail();
    }
    window.addEventListener("keydown", auClavier);
    return () => window.removeEventListener("keydown", auClavier);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ouvert, reaffectation, detail]);

  /** Ferme la fiche, et retire de l'adresse le dossier qu'elle visait. */
  function fermerDetail() {
    setDetail(null);
    if (!adresse.has("demande")) return;
    const suivant = new URLSearchParams(adresse);
    suivant.delete("demande");
    setAdresse(suivant, { replace: true });
  }

  /* Le rafraîchissement s'interrompt pendant une saisie : recharger sous les
     doigts de quelqu'un qui écrit ne lui apprend rien et risque de lui faire
     perdre le fil. */
  useEffect(() => {
    if (ouvert || detail || reaffectation) return;
    const minuteur = window.setInterval(() => recharger(), PERIODE_RAFRAICHISSEMENT_MS);
    return () => window.clearInterval(minuteur);
  }, [ouvert, detail, reaffectation, recharger]);

  const droits = file?.droits ?? {
    soumettre: false,
    traiter: false,
    affecter: false,
    superviser: false,
    fileGlobale: false,
  };
  /* Le droit vient du serveur et ne se devine plus d'une combinaison des
     autres. « traiter || !superviser » donnait le bouton au chef de projet,
     qui ne vend rien : une demande naît d'une affaire en cours, et il n'en a
     aucune. */
  const peutSoumettre = droits.soumettre;
  const traitants: Traitant[] = file?.traitants ?? [];

  const toutes = file?.demandes ?? [];

  const demandes = useMemo(() => {
    const q = recherche.trim().toLowerCase();
    return toutes
      .filter((d) => filtreStatut === "" || d.statut === filtreStatut)
      .filter((d) => !filtreRetard || d.enRetard)
      .filter((d) => filtreEtat === "" || ETATS_COMMERCIAL[filtreEtat](d))
      .filter((d) => filtreUrgence === "" || d.urgence === filtreUrgence)
      .filter(
        (d) =>
          q === "" ||
          d.objet.toLowerCase().includes(q) ||
          d.clientNom.toLowerCase().includes(q) ||
          d.reference.toLowerCase().includes(q) ||
          d.commercialNom.toLowerCase().includes(q) ||
          (d.responsableNom ?? "").toLowerCase().includes(q)
      );
  }, [toutes, filtreStatut, filtreRetard, filtreEtat, filtreUrgence, recherche]);

  /* Un compteur cliqué deux fois annule son filtre, et choisir un statut lève
     le filtre de retard : les deux se croisent, et les combiner sans le dire
     donnait une liste vide qu'on ne savait pas expliquer. */
  function basculerStatut(statut: StatutCotation) {
    setFiltreRetard(false);
    setFiltreStatut((v) => (v === statut ? "" : statut));
  }

  /** Heures d'attente du dossier qui attend depuis le plus longtemps. */
  const attenteLaPlusAncienne = useMemo(() => {
    const enAttente = toutes.filter((d) => d.statut === "NON_TRAITEE" || d.statut === "EN_COURS");
    if (enAttente.length === 0) return null;
    const plusAncienne = Math.min(...enAttente.map((d) => new Date(d.createdAt).getTime()));
    return Math.round(((Date.now() - plusAncienne) / 3_600_000) * 10) / 10;
  }, [toutes]);

  /* ------------------------------------------------------- Soumission */

  const complet =
    form.objet.trim() !== "" && form.clientNom.trim() !== "" && form.echeanceLe !== "";

  function fermerTout() {
    setOuvert(false);
    setDetail(null);
    setReaffectation(null);
  }

  async function soumettre(e: FormEvent) {
    e.preventDefault();
    if (!complet) return;
    setErreur(null);
    setSucces(null);
    setEnvoi(true);
    try {
      const creee = await creerCotation({
        objet: form.objet.trim(),
        description: form.description.trim(),
        clientId: form.clientId,
        clientNom: form.clientNom.trim(),
        echeanceLe: form.echeanceLe,
        piece: form.piece,
      });
      setSucces(
        creee.responsableNom
          ? t("cot.demandeAffectee", { reference: creee.reference, nom: creee.responsableNom })
          : t("cot.demandeEnvoyee", { reference: creee.reference })
      );
      setOuvert(false);
      setForm(VIDE);
      recharger();
    } catch (err) {
      setErreur((err as Error).message);
    } finally {
      setEnvoi(false);
    }
  }

  /* ---------------------------------------------------------- Détail */

  async function ouvrirDetail(d: DemandeCotation) {
    setErreur(null);
    setSucces(null);
    setReponse("");
    setPieceReponse(null);
    setReaffectation(null);
    setDetail(d);
    try {
      setDetail(await fetchCotation(d.id));
    } catch (err) {
      setErreur((err as Error).message);
    }
  }

  async function prendreEnCharge(d: DemandeCotation) {
    setErreur(null);
    try {
      const maj = await prendreEnChargeCotation(d.id);
      setDetail(maj);
      setSucces(t("cot.priseEnChargeFaite", { reference: maj.reference }));
      recharger();
    } catch (err) {
      setErreur((err as Error).message);
    }
  }

  async function envoyerReponse(e: FormEvent) {
    e.preventDefault();
    if (!detail) return;
    if (reponse.trim() === "" && !pieceReponse) {
      setErreur(t("cot.reponseAide"));
      return;
    }
    setErreur(null);
    setEnvoiReponse(true);
    try {
      const maj = await repondreCotation(detail.id, reponse.trim(), pieceReponse);
      setDetail(maj);
      setReponse("");
      setPieceReponse(null);
      setSucces(t("cot.cotationEnvoyee", { reference: maj.reference }));
      recharger();
    } catch (err) {
      setErreur((err as Error).message);
    } finally {
      setEnvoiReponse(false);
    }
  }

  async function confirmerReception(d: DemandeCotation) {
    setErreur(null);
    try {
      const maj = await receptionnerCotation(d.id);
      setDetail(maj);
      setSucces(t("cot.receptionEnregistree", { reference: maj.reference }));
      recharger();
    } catch (err) {
      setErreur((err as Error).message);
    }
  }

  /**
   * Recharge la fiche ouverte, après un geste qui ne la renvoie pas.
   *
   * Les mémos ont leurs propres appels et ne rendent pas la demande entière :
   * sans cette relecture, un mémo posé n'apparaîtrait qu'à la réouverture du
   * dossier, et on le croirait perdu.
   */
  async function rafraichirDetail(id: string) {
    try {
      setDetail(await fetchCotation(id));
    } catch (err) {
      setErreur((err as Error).message);
    }
  }

  async function envoyerReaffectation(e: FormEvent) {
    e.preventDefault();
    if (!reaffectation) return;
    const motif = motifReaffectation.trim();
    const cible = traitants.find((x) => x.nomComplet === nouveauResponsable);
    if (!cible) {
      setErreur(t("cot.choisirResponsable"));
      return;
    }
    if (motif === "") {
      setErreur(t("cot.motifReaffectationAide"));
      return;
    }
    setErreur(null);
    try {
      const maj = await reaffecterCotation(reaffectation.id, cible.id, motif);
      setReaffectation(null);
      setMotifReaffectation("");
      setNouveauResponsable("");
      setDetail(maj);
      setSucces(
        t("cot.reaffectationFaite", { reference: maj.reference, nom: cible.nomComplet })
      );
      recharger();
    } catch (err) {
      setErreur((err as Error).message);
    }
  }

  async function retirer(d: DemandeCotation) {
    if (!confirm(t("cot.confirmerRetrait", { objet: d.objet }))) return;
    setErreur(null);
    try {
      await supprimerCotation(d.id);
      setDetail(null);
      setSucces(t("cot.demandeRetiree"));
      recharger();
    } catch (err) {
      setErreur((err as Error).message);
    }
  }

  /* ------------------------------------------------------- Formatage */

  const libelleStatut = (s: StatutCotation) => t(`cot.statut.${s}` as CleTraduction);
  const libelleUrgence = (u: UrgenceCotation) => t(`cot.urgence.${u}` as CleTraduction);
  const libelleEtat = (e: EtatCommercial) => t(`cot.etat.${e}` as CleTraduction);

  /**
   * Choisit un état, et va chercher ce qu'il faut pour le montrer en entier.
   *
   * La file courante exclut les demandes closes : filtrer sur « traitées »
   * sans les charger afficherait moins de lignes que le compteur n'en annonce,
   * et un chiffre qu'on ne retrouve pas dans la liste passe pour une erreur.
   */
  function choisirEtat(etat: EtatCommercial | "") {
    setFiltreEtat(etat);
    if (etat !== "TRAITEES" || historique) return;
    setHistorique(true);
    recharger(true);
  }

  /** Un délai en heures, rendu dans l'unité qui se lit. */
  function delai(heures: number | null): string {
    if (heures === null) return "—";
    if (heures < 1) return t("cot.moinsDUneHeure");
    if (heures < 48) return t("cot.enHeures", { n: nombre(Math.round(heures)) });
    return t("cot.enJours", { n: nombre(Math.round(heures / 24)) });
  }

  /** L'échéance en clair : ce qui compte est le temps restant, pas la date. */
  function echeanceTexte(d: DemandeCotation): string {
    if (!d.enCircuit || d.statut === "TRAITEE") return date(d.echeanceLe);
    const n = d.joursRestants;
    if (n < 0) return t("cot.retardNJours", { n: nombre(-n) });
    if (n === 0) return t("cot.aujourdhui");
    if (n === 1) return t("cot.demain");
    return t("cot.dansNJours", { n: nombre(n) });
  }

  function changerResponsable(valeur: string) {
    const suivant = new URLSearchParams(adresse);
    if (valeur === "") suivant.delete("responsable");
    else suivant.set("responsable", valeur);
    setAdresse(suivant, { replace: true });
  }

  /** Options du filtre par responsable, en libellés pour la liste déroulante. */
  const optionsResponsable = useMemo(
    () => [t("cot.mesDemandes"), ...traitants.map((x) => x.nomComplet), t("cot.nonAffectee")],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [traitants, t]
  );

  const libelleFiltreResponsable =
    filtreResponsable === ""
      ? ""
      : filtreResponsable === "moi"
        ? t("cot.mesDemandes")
        : filtreResponsable === "aucun"
          ? t("cot.nonAffectee")
          : (traitants.find((x) => x.id === filtreResponsable)?.nomComplet ?? "");

  function choisirFiltreResponsable(libelle: string) {
    if (libelle === "") return changerResponsable("");
    if (libelle === t("cot.mesDemandes")) return changerResponsable("moi");
    if (libelle === t("cot.nonAffectee")) return changerResponsable("aucun");
    const cible = traitants.find((x) => x.nomComplet === libelle);
    changerResponsable(cible ? cible.id : "");
  }

  const entete = (
    <div className="page-head">
      <div>
        <h1>{t("nav.cotations")}</h1>
        <div className="page-sub">{t("cot.sousTitre")}</div>
      </div>
      <div className="head-actions">
        {peutSoumettre && (
          <button
            className="btn btn-primary"
            onClick={() => {
              fermerTout();
              setOuvert(true);
            }}
            disabled={ouvert}
          >
            <IconPlus size={16} />
            {t("cot.nouvelleDemande")}
          </button>
        )}
      </div>
    </div>
  );

  if (!file) {
    return (
      <>
        {entete}
        {erreur ? (
          <div className="alert alert-error">
            <IconAlert />
            {erreur}
          </div>
        ) : (
          <div className="panneau panneau-vide">{t("commun.chargementDonnees")}</div>
        )}
      </>
    );
  }

  const { totaux } = file;

  /**
   * Les trois compteurs du commercial.
   *
   * Il ne pilote pas le circuit, il attend une réponse : ce qui l'intéresse
   * est l'état de SES demandes, en trois mots. Les étapes internes du chef de
   * projet, prise en charge et chiffrage, ne le concernent pas ; une demande
   * ouverte mais pas rendue reste une demande en attente de son point de vue.
   *
   * Le retard n'est donc pas une quatrième étape mais une alerte sur les
   * demandes en attente : les trois chiffres ne s'additionnent pas, et la
   * mention sous le troisième le dit plutôt que de laisser le croire.
   *
   * Présentation distincte des cartes d'indicateurs du reste de l'outil, et
   * c'est voulu : ce sont trois états d'un même circuit, pas trois mesures
   * indépendantes, et la couleur y porte une gravité croissante. Le libellé et
   * l'icône la doublent toujours, car un daltonien ne lit pas le rouge.
   */
  /* Ni traitant ni superviseur : il soumet et il attend. C'est le critère de
     la page elle-même pour le périmètre des données, et le reprendre ici évite
     qu'un rôle voie une présentation qui ne correspond pas à ses chiffres. */
  const vueCommerciale = !droits.traiter && !droits.superviser;

  /* Le traitant : il chiffre, il ne surveille pas. C'est le chef de projet, et
     le directeur en est exclu parce qu'il supervise aussi. Sa page est un plan
     de travail, pas un bilan : trois compteurs qui filtrent la liste, et rien
     qui ne commande un geste. */
  const vueTraitant = droits.traiter && !droits.superviser;

  const enAttente = totaux.nonTraitees + totaux.enCours;
  const traiteesTotal = totaux.traitees + totaux.cloturees;

  const metriques = [
    {
      cle: "attente" as const,
      etat: "ATTENTE" as const,
      ton: "ambre" as const,
      label: t("cot.mEnAttente"),
      valeur: enAttente,
      note:
        enAttente === 0
          ? t("cot.mEnAttenteVide")
          : t("cot.mEnAttenteNote", { n: nombre(totaux.enCours) }),
      Icone: IconClock,
    },
    {
      cle: "traitees" as const,
      etat: "TRAITEES" as const,
      ton: "vert" as const,
      label: t("cot.mTraitees"),
      valeur: traiteesTotal,
      note:
        traiteesTotal === 0
          ? t("cot.mTraiteesVide")
          : t("cot.mTraiteesNote", { n: nombre(totaux.traitees) }),
      Icone: IconCheck,
    },
    {
      cle: "retard" as const,
      etat: "RETARD" as const,
      ton: "rouge" as const,
      label: t("cot.mEnRetard"),
      valeur: totaux.enRetard,
      note: totaux.enRetard === 0 ? t("cot.mEnRetardVide") : t("cot.mEnRetardNote"),
      Icone: IconAlert,
    },
  ];

  /**
   * Les quatre compteurs de la page.
   *
   * Des états, et non un mélange de comptes et de moyennes. Chacun se
   * vérifie en comptant les lignes du tableau en dessous, ce qui n'est pas
   * vrai d'un délai moyen : les deux ne se lisent pas au même rythme, et leur
   * donner le même poids visuel brouillait la page.
   *
   * La quatrième dépend de qui regarde. Un chef de projet veut savoir ce
   * qu'il doit personnellement ; pour les autres, c'est l'étape où la balle
   * est revenue dans le camp du commercial.
   */
  const cartes: Carte[] = [
    {
      label: t("cot.kpiTotal"),
      valeur: nombre(totaux.soumises),
      note:
        totaux.cloturees === 0
          ? t("cot.kpiSoumisesNoteAucune")
          : totaux.cloturees === 1
            ? t("cot.kpiSoumisesNoteUne")
            : t("cot.kpiSoumisesNote", { n: nombre(totaux.cloturees) }),
      icone: IconQuote,
      fg: "#2a79ae",
      bg: "#e8f3fb",
    },
    {
      label: t("cot.kpiEnAttente"),
      valeur: nombre(totaux.nonTraitees),
      /* Le retard passe avant la définition de l'étape : c'est lui qui appelle
         une action. Ventilé par étape, sinon on ne saurait pas si les dossiers
         pourrissent avant d'être pris en charge ou pendant le chiffrage. */
      /* Plus de « 3 en retard » ici : le retard a son compteur, et le répéter
         sous chaque carte le faisait lire trois fois pour un seul fait. */
      note: t("cot.kpiEnAttenteNote"),
      icone: IconClock,
      fg: "#9e6b06",
      bg: "#fcf2e0",
    },
    {
      label: t("cot.kpiEnCours"),
      valeur: nombre(totaux.enCours),
      note: t("cot.kpiEnCoursNote"),
      icone: IconTrend,
      fg: "#5b4bc4",
      bg: "#eeebfa",
    },
    /* « Mes demandes » ne s'affiche qu'à qui entre dans la répartition. Le
       directeur peut traiter une cotation, puisqu'il peut tout, mais on ne lui
       en affecte jamais : la carte lui annoncerait éternellement zéro. */
    droits.traiter && !droits.superviser
      ? {
          label: t("cot.mesDemandes"),
          valeur: nombre(totaux.mesDemandes),
          note:
            totaux.mesDemandes === 0
              ? t("cot.kpiMesDemandesAucune")
              : t("cot.kpiMesDemandesNote", { n: nombre(totaux.aPrendreEnCharge) }),
          icone: IconUserCircle,
          fg: "#0c8074",
          bg: "#e2f4f1",
          /* La carte mène à la file filtrée sur soi. C'est la façon la plus
             courte d'aller de « j'en ai sept » à « lesquelles ». */
          vers: "/cotations?responsable=moi",
          libelleLien: t("cot.voirMesDemandes"),
        }
      : {
          label: t("cot.kpiAReceptionner"),
          valeur: nombre(totaux.traitees),
          note: t("cot.kpiAReceptionnerNote"),
          icone: IconCheck,
          fg: "#0c8074",
          bg: "#e2f4f1",
        },
  ];

  /**
   * La ligne de qualité, sous les compteurs.
   *
   * Délai moyen et respect de la promesse. Ce sont des mesures qu'on regarde
   * une fois par semaine, pas des compteurs qu'on surveille : en carte, elles
   * prenaient le quart de l'écran pour une information qui ne commande
   * aucun geste du jour.
   */
  const ligneQualite =
    totaux.nbRendues === 0
      ? attenteLaPlusAncienne !== null
        ? `${t("cot.qualiteAucune")} · ${t("cot.heroAppuiAttente", {
            valeur: delai(attenteLaPlusAncienne),
          })}`
        : t("cot.qualiteAucune")
      : `${t("cot.qualiteDelai", { valeur: delai(totaux.heuresMoyennesTraitement) })} · ${
          totaux.nbRendues === 1
            ? totaux.nbDansLeDelai === 1
              ? t("cot.qualiteTenueUne")
              : t("cot.qualiteTenueUneRatee")
            : t("cot.qualiteTenue", {
                n: nombre(totaux.nbDansLeDelai),
                total: nombre(totaux.nbRendues),
              })
        }`;

  /* Les pièces séparées selon leur provenance. Le cahier des charges du
     client et le chiffrage rendu ne s'ouvrent ni au même moment ni par la
     même personne ; une liste unique obligeait à lire chaque étiquette pour
     retrouver lequel était lequel. */
  const piecesBesoin = detail?.pieces.filter((p) => p.origine === "BESOIN") ?? [];
  const piecesCotation = detail?.pieces.filter((p) => p.origine === "COTATION") ?? [];

  /** « 248 Ko », « 1,4 Mo ». Un poids en octets ne se lit pas. */
  function poids(octets: number): string {
    if (octets < 1024 * 1024) {
      return t("cot.poidsKo", { n: nombre(Math.max(1, Math.round(octets / 1024))) });
    }
    return t("cot.poidsMo", { n: nombre(Math.round((octets / (1024 * 1024)) * 10) / 10) });
  }

  /** Les fichiers d'un bloc. Vide, elle le dit : une absence de liste se lit
      comme un chargement en cours, pas comme une absence de fichier. */
  function ListePieces({ pieces }: { pieces: PieceCotation[] }) {
    if (pieces.length === 0) {
      return <p className="cot-texte muted-3">{t("cot.aucunePiece")}</p>;
    }
    return (
      <ul className="cot-fichiers">
        {pieces.map((p) => (
          <li key={p.id}>
            <button
              type="button"
              className="cot-fichier"
              onClick={() =>
                telechargerPieceCotation(p).catch((e) => setErreur((e as Error).message))
              }
            >
              <span className="cot-fichier-icone">
                <IconPaperclip size={16} />
              </span>
              <span className="cot-fichier-corps">
                <span className="cot-fichier-nom">{p.nomFichier}</span>
                <span className="cot-fichier-meta">
                  {t("cot.fichierMeta", {
                    poids: poids(p.taille),
                    nom: p.deposeParNom,
                    date: date(p.createdAt),
                  })}
                </span>
              </span>
              <span className="cot-fichier-action">
                <IconDownload size={16} />
              </span>
            </button>
          </li>
        ))}
      </ul>
    );
  }

  /** Le bandeau de responsabilité, en tête de la fiche détaillée. */
  function Responsabilite({ d }: { d: DemandeCotation }) {
    return (
      <div className="cot-responsable">
        <span className="cot-responsable-pastille">
          {d.responsableNom ? initiale(d.responsableNom) : "?"}
        </span>
        <div className="cot-responsable-colonne">
          <span className="cot-responsable-libelle">{t("cot.responsable")}</span>
          <span className="cot-responsable-nom">
            {d.responsableNom ?? t("cot.nonAffectee")}
          </span>
        </div>
        {/* Prise en charge ou non : l'écart entre les deux est ce que cette
            refonte rend visible. */}
        <span className={`etat ${d.priseEnChargeLe ? "etat-bon" : "etat-alerte"}`}>
          {d.priseEnChargeLe ? t("cot.priseEnCharge") : t("cot.aPrendreEnCharge")}
        </span>
        <div className="cot-responsable-actions">
          {droits.traiter &&
            d.priseEnChargeLe === null &&
            d.enCircuit &&
            d.statut !== "TRAITEE" &&
            (d.responsableId === null || d.responsableId === utilisateur?.id) && (
              <button type="button" className="btn btn-primary btn-sm" onClick={() => prendreEnCharge(d)}>
                <IconCheck size={15} />
                {t("cot.prendreEnCharge")}
              </button>
            )}
          {droits.affecter && d.statut !== "CLOTUREE" && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              /* La fiche reste ouverte derrière la fenêtre : on y revient
                 juste après, et la refermer ferait perdre le dossier qu'on
                 était en train de lire. */
              onClick={() => {
                setNouveauResponsable("");
                setMotifReaffectation("");
                setReaffectation(d);
              }}
            >
              {t("cot.reaffecter")}
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <>
      {entete}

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

      {/* Le commercial lit trois états, ceux de ses propres demandes. Qui
          traite ou supervise la file garde les compteurs du circuit, qui
          distinguent les étapes internes dont il est responsable. */}
      {vueTraitant ? (
        /* Trois compteurs qui FILTRENT. Les quatre cartes d'avant se
           contentaient d'annoncer un chiffre : lire « 20 à prendre en charge »
           puis aller les chercher à la main dans une liste de quarante était
           le trajet le plus fréquent de cette page. */
        <Encarts
          encarts={[
            {
              cle: "a-prendre",
              ton: "ambre",
              label: t("cot.kpiEnAttente"),
              valeur: nombre(totaux.nonTraitees),
              note: t("cot.kpiEnAttenteNote"),
              icone: IconClock,
              onClick: () => basculerStatut("NON_TRAITEE"),
              actif: filtreStatut === "NON_TRAITEE",
            },
            {
              cle: "en-cours",
              ton: "bleu",
              label: t("cot.kpiEnCours"),
              valeur: nombre(totaux.enCours),
              note: t("cot.kpiEnCoursNote"),
              icone: IconTrend,
              onClick: () => basculerStatut("EN_COURS"),
              actif: filtreStatut === "EN_COURS",
            },
            {
              cle: "retard",
              ton: totaux.enRetard > 0 ? "rouge" : "neutre",
              label: t("cot.mEnRetard"),
              valeur: nombre(totaux.enRetard),
              note:
                totaux.enRetard === 0
                  ? t("cot.mEnRetardVide")
                  : t("cot.retardVentile", {
                      attente: nombre(totaux.enRetardAttente),
                      cours: nombre(totaux.enRetardEnCours),
                    }),
              icone: IconAlert,
              onClick: () => {
                setFiltreStatut("");
                setFiltreRetard((v) => !v);
              },
              actif: filtreRetard,
            },
          ]}
        />
      ) : vueCommerciale ? (
        <Encarts
          encarts={metriques.map((m) => ({
            cle: m.cle,
            ton: m.ton,
            label: m.label,
            valeur: nombre(m.valeur),
            note: m.note,
            icone: m.Icone,
            actif: filtreEtat === m.etat,
            onClick: () => choisirEtat(filtreEtat === m.etat ? "" : m.etat),
          }))}
        />
      ) : (
        <div className="stat-grid">
          {cartes.map((c) => (
            <CarteIndicateur
              key={c.label}
              {...c}
              libelleVariation={t("dg.depuisMoisDernier")}
              libelleSansVariation={t("dg.pasDeComparaison")}
            />
          ))}
        </div>
      )}

      {/* Le bilan de qualité n'est pas affiché au traitant : son délai moyen
          et son taux de tenue se regardent une fois par semaine et ne disent
          pas quel dossier ouvrir. Le commercial et le superviseur, eux,
          viennent précisément vérifier si la promesse est tenue. */}
      {!vueTraitant && (
        <p className="cot-qualite">
          <IconTrend size={15} />
          {ligneQualite}
        </p>
      )}

      {/* La soumission dans une fenêtre. En panneau au fil de la page, elle
          poussait la liste vers le bas et laissait croire qu'on pouvait
          continuer à travailler à côté, alors qu'on est en train de rédiger
          une demande. La fenêtre pose la question une bonne fois. */}
      {ouvert && (
        <div
          className="modal-backdrop"
          onClick={fermerFormulaire}
          role="presentation"
        >
          <form
            className="modal modal-forme"
            onClick={(e) => e.stopPropagation()}
            onSubmit={soumettre}
            role="dialog"
            aria-modal
            aria-label={t("cot.titreFormulaire")}
          >
            <header className="modal-forme-tete">
              <div>
                <h3>{t("cot.titreFormulaire")}</h3>
                <p className="modal-sub">{t("cot.titreFormulaireAide")}</p>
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
              <div className="field">
                <label htmlFor="cot-objet">{t("cot.objet")}</label>
                <input
                  id="cot-objet"
                  value={form.objet}
                  onChange={(e) => setForm((f) => ({ ...f, objet: e.target.value }))}
                  placeholder={t("cot.objetPlaceholder")}
                  maxLength={150}
                  autoFocus
                  required
                />
                <div className="field-hint">{t("cot.objetAide")}</div>
              </div>

              <div className="form-grid">
                <div className="field">
                  <label htmlFor="vente-client">{t("ve.client")}</label>
                  <ChampClient
                    valeur={form.clientNom}
                    onChange={(nom) => setForm((f) => ({ ...f, clientNom: nom, clientId: null }))}
                    onChoisir={(c: SuggestionClient) =>
                      setForm((f) => ({ ...f, clientNom: c.nom, clientId: c.id }))
                    }
                  />
                </div>
                <div className="field">
                  <label htmlFor="cot-echeance">{t("cot.echeance")}</label>
                  <input
                    id="cot-echeance"
                    type="date"
                    value={form.echeanceLe}
                    min={aujourdhui()}
                    onChange={(e) => setForm((f) => ({ ...f, echeanceLe: e.target.value }))}
                    required
                  />
                  <div className="field-hint">{t("cot.echeanceAide")}</div>
                </div>
              </div>

              <div className="field">
                <label htmlFor="cot-description">{t("cot.description")}</label>
                <textarea
                  id="cot-description"
                  rows={3}
                  value={form.description}
                  onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                  placeholder={t("cot.descriptionPlaceholder")}
                />
                <div className="field-hint">{t("cot.descriptionAide")}</div>
              </div>

              <div className="field">
                <span className="label-bloc">{t("cot.piece")}</span>
                <div className="depot">
                  <input
                    ref={champBesoin}
                    type="file"
                    className="depot-champ"
                    accept=".pdf,.png,.jpg,.jpeg,.webp,.xlsx,.xls,.docx,.doc"
                    onChange={(e) => setForm((f) => ({ ...f, piece: e.target.files?.[0] ?? null }))}
                  />
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => champBesoin.current?.click()}>
                    <IconPaperclip size={15} />
                    {form.piece ? t("cot.remplacerFichier") : t("cot.choisirFichier")}
                  </button>
                  <span className={form.piece ? "depot-nom" : "depot-nom vide"}>
                    {form.piece ? form.piece.name : t("cot.aucunFichier")}
                  </span>
                  {form.piece && (
                    <button
                      type="button"
                      className="icon-btn"
                      onClick={() => {
                        setForm((f) => ({ ...f, piece: null }));
                        if (champBesoin.current) champBesoin.current.value = "";
                      }}
                      aria-label={t("cot.retirerPiece")}
                      title={t("cot.retirerPiece")}
                    >
                      <IconClose size={15} />
                    </button>
                  )}
                </div>
                <div className="field-hint">{t("cot.pieceAide")}</div>
              </div>
            </div>

            <div className="modal-forme-pied">
              <button type="button" className="btn btn-ghost" onClick={fermerFormulaire}>
                {t("commun.annuler")}
              </button>
              <button type="submit" className="btn btn-primary" disabled={envoi || !complet}>
                <IconSend size={15} />
                {envoi ? t("cot.envoiEnCours") : t("cot.soumettre")}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* La réaffectation, en fenêtre comme les deux autres saisies : on est
          en train de retirer un dossier à quelqu'un, pas de régler un filtre
          en passant. */}
      {reaffectation && (
        <div className="modal-backdrop" onClick={() => setReaffectation(null)} role="presentation">
          <form
            className="modal modal-forme"
            onClick={(e) => e.stopPropagation()}
            onSubmit={envoyerReaffectation}
            role="dialog"
            aria-modal
            aria-label={t("cot.reaffecterTitre")}
          >
            <header className="modal-forme-tete">
              <div>
                <h3>{t("cot.reaffecterTitre")}</h3>
                <p className="modal-sub">
                  {t("cot.cotationN", { reference: reaffectation.reference })} ·{" "}
                  {reaffectation.objet}
                  {reaffectation.responsableNom
                    ? ` · ${t("cot.responsableActuel", { nom: reaffectation.responsableNom })}`
                    : ""}
                </p>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setReaffectation(null)}
                aria-label={t("commun.fermer")}
              >
                <IconClose size={18} />
              </button>
            </header>

            <div className="modal-forme-corps">
              <div className="field">
                <label htmlFor="cot-nouveau-responsable">{t("cot.nouveauResponsable")}</label>
                <ListeDeroulante
                  id="cot-nouveau-responsable"
                  valeur={nouveauResponsable}
                  options={traitants.map((x) => x.nomComplet)}
                  onChange={setNouveauResponsable}
                  placeholder={t("cot.choisirResponsable")}
                />
              </div>

              <div className="field">
                <label htmlFor="cot-motif-reaffectation">{t("cot.motifReaffectation")}</label>
                <textarea
                  id="cot-motif-reaffectation"
                  rows={3}
                  value={motifReaffectation}
                  onChange={(e) => setMotifReaffectation(e.target.value)}
                  placeholder={t("cot.motifReaffectationPlaceholder")}
                />
                <div className="field-hint">{t("cot.motifReaffectationAide")}</div>
              </div>
            </div>

            <div className="modal-forme-pied">
              <button type="button" className="btn btn-ghost" onClick={() => setReaffectation(null)}>
                {t("commun.annuler")}
              </button>
              <button type="submit" className="btn btn-primary">
                <IconSend size={15} />
                {t("cot.reaffecter")}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* La fiche en fenetre, comme le formulaire de demande. En panneau au
          fil de la page, elle poussait la liste loin vers le bas et obligeait
          a remonter pour passer au dossier suivant ; surtout, elle melait en
          une colonne les faits, le besoin, les fichiers et l historique, qui
          ne se lisent pas au meme moment. La fenetre les separe en blocs. */}
      {detail && (
        <div className="modal-backdrop" onClick={fermerDetail} role="presentation">
          <div
            className="modal modal-forme cot-fiche"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="cot-fiche-titre"
          >
            <header className="modal-forme-tete">
              <div className="cot-fiche-titre">
                <span className="cot-ref">
                  {t("cot.cotationN", { reference: detail.reference })}
                </span>
                <h3 id="cot-fiche-titre">{detail.objet}</h3>
                <div className="cot-fiche-etiquettes">
                  <span className={`pill pill-cot-${detail.statut.toLowerCase()}`}>
                    {libelleStatut(detail.statut)}
                  </span>
                  {/* L urgence se deduit de l echeance : la repeter ici evite
                      de comparer une date a la date du jour de tete. */}
                  {detail.urgence && (
                    <span className={`pill pill-urg-${detail.urgence.toLowerCase()}`}>
                      {libelleUrgence(detail.urgence)}
                    </span>
                  )}
                </div>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={fermerDetail}
                aria-label={t("commun.fermer")}
                title={t("commun.fermer")}
              >
                <IconClose size={16} />
              </button>
            </header>

            <div className="modal-forme-corps">
              {/* Les faits, en grille et sans phrase. C est ce qu on vient
                  verifier en ouvrant un dossier, et le chercher dans un
                  paragraphe prend plus de temps que de le lire aligne. */}
              <dl className="cot-faits">
                <div>
                  <dt>{t("cot.fClient")}</dt>
                  <dd className="cot-fait-fort">{detail.clientNom}</dd>
                </div>
                <div>
                  <dt>{t("cot.fDemandeur")}</dt>
                  <dd>{detail.commercialNom}</dd>
                </div>
                <div>
                  <dt>{t("cot.fSoumise")}</dt>
                  <dd>{dateHeure(detail.createdAt)}</dd>
                </div>
                <div>
                  <dt>{t("cot.fEcheance")}</dt>
                  <dd className={detail.enRetard ? "cot-retard" : undefined}>
                    {date(detail.echeanceLe)}
                  </dd>
                </div>
              </dl>

              <Responsabilite d={detail} />

              {/* Le besoin et ses pieces ensemble, la reponse et les siennes
                  ensemble. Une liste unique melangeait le cahier des charges
                  du client et le chiffrage rendu, qui ne s ouvrent ni au meme
                  moment ni par la meme personne. */}
              <section className="cot-bloc">
                <span className="cot-sous-titre">{t("cot.leBesoin")}</span>
                {detail.description ? (
                  <p className="cot-texte">{detail.description}</p>
                ) : (
                  <p className="cot-texte muted-3">{t("cot.besoinVide")}</p>
                )}
                <ListePieces pieces={piecesBesoin} />
              </section>

              {/* Les memos, juste apres le besoin : ce sont les precisions qui
                  lui sont venues apres coup, et les lire ailleurs reviendrait
                  a chiffrer sur un besoin perime. */}
              <MemosCotation
                demande={detail}
                moiId={utilisateur?.id ?? null}
                onChange={() => rafraichirDetail(detail.id)}
              />

              {(detail.reponse || piecesCotation.length > 0) && (
                <section className="cot-bloc cot-bloc-reponse">
                  <span className="cot-sous-titre">{t("cot.reponseDuPM")}</span>
                  {detail.reponse && <p className="cot-texte">{detail.reponse}</p>}
                  <ListePieces pieces={piecesCotation} />
                </section>
              )}

              {/* Le fil du dossier en dernier : qui l a demande, a qui il
                  revient, qui s en est saisi, quand. On l ouvre pour trancher
                  un desaccord, pas a chaque consultation. */}
              <section className="cot-bloc">
                <span className="cot-sous-titre">{t("cot.suiviDossier")}</span>
                <ol className="cot-fil">
                  <li>
                    <IconClock size={15} />
                    {t("cot.demandeeLe", { date: dateHeure(detail.createdAt), nom: detail.commercialNom })}
                  </li>
                  {detail.affectations.map((a) => (
                    <li key={a.id}>
                      <IconLayers size={15} />
                      {a.ancienResponsableNom
                        ? t("cot.reaffecteeDe", {
                            ancien: a.ancienResponsableNom,
                            nouveau: a.nouveauResponsableNom,
                            par: a.parNom ?? "",
                            date: dateHeure(a.createdAt),
                          })
                        : a.automatique
                          ? t("cot.affecteeAuto", {
                              nom: a.nouveauResponsableNom,
                              date: dateHeure(a.createdAt),
                            })
                          : t("cot.affecteePar", {
                              nom: a.nouveauResponsableNom,
                              par: a.parNom ?? "",
                              date: dateHeure(a.createdAt),
                            })}
                      {a.motif && <span className="cot-motif">{a.motif}</span>}
                    </li>
                  ))}
                  {detail.priseEnChargeLe && detail.traiteParNom && (
                    <li>
                      <IconCheck size={15} />
                      {t("cot.priseEnChargePar", {
                        nom: detail.traiteParNom,
                        date: dateHeure(detail.priseEnChargeLe),
                      })}
                    </li>
                  )}
                  {detail.traiteeLe && (
                    <li>
                      <IconCheck size={15} />
                      {t("cot.rendueLe", { date: dateHeure(detail.traiteeLe) })}
                    </li>
                  )}
                  {detail.revisionDemandeeLe && (
                    <li>
                      <IconAlert size={15} />
                      {t("cot.revisionDemandeeLe", { date: dateHeure(detail.revisionDemandeeLe) })}
                      {detail.motifRevision && <span className="cot-motif">{detail.motifRevision}</span>}
                    </li>
                  )}
                  {detail.recueLe && (
                    <li>
                      <IconCheck size={15} />
                      {t("cot.recueLeDate", { date: dateHeure(detail.recueLe) })}
                    </li>
                  )}
                </ol>
              </section>

              {droits.traiter &&
                detail.statut !== "CLOTUREE" &&
                detail.responsableId === utilisateur?.id &&
                detail.priseEnChargeLe !== null && (
                  <form className="cot-action" onSubmit={envoyerReponse}>
                    <span className="cot-sous-titre">
                      {detail.statut === "TRAITEE" ? t("cot.corrigerCotation") : t("cot.rendreCotation")}
                    </span>
                    <div className="field">
                      <label htmlFor="cot-reponse">{t("cot.reponse")}</label>
                      <textarea
                        id="cot-reponse"
                        rows={3}
                        value={reponse}
                        onChange={(e) => setReponse(e.target.value)}
                        placeholder={t("cot.reponsePlaceholder")}
                      />
                    </div>
                    <div className="depot">
                      <input
                        ref={champCotation}
                        type="file"
                        className="depot-champ"
                        accept=".pdf,.png,.jpg,.jpeg,.webp,.xlsx,.xls,.docx,.doc"
                        onChange={(e) => setPieceReponse(e.target.files?.[0] ?? null)}
                      />
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => champCotation.current?.click()}
                      >
                        <IconPaperclip size={15} />
                        {pieceReponse ? t("cot.remplacerFichier") : t("cot.joindreCotation")}
                      </button>
                      <span className={pieceReponse ? "depot-nom" : "depot-nom vide"}>
                        {pieceReponse ? pieceReponse.name : t("cot.aucunFichier")}
                      </span>
                    </div>
                    <div className="field-hint">{t("cot.reponseAide")}</div>
                    <div className="form-actions">
                      <button type="submit" className="btn btn-primary" disabled={envoiReponse}>
                        <IconSend size={15} />
                        {envoiReponse
                          ? t("cot.envoiEnCours")
                          : detail.statut === "TRAITEE"
                            ? t("cot.renvoyer")
                            : t("cot.envoyerAuCommercial")}
                      </button>
                    </div>
                  </form>
                )}
            </div>

            {/* L'issue du demandeur, dans le pied fixe. Au fil du corps, elle
                passait sous l'historique du dossier : il fallait derouler
                toute la fiche pour accuser reception d'une cotation qu'on
                venait de lire en haut. Le renvoi pour correction n'y figure
                plus : une precision se pose en memo, sans defaire le
                chiffrage rendu. */}
            {detail.statut === "TRAITEE" && detail.commercialId === utilisateur?.id && (
              <div className="modal-forme-pied cot-fiche-pied">
                <span className="field-hint">{t("cot.receptionAide")}</span>
                <div className="form-actions">
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => confirmerReception(detail)}
                  >
                    <IconCheck size={15} />
                    {t("cot.confirmerReception")}
                  </button>
                </div>
              </div>
            )}

            {/* Le retrait n'est possible que tant que personne n'a ouvert le
                dossier, et il reste discret : ce n'est pas l'action que l'on
                vient chercher en ouvrant une demande. */}
            {detail.statut === "NON_TRAITEE" && detail.commercialId === utilisateur?.id && (
              <div className="modal-forme-pied cot-fiche-pied">
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => retirer(detail)}>
                  <IconTrash size={14} />
                  {t("cot.retirer")}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* La liste. Un seul panneau : l'en-tête porte la recherche et les
          filtres, le corps porte le tableau pleine largeur. */}
      <section className="panneau panneau-liste">
        <header className="cot-liste-tete">
          <h2>
            <IconQuote size={18} />
            {t("cot.tableTitre")}
          </h2>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => {
              const suivant = !historique;
              setHistorique(suivant);
              recharger(suivant);
            }}
          >
            {historique ? t("cot.masquerHistorique") : t("cot.voirHistorique")}
          </button>
        </header>

        <div className="cot-filtres">
          <div className="champ-recherche">
            <IconSearch size={16} />
            <input
              type="search"
              value={recherche}
              onChange={(e) => setRecherche(e.target.value)}
              placeholder={t("cot.recherche", { n: nombre(toutes.length) })}
              aria-label={t("cot.recherche", { n: nombre(toutes.length) })}
            />
          </div>
          {/* Le commercial filtre sur les trois états de ses compteurs, pas
              sur les quatre statuts internes du circuit : un chiffre affiché
              en haut de page doit pouvoir se retrouver dans la liste. */}
          {vueCommerciale ? (
            <ListeDeroulante
              id="cot-filtre-etat"
              valeur={filtreEtat === "" ? "" : libelleEtat(filtreEtat)}
              options={ETATS.map(libelleEtat)}
              onChange={(libelle) =>
                choisirEtat(ETATS.find((e) => libelleEtat(e) === libelle) ?? "")
              }
              placeholder={t("cot.filtreEtat")}
              videLibelle={t("cot.filtreEtat")}
            />
          ) : (
            <ListeDeroulante
              id="cot-filtre-statut"
              valeur={filtreStatut === "" ? "" : libelleStatut(filtreStatut as StatutCotation)}
              options={STATUTS.map(libelleStatut)}
              onChange={(libelle) =>
                setFiltreStatut(STATUTS.find((s) => libelleStatut(s) === libelle) ?? "")
              }
              placeholder={t("cot.filtreStatut")}
              videLibelle={t("cot.filtreStatut")}
            />
          )}
          <ListeDeroulante
            id="cot-filtre-urgence"
            valeur={filtreUrgence === "" ? "" : libelleUrgence(filtreUrgence as UrgenceCotation)}
            options={URGENCES.map(libelleUrgence)}
            onChange={(libelle) =>
              setFiltreUrgence(URGENCES.find((u) => libelleUrgence(u) === libelle) ?? "")
            }
            placeholder={t("cot.filtreUrgence")}
            videLibelle={t("cot.filtreUrgence")}
          />
          {/* Le filtre par responsable n'a de sens que pour qui voit la file
              entière : un commercial n'a qu'un interlocuteur à la fois. */}
          {droits.fileGlobale && (
            <ListeDeroulante
              id="cot-filtre-responsable"
              valeur={libelleFiltreResponsable}
              options={optionsResponsable}
              onChange={choisirFiltreResponsable}
              placeholder={t("cot.filtreResponsable")}
              videLibelle={t("cot.filtreResponsable")}
            />
          )}
        </div>

        {demandes.length === 0 ? (
          <div className="empty">
            <div className="empty-icon">
              <IconInbox />
            </div>
            <div className="empty-title">
              {recherche.trim() !== "" ||
              filtreStatut ||
              filtreRetard ||
              filtreEtat ||
              filtreUrgence ||
              filtreResponsable
                ? t("cot.aucunResultat")
                : t("cot.videTitre")}
            </div>
            {recherche.trim() === "" &&
              !filtreStatut &&
              !filtreRetard &&
              !filtreEtat &&
              !filtreUrgence &&
              !filtreResponsable && (
              <p className="empty-text" style={{ margin: 0 }}>
                {droits.traiter
                  ? t("cot.videTraitant")
                  : droits.superviser
                    ? t("cot.videSuperviseur")
                    : t("cot.videCommercial")}
              </p>
            )}
          </div>
        ) : (
          <div className="cot-tableau">
            <table className="table-nue">
              <thead>
                <tr>
                  <th>{t("cot.colReference")}</th>
                  <th>{t("cot.colObjet")}</th>
                  <th>{t("cot.colUrgence")}</th>
                  <th>{t("cot.colStatut")}</th>
                  <th>{t("cot.colResponsable")}</th>
                  <th className="td-date">{t("cot.colEcheance")}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {demandes.map((d) => (
                  <tr
                    key={d.id}
                    className={`cot-ligne${d.enRetard ? " en-retard" : ""}${detail?.id === d.id ? " active" : ""}`}
                    onClick={() => ouvrirDetail(d)}
                    tabIndex={0}
                    role="button"
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        ouvrirDetail(d);
                      }
                    }}
                  >
                    <td className="cot-ref">{d.reference}</td>
                    <td>
                      <span className="td-strong">{d.objet}</span>
                      {/* Le client, puis le demandeur quand la file en mélange
                          plusieurs. En colonne, ils auraient fait deux
                          colonnes de plus sur un tableau qui en compte déjà
                          sept ; sous l'objet, ils se lisent d'un seul regard
                          avec lui. */}
                      <span className="cot-sous-ligne">
                        {droits.fileGlobale ? `${d.clientNom} · ${d.commercialNom}` : d.clientNom}
                        {d.pieces.length > 0 && (
                          <span className="cot-trombone" title={t("cot.piecesJointes")}>
                            <IconPaperclip size={12} />
                            {nombre(d.pieces.length)}
                          </span>
                        )}
                      </span>
                    </td>
                    <td>
                      {d.urgence ? (
                        <span className={`pill pill-urg-${d.urgence.toLowerCase()}`}>
                          {libelleUrgence(d.urgence)}
                        </span>
                      ) : (
                        <span className="muted-3">—</span>
                      )}
                    </td>
                    <td>
                      <span className={`pill pill-cot-${d.statut.toLowerCase()}`}>
                        {libelleStatut(d.statut)}
                      </span>
                    </td>
                    <td>
                      {d.responsableNom ? (
                        <span className="cot-qui">
                          <span className="cot-qui-pastille">{initiale(d.responsableNom)}</span>
                          <span className="cot-qui-nom">{d.responsableNom}</span>
                          {/* Affectée mais pas entamée : le point qui manquait. */}
                          {d.enAttenteDePriseEnCharge && (
                            <span className="cot-qui-attente" title={t("cot.aPrendreEnCharge")}>
                              <IconClock size={13} />
                            </span>
                          )}
                        </span>
                      ) : (
                        <span className="muted-3">{t("cot.nonAffectee")}</span>
                      )}
                    </td>
                    <td className={`td-date${d.enRetard ? " cot-retard" : ""}`}>
                      {echeanceTexte(d)}
                    </td>
                    <td className="cot-voir">
                      <span>
                        {t("cot.voir")}
                        <IconArrowRight size={14} />
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <p className="cot-pied-page">
        <IconClock size={14} />
        {t("cot.majAuto")}
      </p>
    </>
  );
}

const BROUILLON_MEMO = {
  id: null as string | null,
  texte: "",
  couleur: "JAUNE" as CouleurNote,
};

/**
 * Les mémos d'un dossier, façon pense-bête.
 *
 * Ils remplacent le renvoi d'une cotation pour correction. Ce que le
 * commercial voulait dire en renvoyant un chiffrage tenait presque toujours en
 * une phrase : « recommande plutôt le modèle supérieur », « le client est
 * passé à 40 postes ». Renvoyer le dossier pour cela défaisait un travail
 * rendu, relançait le compteur de retard et faisait repayer le chiffrage.
 *
 * Un mémo s'écrit des deux côtés du circuit, et chacun ne corrige que les
 * siens : réécrire la phrase d'un autre ferait disparaître ce qu'il avait
 * demandé.
 */
function MemosCotation({
  demande,
  moiId,
  onChange,
}: {
  demande: DemandeCotation;
  moiId: string | null;
  onChange: () => void;
}) {
  const { t, dateHeure } = useLangue();
  const [brouillon, setBrouillon] = useState(BROUILLON_MEMO);
  const [ouvert, setOuvert] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const champTexte = useRef<HTMLTextAreaElement>(null);

  /* Le curseur arrive dans le texte : un mémo s'écrit, la couleur n'est qu'un
     réglage qu'on ne touche souvent pas. */
  useEffect(() => {
    if (ouvert) champTexte.current?.focus();
  }, [ouvert]);

  const memos = demande.memos ?? [];
  /* Un dossier sorti du circuit ne se commente plus : la précision
     n'atteindrait personne, et laisserait croire qu'elle a été prise en
     compte. Les mémos déjà posés restent lisibles. */
  const commentable = demande.statut !== "CLOTUREE";

  function fermer() {
    setOuvert(false);
    setBrouillon(BROUILLON_MEMO);
    setErreur(null);
  }

  async function enregistrer() {
    const texte = brouillon.texte.trim();
    if (!texte) return;
    setErreur(null);
    setEnvoi(true);
    try {
      const corps = { texte, couleur: brouillon.couleur };
      if (brouillon.id) await modifierMemoCotation(demande.id, brouillon.id, corps);
      else await creerMemoCotation(demande.id, corps);
      fermer();
      onChange();
    } catch (err) {
      setErreur((err as Error).message);
    } finally {
      setEnvoi(false);
    }
  }

  async function retirer(m: MemoCotation) {
    if (!confirm(t("cot.confirmerSuppressionMemo"))) return;
    setErreur(null);
    try {
      await supprimerMemoCotation(demande.id, m.id);
      onChange();
    } catch (err) {
      setErreur((err as Error).message);
    }
  }

  return (
    <section className="cot-bloc cot-memos">
      <div className="cot-memos-tete">
        <span className="cot-sous-titre">
          <IconStickyNote size={15} />
          {t("cot.memosTitre")}
        </span>
        {commentable && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => {
              setBrouillon(BROUILLON_MEMO);
              setOuvert(true);
              setErreur(null);
            }}
            disabled={ouvert}
          >
            <IconPlus size={15} />
            {t("cot.ajouterMemo")}
          </button>
        )}
      </div>

      {erreur && (
        <div className="alert alert-error" style={{ marginBottom: 12 }}>
          <IconAlert />
          {erreur}
        </div>
      )}

      {ouvert && (
        <div className={`note-saisie couleur-${brouillon.couleur.toLowerCase()}`}>
          <textarea
            ref={champTexte}
            className="note-texte"
            rows={3}
            value={brouillon.texte}
            onChange={(e) => setBrouillon((b) => ({ ...b, texte: e.target.value }))}
            placeholder={t("cot.memoPlaceholder")}
            maxLength={800}
            /* Entrée valide, Maj+Entrée va à la ligne : un mémo tient en une
               phrase bien plus souvent qu'en un paragraphe. */
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                enregistrer();
              }
              if (e.key === "Escape") {
                /* Le mémo se referme sans propager : sinon Échap fermerait
                   aussi la fiche, et la phrase en cours serait perdue. */
                e.stopPropagation();
                fermer();
              }
            }}
          />

          <div className="note-reglages">
            <div className="note-couleurs" role="radiogroup" aria-label={t("pl.couleurNote")}>
              {COULEURS_NOTE.map((c) => (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={brouillon.couleur === c}
                  aria-label={t(`couleur.${c}` as CleTraduction)}
                  title={t(`couleur.${c}` as CleTraduction)}
                  className={`note-pastille couleur-${c.toLowerCase()}${brouillon.couleur === c ? " on" : ""}`}
                  onClick={() => setBrouillon((b) => ({ ...b, couleur: c }))}
                />
              ))}
            </div>
          </div>

          <div className="form-actions">
            <button type="button" className="btn btn-ghost btn-sm" onClick={fermer}>
              <IconClose size={15} />
              {t("commun.annuler")}
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={enregistrer}
              disabled={envoi || brouillon.texte.trim() === ""}
            >
              <IconCheck size={15} />
              {envoi ? t("cot.envoiEnCours") : t("commun.enregistrer")}
            </button>
          </div>
        </div>
      )}

      {memos.length === 0
        ? !ouvert && <p className="cot-texte muted-3">{t("cot.aucunMemo")}</p>
        : (
            <ul className="notes cot-memos-liste">
              {memos.map((m) => {
                const mien = m.auteurId !== null && m.auteurId === moiId;
                return (
                  <li key={m.id} className={`note couleur-${m.couleur.toLowerCase()}`}>
                    {/* Le corps n'est cliquable que pour son auteur : ailleurs,
                        un curseur de saisie promettrait une correction que le
                        serveur refuserait. */}
                    {mien ? (
                      <button
                        type="button"
                        className="note-corps"
                        onClick={() => {
                          setBrouillon({ id: m.id, texte: m.texte, couleur: m.couleur });
                          setOuvert(true);
                          setErreur(null);
                        }}
                        title={t("commun.modifier")}
                      >
                        <span className="note-contenu">{m.texte}</span>
                      </button>
                    ) : (
                      <span className="note-corps">
                        <span className="note-contenu">{m.texte}</span>
                      </span>
                    )}

                    {/* L'auteur et la date, toujours : un mémo anonyme ne dit
                        pas si la précision vient du client ou du chiffreur. */}
                    <div className="note-pied">
                      <span className="note-meta">
                        <span className="note-client-nom">{m.auteurNom}</span>
                        <span className="note-date">{dateHeure(m.createdAt)}</span>
                      </span>
                      {mien && (
                        <button
                          type="button"
                          className="note-supprimer"
                          onClick={() => retirer(m)}
                          aria-label={t("commun.supprimer")}
                          title={t("commun.supprimer")}
                        >
                          <IconTrash size={14} />
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
    </section>
  );
}

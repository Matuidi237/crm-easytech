import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { TableauChefProjet, fetchTableauChefProjet } from "../api";
import type { CleTraduction } from "../i18n";
import { useAuth } from "../AuthContext";
import { useLangue } from "../i18n";
import Encarts from "../components/Encarts";
import { IconAlert, IconCheck, IconClock, IconInbox, IconSearch } from "../components/Icons";

/** Les filtres de la file, dans l'ordre où ils se présentent. */
type Filtre = "TOUTES" | "RETARD" | "URGENTES" | "NON_PRISES";

/**
 * Tableau de bord du chef de projet.
 *
 * Les autres rôles ouvrent l'outil sur de l'argent. Celui-ci ne vend rien : il
 * reçoit des demandes et doit les rendre à temps. L'écran ne porte donc que
 * trois compteurs et une file de travail, et rien d'autre.
 *
 * Ce qui en a été retiré en décembre 2026, et pourquoi : la courbe de charge
 * hebdomadaire, le classement des demandeurs, la ligne des délais moyens et la
 * carte de tenue des délais. Tout cela se regarde une fois par mois et
 * repoussait la file hors de l'écran, alors que la file est la seule chose sur
 * laquelle il agit. Les mesures restent calculées par le serveur ; leur place
 * est dans un écran de bilan, pas dans celui du matin.
 */
export default function ChefProjetPage() {
  const { t, nombre, date } = useLangue();
  const { utilisateur } = useAuth();
  const [donnees, setDonnees] = useState<TableauChefProjet | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [recherche, setRecherche] = useState("");
  const [filtre, setFiltre] = useState<Filtre>("TOUTES");

  useEffect(() => {
    fetchTableauChefProjet()
      .then(setDonnees)
      .catch((e) => setErreur(e.message));
  }, []);

  const file = donnees?.file ?? [];

  /* Le filtre et la recherche se composent : chercher « ADSHEF » dans les
     seuls dossiers en retard est une question qu'on se pose vraiment. */
  const visibles = useMemo(() => {
    const q = recherche.trim().toLowerCase();
    return file.filter((d) => {
      if (filtre === "RETARD" && !d.enRetard) return false;
      if (filtre === "URGENTES" && d.urgence !== "HAUTE" && d.urgence !== "CRITIQUE") return false;
      if (filtre === "NON_PRISES" && d.priseEnCharge) return false;
      if (q === "") return true;
      return (
        d.reference.toLowerCase().includes(q) ||
        d.objet.toLowerCase().includes(q) ||
        d.clientNom.toLowerCase().includes(q) ||
        d.commercialNom.toLowerCase().includes(q)
      );
    });
  }, [file, filtre, recherche]);

  const entete = (
    <div className="page-head">
      <div>
        <h1>{t("cp.bienvenue", { nom: utilisateur?.nomComplet ?? "" })}</h1>
        <div className="page-sub">{t("cp.sousTitre")}</div>
      </div>
      <Link className="btn btn-primary" to="/cotations">
        {t("cp.ouvrirFile")}
      </Link>
    </div>
  );

  if (erreur) {
    return (
      <>
        {entete}
        <div className="alert alert-error">
          <IconAlert />
          {erreur}
        </div>
      </>
    );
  }

  if (!donnees) {
    return (
      <>
        {entete}
        <div className="card">
          <p className="muted-3" style={{ margin: 0 }}>
            {t("commun.chargementDonnees")}
          </p>
        </div>
      </>
    );
  }

  const { charge } = donnees;

  /* Un délai s'écrit en heures jusqu'à deux jours, en jours ensuite. « 73,4 h »
     ne se compare à rien de ce qu'un chef de projet a en tête. */
  const delai = (heures: number | null) => {
    if (heures === null) return t("cp.sansMesure");
    if (heures < 48) return t("cp.enHeures", { n: nombre(heures) });
    return t("cp.enJours", { n: nombre(Math.round((heures / 24) * 10) / 10) });
  };

  const FILTRES: { cle: Filtre; libelle: string; compte: number }[] = [
    { cle: "TOUTES", libelle: t("cp.filtreToutes"), compte: file.length },
    { cle: "RETARD", libelle: t("cp.filtreRetard"), compte: file.filter((d) => d.enRetard).length },
    {
      cle: "URGENTES",
      libelle: t("cp.filtreUrgentes"),
      compte: file.filter((d) => d.urgence === "HAUTE" || d.urgence === "CRITIQUE").length,
    },
    {
      cle: "NON_PRISES",
      libelle: t("cp.filtreNonPrises"),
      compte: file.filter((d) => !d.priseEnCharge).length,
    },
  ];

  return (
    <>
      {entete}

      {/* Trois compteurs, pas quatre : le taux de tenue des délais est un
          bilan, il ne dit pas quoi ouvrir ce matin. */}
      <Encarts
        encarts={[
          {
            cle: "non-traitees",
            /* Ambre et non rouge : ces dossiers ne sont pas en faute, ils
               attendent. Le rouge est réservé au retard effectif, et deux
               cartes rouges côte à côte ne hiérarchisent plus rien. */
            ton: "ambre",
            label: t("cp.nonTraitees"),
            /* Prises en charge ou non : dans les deux cas la cotation n'est
               pas rendue, et le travail reste à faire. Les compter séparément
               donnait deux chiffres pour un seul état, et aucun des deux ne
               répondait à « combien me reste-t-il ». La distinction survit
               dans la note et dans la file, où elle dit si quelqu'un s'en
               occupe déjà. */
            valeur: nombre(charge.aPrendreEnCharge + charge.enTraitement),
            note:
              charge.enTraitement > 0
                ? t("cp.nonTraiteesNote", { n: nombre(charge.enTraitement) })
                : charge.plusLongueAttenteH === null
                  ? t("cp.aucuneAttente")
                  : t("cp.attenteNote", { valeur: delai(charge.plusLongueAttenteH) }),
            icone: IconInbox,
          },
          {
            cle: "traitees",
            ton: "vert",
            label: t("cp.traitees"),
            valeur: nombre(charge.transmises),
            /* Rendues mais pas encore confirmées reçues : elles ne lui
               demandent plus de travail et restent dans le circuit. Les dire
               terminées masquerait l'angle mort qui a motivé le module. */
            note: charge.transmises === 0 ? t("cp.aucuneTraitee") : t("cp.traiteesNote"),
            icone: IconCheck,
          },
          {
            cle: "retard",
            ton: charge.enRetard > 0 ? "rouge" : "neutre",
            label: t("cp.enRetard"),
            valeur: nombre(charge.enRetard),
            note: charge.enRetard === 0 ? t("cp.aucunRetard") : t("cp.retardNoteCourte"),
            icone: IconAlert,
          },
        ]}
      />

      <div className="table-card">
        <div className="card-head">
          <div>
            <div className="card-title">{t("cp.fileTitre")}</div>
            <div className="card-sub">{t("cp.fileSousTitre")}</div>
          </div>
          <Link className="btn btn-ghost" to="/cotations">
            {t("cp.ouvrirFile")}
          </Link>
        </div>

        {file.length > 0 && (
          <div className="cp-barre">
            <div className="cp-recherche">
              <IconSearch size={15} />
              <input
                type="search"
                value={recherche}
                onChange={(e) => setRecherche(e.target.value)}
                placeholder={t("cp.rechercher")}
                aria-label={t("cp.rechercher")}
              />
            </div>
            {/* Les filtres portent leur compte : un filtre qui mène à une liste
                vide se voit avant d'être cliqué. */}
            <div className="cp-filtres">
              {FILTRES.map((f) => (
                <button
                  key={f.cle}
                  type="button"
                  className={`cp-filtre${filtre === f.cle ? " actif" : ""}`}
                  onClick={() => setFiltre(f.cle)}
                  aria-pressed={filtre === f.cle}
                  disabled={f.compte === 0 && f.cle !== "TOUTES"}
                >
                  {f.libelle}
                  <span className="cp-filtre-compte">{nombre(f.compte)}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {file.length === 0 ? (
          <div className="empty">
            <div className="empty-icon">
              <IconCheck />
            </div>
            <div className="empty-title">{t("cp.fileVideTitre")}</div>
            <p className="empty-text" style={{ margin: 0 }}>
              {t("cp.fileVideTexte")}
            </p>
          </div>
        ) : visibles.length === 0 ? (
          <p className="suivi-vide">{t("cp.aucunResultat")}</p>
        ) : (
          <ul className="cp-file">
            {visibles.map((d) => (
              <li key={d.id} className={`cp-demande${d.enRetard ? " en-retard" : ""}`}>
                {/* Toute la ligne est le lien : viser la référence seule
                    obligeait à une précision inutile sur une liste qu'on
                    parcourt du regard. Il mène à la file ouverte sur le
                    dossier, car ouvrir n'est pas prendre en charge. */}
                <Link className="cp-demande-lien" to={`/cotations?demande=${d.id}`}>
                  <span className="cp-ref">{d.reference}</span>

                  <span className="cp-objet">
                    <span className="cp-objet-nom">{d.objet}</span>
                    <span className="cp-objet-sous">
                      {t("cp.pourClient", { client: d.clientNom, commercial: d.commercialNom })}
                    </span>
                  </span>

                  <span className="cp-dates">
                    <span className="cp-date-ligne">
                      <span className="cp-date-cle">{t("cp.recueLe")}</span>
                      {date(d.soumiseLe)}
                    </span>
                    <span className="cp-date-ligne">
                      <span className="cp-date-cle">{t("cp.attendueLe")}</span>
                      <span className={d.enRetard ? "cot-retard" : undefined}>
                        {date(d.echeanceLe)}
                      </span>
                    </span>
                  </span>

                  <span className="cp-etat">
                    {/* Le retard d'abord : c'est un fait, pas un degré. Le
                        niveau d'urgence n'a de sens que tant que l'échéance
                        est devant soi. */}
                    {d.enRetard ? (
                      <span className="pill pill-urg-critique">
                        {t("cp.retardDe", { n: nombre(Math.abs(d.joursRestants)) })}
                      </span>
                    ) : (
                      d.urgence && (
                        <span className={`pill pill-urg-${d.urgence.toLowerCase()}`}>
                          {t(`cot.urgence.${d.urgence}` as CleTraduction)}
                        </span>
                      )
                    )}
                    {!d.priseEnCharge && (
                      <span className="cp-non-prise" title={t("cp.nonPriseInfo")}>
                        <IconClock size={13} />
                        {t("cp.nonPrise")}
                      </span>
                    )}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}

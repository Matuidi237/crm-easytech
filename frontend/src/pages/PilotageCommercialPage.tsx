import { Suspense, lazy, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { PilotageCommercial, fetchPilotageCommercial } from "../api";
import { useAuth } from "../AuthContext";
import { useLangue } from "../i18n";
import Encarts from "../components/Encarts";

/* Les tracés du continent pèsent cent quarante kilo-octets, et seul le
   responsable commercial les regarde. Chargés à la demande, ils sortent du
   paquet que tous les autres rôles téléchargent à l'ouverture. */
const CarteAfrique = lazy(() => import("../components/CarteAfrique"));
import { IconAlert, IconAward, IconClose, IconTrend, IconUsers } from "../components/Icons";

/** Ce qu'une fenêtre peut détailler depuis un encart. */
type Fenetre = "portefeuille" | "produits";

/**
 * Tableau de bord du responsable commercial.
 *
 * Il encadre les commerciaux de tous les pays du groupe, fixe leurs objectifs
 * et répond de la trajectoire. Son écran n'est donc pas celui du directeur
 * général : celui-là constate, celui-ci agit.
 *
 * Trois chiffres en tête, pas davantage : ce que le groupe a vendu, le
 * portefeuille dont il dispose, et à quel point ce chiffre tient sur une
 * poignée de comptes. Les deux derniers s'ouvrent, parce qu'un chiffre
 * d'ensemble ne dit pas où agir tant qu'on ne peut pas le décomposer.
 */
export default function PilotageCommercialPage() {
  const { t, nombre, montant, montantCompact, date, rang } = useLangue();
  const { utilisateur } = useAuth();
  const [donnees, setDonnees] = useState<PilotageCommercial | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [fenetre, setFenetre] = useState<Fenetre | null>(null);
  const [paysSurvole, setPaysSurvole] = useState<string | null>(null);
  const navigate = useNavigate();

  useEffect(() => {
    fetchPilotageCommercial()
      .then(setDonnees)
      .catch((e) => setErreur(e.message));
  }, []);

  /* Échap referme la fenêtre ouverte : c'est le réflexe de tout le monde, et
     ne pas y répondre donne l'impression d'être coincé. */
  useEffect(() => {
    if (fenetre === null) return;
    function auClavier(e: KeyboardEvent) {
      if (e.key === "Escape") setFenetre(null);
    }
    window.addEventListener("keydown", auClavier);
    return () => window.removeEventListener("keydown", auClavier);
  }, [fenetre]);


  const entete = (
    <div className="page-head">
      <div>
        <h1>{t("rc.bienvenue", { nom: utilisateur?.nomComplet ?? "" })}</h1>
        <div className="page-sub">{t("rc.sousTitre")}</div>
      </div>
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

  const { objectif, mois, pipeline, portefeuille, produits, carte } = donnees;

  /* Les trois commerciaux qui rapportent le plus, benefice en main. Classe
     ici et non au serveur : la liste complete descend deja dans la charge
     utile, et un second classement cote serveur se serait decorrele du
     premier au premier changement de perimetre. */
  const topVendeurs = [...donnees.commerciaux]
    .filter((c) => c.benefice > 0)
    .sort((a, b) => b.benefice - a.benefice)
    .slice(0, 3);

  /* Dans les temps si le réalisé suit au moins le temps consommé. C'est la
     seule lecture honnête d'un taux d'avancement : 93 % au mois de mars n'est
     pas la même nouvelle qu'en décembre. */
  const dansLesTemps = (objectif.atteintePct ?? 0) >= objectif.partEcoulee;

  return (
    <>
      {entete}

      {/* Quatre cartes : ce que l'equipe a vendu, de quel portefeuille elle
          dispose, ce qui rapporte et qui rapporte. Les deux premieres portent
          un chiffre, les deux dernieres un classement : un total de benefices
          ne dit pas ou agir, trois noms oui. */}
      <Encarts
        encarts={[
          {
            cle: "ca",
            ton: "bleu",
            label: t("rc.caAnnee", { annee: objectif.annee }),
            valeur: montantCompact(objectif.realise),
            titre: montant(objectif.realise),
            /* L'objectif sous le chiffre et le taux d'atteinte en pastille :
               c'est la question qu'il pose en ouvrant l'ecran, elle n'a plus a
               etre lue sur une ligne grise plus bas. */
            note:
              objectif.cible === null
                ? t("rc.sansObjectifGroupe")
                : t("rc.objectifDe", { cible: montantCompact(objectif.cible) }),
            puce:
              objectif.atteintePct === null
                ? undefined
                : {
                    texte: `${nombre(objectif.atteintePct)}%`,
                    /* Juge par rapport au temps ecoule, et non a cent pour
                       cent : en mars, trente pour cent de l'objectif est une
                       bonne nouvelle, et un rouge mecanique jusqu'en decembre
                       n'aurait plus rien signale. */
                    ton: dansLesTemps ? "vert" : "ambre",
                    titre: t("co.tempsEcouleSeuil", {
                      pct: objectif.partEcoulee,
                    }),
                  },
            icone: IconTrend,
          },
          {
            cle: "portefeuille",
            ton: "neutre",
            label: t("rc.portefeuille"),
            valeur: nombre(portefeuille.total),
            note: t("rc.portefeuilleNote", {
              n: nombre(portefeuille.parPays.length),
            }),
            icone: IconUsers,
            onClick: () => setFenetre("portefeuille"),
            apres: <span className="encart-invite">{t("rc.voirParPays")}</span>,
          },
          {
            cle: "produits",
            ton: "vert",
            label: t("rc.topProduits"),
            icone: IconAward,
            /* Pas de chiffre unique : le total des benefices ne dirait pas
               quoi pousser, et le premier de la liste redirait la ligne qui
               suit. La carte est son classement. */
            note: produits.tete.length === 0 ? t("rc.sansChiffreNote") : undefined,
            onClick: produits.tete.length === 0 ? undefined : () => setFenetre("produits"),
            apres:
              produits.tete.length === 0 ? undefined : (
                <span className="encart-rang encart-rang-seul">
                  {produits.tete.slice(0, 3).map((p, i) => (
                    <span className="encart-rang-ligne" key={p.produit}>
                      <span className="encart-rang-place">{rang(i + 1)}</span>
                      <span className="encart-rang-nom" title={p.produit}>
                        {p.produit}
                      </span>
                      <span className="encart-rang-part" title={montant(p.benefice)}>
                        {montantCompact(p.benefice)}
                      </span>
                    </span>
                  ))}
                  <span className="encart-invite">{t("rc.voirTopProduits")}</span>
                </span>
              ),
          },
          {
            cle: "topVendeurs",
            ton: "ambre",
            label: t("rc.topVendeurs"),
            icone: IconUsers,
            /* Aucun clic : le classement complet est le tableau juste en
               dessous, et ouvrir une fenetre pour y retrouver les memes noms
               ferait croire a deux listes differentes. */
            note: topVendeurs.length === 0 ? t("rc.sansChiffreNote") : undefined,
            apres:
              topVendeurs.length === 0 ? undefined : (
                <span className="encart-rang encart-rang-seul">
                  {topVendeurs.map((c, i) => (
                    <span className="encart-rang-ligne" key={c.id}>
                      <span className="encart-rang-place">{rang(i + 1)}</span>
                      <span className="encart-rang-nom" title={c.nomComplet}>
                        {c.nomComplet}
                      </span>
                      <span className="encart-rang-part" title={montant(c.benefice)}>
                        {montantCompact(c.benefice)}
                      </span>
                    </span>
                  ))}
                </span>
              ),
          },
        ]}
      />

      {/* La trajectoire sur une ligne d'appui. Elle reste la question du
          matin, mais en encart elle aurait eu le meme poids que les trois
          chiffres au-dessus, alors qu'elle les commente. */}
      <p className="rc-appui">
        {/* Le taux d'atteinte est monte dans l'encart ; ne reste ici que ce
            qui le qualifie. Le verdict en toutes lettres plutot qu'une
            pastille verte seule : la couleur ne porte jamais l'information. */}
        {objectif.cible !== null && (
          <>
            <span className={`etat ${dansLesTemps ? "etat-bon" : "etat-alerte"}`}>
              {dansLesTemps ? t("ag.etat.en-ligne") : t("ag.etat.en-retard")}
            </span>
            <span className="rc-appui-sep">·</span>
          </>
        )}
        <span>{t("co.tempsEcouleSeuil", { pct: objectif.partEcoulee })}</span>
        <span className="rc-appui-sep">·</span>
        <span>
          {t("rc.pipelinePondere")}
          <strong title={montant(pipeline.pondere)}>{montantCompact(pipeline.pondere)}</strong>
        </span>
      </p>

      {/* La carte avant le tableau : « ou sommes-nous » precede « qui vend
          quoi », et le gris des pays absents dit ce que huit lignes de
          tableau ne disent pas, l'etendue de ce qui reste a prendre. */}
      <div className="table-card rc-carte-bloc">
        <div className="card-head">
          <div>
            <div className="card-title">{t("rc.carteTitre")}</div>
            <div className="card-sub">{t("rc.carteSousTitre", { n: nombre(carte.length) })}</div>
          </div>
        </div>

        <Suspense
          fallback={<p className="carte-attente muted-3">{t("commun.chargementDonnees")}</p>}
        >
          <CarteAfrique
            marches={carte}
            titre={t("rc.carteTitre")}
            selection={paysSurvole}
            onSurvol={(m) => setPaysSurvole(m?.iso ?? null)}
            onChoix={(m) => navigate(`/equipes/pays/${m.iso}`)}
            chiffreDe={(m) =>
              m.ca === 0
                ? { texte: t("rc.aucuneVente"), muet: true }
                : { texte: montantCompact(m.ca), titre: montant(m.ca) }
            }
            bulleDe={(m) => (
              <>
                <strong className="carte-bulle-nom">{m.nom}</strong>
                <span className="carte-bulle-ligne">
                  <span>{t("rc.colCa")}</span>
                  <strong title={montant(m.ca)}>
                    {m.ca === 0 ? t("rc.aucuneVente") : montantCompact(m.ca)}
                  </strong>
                </span>
                <span className="carte-bulle-ligne">
                  <span>{t("rc.colBenefice")}</span>
                  <strong title={montant(m.benefice)}>
                    {m.benefice === 0 ? "-" : montantCompact(m.benefice)}
                  </strong>
                </span>
                <span className="carte-bulle-ligne">
                  <span>{t("rc.colClients")}</span>
                  <strong>{nombre(m.clients)}</strong>
                </span>
                <span className="carte-bulle-ligne">
                  <span>{t("rc.colCommercial")}</span>
                  <strong>{nombre(m.nbCommerciaux)}</strong>
                </span>
                <span className="carte-bulle-invite">{t("rc.carteInvite")}</span>
              </>
            )}
          />
        </Suspense>
      </div>

      {fenetre !== null && (
        <div className="modal-backdrop" onClick={() => setFenetre(null)} role="presentation">
          <div
            className="modal modal-forme rc-fenetre"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="rc-fenetre-titre"
          >
            <header className="modal-forme-tete">
              <div>
                <h3 id="rc-fenetre-titre">
                  {fenetre === "portefeuille" ? t("rc.fPortefeuilleTitre") : t("rc.fProduitsTitre")}
                </h3>
                <p className="modal-sub">
                  {fenetre === "portefeuille"
                    ? t("rc.fPortefeuilleSous", {
                        n: nombre(portefeuille.total),
                      })
                    : t("rc.fProduitsSous", {
                        n: nombre(produits.tete.length),
                        total: nombre(produits.nbProduits),
                      })}
                </p>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setFenetre(null)}
                aria-label={t("commun.fermer")}
                title={t("commun.fermer")}
              >
                <IconClose size={16} />
              </button>
            </header>

            <div className="modal-forme-corps">
              {/* Quatre colonnes ne tiennent pas dans la largeur d'un
                  telephone : sans ce defilement, la part des clients tombait
                  hors de l'ecran sans aucun moyen de l'atteindre. */}
              <div className="table-scroll">
                <table className="table-nue">
                  <thead>
                    <tr>
                      <th>{fenetre === "portefeuille" ? t("rc.colPays") : t("rc.colProduit")}</th>
                      {fenetre === "portefeuille" ? (
                        <th className="num">{t("rc.colClients")}</th>
                      ) : (
                        <th className="num">{t("rc.colVentes")}</th>
                      )}
                      <th className="num">{t("rc.colCa")}</th>
                      {fenetre === "produits" && <th className="num">{t("rc.colBenefice")}</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {fenetre === "portefeuille"
                      ? portefeuille.parPays.map((p) => (
                          <tr key={p.pays ?? "sans"}>
                            <td className="td-strong">
                              {p.pays ?? <span className="muted-3">{t("rc.paysInconnu")}</span>}
                            </td>
                            <td className="num">{nombre(p.clients)}</td>
                            <td className="num" title={montant(p.ca)}>
                              {p.ca === 0 ? (
                                <span className="muted-3">-</span>
                              ) : (
                                montantCompact(p.ca)
                              )}
                            </td>
                          </tr>
                        ))
                      : produits.tete.map((p, i) => (
                          <tr key={p.produit}>
                            <td className="td-strong">
                              <span className="rc-place">{rang(i + 1)}</span>
                              {p.produit}
                            </td>
                            <td className="num">
                              {nombre(p.nbVentes)}
                              {/* Ce qui manque au calcul se dit a cote du
                                nombre de ventes : un benefice etabli sur la
                                moitie des lignes ne se lit pas comme un
                                benefice etabli sur toutes. */}
                              {p.nbSansCout > 0 && (
                                <span className="muted-3" title={t("rc.sansCoutInfo")}>
                                  {" "}
                                  (
                                  {t("rc.sansCoutCourt", {
                                    n: nombre(p.nbSansCout),
                                  })}
                                  )
                                </span>
                              )}
                            </td>
                            <td className="num" title={montant(p.ca)}>
                              {montantCompact(p.ca)}
                            </td>
                            <td className="num" title={montant(p.benefice)}>
                              {montantCompact(p.benefice)}
                            </td>
                          </tr>
                        ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Le renvoi suit la fenetre : la liste des clients repondait a la
                question du portefeuille, pas a celle des produits, dont la
                suite se lit dans les commandes. */}
            <div className="modal-forme-pied">
              <Link
                className="btn btn-ghost"
                to={fenetre === "portefeuille" ? "/clients" : "/ventes"}
              >
                {fenetre === "portefeuille" ? t("rc.voirClients") : t("rc.voirVentes")}
              </Link>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

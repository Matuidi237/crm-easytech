import { useMemo } from "react";
import type { VenteCommercial } from "../api";
import { useLangue, type CleTraduction } from "../i18n";
import { IconCheck, IconEdit, IconPlus, IconTrash } from "./Icons";

/**
 * Les ventes d'un commercial, groupées par mois.
 *
 * Un tableau de quarante lignes identiques ne dit rien : ni quand l'activité a
 * eu lieu, ni ce qui mérite d'être regardé. Le groupement par mois rend la
 * chronologie lisible, et l'en-tête de chaque mois porte son total, qui est le
 * chiffre qu'on vient chercher.
 *
 * Trois choses sont mises en avant, les autres reculent :
 *   - le client, qui identifie la ligne mieux qu'une référence ;
 *   - le montant, qui est la raison d'être de l'enregistrement ;
 *   - le bénéfice, et surtout son absence, écrite « à chiffrer » et non zéro.
 * La référence, la quantité et la commission restent lisibles mais pâles : on
 * les consulte, on ne les balaie pas.
 *
 * Une ligne déjà commissionnée ne se corrige plus : le bouton disparaît et une
 * pastille dit pourquoi, plutôt que de laisser découvrir le refus au moment
 * d'enregistrer.
 */
export default function HistoriqueVentes({
  ventes,
  onEditer,
  onAjouterLigne,
  onRetirerLigne,
}: {
  ventes: VenteCommercial[];
  onEditer: (vente: VenteCommercial) => void;
  /** Ouvre la saisie d'une ligne de plus sur la commande de cette ligne. */
  onAjouterLigne: (vente: VenteCommercial) => void;
  /** « seule » dit que la commande n'a qu'une ligne : la retirer l'efface. */
  onRetirerLigne: (vente: VenteCommercial, seule: boolean) => void;
}) {
  const { t, nombre, montant, montantCompact, date, locale } = useLangue();

  /* Deux niveaux : le mois, puis la COMMANDE.
     Une commande est un document Zoho, et il porte jusqu'à cinquante lignes.
     Les afficher à plat obligeait à reconstituer de tête ce qu'un seul
     document contenait, et à additionner soi-même pour savoir ce que le
     client avait commandé ce jour-là. Il n'y a pas d'entité « commande » en
     base, exprès : les lignes d'un même document partagent leur référence, ce
     qui suffit à les regrouper. C'est déjà ainsi que l'écran de saisie les
     présente au commercial.

     Les ventes arrivent déjà triées, on conserve donc l'ordre d'apparition. */
  const mois = useMemo(() => {
    const parMois = new Map<string, VenteCommercial[]>();
    for (const v of ventes) {
      const cle = v.dateVente.slice(0, 7);
      if (!parMois.has(cle)) parMois.set(cle, []);
      parMois.get(cle)!.push(v);
    }

    return [...parMois.entries()].map(([cle, lignesDuMois]) => {
      const parCommande = new Map<string, VenteCommercial[]>();
      for (const v of lignesDuMois) {
        /* Sans référence, la ligne est sa propre commande : regrouper tous les
           orphelins ensemble inventerait un document qui n'existe pas. */
        const ref = v.referenceCommande ?? `sans:${v.id}`;
        if (!parCommande.has(ref)) parCommande.set(ref, []);
        parCommande.get(ref)!.push(v);
      }

      return {
        cle,
        libelle: new Date(`${cle}-01T00:00:00`).toLocaleDateString(locale, {
          month: "long",
          year: "numeric",
        }),
        commandes: [...parCommande.entries()].map(([ref, lignes]) => ({
          cle: ref,
          reference: lignes[0].referenceCommande ?? null,
          clientNom: lignes[0].clientNom,
          dateVente: lignes[0].dateVente,
          lignes,
          total: lignes.reduce((s, v) => s + v.montant, 0),
        })),
        nbLignes: lignesDuMois.length,
        total: lignesDuMois.reduce((s, v) => s + v.montant, 0),
        aChiffrer: lignesDuMois.filter((v) => v.benefice === null).length,
      };
    });
  }, [ventes, locale]);

  return (
    <div className="hv">
      {mois.map((m) => (
        <section className="hv-mois" key={m.cle}>
          {/* L'en-tête du mois porte son total : c'est le seul chiffre qu'on
              cherche en parcourant un historique, et l'additionner de tête
              ligne à ligne était la seule façon de l'obtenir. */}
          <header className="hv-tete">
            <span className="hv-tete-nom">{m.libelle}</span>
            <span className="hv-tete-compte">{nombre(m.nbLignes)}</span>
            <span className="hv-tete-total" title={montant(m.total)}>
              {montantCompact(m.total)}
            </span>
            {m.aChiffrer > 0 && (
              <span className="hv-tete-alerte" title={t("rc.sansCoutInfo")}>
                {t("rc.sansCoutCourt", { n: nombre(m.aChiffrer) })}
              </span>
            )}
          </header>

          <div className="hv-colonnes" aria-hidden>
            <span>{t("fc.colClient")}</span>
            <span>{t("fc.colProduit")}</span>
            <span className="num">{t("fc.colQuantite")}</span>
            <span className="num">{t("fc.colMontant")}</span>
            <span className="num">{t("fc.colBenefice")}</span>
            <span className="num">{t("fc.colCommission")}</span>
            <span />
          </div>

          {m.commandes.map((cmd) => (
            <div className="hv-commande" key={cmd.cle}>
              {/* L'en-tête n'apparaît que pour une commande à plusieurs
                  lignes. Au-dessus d'une ligne unique, il répéterait le client
                  et le total juste en dessous, et ajouterait un niveau de
                  lecture pour rien. */}
              {cmd.lignes.length > 1 && (
                <div className="hv-commande-tete">
                  <span className="hv-commande-client">{cmd.clientNom}</span>
                  {cmd.reference && <span className="hv-commande-ref">{cmd.reference}</span>}
                  <span className="hv-commande-date">{date(cmd.dateVente)}</span>
                  <span className="hv-commande-compte">
                    {t("hv.nLignes", { n: nombre(cmd.lignes.length) })}
                  </span>
                  <span className="hv-commande-total" title={montant(cmd.total)}>
                    {montantCompact(cmd.total)}
                  </span>
                  <button
                    type="button"
                    className="hv-ajouter"
                    onClick={() => onAjouterLigne(cmd.lignes[0])}
                  >
                    <IconPlus size={14} />
                    {t("hv.ajouterLigne")}
                  </button>
                </div>
              )}

              <ul className={`hv-lignes${cmd.lignes.length > 1 ? " hv-lignes-groupees" : ""}`}>
                {cmd.lignes.map((v, i) => {
                  const verrouillee = Boolean(v.commissionVerseeLe);
                  const seule = cmd.lignes.length === 1;
                  return (
                    <li className="hv-ligne" key={v.id}>
                      {/* Dans une commande groupée, le client, la référence et
                          la date sont déjà en tête : répéter le produit ici
                          l'écrivait deux fois sur la même ligne. Reste un
                          repère de rang, qui situe la ligne dans le document
                          sans rien redire. */}
                      <span className="hv-client">
                        {seule ? (
                          <>
                            <span className="hv-client-nom">{v.clientNom}</span>
                            <span className="hv-sous">
                              {date(v.dateVente)}
                              {v.referenceCommande ? ` · ${v.referenceCommande}` : ""}
                            </span>
                          </>
                        ) : (
                          <span className="hv-rang">{t("hv.ligneN", { n: nombre(i + 1) })}</span>
                        )}
                      </span>

                      <span className="hv-produit">
                    <span className="hv-produit-nom">{v.produit}</span>
                    {v.nature && (
                      <span className={`hv-nature hv-nature-${v.nature.toLowerCase()}`}>
                        {t(`nature.${v.nature}` as CleTraduction)}
                      </span>
                    )}
                  </span>

                  <span className="num hv-qte">{nombre(v.quantite)}</span>

                  <span className="num hv-montant" title={montant(v.montant)}>
                    {montantCompact(v.montant)}
                  </span>

                  {/* Null quand la direction n'a pas renseigné le prix d'achat.
                      On l'écrit : un zéro se lirait comme une vente sans marge,
                      ce qui est une information, alors qu'on n'en a aucune. */}
                  <span className="num hv-benefice">
                    {v.benefice === null ? (
                      <span className="hv-pastille hv-pastille-attente">{t("ve.aChiffrer")}</span>
                    ) : (
                      <span
                        className={`hv-pastille ${
                          v.benefice >= 0 ? "hv-pastille-positif" : "hv-pastille-negatif"
                        }`}
                        title={montant(v.benefice)}
                      >
                        {v.benefice >= 0 ? "+" : ""}
                        {montantCompact(v.benefice)}
                      </span>
                    )}
                  </span>

                  <span className="num hv-commission" title={montant(v.commission)}>
                    {montantCompact(v.commission)}
                  </span>

                  <span className="hv-action">
                    {verrouillee ? (
                      /* Une icône et non le mot « Commission versée » : la
                         colonne fait trente-six pixels, le texte s'y pliait à
                         la verticale. L'infobulle porte l'explication, et
                         l'intitulé reste lisible par un lecteur d'écran. */
                      <span className="hv-verrou" title={t("hv.verrouInfo")}>
                        <IconCheck size={15} />
                        <span className="sr-only">{t("hv.verrou")}</span>
                      </span>
                    ) : (
                      /* Visibles au survol seulement, comme la rangée
                         d'actions d'une liste de tâches : une colonne de
                         boutons tirerait l'œil plus que les chiffres qu'elle
                         accompagne. */
                      <>
                        {/* Sur une commande d'une seule ligne, l'ajout est ici :
                            elle n'a pas d'en-tête pour le porter. */}
                        {seule && v.referenceCommande && (
                          <button
                            type="button"
                            className="hv-editer"
                            onClick={() => onAjouterLigne(v)}
                            aria-label={t("hv.ajouterLigne")}
                            title={t("hv.ajouterLigne")}
                          >
                            <IconPlus size={15} />
                          </button>
                        )}
                        <button
                          type="button"
                          className="hv-editer"
                          onClick={() => onEditer(v)}
                          aria-label={t("hv.corrigerLigne", { produit: v.produit })}
                          title={t("hv.corriger")}
                        >
                          <IconEdit size={15} />
                        </button>
                        <button
                          type="button"
                          className="hv-editer hv-retirer"
                          onClick={() => onRetirerLigne(v, seule)}
                          aria-label={t("hv.retirerLigne", { produit: v.produit })}
                          title={t("hv.retirerLigne", { produit: v.produit })}
                        >
                          <IconTrash size={15} />
                        </button>
                      </>
                        )}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}

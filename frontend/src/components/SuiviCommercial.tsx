import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import {
  PERIODES,
  PeriodeObjectif,
  StatutCotation,
  SuiviCommercial as Suivi,
  enregistrerObjectif,
  fetchSuiviCommercial,
} from "../api";
import { useAuth } from "../AuthContext";
import { bornesDe } from "../periodes";
import BlocDepliable from "./BlocDepliable";
import { useLangue, type CleTraduction } from "../i18n";
import ListeDeroulante from "./ListeDeroulante";
import { IconAlert, IconCheck, IconClose, IconPlus, IconSend } from "./Icons";

/** Date du jour au format attendu par un champ date, dans le fuseau local. */
function aujourdhui() {
  const d = new Date();
  const mois = String(d.getMonth() + 1).padStart(2, "0");
  return `${d.getFullYear()}-${mois}-${String(d.getDate()).padStart(2, "0")}`;
}

/** 540 devient « 09:00 ». */
function heure(minutes: number) {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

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
export default function SuiviCommercial({ id, nom }: { id: string; nom: string }) {
  const { t, nombre, montant, montantCompact, date, locale } = useLangue();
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

  /* Les créneaux arrivent à plat ; l'agenda se lit par journée. */
  const journees = useMemo(() => {
    const parJour = new Map<string, Suivi["agenda"]["creneaux"]>();
    for (const c of suivi?.agenda.creneaux ?? []) {
      const cle = c.jour.slice(0, 10);
      if (!parJour.has(cle)) parJour.set(cle, []);
      parJour.get(cle)!.push(c);
    }
    return [...parJour.entries()];
  }, [suivi]);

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

      {/* --- Objectifs, le seul bloc qu'on modifie ------------------------ */}
      <div className="table-card">
        <div className="card-head">
          <div>
            <div className="card-title">{t("suivi.objectifsTitre")}</div>
            <div className="card-sub">{t("suivi.objectifsSousTitre")}</div>
          </div>
          {peutFixer && !ouvert && (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setOuvert(true)}>
              <IconPlus size={15} />
              {t("suivi.fixer")}
            </button>
          )}
        </div>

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

        {suivi.objectifs.length === 0 ? (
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
        )}
      </div>

      {/* --- Agenda ------------------------------------------------------ */}
      <BlocDepliable
        titre={t("suivi.agendaTitre")}
        sousTitre={t("suivi.agendaSousTitre", {
          debut: date(suivi.agenda.debut),
          fin: date(suivi.agenda.fin),
        })}
        compteur={
          suivi.agenda.creneaux.length === 1
            ? t("suivi.unCreneau")
            : t("suivi.nCreneaux", { n: nombre(suivi.agenda.creneaux.length) })
        }
      >

        {journees.length === 0 ? (
          <p className="suivi-vide">{t("suivi.agendaVide")}</p>
        ) : (
          <ul className="suivi-agenda">
            {journees.map(([jour, creneaux]) => (
              <li key={jour}>
                <span className="suivi-jour">{date(jour)}</span>
                <ul className="suivi-creneaux">
                  {creneaux.map((c) => (
                    <li key={c.id}>
                      <span className="suivi-heure">
                        {heure(c.debutMinutes)} – {heure(c.finMinutes)}
                      </span>
                      <span className="suivi-activite">{c.activite}</span>
                      {c.clientNom && <span className="suivi-sous">{c.clientNom}</span>}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        )}
      </BlocDepliable>

      {/* --- Demandes de cotation ---------------------------------------- */}
      <BlocDepliable
        titre={t("suivi.cotationsTitre")}
        sousTitre={t("suivi.cotationsSousTitre")}
        compteur={
          suivi.cotations.length === 1
            ? t("suivi.uneCotation")
            : t("suivi.nCotations", { n: nombre(suivi.cotations.length) })
        }
      >

        {suivi.cotations.length === 0 ? (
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
        )}
      </BlocDepliable>

      {/* --- Portefeuille ------------------------------------------------ */}
      <BlocDepliable
        titre={t("suivi.portefeuilleTitre")}
        sousTitre={t("suivi.portefeuilleSousTitre2")}
        compteur={
          suivi.portefeuille.total === 1
            ? t("suivi.unClient")
            : t("suivi.nClients", { n: nombre(suivi.portefeuille.total) })
        }
      >

        {suivi.portefeuille.clients.length === 0 ? (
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
        )}
      </BlocDepliable>
    </>
  );
}

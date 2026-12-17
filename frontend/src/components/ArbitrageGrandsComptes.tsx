import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  CandidatGrandCompte,
  GrandCompte,
  MembreEquipeGC,
  MouvementGrandCompte,
  attribuerGrandCompte,
  fetchCandidatsGrandCompte,
  fetchGrandsComptes,
  fetchMouvementsGrandCompte,
  libererGrandCompte,
  prolongerGrandCompte,
  transfererGrandCompte,
  type ErreurArbitrage,
} from "../api";
import { useLangue, type CleTraduction } from "../i18n";
import { IconAlert, IconCheck } from "./Icons";
import { Delai, JaugeCycle, PastilleEtat } from "./GrandCompteEcheance";

/**
 * L'arbitrage des grands comptes.
 *
 * Le responsable ouvre cet écran pour une seule raison : des comptes sont
 * arrivés à échéance sans vente, et il faut trancher. Tout le reste lui est
 * secondaire. Les comptes échus sont donc seuls en tête, suivis de ceux qui
 * vont l'être, et la charge de chaque commercial est rappelée à côté parce
 * qu'on ne transfère pas un compte à quelqu'un qui croule déjà.
 *
 * Trois gestes, et pas un de plus : laisser quatre semaines de plus, confier
 * à un collègue, ou sortir le compte du dispositif.
 */

type Decision = { compte: GrandCompte; geste: "PROLONGER" | "TRANSFERER" | "LIBERER" };

export default function ArbitrageGrandsComptes() {
  const { t, nombre, date, montantCompact } = useLangue();

  const [comptes, setComptes] = useState<GrandCompte[]>([]);
  const [equipe, setEquipe] = useState<MembreEquipeGC[]>([]);
  const [attendu, setAttendu] = useState(10);
  const [charge, setCharge] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [succes, setSucces] = useState<string | null>(null);

  const [decision, setDecision] = useState<Decision | null>(null);
  const [attribution, setAttribution] = useState<MembreEquipeGC | null>(null);
  const [filtre, setFiltre] = useState<"ARBITRAGE" | "BIENTOT" | "TOUS">("ARBITRAGE");

  function recharger() {
    return fetchGrandsComptes()
      .then((r) => {
        setComptes(r.comptes);
        setEquipe(r.equipe);
        setAttendu(r.attendu);
        setErreur(null);
      })
      .catch((e) => setErreur((e as Error).message))
      .finally(() => setCharge(true));
  }
  useEffect(() => {
    recharger();
  }, []);

  const parEtat = useMemo(
    () => ({
      arbitrage: comptes.filter((c) => c.etat === "EN_ARBITRAGE"),
      bientot: comptes.filter((c) => c.etat === "BIENTOT_ECHU"),
      actifs: comptes.filter((c) => c.etat !== "LIBERE"),
    }),
    [comptes]
  );

  const visibles =
    filtre === "ARBITRAGE" ? parEtat.arbitrage : filtre === "BIENTOT" ? parEtat.bientot : parEtat.actifs;

  if (erreur && !charge) {
    return (
      <div className="alert alert-error">
        <IconAlert /> {erreur}
      </div>
    );
  }

  return (
    <>
      {succes && (
        <div className="alert alert-success">
          <IconCheck /> {succes}
        </div>
      )}
      {erreur && charge && (
        <div className="alert alert-error">
          <IconAlert /> {erreur}
        </div>
      )}

      <div className="segmente gc-segmente">
        <button className={filtre === "ARBITRAGE" ? "on" : ""} onClick={() => setFiltre("ARBITRAGE")}>
          {t("gc.filtreArbitrage")} ({nombre(parEtat.arbitrage.length)})
        </button>
        <button className={filtre === "BIENTOT" ? "on" : ""} onClick={() => setFiltre("BIENTOT")}>
          {t("gc.filtreBientot")} ({nombre(parEtat.bientot.length)})
        </button>
        <button className={filtre === "TOUS" ? "on" : ""} onClick={() => setFiltre("TOUS")}>
          {t("gc.filtreTous")} ({nombre(parEtat.actifs.length)})
        </button>
      </div>

      {visibles.length === 0 ? (
        <div className="empty">
          <div className="empty-title">
            {filtre === "ARBITRAGE" ? t("gc.rienAArbitrerTitre") : t("gc.listeVideTitre")}
          </div>
          <p className="empty-text">
            {filtre === "ARBITRAGE" ? t("gc.rienAArbitrerTexte") : t("gc.listeVideTexte")}
          </p>
        </div>
      ) : (
        <div className="table-scroll">
          <table className="gc-table">
            <thead>
              <tr>
                <th>{t("gc.colCompte")}</th>
                <th>{t("gc.colTitulaire")}</th>
                <th>{t("gc.colCycle")}</th>
                <th>{t("gc.colDerniereVente")}</th>
                <th className="col-actions">{t("gc.colDecision")}</th>
              </tr>
            </thead>
            <tbody>
              {visibles.map((c) => (
                <tr key={c.id} className={c.etat === "EN_ARBITRAGE" ? "gc-ligne-echue" : ""}>
                  <td className="td-main">
                    <Link to={`/clients/portefeuille?recherche=${encodeURIComponent(c.client.nom)}`} className="td-strong">
                      {c.client.nom}
                    </Link>
                    <div className="gc-meta">
                      {[c.client.ville, c.client.pays, c.client.secteurActivite].filter(Boolean).join(" · ")}
                      {c.client.chiffreAffaires
                        ? ` · ${montantCompact(Number(c.client.chiffreAffaires))}`
                        : ""}
                    </div>
                  </td>
                  <td data-label={t("gc.colTitulaire")}>{c.titulaireNom ?? <span className="muted">-</span>}</td>
                  <td data-label={t("gc.colCycle")} className="gc-col-cycle">
                    <PastilleEtat etat={c.etat} />
                    <Delai etat={c.etat} joursRestants={c.joursRestants} />
                    <JaugeCycle joursRestants={c.joursRestants} dureeJours={90} />
                    {!c.prolongeable && <span className="gc-deja">{t("gc.dejaProlonge")}</span>}
                  </td>
                  <td data-label={t("gc.colDerniereVente")}>
                    {c.relanceParUneVente && c.derniereVente ? (
                      date(c.derniereVente)
                    ) : (
                      <>
                        <span className="gc-sansVente">{t("gc.aucuneVente")}</span>
                        {/* La vente d'avant le cycle est rappelee en sourdine :
                            elle ne compte pas, mais elle dit que le compte a
                            deja achete, ce qui pese dans un arbitrage. */}
                        {c.derniereVente && (
                          <span className="gc-deja">
                            {t("gc.avantCycle", { date: date(c.derniereVente) })}
                          </span>
                        )}
                      </>
                    )}
                  </td>
                  <td className="col-actions">
                    <div className="gc-gestes">
                      <button
                        className="btn btn-ghost btn-sm"
                        disabled={!c.prolongeable}
                        title={c.prolongeable ? undefined : t("gc.dejaProlongeAide")}
                        onClick={() => setDecision({ compte: c, geste: "PROLONGER" })}
                      >
                        {t("gc.prolonger")}
                      </button>
                      <button
                        className="btn btn-primary btn-sm"
                        onClick={() => setDecision({ compte: c, geste: "TRANSFERER" })}
                      >
                        {t("gc.transferer")}
                      </button>
                      <button
                        className="link-action"
                        onClick={() => setDecision({ compte: c, geste: "LIBERER" })}
                      >
                        {t("gc.liberer")}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="gc-repartition">
        <h3>{t("gc.repartitionTitre")}</h3>
        <p className="gc-explication">{t("gc.repartitionTexte")}</p>
      <div className="gc-equipe">
        {equipe.map((m) => (
          <button
            key={m.id}
            type="button"
            className="gc-membre"
            onClick={() => setAttribution(m)}
            title={t("gc.attribuerA", { nom: m.nomComplet })}
          >
            <div className="gc-membre-tete">
              <span className="gc-membre-nom">{m.nomComplet}</span>
              {m.pays && <span className="gc-membre-pays">{m.pays}</span>}
            </div>
            <div className="gc-membre-chiffres">
              <strong className={m.total < attendu ? "gc-incomplet" : ""}>
                {nombre(m.total)}/{nombre(attendu)}
              </strong>
              {m.enArbitrage > 0 && (
                <span className="gc-pastille gc-echu">{t("gc.nEnArbitrage", { n: m.enArbitrage })}</span>
              )}
              {m.enArbitrage === 0 && m.bientotEchus > 0 && (
                <span className="gc-pastille gc-alerte">{t("gc.nBientot", { n: m.bientotEchus })}</span>
              )}
            </div>
          </button>
        ))}
      </div>
      </div>

      {decision && (
        <DialogueDecision
          decision={decision}
          equipe={equipe}
          attendu={attendu}
          onFerme={() => setDecision(null)}
          onFait={(message) => {
            setDecision(null);
            setSucces(message);
            recharger();
          }}
          onErreur={setErreur}
        />
      )}

      {attribution && (
        <DialogueAttribution
          membre={attribution}
          attendu={attendu}
          onFerme={() => setAttribution(null)}
          onFait={(message) => {
            setAttribution(null);
            setSucces(message);
            recharger();
          }}
        />
      )}
    </>
  );
}

/* ------------------------------------------------------ La décision prise */

function DialogueDecision({
  decision,
  equipe,
  attendu,
  onFerme,
  onFait,
  onErreur,
}: {
  decision: Decision;
  equipe: MembreEquipeGC[];
  attendu: number;
  onFerme: () => void;
  onFait: (message: string) => void;
  onErreur: (m: string) => void;
}) {
  const { t, nombre, date } = useLangue();
  const { compte, geste } = decision;

  const [motif, setMotif] = useState("");
  const [vers, setVers] = useState("");
  const [enCours, setEnCours] = useState(false);
  const [historique, setHistorique] = useState<MouvementGrandCompte[] | null>(null);

  /* L'historique sous les yeux au moment de trancher : un compte déjà
     transféré deux fois ne se traite pas comme un compte neuf. */
  useEffect(() => {
    fetchMouvementsGrandCompte(compte.id).then(setHistorique).catch(() => setHistorique([]));
  }, [compte.id]);

  const destinataires = equipe.filter((m) => m.id !== compte.titulaireId);
  const motifRequis = geste === "TRANSFERER";

  async function valider() {
    if (motifRequis && motif.trim().length < 3) return;
    if (geste === "TRANSFERER" && !vers) return;
    setEnCours(true);
    try {
      if (geste === "PROLONGER") {
        const r = await prolongerGrandCompte(compte.id, motif.trim());
        onFait(t("gc.faitProlonge", { nom: compte.client.nom, date: date(r.prolongeJusquau) }));
      } else if (geste === "TRANSFERER") {
        await transfererGrandCompte(compte.id, vers, motif.trim());
        const nom = destinataires.find((d) => d.id === vers)?.nomComplet ?? "";
        onFait(t("gc.faitTransfere", { nom: compte.client.nom, vers: nom }));
      } else {
        await libererGrandCompte(compte.id, motif.trim());
        onFait(t("gc.faitLibere", { nom: compte.client.nom }));
      }
    } catch (e) {
      onErreur((e as ErreurArbitrage).message);
      onFerme();
    } finally {
      setEnCours(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onFerme}>
      <div className="modal modal-forme" onClick={(e) => e.stopPropagation()}>
        <div className="modal-forme-tete">
          <h3>{t(`gc.titre${geste}` as CleTraduction)}</h3>
          <div className="gc-sous">{compte.client.nom}</div>
        </div>

        <div className="modal-forme-corps">
          <div className="gc-rappel">
            <div>
              <span className="gc-rappel-cle">{t("gc.colTitulaire")}</span>
              <strong>{compte.titulaireNom ?? "-"}</strong>
            </div>
            <div>
              <span className="gc-rappel-cle">{t("gc.echeanceLe")}</span>
              <strong>{compte.echeance ? date(compte.echeance) : "-"}</strong>
            </div>
            <div>
              <span className="gc-rappel-cle">{t("gc.colDerniereVente")}</span>
              <strong>
                {compte.relanceParUneVente && compte.derniereVente
                  ? date(compte.derniereVente)
                  : t("gc.aucuneVente")}
              </strong>
            </div>
          </div>

          <p className="gc-explication">{t(`gc.explique${geste}` as CleTraduction)}</p>

          {geste === "TRANSFERER" && (
            <div className="field">
              <label htmlFor="gc-vers">{t("gc.versQui")}</label>
              <select id="gc-vers" value={vers} onChange={(e) => setVers(e.target.value)}>
                <option value="">{t("gc.choisirCommercial")}</option>
                {destinataires.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.nomComplet}
                    {d.pays ? ` (${d.pays})` : ""} — {nombre(d.total)}/{nombre(attendu)}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="field">
            <label htmlFor="gc-motif">
              {t("gc.motif")}
              {motifRequis ? "" : ` ${t("gc.facultatif")}`}
            </label>
            <textarea
              rows={3}
              value={motif}
              onChange={(e) => setMotif(e.target.value)}
              id="gc-motif"
              placeholder={t(`gc.motifExemple${geste}` as CleTraduction)}
            />
          </div>

          {historique && historique.length > 0 && (
            <div className="gc-historique">
              <h3>{t("gc.historique")}</h3>
              <ul>
                {historique.map((m) => (
                  <li key={m.id}>
                    <span className="gc-histo-date">{date(m.createdAt)}</span>
                    <span className="gc-histo-type">{t(`gc.mouvement.${m.type}` as CleTraduction)}</span>
                    {m.versNom && <span className="gc-histo-qui">{m.versNom}</span>}
                    {m.motif && <span className="gc-histo-motif">{m.motif}</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="modal-forme-pied">
          <button className="btn btn-ghost" onClick={onFerme} disabled={enCours}>
            {t("commun.annuler")}
          </button>
          <button
            className={geste === "LIBERER" ? "btn btn-danger" : "btn btn-primary"}
            onClick={valider}
            disabled={enCours || (motifRequis && motif.trim().length < 3) || (geste === "TRANSFERER" && !vers)}
          >
            {enCours ? t("commun.enregistrement") : t(`gc.confirmer${geste}` as CleTraduction)}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------- Confier un compte de plus */

function DialogueAttribution({
  membre,
  attendu,
  onFerme,
  onFait,
}: {
  membre: MembreEquipeGC;
  attendu: number;
  onFerme: () => void;
  onFait: (message: string) => void;
}) {
  const { t, nombre, montantCompact } = useLangue();
  const [q, setQ] = useState("");
  const [candidats, setCandidats] = useState<CandidatGrandCompte[]>([]);
  const [choisi, setChoisi] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  useEffect(() => {
    // Laisser la frappe se poser avant d'interroger le serveur.
    const minuteur = setTimeout(() => {
      fetchCandidatsGrandCompte(q, membre.id).then(setCandidats).catch(() => setCandidats([]));
    }, 250);
    return () => clearTimeout(minuteur);
  }, [q, membre.id]);

  async function valider() {
    if (!choisi) return;
    setEnCours(true);
    try {
      await attribuerGrandCompte(choisi, membre.id);
      const nom = candidats.find((c) => c.id === choisi)?.nom ?? "";
      onFait(t("gc.faitAttribue", { nom, vers: membre.nomComplet }));
    } catch (e) {
      setErreur((e as ErreurArbitrage).message);
    } finally {
      setEnCours(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onFerme}>
      <div className="modal modal-forme" onClick={(e) => e.stopPropagation()}>
        <div className="modal-forme-tete">
          <h3>{t("gc.attribuerTitre")}</h3>
          <div className="gc-sous">
            {membre.nomComplet} — {nombre(membre.total)}/{nombre(attendu)}
          </div>
        </div>

        <div className="modal-forme-corps">
          {erreur && (
            <div className="alert alert-error">
              <IconAlert /> {erreur}
            </div>
          )}

          <p className="gc-explication">
            {membre.pays ? t("gc.attribuerTerritoire", { pays: membre.pays }) : t("gc.attribuerSansPays")}
          </p>

          <div className="field">
            <label htmlFor="gc-q">{t("gc.chercherClient")}</label>
            <input id="gc-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("gc.chercherExemple")} />
          </div>

          <div className="gc-candidats">
            {candidats.length === 0 ? (
              <p className="muted">{t("gc.aucunCandidat")}</p>
            ) : (
              candidats.map((c) => (
                <label key={c.id} className={`gc-candidat ${choisi === c.id ? "on" : ""}`}>
                  <input
                    type="radio"
                    name="candidat"
                    checked={choisi === c.id}
                    onChange={() => setChoisi(c.id)}
                  />
                  <span className="gc-candidat-nom">{c.nom}</span>
                  <span className="gc-candidat-meta">
                    {[c.ville, c.secteurActivite].filter(Boolean).join(" · ")}
                    {c.chiffreAffaires ? ` · ${montantCompact(Number(c.chiffreAffaires))}` : ""}
                  </span>
                </label>
              ))
            )}
          </div>
        </div>

        <div className="modal-forme-pied">
          <button className="btn btn-ghost" onClick={onFerme} disabled={enCours}>
            {t("commun.annuler")}
          </button>
          <button className="btn btn-primary" onClick={valider} disabled={!choisi || enCours}>
            {enCours ? t("commun.enregistrement") : t("gc.confirmerAttribution")}
          </button>
        </div>
      </div>
    </div>
  );
}


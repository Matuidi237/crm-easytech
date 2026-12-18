import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  AnalyseImport,
  ImportFile,
  LigneAnalysee,
  analyserImport,
  deleteImportFile,
  fetchImportFiles,
  validerImport,
  type ErreurImport,
} from "../api";
import { useAuth } from "../AuthContext";
import { useLangue, type CleTraduction } from "../i18n";
import {
  IconAlert,
  IconArrowRight,
  IconCheck,
  IconImport,
  IconInbox,
  IconTrash,
} from "../components/Icons";

/**
 * Importer un fichier client, sans association de colonnes.
 *
 * L'écran d'avant demandait au commercial de dire à quel champ correspondait
 * chacune de ses colonnes. Il le faisait mal, et surtout il écrivait aveugle :
 * rien ne l'avertissait qu'il créait pour la troisième fois le même client.
 * L'écran d'aujourd'hui ne demande rien et montre tout : ce qui entre, ce qui
 * complète une fiche déjà là, et ce qui n'apporte rien et sera ignoré.
 */

const VERDICTS: { cle: LigneAnalysee["verdict"]; couleur: string }[] = [
  { cle: "NOUVEAU", couleur: "pill-success" },
  { cle: "ENRICHISSEMENT", couleur: "pill-info" },
  { cle: "IDENTIQUE", couleur: "pill-muted" },
  { cle: "DOUBLON_FICHIER", couleur: "pill-warn" },
  { cle: "INCOMPLET", couleur: "pill-danger" },
];

export default function ImportPage() {
  const { t, nombre, dateHeure } = useLangue();
  const { peut } = useAuth();
  /* Le lot ne se retire que vide : ses fiches partiraient en cascade, et la
     base client est centrale. Voir la route DELETE /api/import/:id. */
  const peutRetirerUnLot = peut("clients.supprimer");
  const voitToutLeMonde = peut("clients.voirTous");

  const [analyse, setAnalyse] = useState<AnalyseImport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [succes, setSucces] = useState<string | null>(null);
  const [resultat, setResultat] = useState<{ crees: number; enrichis: number; ignores: number; erreurs: { ligne: number | null; nom: string; message: string }[] } | null>(null);
  const [lecture, setLecture] = useState(false);
  const [ecriture, setEcriture] = useState(false);
  const [drag, setDrag] = useState(false);
  const [avecEnrichissements, setAvecEnrichissements] = useState(true);
  const [filtre, setFiltre] = useState<LigneAnalysee["verdict"] | "TOUS">("TOUS");
  const [files, setFiles] = useState<ImportFile[]>([]);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  /* Le lot dont la suppression est engagee, et le nom retape. Un confirm()
     se clique sans lire : effacer des centaines de fiches demande d'ecrire. */
  const [aDetruire, setADetruire] = useState<ImportFile | null>(null);
  const [nomRetape, setNomRetape] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  function loadFiles() {
    fetchImportFiles().then(setFiles).catch((e) => setError(e.message));
  }
  useEffect(loadFiles, []);

  async function handleFile(file: File) {
    setError(null);
    setResultat(null);
    setAnalyse(null);
    setLecture(true);
    try {
      const a = await analyserImport(file);
      setAnalyse(a);
      setFiltre("TOUS");
    } catch (e) {
      const err = e as ErreurImport;
      // Le serveur renvoie une clé quand il sait pourquoi il refuse.
      setError(err.cle ? t(`import.${err.cle}` as CleTraduction) : err.message);
    } finally {
      setLecture(false);
    }
  }

  async function handleValider() {
    if (!analyse) return;
    setEcriture(true);
    setError(null);
    try {
      const r = await validerImport(analyse.token, avecEnrichissements);
      setResultat(r);
      setAnalyse(null);
      loadFiles();
    } catch (e) {
      const err = e as ErreurImport;
      setError(err.cle === "EXAMEN_EXPIRE" ? t("import.examenExpire") : err.message);
    } finally {
      setEcriture(false);
    }
  }

  /** Un lot vide ne porte aucune fiche : son retrait ne detruit que la trace. */
  async function handleDeleteFile(file: ImportFile) {
    if (!confirm(t("import.confirmerSuppression", { fichier: file.nomFichier }))) return;
    setDeletingId(file.id);
    try {
      await deleteImportFile(file.id);
      setFiles((fs) => fs.filter((f) => f.id !== file.id));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setDeletingId(null);
    }
  }

  /**
   * Le lot et les fiches qu'il a versees.
   *
   * Le nom du fichier doit avoir ete retape a l'identique : c'est lui qui part
   * au serveur et qui l'autorise a emporter les fiches. L'ecran ne peut donc
   * pas detruire par inadvertance ce que la route protege.
   */
  async function detruireAvecFiches() {
    if (!aDetruire || nomRetape.trim() !== aDetruire.nomFichier) return;
    setDeletingId(aDetruire.id);
    try {
      const r = await deleteImportFile(aDetruire.id, aDetruire.nomFichier);
      setFiles((fs) => fs.filter((f) => f.id !== aDetruire.id));
      setSucces(
        t("import.lotDetruit", {
          fichier: aDetruire.nomFichier,
          n: nombre(r.fichesSupprimees),
        })
      );
      setADetruire(null);
      setNomRetape("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setDeletingId(null);
    }
  }

  const lignesVisibles = analyse
    ? analyse.lignes.filter((l) => filtre === "TOUS" || l.verdict === filtre)
    : [];
  const aEcrire = analyse
    ? analyse.resume.nouveaux + (avecEnrichissements ? analyse.resume.enrichissements : 0)
    : 0;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{t("import.titre")}</h1>
          <p className="page-sub">{t("import.sousTitreAuto")}</p>
        </div>
        <div className="row-actions">
          {/* Servi depuis « public », donc pas de route ni de génération à la
              volée : le classeur est fabriqué une fois par
              « node scripts/modele-import.mjs » et versionné avec le reste. */}
          <a
            className="btn btn-ghost"
            href="/modele-clients-easytech.xlsx"
            download
            title={t("import.modeleAide")}
          >
            {t("import.modele")}
          </a>
          <Link className="btn btn-ghost" to="/clients">
            {t("import.voirClients")} <IconArrowRight />
          </Link>
        </div>
      </div>

      {error && (
        <div className="alert alert-error">
          <IconAlert /> {error}
        </div>
      )}

      {succes && (
        <div className="alert alert-success">
          <IconCheck /> {succes}
        </div>
      )}

      {/* ----------------------------------------------------- Dépôt */}
      {!analyse && !resultat && (
        <div className="card">
          <div
            className={`dropzone${drag ? " drag" : ""}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDrag(false);
              const f = e.dataTransfer.files[0];
              if (f) handleFile(f);
            }}
            onClick={() => fileInputRef.current?.click()}
          >
            <div className="dz-icon">
              <IconImport />
            </div>
            <div className="dz-title">
              {lecture ? t("import.lectureEnCours") : t("import.deposer")}
            </div>
            <p className="dz-text">{t("import.formatsAcceptes")}</p>
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.tsv,.xlsx,.xls,.xlsm,.json,.docx,.pdf,.txt"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleFile(f);
                e.target.value = "";
              }}
            />
          </div>
        </div>
      )}

      {/* ------------------------------------------------- Résultat écrit */}
      {resultat && (
        <div className="card">
          <div className="resultat-import">
            <div className="resultat-tete">
              <IconCheck /> <h2>{t("import.termine")}</h2>
            </div>
            <div className="tuiles">
              <div className="tuile">
                <span className="tuile-libelle">{t("import.resCrees")}</span>
                <strong className="tuile-valeur">{nombre(resultat.crees)}</strong>
              </div>
              <div className="tuile">
                <span className="tuile-libelle">{t("import.resEnrichis")}</span>
                <strong className="tuile-valeur">{nombre(resultat.enrichis)}</strong>
              </div>
              <div className="tuile">
                <span className="tuile-libelle">{t("import.resIgnores")}</span>
                <strong className="tuile-valeur">{nombre(resultat.ignores)}</strong>
              </div>
            </div>
            {resultat.erreurs.length > 0 && (
              <div className="alert alert-warn">
                <IconAlert /> {t("import.resErreurs", { n: resultat.erreurs.length })}
              </div>
            )}
            <div className="row-actions">
              <button className="btn btn-primary" onClick={() => setResultat(null)}>
                {t("import.nouvelImport")}
              </button>
              <Link className="btn btn-ghost" to="/clients">
                {t("import.voirClients")}
              </Link>
            </div>
          </div>
        </div>
      )}

      {/* --------------------------------------------------- Analyse */}
      {analyse && (
        <>
          <div className="card">
            <div className="card-head">
              <h2>{analyse.nomFichier}</h2>
              <span className="tag">{analyse.format}</span>
            </div>

            <div className="tuiles">
              <div className="tuile">
                <span className="tuile-libelle">{t("import.vNOUVEAU")}</span>
                <strong className="tuile-valeur">{nombre(analyse.resume.nouveaux)}</strong>
              </div>
              <div className="tuile">
                <span className="tuile-libelle">{t("import.vENRICHISSEMENT")}</span>
                <strong className="tuile-valeur">{nombre(analyse.resume.enrichissements)}</strong>
              </div>
              <div className="tuile">
                <span className="tuile-libelle">{t("import.vIDENTIQUE")}</span>
                <strong className="tuile-valeur">{nombre(analyse.resume.identiques)}</strong>
              </div>
              <div className="tuile">
                <span className="tuile-libelle">{t("import.vDOUBLON_FICHIER")}</span>
                <strong className="tuile-valeur">{nombre(analyse.resume.doublonsFichier)}</strong>
              </div>
              {analyse.resume.incomplets > 0 && (
                <div className="tuile">
                  <span className="tuile-libelle">{t("import.vINCOMPLET")}</span>
                  <strong className="tuile-valeur">{nombre(analyse.resume.incomplets)}</strong>
                </div>
              )}
            </div>

            {/* Ces lignes ne seront pas versees. Le dire avant l'ecriture
                laisse au commercial le moyen de completer son fichier et de
                le reverser, plutot que de constater l'absence apres coup. */}
            {analyse.resume.incomplets > 0 && (
              <div className="alert alert-warn">
                <IconAlert />
                <div>
                  <strong>
                    {analyse.resume.incomplets > 1
                      ? t("import.incompletsTitre", { n: nombre(analyse.resume.incomplets) })
                      : t("import.incompletsTitreUne")}
                  </strong>
                  <p className="alert-detail">{t("import.incompletsTexte")}</p>
                </div>
              </div>
            )}

            {analyse.resume.emailsGeneriques > 0 && (
              <div className="alert alert-warn">
                <IconAlert />
                <div>
                  <strong>{t("import.generiquesTitre", { n: analyse.resume.emailsGeneriques })}</strong>
                  <p className="alert-detail">{t("import.generiquesTexte")}</p>
                </div>
              </div>
            )}

            {analyse.resume.horsPortefeuille > 0 && (
              <div className="alert alert-info">
                <IconAlert /> {t("import.horsPortefeuille", { n: analyse.resume.horsPortefeuille })}
              </div>
            )}

            {analyse.diagnostics.map((d, i) => (
              <div key={i} className={`alert alert-${d.niveau === "erreur" ? "error" : d.niveau === "attention" ? "warn" : "info"}`}>
                <IconAlert /> {t(`import.${d.cle}` as CleTraduction, d.valeurs ?? {})}
              </div>
            ))}

            {analyse.lignesSansNom.length > 0 && (
              <p className="muted">{t("import.lignesSansNom", { n: analyse.lignesSansNom.length })}</p>
            )}

            {/* Ce que la reconnaissance a décidé, pour relecture. */}
            {analyse.colonnes && (
              <details className="depli-colonnes">
                <summary>{t("import.colonnesReconnues")}</summary>
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>{t("import.colEntete")}</th>
                        <th>{t("import.colChamp")}</th>
                        <th>{t("import.colMotif")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {analyse.colonnes.map((c) => (
                        <tr key={c.entete}>
                          <td className="td-strong">{c.entete}</td>
                          <td>
                            {c.champ ? (
                              t(`champ.${c.champ}` as CleTraduction)
                            ) : (
                              <span className="muted">{t("import.colonneIgnoree")}</span>
                            )}
                          </td>
                          <td>
                            {c.motif ? (
                              <span className="pill pill-muted">{t(`import.motif.${c.motif}` as CleTraduction)}</span>
                            ) : (
                              ""
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            )}
          </div>

          {/* --------------------------------------------- Détail ligne à ligne */}
          <div className="card">
            <div className="card-head">
              <h2>{t("import.detail")}</h2>
              <div className="filtres-pills">
                <button
                  className={`pill-filtre${filtre === "TOUS" ? " actif" : ""}`}
                  onClick={() => setFiltre("TOUS")}
                >
                  {t("commun.tous")} ({nombre(analyse.resume.total)})
                </button>
                {VERDICTS.map((v) => {
                  const n = analyse.lignes.filter((l) => l.verdict === v.cle).length;
                  if (n === 0) return null;
                  return (
                    <button
                      key={v.cle}
                      className={`pill-filtre${filtre === v.cle ? " actif" : ""}`}
                      onClick={() => setFiltre(v.cle)}
                    >
                      {t(`import.v${v.cle}` as CleTraduction)} ({nombre(n)})
                    </button>
                  );
                })}
              </div>
            </div>

            {analyse.tronque && <p className="muted">{t("import.tronque")}</p>}

            <div className="table-scroll table-haute">
              <table>
                <thead>
                  <tr>
                    <th>{t("import.colLigne")}</th>
                    <th>{t("import.colNomTrouve")}</th>
                    <th>{t("import.colVerdict")}</th>
                    <th>{t("import.colApport")}</th>
                  </tr>
                </thead>
                <tbody>
                  {lignesVisibles.map((l, i) => (
                    <tr key={`${l.ligne ?? "p"}-${i}`}>
                      <td className="num">{l.ligne ?? "-"}</td>
                      <td className="td-strong td-main">
                        {l.nom}
                        {l.emailGenerique && (
                          <span className="pill pill-warn" title={t("import.generiquesTexte")}>
                            {l.emailGenerique}
                          </span>
                        )}
                      </td>
                      <td>
                        <span className={`pill ${VERDICTS.find((v) => v.cle === l.verdict)?.couleur}`}>
                          {t(`import.v${l.verdict}` as CleTraduction)}
                        </span>
                        {l.existant && l.motif && (
                          <div className="muted petit">
                            {t(`import.rapproche.${l.motif}` as CleTraduction)}
                            {l.existant.proprietaire ? ` (${l.existant.proprietaire})` : ""}
                          </div>
                        )}
                      </td>
                      <td>
                        {l.verdict === "ENRICHISSEMENT" ? (
                          <ul className="apports">
                            {l.apports.map((a, j) => (
                              <li key={j}>
                                <span className="muted">{t(`champ.${a.champ}` as CleTraduction)}</span>{" "}
                                {a.nature === "AJOUT" ? (
                                  <strong>{a.valeurApportee}</strong>
                                ) : (
                                  <>
                                    <s className="muted">{a.valeurActuelle}</s> <strong>{a.valeurApportee}</strong>
                                    <span className="pill pill-muted">{t("import.divergence")}</span>
                                  </>
                                )}
                              </li>
                            ))}
                          </ul>
                        ) : l.verdict === "NOUVEAU" ? (
                          <span className="muted petit">
                            {Object.keys(l.champs).filter((c) => c !== "nom").length > 0
                              ? t("import.champsRetenus", {
                                  n: Object.keys(l.champs).filter((c) => c !== "nom").length,
                                })
                              : t("import.nomSeul")}
                          </span>
                        ) : l.verdict === "INCOMPLET" ? (
                          /* Dire ce qui manque, et non « rien de neuf » : cette
                             ligne apporte peut-etre beaucoup, elle est ecartee
                             faute de pouvoir joindre l'entreprise. */
                          <span className="petit avertissement">
                            {t("import.manqueContact", {
                              champs: (l.manquesContact ?? [])
                                .map((c) => t(`clients.contactNom.${c}` as never))
                                .join(", "),
                            })}
                          </span>
                        ) : (
                          <span className="muted petit">{t("import.rienDeNeuf")}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="pied-import">
              {analyse.resume.enrichissements > 0 && (
                <label className="case">
                  <input
                    type="checkbox"
                    checked={avecEnrichissements}
                    onChange={(e) => setAvecEnrichissements(e.target.checked)}
                  />
                  {t("import.appliquerEnrichissements", { n: analyse.resume.enrichissements })}
                </label>
              )}
              <div className="row-actions">
                <button className="btn btn-ghost" onClick={() => setAnalyse(null)} disabled={ecriture}>
                  {t("commun.annuler")}
                </button>
                <button className="btn btn-primary" onClick={handleValider} disabled={ecriture || aEcrire === 0}>
                  {ecriture ? t("import.ecritureEnCours") : t("import.validerN", { n: aEcrire })}
                </button>
              </div>
            </div>
          </div>
        </>
      )}

      {/* ------------------------------------------------ Historique */}
      <div className="card">
        <div className="card-head">
          <h2>{t("import.fichiersTitre")}</h2>
          <p className="card-sub">{t("import.fichiersSousTitre")}</p>
        </div>

        {files.length === 0 ? (
          <div className="empty">
            <div className="empty-icon">
              <IconInbox />
            </div>
            <div className="empty-title">{t("import.aucunFichierTitre")}</div>
            <p className="empty-text" style={{ margin: 0 }}>
              {t("import.aucunFichierTexte")}
            </p>
          </div>
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>{t("import.colFichier")}</th>
                  {voitToutLeMonde && <th>{t("import.colImportePar")}</th>}
                  <th>{t("import.colImporteLe")}</th>
                  <th>{t("import.colClientsActuels")}</th>
                  <th>{t("import.colLignes")}</th>
                  <th>{t("import.colErreurs")}</th>
                  {peutRetirerUnLot && <th className="col-actions" />}
                </tr>
              </thead>
              <tbody>
                {files.map((f) => (
                  <tr key={f.id}>
                    <td className="td-strong td-main">
                      {f.nomFichier} <span className="tag">{f.formatSource}</span>
                    </td>
                    {voitToutLeMonde && (
                      <td data-label={t("import.colImportePar")}>
                        {f.importeParNom ?? <span className="muted">{t("commun.inconnu")}</span>}
                      </td>
                    )}
                    <td data-label={t("import.colImporteLe")}>{dateHeure(f.createdAt)}</td>
                    <td className="num" data-label={t("import.colClientsActuels")}>
                      {nombre(f.nbClientsActuels)}
                    </td>
                    <td className="num" data-label={t("import.colLignes")}>
                      {nombre(f.nbLignesImportees)} / {nombre(f.nbLignesTotal)}
                    </td>
                    <td data-label={t("import.colErreurs")}>
                      {f.nbErreurs === 0 ? (
                        <span className="pill pill-success">{t("commun.aucun")}</span>
                      ) : (
                        <span className="pill pill-warn">{f.nbErreurs}</span>
                      )}
                    </td>
                    {peutRetirerUnLot && (
                      <td className="col-actions">
                        <div className="row-actions">
                          {f.nbClientsActuels > 0 ? (
                            /* Le lot porte des fiches : le retirer les emporte.
                               Le geste reste offert, mais il passe par une
                               fenetre qui nomme ce qui sera detruit. */
                            <button
                              className="link-action danger"
                              onClick={() => {
                                setADetruire(f);
                                setNomRetape("");
                              }}
                              disabled={deletingId === f.id}
                            >
                              {t("import.supprimerAvecFiches")}
                              <IconTrash />
                            </button>
                          ) : (
                            <button
                              className="link-action danger"
                              onClick={() => handleDeleteFile(f)}
                              disabled={deletingId === f.id}
                            >
                              {deletingId === f.id ? t("commun.suppression") : t("commun.supprimer")}
                              <IconTrash />
                            </button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Detruire un lot et les fiches qu'il a versees.
          La fenetre nomme le nombre, et n'arme son bouton que si le nom du
          fichier a ete retape. C'est le seul endroit de l'outil ou des fiches
          partent en nombre : le geste doit couter un effort. */}
      {aDetruire && (
        <div className="modal-backdrop" onClick={() => setADetruire(null)}>
          <div className="modal modal-forme" onClick={(e) => e.stopPropagation()}>
            <header className="modal-forme-tete">
              <h3>{t("import.detruireTitre")}</h3>
              <p className="modal-sub">{aDetruire.nomFichier}</p>
            </header>
            <div className="modal-forme-corps">
              <div className="alert alert-error">
                <div>
                  <strong>
                    {aDetruire.nbClientsActuels > 1
                      ? t("import.detruireAlerte", { n: nombre(aDetruire.nbClientsActuels) })
                      : t("import.detruireAlerteUne")}
                  </strong>
                  <p className="alert-detail">{t("import.detruireDetail")}</p>
                </div>
              </div>
              <div className="field">
                <label htmlFor="confirmation-nom">{t("import.detruireSaisie")}</label>
                <input
                  id="confirmation-nom"
                  type="text"
                  value={nomRetape}
                  autoComplete="off"
                  placeholder={aDetruire.nomFichier}
                  onChange={(e) => setNomRetape(e.target.value)}
                />
              </div>
            </div>
            <footer className="modal-forme-pied">
              <button className="btn btn-ghost" onClick={() => setADetruire(null)}>
                {t("commun.annuler")}
              </button>
              <button
                className="btn btn-danger"
                onClick={detruireAvecFiches}
                disabled={nomRetape.trim() !== aDetruire.nomFichier || deletingId === aDetruire.id}
              >
                {deletingId === aDetruire.id ? t("commun.suppression") : t("import.detruireAction")}
              </button>
            </footer>
          </div>
        </div>
      )}
    </>
  );
}

/* En production, le SPA et l'API sont servis par la même origine : nginx relaie
   /api vers le backend. Une URL relative suffit donc, ce qui évite d'avoir à
   figer l'adresse du serveur au moment du build. En développement, on vise le
   backend local lancé séparément. */
const API_URL = import.meta.env.VITE_API_URL ?? (import.meta.env.PROD ? "" : "http://localhost:4000");
const TOKEN_KEY = "crm_token";
const USER_KEY = "crm_utilisateur";

export const ROLES = [
  "SUPER_ADMIN",
  "ADMIN",
  "DG",
  "RESPONSABLE_COMMERCIAL",
  "COMMERCIAL",
  "COMPTABLE",
  "CHEF_DE_PROJET",
  /* Présent côté serveur depuis l'amorce du module RH, il manquait ici : un
     compte de ce rôle se serait présenté à l'interface sous un type inconnu. */
  "RH",
] as const;

export type Role = (typeof ROLES)[number];

/** Libellés affichés. La matrice des droits, elle, vit uniquement côté serveur. */

export type Permission =
  | "clients.voirTous" | "clients.creer" | "clients.modifier" | "clients.supprimer"
  | "grandsComptes.arbitrer"
  | "clients.importer" | "clients.exporter" | "clients.coordonnees"
  | "acces.accorder"
  | "newsletters.voir" | "newsletters.creer" | "newsletters.envoyer"
  | "stats.globales"
  /* Renseigner le prix d'achat d'une vente, donc la marge et la commission
     qu'elle produira. Capacite a part : le commercial saisit la commande mais
     ne connait pas le cout, et le lui ouvrir reviendrait a lui laisser fixer
     sa propre remuneration. */
  | "ventes.cout"
  /* Traiter la file des cotations, ou seulement la regarder. Deux capacités
     distinctes : chiffrer est un travail, surveiller la file en est un autre,
     et les deux ne vont pas aux mêmes comptes. */
  | "cotations.soumettre" | "cotations.traiter" | "cotations.affecter" | "cotations.superviser"
  /* Fixer un objectif a quelqu'un d'autre que soi. Distincte de
     « utilisateurs.gerer » : encadrer une equipe n'est pas administrer des
     comptes, et le responsable commercial fait le premier sans le second. */
  | "objectifs.fixerAutrui"
  | "utilisateurs.gerer" | "utilisateurs.gererAdmins" | "permissions.gerer";

export type SessionUtilisateur = {
  id: string;
  identifiant: string;
  nomComplet: string;
  role: Role;
  /** Son territoire. Null quand le compte n'y est pas rattaché, ce qui est le
      cas des comptes d'administration. */
  pays?: string | null;
  /** Fournies par le serveur : l interface ne redéfinit jamais les droits. */
  permissions: Permission[];
};

export type Utilisateur = Omit<SessionUtilisateur, "permissions"> & {
  email: string | null;
  fonction: string | null;
  actif: boolean;
  dernierAcces: string | null;
  createdAt: string;
  responsableId: string | null;
  responsable: { id: string; nomComplet: string } | null;
  nbAccesAccordes?: number;
  nbClientsPossedes?: number;
  permissions?: Permission[];
};

export function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string) {
  localStorage.setItem(TOKEN_KEY, token);
}

export function getSessionUtilisateur(): SessionUtilisateur | null {
  const brut = localStorage.getItem(USER_KEY);
  if (!brut) return null;
  try {
    return JSON.parse(brut) as SessionUtilisateur;
  } catch {
    return null;
  }
}

export function setSessionUtilisateur(u: SessionUtilisateur) {
  localStorage.setItem(USER_KEY, JSON.stringify(u));
}

export function clearToken() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

class AuthError extends Error {}

async function authedFetch(path: string, options: RequestInit = {}) {
  const token = getToken();
  const res = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      ...(options.headers ?? {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });

  if (res.status === 401) {
    clearToken();
    throw new AuthError("Session expirée, merci de vous reconnecter.");
  }

  return res;
}

export async function login(username: string, password: string) {
  const res = await fetch(`${API_URL}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
  });
  if (!res.ok) throw new Error((await res.json()).error ?? "Échec de la connexion.");
  const { token, utilisateur } = (await res.json()) as { token: string; utilisateur: SessionUtilisateur };
  setToken(token);
  setSessionUtilisateur(utilisateur);
  return utilisateur;
}

/* -------------------------------------------------------- Compte connecté */

export async function fetchMoi() {
  const res = await authedFetch("/api/auth/moi");
  if (!res.ok) throw new Error("Erreur lors du chargement du profil.");
  return res.json() as Promise<Utilisateur>;
}

/**
 * Réaligne la session locale sur ce que le serveur autorise réellement.
 *
 * Les droits sont recopiés dans le localStorage à la connexion pour que
 * l'interface sache quoi afficher. Si le super administrateur modifie la
 * matrice entre-temps, cette copie devient périmée : le serveur refuserait
 * bien l'appel, mais l'utilisateur verrait des menus qui ne mènent nulle part,
 * ou l'inverse. On la resynchronise donc à chaque ouverture de l'application.
 */
export async function synchroniserSession() {
  const session = getSessionUtilisateur();
  if (!session) return null;
  const profil = await fetchMoi();
  /* Recopié champ par champ, et il faut y penser à chaque ajout : un champ
     oublié ici disparaît de la session une seconde après la connexion, quand
     cette synchronisation s'exécute. C'est arrivé au pays. */
  const aJour: SessionUtilisateur = {
    id: profil.id,
    identifiant: profil.identifiant,
    nomComplet: profil.nomComplet,
    role: profil.role,
    pays: profil.pays ?? session.pays ?? null,
    permissions: profil.permissions ?? session.permissions,
  };
  setSessionUtilisateur(aJour);
  return aJour;
}

export async function updateMoi(data: { nomComplet: string; email: string; fonction: string }) {
  const res = await authedFetch("/api/auth/moi", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (!res.ok) throw new Error((await res.json()).error ?? "Erreur lors de l'enregistrement.");
  const { utilisateur, token } = (await res.json()) as { utilisateur: Utilisateur; token: string };
  setToken(token);
  setSessionUtilisateur({
    id: utilisateur.id,
    identifiant: utilisateur.identifiant,
    nomComplet: utilisateur.nomComplet,
    role: utilisateur.role,
    /* Le territoire ne se modifie pas depuis le profil, mais il doit survivre
       à l'enregistrement : reconstruire la session sans lui l'effacerait. */
    pays: utilisateur.pays ?? null,
    // Le rôle n'a pas changé : on conserve les droits déjà en session.
    permissions: getSessionUtilisateur()?.permissions ?? [],
  });
  return utilisateur;
}

export async function changerMonMotDePasse(motDePasseActuel: string, nouveauMotDePasse: string) {
  const res = await authedFetch("/api/auth/moi/mot-de-passe", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ motDePasseActuel, nouveauMotDePasse }),
  });
  if (!res.ok) throw new Error((await res.json()).error ?? "Erreur lors du changement de mot de passe.");
}

/* ------------------------------------------------ Administration des comptes */

export async function fetchUtilisateurs() {
  const res = await authedFetch("/api/utilisateurs");
  if (!res.ok) throw new Error("Erreur lors du chargement des comptes.");
  return res.json() as Promise<Utilisateur[]>;
}

export async function createUtilisateur(data: {
  identifiant: string;
  nomComplet: string;
  email: string;
  fonction: string;
  /** Territoire du compte. Determinant pour un commercial : la route de
      creation de client impose ce pays a toute fiche qu'il enregistre. */
  pays: string;
  role: Role;
  motDePasse: string;
  responsableId?: string | null;
}) {
  const res = await authedFetch("/api/utilisateurs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (!res.ok) throw new Error((await res.json()).error ?? "Erreur lors de la création du compte.");
  return res.json() as Promise<Utilisateur>;
}

export async function updateUtilisateur(
  id: string,
  data: Partial<{
    nomComplet: string;
    email: string;
    fonction: string;
    pays: string;
    role: Role;
    actif: boolean;
    responsableId: string | null;
  }>
) {
  const res = await authedFetch(`/api/utilisateurs/${id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (!res.ok) throw new Error((await res.json()).error ?? "Erreur lors de la modification.");
  return res.json() as Promise<Utilisateur>;
}

export async function reinitialiserMotDePasse(id: string, motDePasse: string) {
  const res = await authedFetch(`/api/utilisateurs/${id}/mot-de-passe`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ motDePasse }),
  });
  if (!res.ok) throw new Error((await res.json()).error ?? "Erreur lors de la réinitialisation.");
}

export async function deleteUtilisateur(id: string) {
  const res = await authedFetch(`/api/utilisateurs/${id}`, { method: "DELETE" });
  if (!res.ok) throw new Error((await res.json()).error ?? "Erreur lors de la suppression du compte.");
}

/** Rôles que le compte connecté a le droit d'attribuer, et responsables assignables. */
export async function fetchOptionsComptes() {
  const res = await authedFetch("/api/utilisateurs/options");
  if (!res.ok) throw new Error("Erreur lors du chargement des options.");
  return res.json() as Promise<{
    roles: { valeur: Role; libelle: string }[];
    responsables: { id: string; nomComplet: string; role: Role }[];
  }>;
}

/* ------------------------------------------------------ Matrice des permissions */

/** Le serveur n'envoie que la clé et le groupe : les textes sont dans l'i18n,
    sous « perm.<clé>.libelle » et « perm.<clé>.detail ». */
export type LignePermission = { cle: Permission; groupe: string };

export type RolePermissions = {
  role: Role;
  libelle: string;
  /** Le super administrateur est affiché mais verrouillé. */
  modifiable: boolean;
  /** true si le rôle s'écarte des valeurs par défaut du code. */
  surcharge: boolean;
  permissions: Permission[];
  parDefaut: Permission[];
};

export async function fetchMatricePermissions() {
  const res = await authedFetch("/api/permissions");
  if (!res.ok) throw new Error("Erreur lors du chargement des permissions.");
  return res.json() as Promise<{ catalogue: LignePermission[]; roles: RolePermissions[] }>;
}

export async function enregistrerPermissions(role: Role, permissions: Permission[]) {
  const res = await authedFetch(`/api/permissions/${role}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ permissions }),
  });
  if (!res.ok) throw new Error((await res.json()).error ?? "Erreur lors de l'enregistrement.");
}

export async function reinitialiserPermissions(role: Role) {
  const res = await authedFetch(`/api/permissions/${role}/reinitialiser`, { method: "POST" });
  if (!res.ok) throw new Error((await res.json()).error ?? "Erreur lors de la réinitialisation.");
}

/* ------------------------------------------------- Accès nominatifs aux clients */

export type Beneficiaire = {
  id: string;
  nomComplet: string;
  identifiant: string;
  role: Role;
  nbAcces: number;
};

/** Comptes à périmètre restreint, seuls concernés par un octroi d'accès. */
export async function fetchBeneficiaires() {
  const res = await authedFetch("/api/acces/beneficiaires");
  if (!res.ok) throw new Error("Erreur lors du chargement des comptes.");
  return res.json() as Promise<Beneficiaire[]>;
}

export async function fetchAccesDe(utilisateurId: string) {
  const res = await authedFetch(`/api/acces/utilisateur/${utilisateurId}`);
  if (!res.ok) throw new Error("Erreur lors du chargement des accès.");
  return res.json() as Promise<
    { id: string; client: { id: string; nom: string; secteurActivite: string | null; pays: string | null }; accordePar: string; accordeLe: string }[]
  >;
}

export async function accorderAcces(utilisateurId: string, clientIds: string[]) {
  const res = await authedFetch("/api/acces", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ utilisateurId, clientIds }),
  });
  if (!res.ok) throw new Error((await res.json()).error ?? "Erreur lors de l'ouverture des accès.");
  return res.json() as Promise<{ accordes: number; dejaOuverts: number; introuvables: number }>;
}

export async function retirerAcces(utilisateurId: string, clientId: string) {
  const res = await authedFetch("/api/acces", {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ utilisateurId, clientId }),
  });
  if (!res.ok) throw new Error((await res.json()).error ?? "Erreur lors du retrait de l'accès.");
}

export type Client = {
  id: string;
  nom: string;
  adressePhysique?: string | null;
  ville?: string | null;
  pays?: string | null;
  siteWeb?: string | null;
  emailContact?: string | null;
  telephone?: string | null;
  nomContactInterne?: string | null;
  commercialEnCharge?: string | null;
  secteurActivite?: string | null;
  chiffreAffaires?: string | number | null;
  notes?: string | null;
  createdAt: string;
  updatedAt: string;
};

export type Facets = {
  pays: string[];
  villes: string[];
  secteurs: string[];
  commerciaux: string[];
};

export type ClientFilters = {
  pays?: string;
  ville?: string;
  secteurActivite?: string;
  commercialEnCharge?: string;
  caMin?: string;
  caMax?: string;
  recherche?: string;
  /** « avec » ou « sans » : les fiches dont une offre a été déposée, ou non. */
  decharge?: "avec" | "sans" | "";
  /** « incomplet » : les fiches à qui il manque de quoi joindre l'entreprise. */
  contact?: "incomplet" | "complet" | "";
  page?: number;
  pageSize?: number;
  tri?: string;
  ordre?: "asc" | "desc";
};

export type Repartition = { label: string; count: number };

export type Stats = {
  totalClients: number;
  nbClientsAvecEmail: number;
  nbContacts: number;
  nbPays: number;
  nbSecteurs: number;
  newslettersEnvoyees: number;
  chiffreAffairesCumule: string | number;
  repartitionPays: Repartition[];
  repartitionSecteur: Repartition[];
  dernierClients: Client[];
};

export async function fetchClients(filters: ClientFilters) {
  const params = new URLSearchParams();
  Object.entries(filters).forEach(([key, value]) => {
    if (value !== undefined && value !== "") params.set(key, String(value));
  });
  const res = await authedFetch(`/api/clients?${params.toString()}`);
  if (!res.ok) throw new Error("Erreur lors du chargement des clients.");
  return res.json() as Promise<{
    clients: Client[];
    total: number;
    page: number;
    pageSize: number;
    /** Combien de fiches du périmètre portent une décharge, hors filtre. */
    couverture: { total: number; avecDecharge: number };
    contacts: { total: number; complets: number };
  }>;
}

export async function fetchFacets() {
  const res = await authedFetch("/api/clients/facets");
  if (!res.ok) throw new Error("Erreur lors du chargement des filtres.");
  return res.json() as Promise<Facets>;
}

export async function fetchStats() {
  const res = await authedFetch("/api/clients/stats");
  if (!res.ok) throw new Error("Erreur lors du chargement des statistiques.");
  return res.json() as Promise<Stats>;
}

export async function deleteClient(id: string) {
  const res = await authedFetch(`/api/clients/${id}`, { method: "DELETE" });
  if (!res.ok) throw new Error("Erreur lors de la suppression.");
}

export async function createClient(data: Partial<Client>) {
  const res = await authedFetch("/api/clients", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    const corps = await res.json();
    /* Le message du serveur est repris tel quel : il distingue le nom
       manquant du doublon, et « Erreur lors de la création » ne dirait pas
       quoi faire. Le doublon porte en plus de quoi l'afficher à part. */
    const erreur = new Error(corps.error ?? "Erreur lors de la création du client.") as ErreurDoublon;
    if (res.status === 409) {
      erreur.doublon = { nomExistant: corps.nomExistant, motif: corps.motif, id: corps.id ?? null };
    }
    throw erreur;
  }
  return res.json() as Promise<Client>;
}

/**
 * Modifie une fiche du périmètre du compte.
 *
 * Le propriétaire ne se réattribue pas par ce biais : le serveur écarte le
 * champ, sans quoi une fiche changerait de main par une simple modification.
 */
export async function updateClient(id: string, data: Partial<Client>) {
  const res = await authedFetch(`/api/clients/${id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    const corps = await res.json();
    const erreur = new Error(corps.error ?? "Erreur lors de la modification du client.") as ErreurDoublon;
    if (res.status === 409) {
      erreur.doublon = { nomExistant: corps.nomExistant, motif: corps.motif, id: corps.id ?? null };
    }
    throw erreur;
  }
  return res.json() as Promise<Client>;
}

/** Une fiche correspondante existe déjà dans le système. */
export type ErreurDoublon = Error & {
  doublon?: { nomExistant: string; motif: "NOM" | "EMAIL"; id: string | null };
};

/* ---------------------------------------------------------------- Import */

export type ChampClient =
  | "nom" | "adressePhysique" | "ville" | "pays" | "siteWeb" | "emailContact"
  | "telephone" | "nomContactInterne" | "commercialEnCharge" | "secteurActivite"
  | "chiffreAffaires" | "notes";

export type Apport = {
  champ: ChampClient | "emailSupplementaire" | "telephoneSupplementaire";
  valeurActuelle: string | null;
  valeurApportee: string;
  nature: "AJOUT" | "DIVERGENCE";
};

export type LigneAnalysee = {
  ligne: number | null;
  nom: string;
  verdict: "NOUVEAU" | "ENRICHISSEMENT" | "IDENTIQUE" | "DOUBLON_FICHIER" | "INCOMPLET";
  existant: { id: string; nom: string; proprietaire: string | null; visible: boolean } | null;
  motif: "EMAIL" | "NOM" | "TELEPHONE" | "SITE" | "DOMAINE" | null;
  apports: Apport[];
  emailGenerique: string | null;
  champs: Partial<Record<ChampClient, string | number>>;
  emailsSupplementaires: string[];
  telephonesSupplementaires: string[];
  extrait?: string;
  /** Ce qui manque pour joindre l'entreprise, quand le verdict est INCOMPLET. */
  manquesContact?: ("nomContactInterne" | "emailContact" | "telephone")[];
};

export type AnalyseImport = {
  token: string;
  nomFichier: string;
  format: string;
  colonnes: { entete: string; champ: ChampClient | null; motif: "entete" | "contenu" | "deduit" | null }[] | null;
  diagnostics: { niveau: "info" | "attention" | "erreur"; cle: string; valeurs?: Record<string, string | number> }[];
  lignesSansNom: number[];
  resume: {
    total: number;
    nouveaux: number;
    enrichissements: number;
    identiques: number;
    doublonsFichier: number;
    incomplets: number;
    emailsGeneriques: number;
    divergences: number;
    horsPortefeuille: number;
  };
  lignes: LigneAnalysee[];
  tronque: boolean;
};

/** Erreur portant la clé i18n du refus, pour que le message se lise en deux langues. */
export type ErreurImport = Error & { cle?: string };

export async function analyserImport(file: File): Promise<AnalyseImport> {
  const formData = new FormData();
  formData.append("file", file);
  const res = await authedFetch("/api/import/analyse", { method: "POST", body: formData });
  if (!res.ok) {
    const corps = await res.json().catch(() => ({}));
    const e: ErreurImport = new Error(corps.error ?? "Lecture impossible.");
    e.cle = corps.cle;
    throw e;
  }
  return res.json() as Promise<AnalyseImport>;
}

export async function validerImport(token: string, appliquerEnrichissements: boolean) {
  const res = await authedFetch("/api/import/valider", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token, appliquerEnrichissements }),
  });
  if (!res.ok) {
    const corps = await res.json().catch(() => ({}));
    const e: ErreurImport = new Error(corps.error ?? "Import impossible.");
    e.cle = corps.error;
    throw e;
  }
  return res.json() as Promise<{
    crees: number;
    enrichis: number;
    ignores: number;
    erreurs: { ligne: number | null; nom: string; message: string }[];
  }>;
}

export type ImportFile = {
  id: string;
  nomFichier: string;
  formatSource: string;
  nbLignesTotal: number;
  nbLignesImportees: number;
  nbErreurs: number;
  nbClientsActuels: number;
  importeParNom: string | null;
  createdAt: string;
};

export async function fetchImportFiles() {
  const res = await authedFetch("/api/import");
  if (!res.ok) throw new Error("Erreur lors du chargement des fichiers importés.");
  return res.json() as Promise<ImportFile[]>;
}

/**
 * Retire un fichier importé de l'historique.
 *
 * `avecFiches` porte le nom exact du fichier, et n'est transmis que lorsque
 * l'administrateur a tapé ce nom : c'est ce qui autorise le serveur à emporter
 * les fiches versées par ce lot. Sans lui, un lot encore peuplé est refusé.
 */
export async function deleteImportFile(id: string, avecFiches?: string) {
  const url = avecFiches
    ? `/api/import/${id}?avecFiches=${encodeURIComponent(avecFiches)}`
    : `/api/import/${id}`;
  const res = await authedFetch(url, { method: "DELETE" });
  if (!res.ok) {
    const c = await res.json().catch(() => ({}));
    const e: Error & { code?: string; nbClients?: number } = new Error(
      c.message ?? c.error ?? "Erreur lors de la suppression du fichier."
    );
    e.code = c.error;
    e.nbClients = c.nbClients;
    throw e;
  }
  // 204 sur un lot vide, JSON sur une suppression avec fiches.
  return res.status === 204
    ? { fichesSupprimees: 0 }
    : ((await res.json()) as { nomFichier: string; fichesSupprimees: number });
}

export type NewsletterFormat = "TEXTE" | "HTML";
export type NewsletterStatut = "BROUILLON" | "ENVOI_EN_COURS" | "ENVOYEE" | "ECHEC";

export type Newsletter = {
  id: string;
  titre: string;
  sujet: string;
  format: NewsletterFormat;
  contenu: string;
  secteursCibles: string[];
  statut: NewsletterStatut;
  nbDestinataires: number | null;
  nbEnvoyes: number | null;
  nbEchecs: number | null;
  envoyeeLe: string | null;
  createdAt: string;
  updatedAt: string;
};

export type NewsletterEnvoi = {
  id: string;
  clientNom: string;
  email: string;
  statut: "ENVOYE" | "ECHEC";
  erreur: string | null;
  createdAt: string;
};

export async function fetchNewsletters() {
  const res = await authedFetch("/api/newsletters");
  if (!res.ok) throw new Error("Erreur lors du chargement des newsletters.");
  return res.json() as Promise<Newsletter[]>;
}

export async function fetchNewsletter(id: string) {
  const res = await authedFetch(`/api/newsletters/${id}`);
  if (!res.ok) throw new Error("Erreur lors du chargement de la newsletter.");
  return res.json() as Promise<Newsletter & { envois: NewsletterEnvoi[] }>;
}

export async function fetchAudience(secteurs: string[]) {
  const params = new URLSearchParams({ secteurs: secteurs.join(",") });
  const res = await authedFetch(`/api/newsletters/audience?${params.toString()}`);
  if (!res.ok) throw new Error("Erreur lors du calcul de l'audience.");
  return res.json() as Promise<{ nbDestinataires: number }>;
}

export async function createNewsletter(data: { titre: string; sujet: string; format: NewsletterFormat; contenu: string; secteursCibles: string[] }) {
  const res = await authedFetch("/api/newsletters", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (!res.ok) throw new Error((await res.json()).error ?? "Erreur lors de la création.");
  return res.json() as Promise<Newsletter>;
}

export async function updateNewsletter(id: string, data: { titre: string; sujet: string; format: NewsletterFormat; contenu: string; secteursCibles: string[] }) {
  const res = await authedFetch(`/api/newsletters/${id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (!res.ok) throw new Error((await res.json()).error ?? "Erreur lors de la modification.");
  return res.json() as Promise<Newsletter>;
}

export async function deleteNewsletter(id: string) {
  const res = await authedFetch(`/api/newsletters/${id}`, { method: "DELETE" });
  if (!res.ok) throw new Error((await res.json()).error ?? "Erreur lors de la suppression.");
}

export async function sendNewsletter(id: string) {
  const res = await authedFetch(`/api/newsletters/${id}/send`, { method: "POST" });
  if (!res.ok) throw new Error((await res.json()).error ?? "Erreur lors de l'envoi.");
  return res.json() as Promise<{ newsletter: Newsletter; mailerLive: boolean }>;
}

/* ------------------------------------------------------------- Direction */

export type IndicateursDirection = {
  aDesVentes: boolean;
  nbVentes: number;
  chiffreAffaires: number;
  meilleurVendeur: { nom: string; ca: number; nbVentes: number; partPct: number } | null;
  meilleurProduit: { nom: string; nbVentes: number; ca: number; partPct: number } | null;
  beneficeMoyen: number | null;
  beneficeTotal?: number;
  margeMoyennePct: number | null;
  nbClientsFactures: number;
  /** Mois en cours comparé au précédent. null = pas de base de comparaison. */
  variations: {
    chiffreAffaires: number | null;
    nbVentes: number | null;
    beneficeMoyen: number | null;
  };
};

export async function fetchIndicateursDirection() {
  const res = await authedFetch("/api/direction/tableau-de-bord");
  if (!res.ok) throw new Error("Erreur lors du chargement des indicateurs.");
  return res.json() as Promise<IndicateursDirection>;
}


export type DimensionCa = "pays" | "secteur" | "commercial" | "produit";
export type DimensionTop = "commercial" | "pays" | "secteur";

export type LigneCa = { label: string; montant: number; nbVentes: number };
export type LigneTopProduit = {
  groupe: string;
  produit: string;
  nbVentes: number;
  montant: number;
  partPct: number;
};
export type VenteRecente = {
  dateVente: string;
  clientNom: string;
  produit: string;
  vendeurNom: string;
  quantite: number;
  montant: number;
  benefice: number;
};

export type AnalysesDirection = {
  chiffreAffaires: Record<DimensionCa, LigneCa[]>;
  meilleursProduits: Record<DimensionTop, LigneTopProduit[]>;
  /** Ordre global des produits : c'est lui qui fixe leur couleur à l'écran. */
  ordreProduits: string[];
  parMois: { mois: string; ca: number; benefice: number; nbVentes: number }[];
  dernieresVentes: VenteRecente[];
};

export async function fetchAnalysesDirection() {
  const res = await authedFetch("/api/direction/analyses");
  if (!res.ok) throw new Error("Erreur lors du chargement des analyses.");
  return res.json() as Promise<AnalysesDirection>;
}

/* ------------------------------------------------------------- Commercial */

/**
 * Tableau de bord d'un commercial.
 *
 * Aucun identifiant n'est transmis : la route travaille sur le compte
 * connecté. Un commercial ne peut donc pas lire les chiffres d'un collègue en
 * modifiant un paramètre, et l'interface n'a pas à s'en préoccuper.
 */
export type TableauCommercial = {
  identite: { nomComplet: string; pays: string | null };
  objectifAnnuel: {
    annee: number;
    /** Null quand aucun objectif n'a été posé : à distinguer d'une cible nulle. */
    cible: number | null;
    realise: number;
    benefice: number;
    nbVentes: number;
    partEcoulee: number;
    source: "PERSONNEL" | "ENCADREMENT";
    definiParNom: string | null;
  };
  chiffreAffaires: {
    total: number;
    benefice: number;
    margePct: number | null;
    nbVentes: number;
    /** Lignes dont le prix d'achat n'a pas encore été renseigné. */
    ventesSansCout: number;
    mois: number;
    variationMois: number | null;
    partEquipePct: number | null;
    derniereVente: string | null;
  };
  classement: {
    rang: number | null;
    effectif: number;
    rangChiffreAffaires: number | null;
    rangRentabilite: number | null;
    caPremier: number;
  };
  portefeuille: { total: number; avecVente: number; couverturePct: number | null };
  commissions: {
    /** Barème maison, par nature de ce qui est vendu. */
    bareme: BaremeCommission;
    /** Non nul quand un taux particulier a été négocié : il remplace le barème. */
    tauxNegociePct: number | null;
    attendu: number;
    recu: number;
    nbVentesReglees: number;
    /** Commissions encore incalculables, faute de prix d'achat. */
    ventesSansCout: number;
  };
  /** Douze mois glissants, les mois sans vente compris. */
  parMois: { mois: string; ca: number; benefice: number; nbVentes: number }[];
  ventes: VenteCommercial[];
};

export async function fetchTableauCommercial() {
  const res = await authedFetch("/api/commercial/tableau-de-bord");
  if (!res.ok) throw new Error("Erreur lors du chargement de votre tableau de bord.");
  return res.json() as Promise<TableauCommercial>;
}

/* ------------------------------------------------------------- Agenda */

/**
 * Libellés d'activité déjà employés par le compte, les plus fréquents d'abord,
 * complétés de quelques propositions de départ.
 *
 * Ce sont des suggestions et non une liste autorisée : le champ reste libre,
 * c'est tout l'intérêt d'avoir quitté l'énumération fermée.
 */
export async function fetchActivitesConnues() {
  const res = await authedFetch("/api/planning/temps/activites");
  if (!res.ok) throw new Error("Erreur lors du chargement des activités.");
  return (await res.json()).activites as string[];
}

export const PERIODES = ["JOUR", "SEMAINE", "MOIS", "TRIMESTRE", "SEMESTRE", "ANNEE"] as const;
export type PeriodeObjectif = (typeof PERIODES)[number];

/** Prévu tant qu'il n'a pas eu lieu, réalisé une fois constaté. */
export type StatutCreneau = "PREVU" | "REALISE";

export type SaisieTemps = {
  id: string;
  jour: string;
  /** Minutes depuis minuit : 540 = 09:00. */
  debutMinutes: number;
  finMinutes: number;
  activite: string;
  description: string | null;
  statut: StatutCreneau;
  clientId: string | null;
  clientNom: string | null;
};

export type FeuilleDeTemps = {
  periode: PeriodeObjectif;
  debut: string;
  fin: string;
  /** Vide au-delà de la semaine : une année de pointage ne se lit pas ligne à ligne. */
  saisies: SaisieTemps[];
  detaille: boolean;
  totalMinutes: number;
  /** Compté à part : le prévu n'est pas du temps déclaré. */
  totalPrevuMinutes: number;
  cibleMinutes: number;
  cibleParJourMinutes: number;
  joursOuvres: number;
  joursPointes: number;
  joursTenus: number;
  joursSousCible: number;
  nbCreneaux: number;
  nbClients: number;
  /** Minutes par jour, indexées sur la date ISO. */
  parJour: Record<string, number>;
  parMois: { mois: string; minutes: number }[];
  parActivite: { activite: string; minutes: number }[];
};

/** Créneaux d'une plage libre, pour la grille du calendrier. */
export type PlageCalendrier = {
  debut: string;
  fin: string;
  saisies: SaisieTemps[];
  parJour: Record<string, number>;
  cibleParJourMinutes: number;
};

export async function fetchCalendrier(debut: string, fin: string) {
  const res = await authedFetch(`/api/planning/calendrier?debut=${debut}&fin=${fin}`);
  if (!res.ok) throw new Error("Erreur lors du chargement du calendrier.");
  return res.json() as Promise<PlageCalendrier>;
}

export async function fetchFeuilleDeTemps(periode: PeriodeObjectif, date: string) {
  const res = await authedFetch(`/api/planning/temps?periode=${periode}&date=${encodeURIComponent(date)}`);
  if (!res.ok) throw new Error("Erreur lors du chargement de la feuille de temps.");
  return res.json() as Promise<FeuilleDeTemps>;
}

export async function modifierSaisieTemps(
  id: string,
  saisie: {
    debutMinutes: number;
    finMinutes: number;
    activite: string;
    description: string;
    clientId: string | null;
  }
) {
  const res = await authedFetch(`/api/planning/temps/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(saisie),
  });
  if (!res.ok) throw new Error((await res.json()).error ?? "Erreur lors de la modification du créneau.");
  return res.json() as Promise<SaisieTemps>;
}

export async function creerSaisieTemps(saisie: {
  jour: string;
  debutMinutes: number;
  finMinutes: number;
  activite: string;
  description: string;
  clientId: string | null;
  /** Omis, le serveur déduit du jour : à venir donne un créneau prévu. */
  statut?: StatutCreneau;
}) {
  const res = await authedFetch("/api/planning/temps", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(saisie),
  });
  if (!res.ok) throw new Error((await res.json()).error ?? "Erreur lors de l'enregistrement du créneau.");
  return res.json() as Promise<SaisieTemps>;
}

/* --------------------------------------------------------------- Notes */

/** Teintes de papier. Elles ne codent rien, chacun range ses notes ainsi. */
export const COULEURS_NOTE = ["JAUNE", "ROSE", "BLEU", "VERT", "VIOLET"] as const;
export type CouleurNote = (typeof COULEURS_NOTE)[number];

/**
 * Pense-bête posé sur une journée.
 *
 * Épinglé, il reste visible sur toutes les journées : c'est ce qui permet de
 * suivre un point ouvert d'un bout à l'autre d'un cycle de vente.
 */
export type Note = {
  id: string;
  jour: string;
  texte: string;
  couleur: CouleurNote;
  epinglee: boolean;
  clientId: string | null;
  clientNom: string | null;
  updatedAt: string;
};

export async function fetchNotes(jour: string) {
  const res = await authedFetch(`/api/planning/notes?jour=${encodeURIComponent(jour)}`);
  if (!res.ok) throw new Error("Erreur lors du chargement de vos notes.");
  return (await res.json()).notes as Note[];
}

type CorpsNote = {
  texte: string;
  couleur: CouleurNote;
  epinglee: boolean;
  clientId: string | null;
};

export async function creerNote(note: CorpsNote & { jour: string }) {
  const res = await authedFetch("/api/planning/notes", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(note),
  });
  if (!res.ok) throw new Error((await res.json()).error ?? "Erreur lors de l'enregistrement de la note.");
  return res.json() as Promise<Note>;
}

export async function modifierNote(id: string, note: CorpsNote) {
  const res = await authedFetch(`/api/planning/notes/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(note),
  });
  if (!res.ok) throw new Error((await res.json()).error ?? "Erreur lors de la modification de la note.");
  return res.json() as Promise<Note>;
}

/** Épingle ou décroche, sans toucher au texte. */
export async function epinglerNote(id: string, epinglee: boolean) {
  const res = await authedFetch(`/api/planning/notes/${id}/epingle`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ epinglee }),
  });
  if (!res.ok) throw new Error((await res.json()).error ?? "Erreur lors de l'épinglage.");
  return res.json() as Promise<Note>;
}

export async function supprimerNote(id: string) {
  const res = await authedFetch(`/api/planning/notes/${id}`, { method: "DELETE" });
  if (!res.ok) throw new Error((await res.json()).error ?? "Erreur lors de la suppression de la note.");
  return res.json();
}

/** Confirme un créneau prévu, ou remet un créneau constaté au rang de prévu. */
export async function changerStatutCreneau(id: string, statut: StatutCreneau) {
  const res = await authedFetch(`/api/planning/temps/${id}/statut`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ statut }),
  });
  if (!res.ok) throw new Error((await res.json()).error ?? "Erreur lors du changement de statut.");
  return res.json() as Promise<SaisieTemps>;
}

export async function supprimerSaisieTemps(id: string) {
  const res = await authedFetch(`/api/planning/temps/${id}`, { method: "DELETE" });
  if (!res.ok) throw new Error((await res.json()).error ?? "Erreur lors de la suppression.");
  return res.json();
}

export const UNITES_JALON = ["MONTANT", "NOMBRE", "BINAIRE"] as const;
export type UniteJalon = (typeof UNITES_JALON)[number];

/** Étape mesurable d'un objectif, à la façon d'un jalon de projet. */
export type Jalon = {
  id: string;
  libelle: string;
  unite: UniteJalon;
  cible: number;
  /** Avancement déclaré : un jalon porte souvent sur ce que l'ERP ne mesure pas. */
  realise: number;
  echeance: string;
  ordre: number;
};

export type Objectif = {
  id: string;
  titre: string | null;
  description: string | null;
  periode: PeriodeObjectif;
  debut: string;
  cibleCaXAF: number | null;
  cibleVentes: number | null;
  cibleRendezVous: number | null;
  fixeParEncadrement: boolean;
  definiParNom: string;
  note: string | null;
  jalons: Jalon[];
};

export type StatutObjectif = "A_VENIR" | "EN_COURS" | "ATTEINT" | "MANQUE";

/** Un objectif de la feuille de route, avec sa fenêtre et son réalisé. */
export type ObjectifSuivi = Objectif & {
  fin: string;
  statut: StatutObjectif;
  partEcoulee: number;
  realise: { chiffreAffaires: number; benefice: number; nbVentes: number; nbRendezVous: number };
};

export type FeuilleDeRoute = {
  source: "PERSONNEL" | "ENCADREMENT";
  responsableNom: string | null;
  objectifs: ObjectifSuivi[];
};

export async function fetchFeuilleDeRoute() {
  const res = await authedFetch("/api/planning/objectifs/feuille-de-route");
  if (!res.ok) throw new Error("Erreur lors du chargement de la feuille de route.");
  return res.json() as Promise<FeuilleDeRoute>;
}

export async function ajouterJalon(
  objectifId: string,
  jalon: { libelle: string; unite: UniteJalon; cible: number; echeance: string }
) {
  const res = await authedFetch(`/api/planning/objectifs/${objectifId}/jalons`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(jalon),
  });
  if (!res.ok) throw new Error((await res.json()).error ?? "Erreur lors de l'ajout du jalon.");
  return res.json() as Promise<Jalon>;
}

export async function majAvancementJalon(id: string, realise: number) {
  const res = await authedFetch(`/api/planning/jalons/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ realise }),
  });
  if (!res.ok) throw new Error((await res.json()).error ?? "Erreur lors de la mise à jour du jalon.");
  return res.json() as Promise<Jalon>;
}

export async function supprimerJalon(id: string) {
  const res = await authedFetch(`/api/planning/jalons/${id}`, { method: "DELETE" });
  if (!res.ok) throw new Error((await res.json()).error ?? "Erreur lors de la suppression du jalon.");
  return res.json();
}

export type SuiviObjectifs = {
  periode: PeriodeObjectif;
  debut: string;
  fin: string;
  /** Part de la période déjà écoulée, en pourcentage. */
  partEcoulee: number;
  source: "PERSONNEL" | "ENCADREMENT";
  responsableNom: string | null;
  objectifEncadrement: Objectif | null;
  objectifPersonnel: Objectif | null;
  realise: { chiffreAffaires: number; benefice: number; nbVentes: number; nbRendezVous: number };
};

export async function fetchObjectifs(periode: PeriodeObjectif, date: string) {
  const res = await authedFetch(`/api/planning/objectifs?periode=${periode}&date=${encodeURIComponent(date)}`);
  if (!res.ok) throw new Error("Erreur lors du chargement de vos objectifs.");
  return res.json() as Promise<SuiviObjectifs>;
}

export async function definirSourceObjectifs(personnel: boolean) {
  const res = await authedFetch("/api/planning/objectifs/source", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ personnel }),
  });
  if (!res.ok) throw new Error("Erreur lors du changement de planning.");
  return res.json();
}

export async function enregistrerObjectif(objectif: {
  titre: string;
  description: string;
  periode: PeriodeObjectif;
  date: string;
  cibleCaXAF: number | null;
  cibleVentes: number | null;
  cibleRendezVous: number | null;
  note: string;
  /** Renseigné, l'objectif engage ce compte et non le sien. Le serveur exige
      « objectifs.fixerAutrui » et vérifie que la cible est dans l'équipe. */
  pourUtilisateurId?: string;
}) {
  const res = await authedFetch("/api/planning/objectifs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(objectif),
  });
  if (!res.ok) throw new Error((await res.json()).error ?? "Erreur lors de l'enregistrement de l'objectif.");
  return res.json() as Promise<Objectif>;
}

export async function supprimerObjectif(id: string) {
  const res = await authedFetch(`/api/planning/objectifs/${id}`, { method: "DELETE" });
  if (!res.ok) throw new Error((await res.json()).error ?? "Erreur lors de la suppression.");
  return res.json();
}

export const PERIODES_ACTIVITE = ["MOIS", "TRIMESTRE", "SEMESTRE", "ANNEE"] as const;
export type PeriodeActivite = (typeof PERIODES_ACTIVITE)[number];

type CumulActivite = { ca: number; benefice: number; nbVentes: number; quantite: number };

/** Activité commerciale d'une période, avec de quoi l'expliquer. */
export type Activite = {
  periode: PeriodeActivite;
  debut: string;
  fin: string;
  partEcoulee: number;
  objectif: {
    titre: string | null;
    definiParNom: string;
    source: "PERSONNEL" | "ENCADREMENT";
    cibleCaXAF: number | null;
    cibleVentes: number | null;
  } | null;
  courant: CumulActivite & {
    margePct: number | null;
    panierMoyen: number;
    nbClients: number;
    commissions: number;
  };
  /** Même durée que la période courante, pour une comparaison honnête. */
  precedent: CumulActivite & { margePct: number | null; panierMoyen: number };
  parMois: { mois: string; ca: number; benefice: number; nbVentes: number }[];
  parProduit: ({ produit: string } & CumulActivite)[];
  parClient: ({ nom: string } & CumulActivite)[];
  dernieresVentes: VenteCommercial[];
};

export async function fetchActivite(periode: PeriodeActivite) {
  const res = await authedFetch(`/api/commercial/activite?periode=${periode}`);
  if (!res.ok) throw new Error("Erreur lors du chargement de votre activité.");
  return res.json() as Promise<Activite>;
}

/**
 * Détail du classement.
 *
 * Aucun collègue n'est nommé : un commercial a le droit de savoir où il se
 * situe, pas de lire le chiffre d'affaires nominatif des autres.
 */
export type DetailClassement = {
  rang: number | null;
  rangChiffreAffaires: number | null;
  rangRentabilite: number | null;
  effectif: number;
  moi: { chiffreAffaires: number; benefice: number; margePct: number | null; nbVentes: number };
  equipe: { caPremier: number; caMoyen: number; caMedian: number; margeMoyennePct: number | null };
  parMois: { mois: string; ca: number; rang: number | null; classes: number }[];
};

export async function fetchDetailClassement() {
  const res = await authedFetch("/api/commercial/classement");
  if (!res.ok) throw new Error("Erreur lors du chargement du classement.");
  return res.json() as Promise<DetailClassement>;
}

export type LignePortefeuille = {
  id: string | null;
  nom: string;
  pays: string | null;
  secteurActivite: string | null;
  origine: "PROPRIETAIRE" | "ACCES" | "VENTE";
  nbVentes: number;
  chiffreAffaires: number;
  benefice: number;
  derniereVente: string | null;
};

export type DetailPortefeuille = {
  total: number;
  avecVente: number;
  couverturePct: number | null;
  chiffreAffaires: number;
  clients: LignePortefeuille[];
};

export async function fetchDetailPortefeuille() {
  const res = await authedFetch("/api/commercial/portefeuille");
  if (!res.ok) throw new Error("Erreur lors du chargement du portefeuille.");
  return res.json() as Promise<DetailPortefeuille>;
}

/** Relevé de commissions du compte connecté. */
export type ReleveCommissions = {
  regle: {
    /** Barème maison, par nature de ce qui est vendu. */
    bareme: BaremeCommission;
    /** Non nul quand un taux particulier a été négocié : il remplace le barème. */
    tauxNegociePct: number | null;
    /** Base de calcul. Le chiffre d'affaires depuis décembre 2026. */
    assiette: "CHIFFRE_AFFAIRES";
  };
  /** Les deux natures, toujours, même sans vente : c'est une grille. */
  parNature: {
    nature: NatureVente;
    tauxPct: number;
    nbVentes: number;
    /** L'assiette de la commission. */
    chiffreAffaires: number;
    /** Partiel tant que des prix d'achat manquent : il ne commande pas la paie. */
    benefice: number;
    commission: number;
  }[];
  totaux: {
    chiffreAffaires: number;
    benefice: number;
    attendu: number;
    recu: number;
    reste: number;
    nbVentes: number;
    nbVentesReglees: number;
    ventesSansCout: number;
  };
  /** Un relevé par mois de vente, du plus récent au plus ancien. */
  parMois: {
    mois: string;
    nbVentes: number;
    chiffreAffaires: number;
    benefice: number;
    commission: number;
    verse: number;
    du: number;
    /** Lignes du mois en attente de leur coût. */
    sansCout: number;
    dernierVersement: string | null;
  }[];
  ventes: VenteCommercial[];
};

export async function fetchReleveCommissions() {
  const res = await authedFetch("/api/commercial/commissions");
  if (!res.ok) throw new Error("Erreur lors du chargement de vos commissions.");
  return res.json() as Promise<ReleveCommissions>;
}

/* ------------------------------------------------------ Pipeline commercial */

/**
 * Étapes du cycle de vente, dans l'ordre.
 *
 * Liste fermée : l'étape commande les colonnes, la probabilité et les
 * statistiques de transformation.
 */
export const ETAPES_PIPELINE = [
  "NOUVELLE",
  "QUALIFIEE",
  "DEVIS_ENVOYE",
  "NEGOCIATION",
  "GAGNEE",
  "PERDUE",
] as const;
export type EtapePipeline = (typeof ETAPES_PIPELINE)[number];

export const PRIORITES = ["BASSE", "MOYENNE", "HAUTE"] as const;
export type PrioriteOpportunite = (typeof PRIORITES)[number];

export type Opportunite = {
  id: string;
  titre: string;
  clientId: string | null;
  clientNom: string;
  etape: EtapePipeline;
  priorite: PrioriteOpportunite;
  montantEstime: number;
  nature: NatureVente;
  description: string | null;
  clotureEstimeeLe: string | null;
  etapeDepuisLe: string;
  motifPerte: string | null;
  referenceCommande: string | null;
  ordre: number;
  updatedAt: string;
  /** Déduits de l'étape par le serveur, pour que l'interface ne les recalcule pas. */
  probabilitePct: number;
  valeurPonderee: number;
  joursDansEtape: number;
  /** Ouverte et immobile depuis trop longtemps. */
  stagne: boolean;
};

export type TableauPipeline = {
  colonnes: { etape: EtapePipeline; probabilitePct: number; opportunites: Opportunite[] }[];
  totaux: {
    nbOuvertes: number;
    montantOuvert: number;
    valeurPonderee: number;
    nbStagnantes: number;
  };
};

export async function fetchPipeline() {
  const res = await authedFetch("/api/commercial/pipeline");
  if (!res.ok) throw new Error("Erreur lors du chargement de votre pipeline.");
  return res.json() as Promise<TableauPipeline>;
}

export async function fetchAffairesPerdues() {
  const res = await authedFetch("/api/commercial/pipeline/perdues");
  if (!res.ok) throw new Error("Erreur lors du chargement des affaires perdues.");
  return (await res.json()).perdues as (Opportunite & { clotureeLe: string | null })[];
}

type CorpsOpportunite = {
  titre: string;
  montantEstime: number;
  nature: NatureVente;
  priorite: PrioriteOpportunite;
  description: string;
  clotureEstimeeLe: string | null;
};

export async function creerOpportunite(o: CorpsOpportunite & { clientId: string | null; clientNom: string }) {
  const res = await authedFetch("/api/commercial/pipeline", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(o),
  });
  if (!res.ok) throw new Error((await res.json()).error ?? "Erreur lors de l'enregistrement de l'affaire.");
  return res.json() as Promise<Opportunite>;
}

export async function modifierOpportunite(id: string, o: CorpsOpportunite) {
  const res = await authedFetch(`/api/commercial/pipeline/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(o),
  });
  if (!res.ok) throw new Error((await res.json()).error ?? "Erreur lors de la modification de l'affaire.");
  return res.json() as Promise<Opportunite>;
}

/** Un motif est exigé pour une affaire perdue, le serveur le refuse sinon. */
export async function deplacerOpportunite(
  id: string,
  etape: EtapePipeline,
  extra: { motifPerte?: string; referenceCommande?: string } = {}
) {
  const res = await authedFetch(`/api/commercial/pipeline/${id}/etape`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ etape, ...extra }),
  });
  if (!res.ok) throw new Error((await res.json()).error ?? "Erreur lors du déplacement de l'affaire.");
  return res.json() as Promise<Opportunite>;
}

export async function supprimerOpportunite(id: string) {
  const res = await authedFetch(`/api/commercial/pipeline/${id}`, { method: "DELETE" });
  if (!res.ok) throw new Error((await res.json()).error ?? "Erreur lors de la suppression.");
  return res.json();
}

/* ------------------------------- Suivi d'un commercial par son encadrement */

export type SuiviCommercial = {
  membre: { id: string; nomComplet: string };
  objectifs: {
    id: string;
    titre: string | null;
    periode: PeriodeObjectif;
    debut: string;
    cibleCaXAF: number | null;
    cibleVentes: number | null;
    cibleRendezVous: number | null;
    /** Vrai quand l'objectif vient de l'encadrement, pas de l'intéressé. */
    fixeParEncadrement: boolean;
    definiParNom: string | null;
  }[];
  agenda: {
    debut: string;
    fin: string;
    creneaux: {
      id: string;
      jour: string;
      debutMinutes: number;
      finMinutes: number;
      activite: string;
      clientNom: string | null;
      statut: string;
    }[];
  };
  cotations: {
    id: string;
    reference: string;
    objet: string;
    clientNom: string;
    statut: StatutCotation;
    echeanceLe: string;
    responsableNom: string | null;
    enRetard: boolean;
  }[];
  portefeuille: {
    total: number;
    clients: {
      id: string;
      nom: string;
      pays: string | null;
      secteurActivite: string | null;
      chiffreAffaires: number | null;
    }[];
  };
};

export async function fetchSuiviCommercial(id: string) {
  const res = await authedFetch(`/api/direction/commercial/${id}/suivi`);
  if (!res.ok) throw new Error((await res.json()).error ?? "Erreur lors du chargement du suivi.");
  return res.json() as Promise<SuiviCommercial>;
}

/* ---------------------------------------------------------- Notifications */

/**
 * Un avis adressé au compte connecté.
 *
 * Le texte n'est pas transmis : le serveur envoie un type stable et ses
 * valeurs, et l'interface compose la phrase dans la langue du lecteur par la
 * clé « notif.<type> ».
 */
export type Notification = {
  id: string;
  type: string;
  donnees: Record<string, string> | null;
  lien: string | null;
  lueLe: string | null;
  createdAt: string;
};

export async function fetchNotifications() {
  const res = await authedFetch("/api/notifications");
  if (!res.ok) throw new Error("Erreur lors du chargement des notifications.");
  return res.json() as Promise<{ avis: Notification[]; nonLus: number }>;
}

export async function marquerAvisLu(id: string) {
  const res = await authedFetch(`/api/notifications/${id}/lu`, { method: "POST" });
  if (!res.ok) throw new Error("Erreur lors de la mise à jour.");
  return res.json();
}

export async function marquerTousAvisLus() {
  const res = await authedFetch("/api/notifications/lues", { method: "POST" });
  if (!res.ok) throw new Error("Erreur lors de la mise à jour.");
  return res.json();
}

/* ------------------------------------------------- Cotations commercial/PM */

export const STATUTS_COTATION = ["NON_TRAITEE", "EN_COURS", "TRAITEE", "CLOTUREE"] as const;
export type StatutCotation = (typeof STATUTS_COTATION)[number];

/** Déduite de l'échéance par le serveur, jamais saisie. */
export type UrgenceCotation = "CRITIQUE" | "HAUTE" | "MOYENNE" | "BASSE";

/** Un compte en mesure de traiter une cotation. */
export type Traitant = { id: string; nomComplet: string };

/** Une ligne de l'historique d'affectation. */
export type AffectationCotation = {
  id: string;
  ancienResponsableNom: string | null;
  nouveauResponsableNom: string;
  motif: string | null;
  parNom: string | null;
  automatique: boolean;
  createdAt: string;
};

export type PieceCotation = {
  id: string;
  origine: "BESOIN" | "COTATION";
  nomFichier: string;
  typeMime: string;
  taille: number;
  deposeParNom: string;
  createdAt: string;
};

/**
 * Mémo posé sur une demande, façon pense-bête.
 *
 * Il porte la précision qui arrive après la soumission, celle qui faisait
 * autrefois renvoyer le chiffrage pour correction alors qu'une phrase
 * suffisait.
 */
export type MemoCotation = {
  id: string;
  texte: string;
  couleur: CouleurNote;
  auteurId: string | null;
  auteurNom: string;
  createdAt: string;
  updatedAt: string;
};

export type DemandeCotation = {
  id: string;
  reference: string;
  objet: string;
  description: string | null;
  clientId: string | null;
  clientNom: string;
  commercialId: string | null;
  commercialNom: string;
  statut: StatutCotation;
  echeanceLe: string;
  traiteParId: string | null;
  traiteParNom: string | null;
  priseEnChargeLe: string | null;
  traiteeLe: string | null;
  recueLe: string | null;
  reponse: string | null;
  /** Mémos posés sur le dossier, du plus ancien au plus récent. */
  memos: MemoCotation[];
  /** Renseignés sur les dossiers renvoyés pour correction du temps où
      l'interface le proposait. Conservés pour que leur histoire se lise. */
  revisionDemandeeLe: string | null;
  motifRevision: string | null;
  nbRevisions: number;
  /** Le chef de projet responsable, désigné dès la soumission. */
  responsableId: string | null;
  responsableNom: string | null;
  affecteeLe: string | null;
  affectations: AffectationCotation[];
  createdAt: string;
  updatedAt: string;
  pieces: PieceCotation[];
  /** Déduits des dates par le serveur, pour que l'interface ne les recalcule pas. */
  enRetard: boolean;
  joursRestants: number;
  enCircuit: boolean;
  /** Null quand la demande n'attend plus le chef de projet. */
  urgence: UrgenceCotation | null;
  /** Affectée, mais personne n'a encore commencé. */
  enAttenteDePriseEnCharge: boolean;
  heuresAvantPriseEnCharge: number | null;
  heuresDeTraitement: number | null;
};

export type FileCotations = {
  demandes: DemandeCotation[];
  droits: {
    /** Déposer une demande. Pour qui vend : une demande naît d'une affaire. */
    soumettre: boolean;
    traiter: boolean;
    affecter: boolean;
    superviser: boolean;
    fileGlobale: boolean;
  };
  /** Vide pour qui ne voit pas la file entière : un commercial n'a pas à
      recevoir l'organigramme des chefs de projet. */
  traitants: Traitant[];
  moiId: string;
  totaux: {
    /** Toutes les demandes du périmètre, closes comprises. */
    soumises: number;
    enCircuit: number;
    nonTraitees: number;
    enCours: number;
    traitees: number;
    cloturees: number;
    enRetard: number;
    /** Le retard ventilé selon l'étape où il se produit. */
    enRetardAttente: number;
    enRetardEnCours: number;
    enRevision: number;
    /** Ce que le compte connecté doit personnellement, en tant que responsable. */
    mesDemandes: number;
    aPrendreEnCharge: number;
    nonAffectees: number;
    /** Null, et non zéro, quand rien n'est encore mesurable. */
    heuresMoyennesPriseEnCharge: number | null;
    heuresMoyennesTraitement: number | null;
    nbRendues: number;
    nbDansLeDelai: number;
    tauxTenuePct: number | null;
  };
};

/**
 * La file.
 *
 * « responsable » vaut un identifiant, « moi » pour ses propres dossiers, ou
 * « aucun » pour ceux que la répartition n'a pu attribuer.
 */
export async function fetchCotations(historique = false, responsable = "") {
  const parametres = new URLSearchParams();
  if (historique) parametres.set("historique", "1");
  if (responsable) parametres.set("responsable", responsable);
  const suffixe = parametres.toString();
  const res = await authedFetch(`/api/cotations${suffixe ? `?${suffixe}` : ""}`);
  if (!res.ok) throw new Error("Erreur lors du chargement des cotations.");
  return res.json() as Promise<FileCotations>;
}

/** Ouvre une demande. Lecture pure : consulter n'est pas prendre en charge. */
export async function fetchCotation(id: string) {
  const res = await authedFetch(`/api/cotations/${id}`);
  if (!res.ok) throw new Error((await res.json()).error ?? "Demande introuvable.");
  return res.json() as Promise<DemandeCotation>;
}

/* Les demandes partent en multipart et non en JSON : la pièce jointe voyage
   avec le formulaire, et l'encoder en base64 dans un corps JSON gonflerait la
   charge d'un tiers pour rien. */
export async function creerCotation(champs: {
  objet: string;
  description: string;
  clientId: string | null;
  clientNom: string;
  echeanceLe: string;
  piece: File | null;
}) {
  const corps = new FormData();
  corps.append("objet", champs.objet);
  corps.append("description", champs.description);
  corps.append("clientNom", champs.clientNom);
  if (champs.clientId) corps.append("clientId", champs.clientId);
  corps.append("echeanceLe", champs.echeanceLe);
  if (champs.piece) corps.append("piece", champs.piece);

  const res = await authedFetch("/api/cotations", { method: "POST", body: corps });
  if (!res.ok) throw new Error((await res.json()).error ?? "La demande n'a pas pu être envoyée.");
  return res.json() as Promise<DemandeCotation>;
}

export async function repondreCotation(id: string, reponse: string, piece: File | null) {
  const corps = new FormData();
  corps.append("reponse", reponse);
  if (piece) corps.append("piece", piece);

  const res = await authedFetch(`/api/cotations/${id}/reponse`, { method: "POST", body: corps });
  if (!res.ok) throw new Error((await res.json()).error ?? "La cotation n'a pas pu être envoyée.");
  return res.json() as Promise<DemandeCotation>;
}

export async function receptionnerCotation(id: string) {
  const res = await authedFetch(`/api/cotations/${id}/reception`, { method: "POST" });
  if (!res.ok) throw new Error((await res.json()).error ?? "La réception n'a pas pu être enregistrée.");
  return res.json() as Promise<DemandeCotation>;
}

/** Le responsable déclare commencer le chiffrage. */
export async function prendreEnChargeCotation(id: string) {
  const res = await authedFetch(`/api/cotations/${id}/prise-en-charge`, { method: "POST" });
  if (!res.ok) throw new Error((await res.json()).error ?? "La prise en charge a échoué.");
  return res.json() as Promise<DemandeCotation>;
}

/** Change le responsable d'une demande. Le motif est exigé. */
export async function reaffecterCotation(id: string, responsableId: string, motif: string) {
  const res = await authedFetch(`/api/cotations/${id}/reaffectation`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ responsableId, motif }),
  });
  if (!res.ok) throw new Error((await res.json()).error ?? "La réaffectation a échoué.");
  return res.json() as Promise<DemandeCotation>;
}

/* Le renvoi d'une cotation pour correction n'est plus proposé : une précision
   se pose en mémo, ce qui évite de défaire un chiffrage rendu pour une phrase.
   Les trois appels qui suivent remplacent « demanderRevisionCotation ». */

/** Pose un mémo sur une demande. */
export async function creerMemoCotation(
  demandeId: string,
  corps: { texte: string; couleur: CouleurNote }
) {
  const res = await authedFetch(`/api/cotations/${demandeId}/memos`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(corps),
  });
  if (!res.ok) throw new Error((await res.json()).error ?? "Le mémo n'a pas pu être enregistré.");
  return res.json() as Promise<MemoCotation>;
}

/** Corrige son propre mémo. */
export async function modifierMemoCotation(
  demandeId: string,
  memoId: string,
  corps: { texte: string; couleur: CouleurNote }
) {
  const res = await authedFetch(`/api/cotations/${demandeId}/memos/${memoId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(corps),
  });
  if (!res.ok) throw new Error((await res.json()).error ?? "Le mémo n'a pas pu être corrigé.");
  return res.json() as Promise<MemoCotation>;
}

/** Retire son propre mémo. */
export async function supprimerMemoCotation(demandeId: string, memoId: string) {
  const res = await authedFetch(`/api/cotations/${demandeId}/memos/${memoId}`, {
    method: "DELETE",
  });
  if (!res.ok) throw new Error((await res.json()).error ?? "Le mémo n'a pas pu être retiré.");
  return res.json();
}

export async function supprimerCotation(id: string) {
  const res = await authedFetch(`/api/cotations/${id}`, { method: "DELETE" });
  if (!res.ok) throw new Error((await res.json()).error ?? "Erreur lors du retrait de la demande.");
  return res.json();
}

/**
 * Télécharge une pièce jointe.
 *
 * Passe par fetch et non par un lien direct : la route exige le jeton, qu'une
 * balise d'ancrage ne sait pas porter. Le nom du fichier vient d'ici plutôt
 * que de l'en-tête, qu'on ne peut pas lire de façon fiable.
 */
export async function telechargerPieceCotation(piece: PieceCotation) {
  const res = await authedFetch(`/api/cotations/pieces/${piece.id}`);
  if (!res.ok) throw new Error("Cette pièce n'a pas pu être téléchargée.");
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const lien = document.createElement("a");
  lien.href = url;
  lien.download = piece.nomFichier;
  lien.click();
  // Sans cette libération, le fichier reste en mémoire jusqu'au rechargement.
  URL.revokeObjectURL(url);
}

/* ----------------------------------------------- Prix d'achat à renseigner */

export type LigneSansCout = {
  id: string;
  dateVente: string;
  referenceCommande: string | null;
  clientNom: string;
  vendeurNom: string;
  produit: string;
  nature: NatureVente;
  quantite: number;
  prixVente: number;
  montant: number;
};

export type FileSansCout = {
  total: number;
  caEnAttente: number;
  lignes: LigneSansCout[];
};

export async function fetchVentesSansCout() {
  const res = await authedFetch("/api/direction/ventes/sans-cout");
  if (!res.ok) throw new Error("Erreur lors du chargement des commandes à chiffrer.");
  return res.json() as Promise<FileSansCout>;
}

/** Null remet la ligne en attente, pour corriger un coût saisi par erreur. */
export async function renseignerCout(id: string, prixAchat: number | null) {
  const res = await authedFetch(`/api/direction/ventes/${id}/cout`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prixAchat }),
  });
  if (!res.ok) throw new Error((await res.json()).error ?? "Erreur lors de l'enregistrement du coût.");
  return res.json() as Promise<{ id: string; prixAchat: number | null; benefice: number | null }>;
}

/** Client proposé pendant la frappe, limité au périmètre du compte. */
export type SuggestionClient = {
  id: string;
  nom: string;
  pays: string | null;
  secteurActivite: string | null;
};

export async function chercherClients(q: string) {
  const res = await authedFetch(`/api/commercial/clients?q=${encodeURIComponent(q)}`);
  if (!res.ok) throw new Error("Erreur lors de la recherche de clients.");
  return (await res.json()).clients as SuggestionClient[];
}

/** Produit déjà vendu, avec sa nature et ses derniers prix connus. */
export type SuggestionProduit = {
  produit: string;
  nature: NatureVente;
  prixAchat: number;
  prixVente: number;
};

export async function fetchProduitsConnus() {
  const res = await authedFetch("/api/commercial/produits");
  if (!res.ok) throw new Error("Erreur lors du chargement des produits.");
  return (await res.json()).produits as SuggestionProduit[];
}

/**
 * Nature de ce qui est vendu.
 *
 * Elle fixe le taux de commission : 3 % sur le matériel, 5 % sur le service.
 * Le libellé du produit reste du texte libre et ne peut donc pas porter cette
 * règle, d'où un champ à part.
 */
export type NatureVente = "MATERIEL" | "SERVICE";

/** Barème maison, en pourcentage du bénéfice, par nature. */
export type BaremeCommission = Record<NatureVente, number>;

/** Les deux natures dans l'ordre d'affichage, matériel d'abord. */
export const NATURES_VENTE: NatureVente[] = ["MATERIEL", "SERVICE"];

/** Une ligne du document validé dans Zoho. */
export type LigneCommande = {
  produit: string;
  nature: NatureVente;
  quantite: number;
  prixVente: number;
};

/**
 * Commande validée, telle qu'on la recopie depuis Zoho.
 *
 * Pas de prix d'achat : le commercial ne le connaît pas, et la direction le
 * renseigne ensuite. La référence du document fait le lien avec l'original.
 */
export type NouvelleCommande = {
  /** Renseigné quand une suggestion a été retenue ; sinon la fiche est créée. */
  clientId: string | null;
  clientNom: string;
  nouveauClient: { pays: string; secteurActivite: string } | null;
  referenceCommande: string;
  dateVente: string;
  lignes: LigneCommande[];
};

export type CommandeEnregistree = {
  referenceCommande: string;
  nbLignes: number;
  montant: number;
  clientCree: boolean;
};

export async function creerCommande(commande: NouvelleCommande) {
  const res = await authedFetch("/api/commercial/ventes", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(commande),
  });
  if (!res.ok) throw new Error((await res.json()).error ?? "Erreur lors de l'enregistrement de la commande.");
  return res.json() as Promise<CommandeEnregistree>;
}

/**
 * Corrige une ligne de commande déjà enregistrée.
 *
 * Seuls les champs transmis changent. Le prix d'achat n'est pas de la partie,
 * il a sa propre capacité et son propre écran ; le vendeur non plus, le
 * changer déplacerait la commission de deux personnes à la fois.
 */
export async function modifierVente(
  id: string,
  champs: {
    produit?: string;
    nature?: NatureVente;
    quantite?: number;
    prixVente?: number;
    dateVente?: string;
  }
) {
  const res = await authedFetch(`/api/commercial/ventes/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(champs),
  });
  if (!res.ok) throw new Error((await res.json()).error ?? "Erreur lors de la modification.");
  return res.json();
}

/**
 * Ajoute une ligne à la commande dont « id » est une ligne.
 *
 * Le client, le vendeur, la référence et la date viennent de la commande :
 * ce sont les attributs du document, pas de la ligne.
 */
export async function ajouterLigneVente(
  id: string,
  ligne: { produit: string; nature: NatureVente; quantite: number; prixVente: number }
) {
  const res = await authedFetch(`/api/commercial/ventes/${id}/lignes`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(ligne),
  });
  if (!res.ok) throw new Error((await res.json()).error ?? "Erreur lors de l'ajout de la ligne.");
  return res.json();
}

/**
 * Retire une ligne.
 *
 * Le serveur refuse la dernière ligne d'une commande, parce que la retirer
 * efface la commande et sa référence Zoho. « commandeEntiere » est l'intention
 * explicite qu'il attend pour passer outre, demandée à l'utilisateur en termes
 * clairs : il ne supprime pas une ligne, il supprime la commande.
 */
export async function supprimerVente(id: string, commandeEntiere = false) {
  const suffixe = commandeEntiere ? "?commandeEntiere=1" : "";
  const res = await authedFetch(`/api/commercial/ventes/${id}${suffixe}`, { method: "DELETE" });
  if (!res.ok) {
    const corps = await res.json();
    const erreur = new Error(corps.error ?? "Erreur lors de la suppression.") as Error & {
      code?: string;
    };
    erreur.code = corps.code;
    throw erreur;
  }
  return res.json();
}

/* ---------------------------------------------------------------- Équipes */

/** Chiffres communs à tout lot de projets, du plus global au plus fin. */
export type BilanProjets = {
  total: number;
  ouverts: number;
  livres: number;
  enRetard: number;
  annules: number;
  budgetPilote: number;
  budgetOuvert: number;
  /** null tant que rien n'est livré : on ne juge pas un délai sans livraison. */
  respectDelaisPct: number | null;
  avancementMoyenPct: number | null;
  derniereLivraison: string | null;
};

export type ApercuEquipes = {
  commerciale: {
    effectif: number;
    effectifActif: number;
    nbPays: number;
    chiffreAffaires: number;
    benefice: number;
    nbVentes: number;
  };
  projet: { effectif: number; effectifActif: number; nbPays: number } & BilanProjets;
};

export async function fetchApercuEquipes() {
  const res = await authedFetch("/api/direction/equipes");
  if (!res.ok) throw new Error("Erreur lors du chargement des équipes.");
  return res.json() as Promise<ApercuEquipes>;
}

export type MembreCommercial = {
  id: string;
  nomComplet: string;
  identifiant: string;
  email: string | null;
  fonction: string | null;
  role: Role;
  actif: boolean;
  pays: string | null;
  chiffreAffaires: number;
  benefice: number;
  nbVentes: number;
  derniereVente: string | null;
  /** Cumul des commissions, chaque vente au taux de sa nature. */
  commission: number | null;
};

export type EquipeCommerciale = { membres: MembreCommercial[]; pays: string[] };

export async function fetchEquipeCommerciale(filtres: { recherche?: string; pays?: string } = {}) {
  const params = new URLSearchParams();
  if (filtres.recherche) params.set("recherche", filtres.recherche);
  if (filtres.pays) params.set("pays", filtres.pays);
  const suffixe = params.toString() ? `?${params}` : "";
  const res = await authedFetch(`/api/direction/equipe-commerciale${suffixe}`);
  if (!res.ok) throw new Error("Erreur lors du chargement de l'équipe commerciale.");
  return res.json() as Promise<EquipeCommerciale>;
}

/** Une vente vue du côté de celui qui l'a faite, règlement compris. */
export type VenteCommercial = {
  id: string;
  dateVente: string;
  clientNom: string;
  produit: string;
  /** Référence du document Zoho d'où vient la ligne. */
  referenceCommande?: string | null;
  /** Absente des vues qui n'ont pas besoin du taux appliqué. */
  nature?: NatureVente;
  /** Taux appliqué à cette ligne, barème de sa nature ou taux négocié. */
  tauxPct?: number;
  quantite: number;
  /** Prix unitaire, ce qui se saisit. « montant » en est le produit par la
      quantité. Présent sur les vues qui permettent de corriger la ligne. */
  prixVente?: number;
  montant: number;
  /**
   * Null tant que la direction n'a pas renseigné le prix d'achat.
   *
   * Zéro voudrait dire « vendue sans marge », ce qui est une information ;
   * null dit « on ne sait pas encore », ce qui n'en est pas une. Les écrans
   * écrivent alors « à chiffrer ».
   */
  benefice: number | null;
  /**
   * Toujours un montant depuis que l'assiette est le chiffre d'affaires.
   *
   * Elle était nulle tant que le prix d'achat manquait, ce qui laissait le
   * commercial sans réponse pendant des semaines. Le bénéfice au-dessus,
   * lui, reste nul dans ce cas : les deux ne se suivent plus.
   */
  commission: number;
  /** Null tant que la commission n'a pas été versée. */
  commissionVerseeLe: string | null;
};

export type FicheCommercial = {
  membre: {
    id: string;
    nomComplet: string;
    identifiant: string;
    email: string | null;
    fonction: string | null;
    role: Role;
    actif: boolean;
    pays: string | null;
    dernierAcces: string | null;
    responsable: { id: string; nomComplet: string } | null;
    /** Barème maison, par nature de ce qui est vendu. */
    bareme: BaremeCommission;
    /** Non nul quand un taux particulier a été négocié : il remplace le barème. */
    tauxNegociePct: number | null;
  };
  chiffreAffaires: number;
  benefice: number;
  commissions: number;
  margePct: number;
  nbVentes: number;
  nbClients: number;
  partEquipePct: number;
  rang: number;
  effectifEquipe: number;
  derniereVente: string | null;
  parMois: { mois: string; ca: number; benefice: number; nbVentes: number }[];
  ventes: VenteCommercial[];
};

export async function fetchFicheCommercial(id: string) {
  const res = await authedFetch(`/api/direction/commercial/${id}`);
  if (res.status === 404) throw new Error("Commercial introuvable.");
  if (!res.ok) throw new Error("Erreur lors du chargement de la fiche.");
  return res.json() as Promise<FicheCommercial>;
}

/* ----------------------------------------------------------- Équipe projet */

export type StatutProjet = "EN_PREPARATION" | "EN_COURS" | "EN_PAUSE" | "LIVRE" | "ANNULE";

export type MembreProjet = {
  id: string;
  nomComplet: string;
  identifiant: string;
  email: string | null;
  fonction: string | null;
  role: Role;
  actif: boolean;
  pays: string | null;
} & BilanProjets;

export type EquipeProjet = { membres: MembreProjet[]; pays: string[] };

export async function fetchEquipeProjet(filtres: { recherche?: string; pays?: string } = {}) {
  const params = new URLSearchParams();
  if (filtres.recherche) params.set("recherche", filtres.recherche);
  if (filtres.pays) params.set("pays", filtres.pays);
  const suffixe = params.toString() ? `?${params}` : "";
  const res = await authedFetch(`/api/direction/equipe-projet${suffixe}`);
  if (!res.ok) throw new Error("Erreur lors du chargement de l'équipe projet.");
  return res.json() as Promise<EquipeProjet>;
}

export type Projet = {
  id: string;
  nom: string;
  clientNom: string;
  statut: StatutProjet;
  budget: number;
  avancementPct: number;
  dateDebut: string;
  dateFinPrevue: string;
  dateFinReelle: string | null;
  /** Vente d'origine : ce qui a été vendu, et par qui. */
  produit: string | null;
  vendeurNom: string | null;
  enRetard: boolean;
  /** Jours d'écart à l'échéance promise, négatif si livré en avance. */
  joursDeDerive: number | null;
};

export type FicheChefProjet = {
  membre: {
    id: string;
    nomComplet: string;
    identifiant: string;
    email: string | null;
    fonction: string | null;
    role: Role;
    actif: boolean;
    pays: string | null;
    dernierAcces: string | null;
  };
  rang: number;
  effectifEquipe: number;
  projets: Projet[];
} & BilanProjets;

export async function fetchFicheChefProjet(id: string) {
  const res = await authedFetch(`/api/direction/chef-projet/${id}`);
  if (res.status === 404) throw new Error("Chef de projet introuvable.");
  if (!res.ok) throw new Error("Erreur lors du chargement de la fiche.");
  return res.json() as Promise<FicheChefProjet>;
}

/* ------------------------------------------------------------ Partenaires */

export type TypePartenaire = "EDITEUR" | "CONSTRUCTEUR" | "DISTRIBUTEUR" | "SERVICES";

export type ConditionPartenariat = {
  id: string;
  libelle: string;
  exigence: string;
  situation: string | null;
  satisfaite: boolean;
  /** Vrai quand le verdict vient des ventes et non d'une case cochée. */
  mesuree: boolean;
  seuil: number | null;
  realise: number | null;
  progressionPct: number | null;
};

export type Partenaire = {
  id: string;
  nom: string;
  type: TypePartenaire;
  siteWeb: string | null;
  paliers: string[];
  niveauActuel: string;
  /** -1 si le niveau courant ne figure pas dans l'échelle déclarée. */
  rangActuel: number;
  niveauSuivant: string | null;
  auSommet: boolean;
  depuis: string | null;
  channelManager: { nom: string | null; email: string | null; telephone: string | null } | null;
  notes: string | null;
  conditions: ConditionPartenariat[];
  conditionsRemplies: number;
  conditionsTotal: number;
  caDouzeMois: number;
  caTotal: number;
  beneficeDouzeMois: number;
  nbVentesDouzeMois: number;
  produits: string[];
};

export async function fetchPartenaires() {
  const res = await authedFetch("/api/direction/partenaires");
  if (!res.ok) throw new Error("Erreur lors du chargement des partenaires.");
  return res.json() as Promise<{ partenaires: Partenaire[] }>;
}

/* ------------------------------------------------------------- Campagnes */

export type TypeCampagne = "MAILING" | "NEWSLETTER";
export type StatutCampagne = "BROUILLON" | "PRETE" | "ENVOYEE" | "ECHEC";

export type CampagneResume = {
  id: string;
  type: TypeCampagne;
  titre: string;
  objet: string;
  statut: StatutCampagne;
  fichierSource: string | null;
  creeParNom: string;
  envoyeeLe: string | null;
  createdAt: string;
  nbDestinataires: number;
};

export type DestinataireCampagne = { email: string; nom: string | null };

export type AnalyseDestinataires = {
  fichier: string;
  lignesLues: number;
  /** Colonne retenue, null si l'adresse a été trouvée en balayant les cellules. */
  colonneEmail: string | null;
  /** Vrai quand le fichier n'avait pas de ligne d'entête. */
  sansEntete: boolean;
  nbDestinataires: number;
  /** Valeurs qui ressemblaient à une adresse sans en être une. */
  rejetees: number;
  apercu: DestinataireCampagne[];
  destinataires: DestinataireCampagne[];
};

export async function fetchCampagnes(type: TypeCampagne) {
  const res = await authedFetch(`/api/campagnes?type=${type}`);
  if (!res.ok) throw new Error("Erreur lors du chargement des campagnes.");
  return res.json() as Promise<{ campagnes: CampagneResume[] }>;
}

export async function analyserDestinataires(fichier: File) {
  const corps = new FormData();
  corps.append("file", fichier);
  const res = await authedFetch("/api/campagnes/destinataires/analyser", { method: "POST", body: corps });
  if (!res.ok) throw new Error((await res.json()).error ?? "Fichier illisible.");
  return res.json() as Promise<AnalyseDestinataires>;
}

export async function creerCampagne(data: {
  type: TypeCampagne;
  titre: string;
  objet: string;
  contenuHtml: string;
  fichierSource: string | null;
  destinataires: DestinataireCampagne[];
}) {
  const res = await authedFetch("/api/campagnes", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (!res.ok) throw new Error((await res.json()).error ?? "Erreur lors de la création.");
  return res.json() as Promise<{ id: string; titre: string; statut: StatutCampagne }>;
}

export async function supprimerCampagne(id: string) {
  const res = await authedFetch(`/api/campagnes/${id}`, { method: "DELETE" });
  if (!res.ok && res.status !== 204) throw new Error("Erreur lors de la suppression.");
}

/* ---------------------------------------- Tableau de bord du chef de projet */

/**
 * Ce que mesure le tableau de bord du chef de projet.
 *
 * Du temps et de la charge, là où les autres rôles comptent de l'argent. Il ne
 * porte que les dossiers dont il est le responsable : il peut en consulter
 * d'autres, il n'est comptable que des siens.
 */
export type TableauChefProjet = {
  charge: {
    aPrendreEnCharge: number;
    enTraitement: number;
    enRetard: number;
    transmises: number;
    /** La plus longue attente avant prise en charge, en heures. */
    plusLongueAttenteH: number | null;
  };
  delais: {
    priseEnChargeH: number | null;
    chiffrageH: number | null;
    tenuePct: number | null;
    nbRendues: number;
    nbRevisions: number;
  };
  total: number;
  /** Huit semaines, du lundi le plus ancien au lundi en cours. */
  semaines: { cle: string; recues: number; rendues: number }[];
  file: {
    id: string;
    reference: string;
    objet: string;
    clientNom: string;
    commercialNom: string;
    statut: StatutCotation;
    echeanceLe: string;
    /** Quand la demande est arrivée : distingue l'urgence récente du dossier
        qui dort depuis trois semaines, que la seule échéance confond. */
    soumiseLe: string;
    urgence: UrgenceCotation | null;
    joursRestants: number;
    enRetard: boolean;
    priseEnCharge: boolean;
  }[];
  demandeurs: Repartition[];
};

export async function fetchTableauChefProjet() {
  const res = await authedFetch("/api/chef-projet/tableau-de-bord");
  if (!res.ok) throw new Error("Erreur lors du chargement du tableau de bord.");
  return res.json() as Promise<TableauChefProjet>;
}

/* ------------------------------- Pilotage de la force de vente */

/**
 * Ce que lit le responsable commercial sur son tableau de bord.
 *
 * Son périmètre est la force de vente entière, tous pays du groupe. Les
 * cibles individuelles valent null quand aucun objectif n'est posé, ce qui
 * n'est pas un objectif à zéro et appelle une autre réaction.
 */
export type PilotageCommercial = {
  objectif: {
    annee: number;
    cible: number | null;
    realise: number;
    atteintePct: number | null;
    partEcoulee: number;
    nbAvecObjectif: number;
    effectif: number;
  };
  mois: { ca: number; variationPct: number | null };
  pipeline: { pondere: number; resteApresPipeline: number | null };
  alertes: {
    sansObjectif: number;
    sousTrajectoire: number;
    silencieux: number;
    seuilSilenceJours: number;
  };
  /** Douze mois glissants, mois vides compris. */
  parMois: { mois: string; ca: number; nbVentes: number }[];
  portefeuille: {
    total: number;
    /** Pays null : les fiches dont le pays n'a jamais été renseigné. */
    parPays: { pays: string | null; clients: number; ca: number }[];
  };
  concentration: {
    /** Combien de clients cumulent 80 % du chiffre. La mesure de Pareto. */
    nbPourQuatreVingts: number | null;
    nbClients: number;
    /** Ce que pèsent les vingt premiers, qui ne font pas 80 % partout. */
    partTetePct: number | null;
    tete: { id: string; nom: string; pays: string | null; ca: number; partPct: number }[];
  };
  /** Un enregistrement par pays où le groupe est présent, pour la carte. */
  carte: {
    /** Code ISO 3166-1 alpha-2, en minuscules. */
    iso: string;
    nom: string;
    clients: number;
    ca: number;
    benefice: number;
    nbVentes: number;
    nbCommerciaux: number;
  }[];
  /** Les produits et services classés par bénéfice dégagé sur l'année. */
  produits: {
    beneficeTotal: number;
    nbProduits: number;
    tete: {
      produit: string;
      benefice: number;
      ca: number;
      nbVentes: number;
      /** Ventes encore sans prix d'achat : le bénéfice les ignore. */
      nbSansCout: number;
      partPct: number;
    }[];
  };
  commerciaux: {
    id: string;
    nomComplet: string;
    pays: string | null;
    chiffreAffaires: number;
    /** Sur les seules ventes chiffrées ; « nbSansCout » dit ce qui manque. */
    benefice: number;
    nbSansCout: number;
    cible: number | null;
    atteintePct: number | null;
    derniereVente: string | null;
    nbVentes: number;
    silencieux: boolean;
  }[];
  parPays: { pays: string; ca: number; nbVentes: number }[];
};

export async function fetchPilotageCommercial() {
  const res = await authedFetch("/api/direction/pilotage-commercial");
  if (!res.ok) throw new Error("Erreur lors du chargement du tableau de bord.");
  return res.json() as Promise<PilotageCommercial>;
}

/** Le résumé d'un marché, derrière une forme de la carte. */
export type FichePays = {
  iso: string;
  nom: string;
  annee: number;
  partEcoulee: number;
  chiffreAffaires: number;
  benefice: number;
  margePct: number | null;
  nbVentes: number;
  ventesSansCout: number;
  nbClients: number;
  clientsActifs: number;
  derniereVente: string | null;
  commerciaux: {
    id: string;
    nom: string;
    chiffreAffaires: number;
    benefice: number;
    nbVentes: number;
    derniereVente: string | null;
    cibleAnnuelle: number | null;
    /** Vrai s'il est rattaché à ce pays, par opposition à y avoir vendu. */
    base: boolean;
  }[];
  clients: {
    id: string | null;
    nom: string;
    chiffreAffaires: number;
    benefice: number;
    nbVentes: number;
  }[];
  produits: {
    produit: string;
    chiffreAffaires: number;
    benefice: number;
    nbVentes: number;
  }[];
  parMois: { mois: string; ca: number; benefice: number; nbVentes: number }[];
};

export async function fetchFichePays(iso: string) {
  const res = await authedFetch(`/api/direction/pays/${encodeURIComponent(iso)}`);
  if (res.status === 404) throw new Error("Aucune activité sur ce marché.");
  if (!res.ok) throw new Error("Erreur lors du chargement du marché.");
  return res.json() as Promise<FichePays>;
}

/* ------------------------------------------------------- Grands comptes */

export type EtatGrandCompte = "EN_COURS" | "BIENTOT_ECHU" | "EN_ARBITRAGE" | "LIBERE";

export type GrandCompte = {
  id: string;
  client: {
    id: string;
    nom: string;
    ville: string | null;
    pays: string | null;
    secteurActivite: string | null;
    emailContact: string | null;
    telephone: string | null;
    chiffreAffaires: string | number | null;
  };
  titulaireId: string | null;
  titulaireNom: string | null;
  attribueParNom: string | null;
  debutCycle: string;
  derniereVente: string | null;
  etat: EtatGrandCompte;
  echeance: string | null;
  joursRestants: number | null;
  referenceCycle: string | null;
  relanceParUneVente: boolean;
  prolongeable: boolean;
};

export type MembreEquipeGC = {
  id: string;
  nomComplet: string;
  pays: string | null;
  total: number;
  enArbitrage: number;
  bientotEchus: number;
};

export type MouvementGrandCompte = {
  id: string;
  type: "ATTRIBUTION" | "PROLONGATION" | "TRANSFERT" | "LIBERATION";
  auteurNom: string | null;
  deNom: string | null;
  versNom: string | null;
  motif: string | null;
  createdAt: string;
};

export type CandidatGrandCompte = {
  id: string;
  nom: string;
  ville: string | null;
  pays: string | null;
  secteurActivite: string | null;
  chiffreAffaires: string | number | null;
  proprietaire: { nomComplet: string } | null;
};

/** Erreur metier de l'arbitrage : le serveur nomme le refus. */
export type ErreurArbitrage = Error & { code?: string };

async function lireErreur(res: Response, defaut: string): Promise<never> {
  const corps = await res.json().catch(() => ({}));
  const e: ErreurArbitrage = new Error(corps.message ?? corps.error ?? defaut);
  e.code = corps.error;
  throw e;
}

export async function fetchMesGrandsComptes() {
  const res = await authedFetch("/api/grands-comptes/miens");
  if (!res.ok) throw new Error("Erreur lors du chargement des grands comptes.");
  return res.json() as Promise<{ comptes: GrandCompte[]; attendu: number; enArbitrage: number }>;
}

export async function fetchGrandsComptes() {
  const res = await authedFetch("/api/grands-comptes");
  if (!res.ok) throw new Error("Erreur lors du chargement des grands comptes.");
  return res.json() as Promise<{ comptes: GrandCompte[]; attendu: number; equipe: MembreEquipeGC[] }>;
}

export async function fetchCandidatsGrandCompte(q: string, pour: string) {
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (pour) params.set("pour", pour);
  const res = await authedFetch(`/api/grands-comptes/candidats?${params}`);
  if (!res.ok) throw new Error("Erreur lors de la recherche de clients.");
  return res.json() as Promise<CandidatGrandCompte[]>;
}

export async function attribuerGrandCompte(clientId: string, titulaireId: string) {
  const res = await authedFetch("/api/grands-comptes", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ clientId, titulaireId }),
  });
  if (!res.ok) await lireErreur(res, "Attribution impossible.");
  return res.json() as Promise<{ id: string }>;
}

export async function prolongerGrandCompte(id: string, motif: string) {
  const res = await authedFetch(`/api/grands-comptes/${id}/prolonger`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ motif }),
  });
  if (!res.ok) await lireErreur(res, "Prolongation impossible.");
  return res.json() as Promise<{ prolongeJusquau: string }>;
}

export async function transfererGrandCompte(id: string, versUtilisateurId: string, motif: string) {
  const res = await authedFetch(`/api/grands-comptes/${id}/transferer`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ versUtilisateurId, motif }),
  });
  if (!res.ok) await lireErreur(res, "Transfert impossible.");
  return res.json() as Promise<{ ok: true }>;
}

export async function libererGrandCompte(id: string, motif: string) {
  const res = await authedFetch(`/api/grands-comptes/${id}/liberer`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ motif }),
  });
  if (!res.ok) await lireErreur(res, "Liberation impossible.");
  return res.json() as Promise<{ ok: true }>;
}

export async function fetchMouvementsGrandCompte(id: string) {
  const res = await authedFetch(`/api/grands-comptes/${id}/mouvements`);
  if (!res.ok) throw new Error("Erreur lors du chargement de l'historique.");
  return res.json() as Promise<MouvementGrandCompte[]>;
}

/* ------------------------------------- Décharges de dépôt d'offre de services */

export type Decharge = {
  id: string;
  nomFichier: string;
  typeMime: string;
  taille: number;
  objet: string | null;
  deposeeLe: string;
  deposeParNom: string | null;
  createdAt: string;
};

/** Deux mégaoctets, et le navigateur le sait avant d'envoyer quoi que ce soit. */
/**
 * Entrée en vigueur du contact obligatoire.
 *
 * Copie de `ENTREE_EN_VIGUEUR_CONTACT` dans `backend/src/lib/contactRequis.ts`,
 * que l'interface ne peut pas importer. Les deux doivent bouger ensemble :
 * l'écran qui exigerait avant la route ferait saisir pour rien, et l'inverse
 * laisserait la route refuser un formulaire qui ne marque aucun champ.
 */
export const ENTREE_EN_VIGUEUR_CONTACT = new Date("2027-01-01T00:00:00.000Z");

/** Les trois valeurs qui rendent un prospect joignable. */
export const CHAMPS_CONTACT = ["nomContactInterne", "emailContact", "telephone"] as const;

export const TAILLE_MAX_DECHARGE = 2 * 1024 * 1024;
export const EXTENSIONS_DECHARGE = ".pdf,.png,.jpg,.jpeg,.webp,.heic,.heif";
export const TYPES_DECHARGE_ACCEPTES = [
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/heic",
  "image/heif",
];

export async function fetchDecharges(clientId: string) {
  const res = await authedFetch(`/api/clients/${clientId}/decharges`);
  if (!res.ok) throw new Error("Erreur lors du chargement des décharges.");
  return res.json() as Promise<Decharge[]>;
}

export async function deposerDecharge(
  clientId: string,
  fichier: File,
  champs: { objet?: string; deposeeLe?: string }
) {
  const corps = new FormData();
  corps.append("fichier", fichier);
  if (champs.objet) corps.append("objet", champs.objet);
  if (champs.deposeeLe) corps.append("deposeeLe", champs.deposeeLe);

  /* Pas d'en-tête Content-Type : le navigateur doit poser lui-même la
     frontière du multipart, et l'écraser casse l'envoi sans message clair. */
  const res = await authedFetch(`/api/clients/${clientId}/decharges`, {
    method: "POST",
    body: corps,
  });
  if (!res.ok) {
    const c = await res.json().catch(() => ({}));
    throw new Error(c.message ?? c.error ?? "Le dépôt de la décharge a échoué.");
  }
  return res.json() as Promise<Decharge>;
}

export async function supprimerDecharge(dechargeId: string) {
  const res = await authedFetch(`/api/clients/decharges/${dechargeId}`, { method: "DELETE" });
  if (!res.ok) {
    const c = await res.json().catch(() => ({}));
    throw new Error(c.error ?? "La suppression a échoué.");
  }
}

/**
 * Télécharge une décharge.
 *
 * Par fetch et non par un lien direct, comme les pièces de cotation : la
 * route exige le jeton, qu'une balise d'ancrage ne sait pas porter. Un href
 * vers cette adresse aurait affiché une erreur d'authentification au lieu du
 * fichier, et seulement au clic, bien après la relecture du code.
 */
export async function telechargerDecharge(d: Pick<Decharge, "id" | "nomFichier">) {
  const res = await authedFetch(`/api/clients/decharges/${d.id}/fichier`);
  if (!res.ok) throw new Error("Cette décharge n'a pas pu être téléchargée.");
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const lien = document.createElement("a");
  lien.href = url;
  lien.download = d.nomFichier;
  lien.click();
  // Sans cette libération, le fichier reste en mémoire jusqu'au rechargement.
  URL.revokeObjectURL(url);
}

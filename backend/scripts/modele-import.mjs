/**
 * Fabrique le modèle de fichier client remis aux commerciaux.
 *
 * Le modèle n'est pas un format imposé : l'import reconnaît les colonnes par
 * leur intitulé puis par leur contenu, et sait lire un fichier qui ne lui
 * ressemble pas. Il sert à montrer ce que l'outil sait retenir, et surtout à
 * éviter les deux pertes les plus fréquentes : un fichier sans raison sociale
 * exploitable, et des coordonnées empilées dans une seule case.
 *
 * Régénérer après toute modification de CLIENT_FIELDS ou de la liste des
 * secteurs, sinon le modèle enseigne un format que l'outil ne connaît plus :
 *   node scripts/modele-import.mjs
 */
import * as XLSX from "xlsx";
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ICI = dirname(fileURLToPath(import.meta.url));
const SORTIE = resolve(ICI, "../../frontend/public/modele-clients-easytech.xlsx");

/* Les intitulés sont ceux que la reconnaissance identifie sans hésiter. Elle
   en accepte bien d'autres, « Societe », « Mail », « Tel » : ceux-ci sont les
   plus explicites pour quelqu'un qui découvre le fichier. */
const COLONNES = [
  "Nom du client",
  "Secteur d'activité",
  "Adresse physique",
  "Ville",
  "Pays",
  "Site web",
  "Adresse mail",
  "Téléphone",
  "Nom du contact",
  "Chiffre d'affaires",
  "Notes",
];

/* Entreprises inventées, mais plausibles : raisons sociales avec leur forme
   juridique, numéros au format local, un secteur par grande famille. Les
   adresses de domaine sont volontairement fictives. */
const EXEMPLES = [
  {
    "Nom du client": "Cimenteries Atlantique SA",
    "Secteur d'activité": "Industrie & mines",
    "Adresse physique": "Zone industrielle de Bonabéri, BP 4521",
    Ville: "Douala",
    Pays: "Cameroun",
    "Site web": "www.cimatlantique.cm",
    "Adresse mail": "p.essomba@cimatlantique.cm",
    Téléphone: "+237 233 39 12 40",
    "Nom du contact": "Pauline ESSOMBA, Directrice des achats",
    "Chiffre d'affaires": 48000000,
    Notes: "Renouvelle son parc informatique chaque début d'exercice.",
  },
  {
    "Nom du client": "Sahel Agro Distribution SARL",
    "Secteur d'activité": "Agroalimentaire",
    "Adresse physique": "Avenue Ahmadou Ahidjo, quartier Djamboutou",
    Ville: "Garoua",
    Pays: "Cameroun",
    "Site web": "",
    "Adresse mail": "contact@sahelagro.cm",
    Téléphone: "+237 699 41 08 77",
    "Nom du contact": "",
    "Chiffre d'affaires": 12500000,
    Notes: "Adresse de service : demander le nom du responsable au prochain appel.",
  },
  {
    "Nom du client": "Groupe Hôtelier Mont Febe",
    "Secteur d'activité": "Tourisme & hôtellerie",
    "Adresse physique": "Boulevard du 20 Mai",
    Ville: "Yaoundé",
    Pays: "Cameroun",
    "Site web": "www.montfebe-hotels.cm",
    "Adresse mail": "a.ngassa@montfebe-hotels.cm",
    Téléphone: "+237 222 21 40 02 / +237 677 85 33 11",
    "Nom du contact": "Albert NGASSA, Responsable informatique",
    "Chiffre d'affaires": 31000000,
    Notes: "Deux numéros dans la même case : le second est gardé en contact supplémentaire.",
  },
  {
    "Nom du client": "Clinique du Littoral ETS",
    "Secteur d'activité": "Santé & pharmacie",
    "Adresse physique": "Rue Koloko, Akwa",
    Ville: "Douala",
    Pays: "Cameroun",
    "Site web": "",
    "Adresse mail": "",
    Téléphone: "+237 233 43 76 15",
    "Nom du contact": "Dr Marthe TCHUENTE",
    "Chiffre d'affaires": "",
    Notes: "Fiche volontairement incomplète : seul le nom est obligatoire.",
  },
  {
    "Nom du client": "Bâtir Plus Construction SARL",
    "Secteur d'activité": "BTP & construction",
    "Adresse physique": "Carrefour Nkoabang",
    Ville: "Yaoundé",
    Pays: "Cameroun",
    "Site web": "www.batirplus.cm",
    "Adresse mail": "j.fotso@batirplus.cm",
    Téléphone: "677 02 19 54",
    "Nom du contact": "Joseph FOTSO, Gérant",
    "Chiffre d'affaires": 8750000,
    Notes: "",
  },
];

/** Le mode d'emploi, en regard : deux colonnes, lisibles sans formatage. */
const NOTICE = [
  ["Modèle de fichier client, EasyTech ERP", ""],
  ["", ""],
  ["Ce modèle montre ce que l'outil sait retenir.", ""],
  ["Il n'est pas un format obligatoire : l'import reconnaît les colonnes", ""],
  ["par leur intitulé, puis par leur contenu. Un fichier qui ne ressemble", ""],
  ["pas à celui-ci sera lu quand même.", ""],
  ["", ""],
  ["CE QUI COMPTE VRAIMENT", ""],
  ["", ""],
  ["Une entreprise par ligne", "Jamais deux sociétés dans la même ligne."],
  ["Le nom est la seule colonne obligatoire", "Sans raison sociale, la ligne est écartée."],
  ["Une information par colonne", "Ne pas empiler l'adresse et le mail dans une seule case."],
  ["", ""],
  ["CE QUE L'OUTIL FAIT TOUT SEUL", ""],
  ["", ""],
  ["Les doublons", "Un client déjà connu n'est jamais recréé. Ce que votre fichier apporte en plus complète sa fiche ; s'il n'apporte rien, la ligne est ignorée."],
  ["Les coordonnées multiples", "Deux numéros ou deux adresses dans une case : le premier renseigne la fiche, les autres sont gardés en contacts supplémentaires."],
  ["Les secteurs", "Votre vocabulaire est ramené à celui de l'ERP. « Informatique », « IT » et « numérique » deviennent le même secteur."],
  ["Les montants", "« 12 500 000 », « 12.5M » ou « 3,5M » sont compris."],
  ["Le pays", "Un commercial ne vend que sur son territoire : ses fiches y sont rattachées, quel que soit le pays écrit dans le fichier."],
  ["", ""],
  ["CE QUI VOUS SERA SIGNALÉ", ""],
  ["", ""],
  ["Les adresses de service", "contact@, info@, sales@ n'atteignent personne en particulier. Cherchez le nom d'un interlocuteur avant de prospecter."],
  ["Les lignes sans nom", "Comptées et montrées avant l'enregistrement."],
  ["Le verdict de chaque ligne", "Vous voyez ce qui entrera, ce qui complétera une fiche existante et ce qui sera ignoré, avant que rien ne soit écrit."],
  ["", ""],
  ["FORMATS ACCEPTÉS", ""],
  ["", ""],
  ["Excel, CSV, JSON", "Lecture par colonnes. Toutes les feuilles d'un classeur sont lues."],
  ["Word, PDF", "Lus aussi, y compris les tableaux d'un Word. Un texte suivi donne moins qu'un tableau."],
  ["Images, PDF scannés", "Non lisibles : le texte y est dessiné, pas écrit. À ressaisir."],
  ["Taille", "25 Mo au maximum."],
];

const classeur = XLSX.utils.book_new();

const feuilleClients = XLSX.utils.json_to_sheet(EXEMPLES, { header: COLONNES });
feuilleClients["!cols"] = [
  { wch: 30 }, { wch: 26 }, { wch: 34 }, { wch: 14 }, { wch: 12 },
  { wch: 24 }, { wch: 30 }, { wch: 30 }, { wch: 34 }, { wch: 18 }, { wch: 60 },
];
XLSX.utils.book_append_sheet(classeur, feuilleClients, "Clients");

const feuilleNotice = XLSX.utils.aoa_to_sheet(NOTICE);
feuilleNotice["!cols"] = [{ wch: 42 }, { wch: 92 }];
XLSX.utils.book_append_sheet(classeur, feuilleNotice, "Mode d'emploi");

mkdirSync(dirname(SORTIE), { recursive: true });
writeFileSync(SORTIE, XLSX.write(classeur, { type: "buffer", bookType: "xlsx" }));
console.log(`Modèle écrit : ${SORTIE}`);
console.log(`${EXEMPLES.length} exemples, ${COLONNES.length} colonnes.`);

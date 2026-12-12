// L'écran du compte. Toute la logique est dans client.mjs ; ici, seulement les boutons, les messages
// et le stockage de l'appareil. Aucun texte pour le joueur n'est écrit dans ce fichier : chaque phrase est une clé
// de textes.mjs, rendue dans la langue choisie. Seul le relevé d'essai (et ses lignes) reste écrit ici, en français.

import * as K from './contrat.mjs';
import { client } from './client.mjs';
import { REGLAGES } from './reglages.mjs';
import { lienJeu } from './lien-jeu.mjs';
import { melanger } from './noyau.mjs';
import { lireDemande, enSol, totalJoueur, texteOperation } from './operation.mjs';
import { LANGUES, REGIONS, texte, existe, langueDuNavigateur } from './textes.mjs';

// Le retour d'une porte d'identité (Google, Discord…) arrive dans le fragment de l'adresse : `#i=<code>` ou
// `#i-refus=<mot>`. Il est lu puis retiré de l'adresse ici, avant toute autre chose : il ne doit rester ni dans la
// barre d'adresse, ni dans l'historique, ni dans une adresse recopiée. Seul, ce code ne vaut rien : il ne s'échange
// qu'avec le vérifieur resté dans le rangement de cette fenêtre (voir client.mjs).
const RETOUR_PORTE = (() => {
  let h = '';
  try { h = String(location.hash || ''); } catch (_) { return null; }
  if (!/^#i(-refus)?=/.test(h)) return null;
  try { history.replaceState(null, '', location.pathname + location.search); }
  catch (_) { try { location.hash = ''; } catch (_e) { /* l'adresse garde son fragment : le code n'y vaut rien seul */ } }
  return h.slice(1);
})();
// « Sortir ma clé », par un lien direct : l'adresse de la page suivie du fragment exact `#sortir-ma-cle`, ou
// `#sortir-ma-cle=<wallet>` quand le jeu nomme le wallet qu'il a relié (le kit d'un jeu le donne : `lienSortirCle` dans
// coffre-jeu.mjs). Un fragment ne part jamais au serveur. Il est lu puis retiré de l'adresse ici, avant toute autre
// chose. Il n'ouvre que l'AVERTISSEMENT de « Sortir ma clé » (le même temps de lecture, le même geste de l'appareil
// ensuite), et seulement dans une page que rien n'a ouverte (`window.opener` nul), avec un compte sauvegardé sur cet
// appareil, et, si le lien nomme un wallet, quand c'est celui de ce compte (voir `ouvrirParLien`, plus bas). Aucune autre
// forme n'est lue : ni majuscules, ni paramètre, ni une adresse qui n'a pas la forme d'une adresse Solana.
// Rend faux, ou { adresse } (rien quand le lien ne nomme aucun wallet).
const FRAGMENT_SORTIE = '#sortir-ma-cle';
const LIEN_SORTIE = (() => {
  let h = '';
  try { h = String(location.hash || ''); } catch (_) { return false; }
  const m = /^#sortir-ma-cle(?:=([1-9A-HJ-NP-Za-km-z]{32,44}))?$/.exec(h);
  if (!m || !h.startsWith(FRAGMENT_SORTIE)) return false;
  try { history.replaceState(null, '', location.pathname + location.search); }
  catch (_) { try { location.hash = ''; } catch (_e) { /* l'adresse garde son fragment : il n'ouvre que l'avertissement */ } }
  return { adresse: m[1] || null };
})();
// « Mes clés d'accès », par un lien direct, sur le modèle exact de celui de « Sortir ma clé » : l'adresse de la page
// suivie du fragment exact `#mes-cles`, ou `#mes-cles=<wallet>` quand le jeu nomme le wallet qu'il a relié (le kit d'un
// jeu le donne : `lienMesCles` dans coffre-jeu.mjs ; c'est l'entrée « mes appareils » du profil d'un jeu). Lu puis
// retiré de l'adresse ici, avant toute autre chose. Il n'ouvre que la LISTE, telle que le bouton de « Plus d'options »
// l'ouvre : un retrait demande toujours ses deux touchers et son geste, et la clé en main ici comme la dernière ne se
// retirent jamais. Seulement dans une page que rien n'a ouverte (`window.opener` nul), avec un compte sauvegardé sur
// cet appareil, et, si le lien nomme un wallet, quand c'est celui de ce compte (voir `ouvrirClesParLien`, plus bas).
// Aucune autre forme n'est lue : ni majuscules, ni paramètre, ni une adresse qui n'a pas la forme d'une adresse Solana.
// Rend faux, ou { adresse } (rien quand le lien ne nomme aucun wallet).
const FRAGMENT_CLES = '#mes-cles';
const LIEN_CLES = (() => {
  let h = '';
  try { h = String(location.hash || ''); } catch (_) { return false; }
  const m = /^#mes-cles(?:=([1-9A-HJ-NP-Za-km-z]{32,44}))?$/.exec(h);
  if (!m || !h.startsWith(FRAGMENT_CLES)) return false;
  try { history.replaceState(null, '', location.pathname + location.search); }
  catch (_) { try { location.hash = ''; } catch (_e) { /* l'adresse garde son fragment : il n'ouvre que la liste */ } }
  return { adresse: m[1] || null };
})();
// Tout autre fragment est retiré aussi, au chargement comme à chaque changement : la page n'en lit aucun autre. Un
// fragment qui nomme une case (`#b-op-confirmer`) fait défiler la fenêtre jusqu'à elle et lui donne le focus du
// clavier ; un jeu peut le poser sur la fenêtre qu'il a ouverte et lui donner une petite hauteur : « Confirmer » à
// l'écran, le montant et le destinataire au-dessus, hors de la fenêtre (relecture de Fable du 02/12/2026, défaut 7).
function retirerFragment() {
  try { history.replaceState(null, '', location.pathname + location.search); }
  catch (_) { try { location.hash = ''; } catch (_e) { /* l'adresse garde son fragment : la page n'en lit rien */ } }
}
try { if (String(location.hash || '')) retirerFragment(); } catch (_) { /* pas d'adresse à lire */ }
// Remettre la fenêtre en haut, et retirer le focus du clavier de la case qui l'a (si ce n'est pas le document lui-même) :
// après un fragment posé de l'extérieur, et chaque fois que la carte d'une opération montre « Confirmer ».
function remettreEnHaut() {
  try { if (typeof window.scrollTo === 'function') window.scrollTo(0, 0); } catch (_) { /* tant pis */ }
  try { const a = document.activeElement; if (a && a !== document.body && a !== document.documentElement && typeof a.blur === 'function') a.blur(); } catch (_) { /* tant pis */ }
}
// Un fragment posé sur la page déjà chargée (une adresse recopiée dans le même onglet, ou le jeu qui a ouvert cette
// fenêtre) : ce n'est jamais un retour ni un lien direct, la page ne le traite pas. Elle le retire de l'adresse, remet
// la fenêtre en haut et retire le focus. Ceux de « Sortir ma clé » et de « Mes clés d'accès » n'ouvrent rien non plus sur
// une page déjà ouverte (un lien s'ouvre dans un nouvel onglet).
try {
  window.addEventListener('hashchange', () => {
    let h = '';
    try { h = String(location.hash || ''); } catch (_) { return; }
    if (h) retirerFragment();
    remettreEnHaut();
  });
} catch (_) { /* pas de fenêtre à écouter */ }

const $ = (id) => document.getElementById(id);
const VUES = ['v-accueil', 'v-coffre', 'v-mission', 'v-retrouver', 'v-adresses', 'v-appareils', 'v-sortie'];
const ETAPES_ADRESSES = ['a-liste', 'a-saisie'];
const ETAPES_SORTIE = ['x-avant', 'x-cle'];
const ETAPES = ['m-intro', 'm-mots', 'm-cartes', 'm-email'];
const ETAPES_RETROUVER = ['r-email', 'r-mots', 'r-garder'];
const journal = [];
let fiche = null, occupe = false, armeOublier = null;
// Les autres comptes de cet appareil (la réserve du rangement : voir `stock`), relus avec la fiche active à chaque
// affichage. Seulement pour les montrer et décider : ce qui écrit passe toujours par le rangement, sous sa garde.
let reserve = [];
// L'adresse e-mail que le joueur vient de confirmer par un code pour s'inscrire : le nom de la clé d'accès qui va être
// créée (voir `nomCle`). En mémoire seulement : jamais rangée, jamais au relevé, oubliée dès que la création a servi.
let emailCreation = null;
// L'adresse e-mail que le joueur vient de confirmer par un code, quand un compte existe déjà pour elle (« Tu as déjà un
// compte ») : à sa connexion, le service dit si le compte ouvert est bien le sien, et alors seulement elle nomme ses
// clés d'accès (`renommerCles`), et celle de cet appareil s'il l'ajoute juste après (`emailAjout`, lié au wallet de ce
// compte). Un joueur à plusieurs comptes peut taper l'adresse de A puis ouvrir B : rien n'est alors renommé. En mémoire
// seulement, comme `emailCreation` : jamais rangée, jamais au relevé ; oubliée après la connexion, au changement de
// compte, au retour au premier écran (décision du titulaire du 29/11/2026).
let emailConnexion = null, emailAjout = null;
const emailPour = (f) => (emailAjout && f && f.coffre && f.coffre.adresse === emailAjout.adresse ? emailAjout.email : null);
// Seulement pendant la mission : { m (la mission du client), cartes (les mots mélangés), poses (numéros des cartes posées),
// verifie (les mots dans l'ordre accepté, en attendant l'e-mail), confirme (le code e-mail est validé) }.
let mission = null;
let reglage = null;   // seulement pendant le réglage d'une adresse de secours : { rang, confirme (le code e-mail est validé), pour (le compte de l'écran) }
let adressesDe = null;   // l'écran « Mes adresses de secours » ouvert : le compte qu'il montre, { compte, adresse } (voir plus bas)
let armeRetirer = null, armeAjouter = null, armeDoublon = null;
// Seulement pendant l'écran « Mes clés d'accès » : { liste, attente (la clé d'un retrait qui attend sa réponse),
// arme (la clé dont le retrait attend sa confirmation), minuterie }.
let appareils = null;
// Le numéro de ce que la page montre. Il avance à chaque affichage (`afficher`), à chaque changement d'écran (`montrer`,
// la carte d'une opération, le blocage), et à chaque message d'un jeu que le lien accepte (une demande de connexion,
// une opération, la fin d'une demande, l'accusé d'un choix), que la page la prenne ou non. Une action qui attend une
// lecture le retient avant d'attendre et le compare après (voir `ecranInchange`) : s'il a bougé, ce qu'elle allait
// montrer ne vaut plus, et elle s'arrête là sans rien afficher. Ce qui l'a fait bouger a déjà montré ce qu'il fallait.
let ecran = 0;
// Le lien « Mes clés d'accès » est arrivé sur un appareil sans compte : { adresse (le wallet nommé par le lien, ou
// rien) }. La liste s'ouvre juste après « Se connecter », si c'est ce wallet. En mémoire seulement, jamais rangé ; et
// oublié dès qu'un compte est sur l'appareil par un autre chemin (`afficher`).
let clesApresConnexion = null;
// Le joueur vient de retrouver son compte sur cet appareil (« Je n'ai plus mon téléphone ») : l'ancien appareil y
// entre toujours. La page propose de le retirer, tout de suite. Rien n'est retiré sans qu'il confirme.
let ancienAProposer = false;
let retrouvaille = null;   // seulement pendant une récupération : { confirme (le code e-mail est validé), trouve (le compte est revenu) }
let lien = null;   // présent seulement quand un jeu enregistré a ouvert cette fenêtre
// Seulement pendant l'écran « Sortir ma clé » : { ouvert (l'instant où l'avertissement s'est affiché, en millisecondes),
// cle (le texte de la clé, présent seulement entre le geste et son effacement : jamais ailleurs qu'ici et, quand le
// joueur le demande, dans sa case à l'écran), obtenu (l'instant où elle est arrivée), vue (elle est affichée),
// demande (un geste ou une réponse du service sont attendus pour elle), minuterie }.
let sortie = null;
// Les rappels « la clé de ce wallet a été sortie d'ici, tel jour » : [{ adresse, le (secondes) }], gardés sur cet
// appareil seulement. `undefined` tant qu'ils n'ont pas été relus, `null` pendant la relecture.
let rappels;
// Cette page a-t-elle été ouverte par un autre site (un jeu, ou n'importe lequel) ? Lu une fois, au chargement. Un
// navigateur qui refuse de le dire est traité comme un oui. « Sortir ma clé » n'existe jamais dans une telle fenêtre.
const OUVERTE_PAR_UN_SITE = (() => { try { return !!window.opener; } catch (_) { return true; } })();
// Quand le service demande au joueur de dire qui il est : rien, puis { coffre : oui ou non } une fois le code validé.
const PAR_EMAIL = REGLAGES.identite === 'email';
let identite = null;
// Les autres portes d'identité que cette page propose : celles de ses réglages, parmi celles qu'elle sait montrer.
// Le nom d'un service est une marque : il s'écrit pareil dans toutes les langues.
const NOMS_PORTES = { google: 'Google', discord: 'Discord' };
const BOUTONS_PORTES = { google: 'b-porte-google', discord: 'b-porte-discord' };
const PORTES = (Array.isArray(REGLAGES.portes) ? REGLAGES.portes : []).filter((p) => Object.prototype.hasOwnProperty.call(NOMS_PORTES, p));
const IDENTITE_EXIGEE = PAR_EMAIL || PORTES.length > 0;
// Vrai quand le joueur est revenu d'une porte où il était parti depuis une fenêtre ouverte par un jeu. La page ne
// crée alors un compte qu'avec la demande de ce jeu sous les yeux : c'est elle qui dit s'il faut en créer un, ou
// retrouver celui du joueur. Sans demande (le lien s'est perdu en route), rien n'est créé : la page dit de repartir
// du jeu. Attendre n'y change rien : un délai dépassé n'est jamais une autorisation de créer.
let venuDUnJeu = false;
let sansLeJeu = false;   // la page a dit « le jeu ne répond plus » : à retirer si sa demande arrive enfin
// Vrai dès que cette fenêtre a rendu la main au jeu : le joueur a choisi d'entrer avec son propre wallet, ou il a
// touché « Pas maintenant ». Elle ne propose alors plus rien.
let mainRendue = false;
// Présent dès qu'un jeu demande de confirmer une opération dans cette fenêtre : { d (la demande), octets (le message
// reçu), lecture, cle (le texte de la lecture montrée), fini }. La fenêtre ne propose alors rien d'autre.
let operation = null;
// « Ajouter cet appareil » depuis le jeu (voir `entrerPourAppareil`) : la connexion tenue par le client, le temps du choix.
let tenue = null;     // { main, d } : pour la demande de connexion `d`
let tenueOp = null;   // { main, o } : pour l'opération `o`, sur un appareil qui n'avait pas encore ce compte
// L'adresse du wallet d'un compte fabriqué ici en double : le service a répondu que ce joueur en avait déjà un
// (il venait d'être créé par une autre façon de se connecter). Ce compte-là n'est gardé nulle part ailleurs : la
// page le dit, ne l'efface jamais d'elle-même, et propose de le retirer. Gardé en mémoire seulement.
let doublon = null;
// L'envoi d'une création en cours que le service vient de refuser, pour de bon (`ENVOI_SANS_ISSUE` : après un retour de
// version du service, ou une réservation expirée) : { adresse, raison }. La carte propose alors deux chemins : « Me
// connecter avec ma clé d'accès » (si la création avait abouti, ou si le compte existe ailleurs) et « Recommencer mon
// inscription » (la copie provisoire et son envoi restent dans la réserve ; l'adresse et un code sont redemandés). En mémoire : un
// rechargement montre de nouveau « Sauvegarder », et un nouvel essai d'envoi le redira.
let envoiSansIssue = null;
const ENVOI_SANS_ISSUE = ['DemandeRefusee', 'InscriptionInconnue', 'CreationEnCours', 'Expire'];
// Quand un compte se retrouve sans appareil, avec les 12 mots et un code reçu par e-mail.
const RECUPERATION = REGLAGES.recuperation === 'email';
// Le service sait-il confirmer une adresse e-mail par un code ? Oui dès qu'il demande l'adresse pour créer, ou pour
// protéger un compte. C'est ce qui sert aussi quand un jeu demande l'adresse du joueur.
const PAR_CODE = PAR_EMAIL || RECUPERATION;
// Présent pendant que la carte du jeu demande au joueur de confirmer son adresse e-mail, parce que le jeu qui attend
// la demande : { sansPortes (la porte essayée n'a pas pu la confirmer : il reste le code) }. Rien ne part au jeu
// pendant cette étape ; le joueur la confirme, ou refuse.
let adresseJeu = null;
// Le joueur vient de confirmer son adresse pour le jeu qui attend, par un code (`porte` : rien) ou par cette porte.
// Gardé jusqu'à ce que la connexion au jeu ait répondu : si le service ne peut pas se servir de cette adresse, la
// page sait alors quoi proposer (le code, quand c'est une porte qui n'a pas suffi). `email` : l'adresse elle-même,
// quand le joueur l'a tapée ici (un code) ; la carte du jeu la montre avant tout geste, pour qu'il voie ce qui partira.
// Elle ne vit qu'en mémoire : jamais rangée, jamais au relevé. Par une porte, la page ne la connaît pas (seul le
// service la reçoit du fournisseur) : la carte nomme alors le compte de ce fournisseur.
let adresseConfirmee = null;
// La porte par laquelle le joueur vient de dire qui il est avant de créer son compte (rien s'il a donné un code).
// Si le service répond ensuite qu'il lui manque une adresse confirmée, c'est que cette porte ne suffit pas pour elle.
let porteDeCreation = null;
const BOUTONS_ADRESSE = { google: 'b-ja-google', discord: 'b-ja-discord' };
// Les fiches des jeux qui ont déclaré des opérations de leur programme : l'origine du jeu -> sa fiche. Tenues par
// nous, posées ici à l'assemblage ; jamais reçues d'un jeu. Chaque fiche est validée à chaque lecture (operation.mjs).
const FICHES = REGLAGES.operations && typeof REGLAGES.operations === 'object' ? REGLAGES.operations : null;
// L'habillage des jeux (habillage.mjs) : l'origine d'un jeu -> ses couleurs et son logo. Tenus par nous, posés ici à
// l'assembleur ; jamais reçus d'un jeu, jamais lus dans l'adresse. Appliqués seulement quand une demande valable de ce
// jeu arrive par le lien de la fenêtre (`habillerPourLeJeu`).
const HABILLAGES = REGLAGES.habillages && typeof REGLAGES.habillages === 'object' && !Array.isArray(REGLAGES.habillages) ? REGLAGES.habillages : null;

// ---------- Qui exploite cette page : sa marque, son éditeur, son site public et trois liens publics par langue
// (la présentation, les conditions, la confidentialité). Posés dans les réglages à l'assemblage, jamais reçus d'un
// jeu ni du service. Avec eux, chaque écran dit qui il est : le nom en haut, « édité par » et les liens en bas, et,
// quand un jeu demande, pour qui ce service agit (les règles écrites de Google pour un service tiers ; voir l'en-tête
// de assembler.mjs). Sans eux (la page d'essai), rien de cela ne s'affiche.
// Chaque valeur est relue ici : un nom hors de sa forme n'est pas montré, et un lien n'est posé que s'il est une
// adresse https du site public, sans requête ni fragment. Ces adresses sont fixes : rien d'un compte ni d'un jeu n'y entre.
const nomCourt = (v, forme, max) => (typeof v === 'string' && v.length >= 1 && v.length <= max && forme.test(v) ? v : null);
const MARQUE = nomCourt(REGLAGES.marque, /^[\p{L}\p{N}][\p{L}\p{N} -]*$/u, 40);
const EDITEUR = MARQUE ? nomCourt(REGLAGES.editeur, /^[\p{L}\p{N}][\p{L}\p{N} ,.-]*$/u, 80) : null;
const SITE = MARQUE ? nomCourt(REGLAGES.site, /^https:\/\/[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/, 120) : null;
// Les trois liens : leur case dans la page, et le texte de chacun.
const CASES_LIENS = { apropos: 'l-apropos', conditions: 'l-conditions', confidentialite: 'l-confidentialite' };
const TEXTES_LIENS = { apropos: 'l_apropos', conditions: 'l_conditions', confidentialite: 'l_confidentialite' };
function lienPublic(nom, l) {
  const tous = SITE && REGLAGES.liens && typeof REGLAGES.liens === 'object' ? REGLAGES.liens : null;
  const parLangue = tous && Object.prototype.hasOwnProperty.call(tous, l) && tous[l] && typeof tous[l] === 'object' ? tous[l] : null;
  const a = parLangue && Object.prototype.hasOwnProperty.call(parLangue, nom) ? parLangue[nom] : null;
  return typeof a === 'string' && a.length <= 300 && a.startsWith(SITE + '/') && /^https:\/\/[a-z0-9.-]+\/[A-Za-z0-9._\/-]*$/.test(a) && !a.includes('..') ? a : null;
}

// ---------- La langue, et les phrases
// La langue de départ est celle du navigateur (le français s'il le dit, l'anglais sinon). Le bouton « FR / EN » la
// change tout de suite, pour tout ce qui est à l'écran, et le choix est gardé sur l'appareil ; si l'appareil refuse
// de le garder, il vaut pour la page ouverte.
const CLE_LANGUE = 'langue';
const langueConnue = (l) => typeof l === 'string' && Object.prototype.hasOwnProperty.call(LANGUES, l);
function langueGardee() { try { const l = localStorage.getItem(CLE_LANGUE); return langueConnue(l) ? l : null; } catch (_) { return null; } }
function langueDite() { try { return navigator.language; } catch (_) { return ''; } }
let langue = langueGardee() || langueDuNavigateur(langueDite(), REGLAGES.langue);
// « ton téléphone » sur un téléphone, « ton appareil » ailleurs (un ordinateur, une tablette).
const SUR_TELEPHONE = (() => { try { return /iPhone|iPod|Android.+Mobile|Windows Phone/i.test(navigator.userAgent || ''); } catch (_) { return false; } })();

// Une phrase n'est pas un texte : c'est une clé de textes.mjs et ses valeurs. La page garde la phrase posée dans
// chaque case, et la rend de nouveau quand la langue change. Une valeur peut être un texte brut (le nom du jeu, une
// adresse), une autre phrase, un montant ou une date ; une liste de phrases se lit à la suite.
const t = (cle, v) => ({ cle, v });
const suite = (liste, sep) => ({ suite: liste, sep });   // des lignes : chacune sa phrase
// Sous Windows seulement (le système que dit le navigateur : `systeme`, plus bas, le même que le client reçoit), deux
// aides écrites s'ajoutent à la phrase déjà prévue. Rien d'autre ne change, même sous Windows : ni les options données
// au navigateur pour une clé d'accès, ni les boutons. Ailleurs, la phrase reste exactement celle d'avant.
//   - avant un geste qui crée une clé d'accès sur cet appareil (créer un compte, ajouter cet appareil, garder un compte
//     retrouvé) : « Si Windows Hello est proposé, choisis-le… ». Sous Windows, Chrome peut ranger la clé dans le
//     gestionnaire de Google, qu'il faut ensuite déverrouiller à chaque connexion (vu le 11/12/2026 chez un joueur) ;
//   - après une connexion où le navigateur rend `NotAllowedError` (le choix d'une clé n'a pas abouti : annulé, ou
//     refusé ; la page n'en déduit pas la cause) : « Choisis « Utiliser une autre clé d'accès », ou ton téléphone… ».
const SUR_WINDOWS = systeme() === 'Windows';
const aideCreation = (phrase) => (SUR_WINDOWS ? [phrase, t('w_creer')] : phrase);
const aideEchec = (phrase, e) => (SUR_WINDOWS && !!e && e.name === 'NotAllowedError' ? [phrase, t('w_autre_cle')] : phrase);
// Sous Windows seulement (11/12/2026) : la clé de cette copie est synchronisable et n'a pas répondu d'un autre appareil.
// C'est celle d'un gestionnaire de mots de passe (celui de Google répond « platform », comme une clé de ce PC) : ce PC
// n'a pas encore SA clé, et la page propose de l'ajouter (sous une poignée : client.mjs, `ajouterAvec`). Ailleurs, faux.
const gestionnaireIci = (f) => SUR_WINDOWS && !!f && f.synchro === true && !f.distante;
const sol = (lamports) => ({ sol: lamports });           // un montant en SOL, écrit à la façon de la langue
const jour = (secondes) => ({ jour: secondes });         // une date, sans ambiguïté entre le jour et le mois
const jourCourt = (secondes) => ({ jour: secondes, court: true });   // la même, le mois abrégé : pour une ligne étroite
// Le nom d'une opération, tel que la fiche du jeu l'écrit : un texte, ou un texte par langue. La case garde les
// deux, et montre celui de la langue courante ; changer de langue le redessine, sans rien changer à ce qui est signé.
const nomOperation = (texteDeLaFiche) => ({ operation: texteDeLaFiche });
// Un montant : `enSol` l'écrit à la française (« 1 234,5 »). En anglais, les mêmes chiffres s'écrivent « 1,234.5 ».
function montant(lamports) {
  const fr = enSol(lamports);
  if (langue === 'fr') return fr;
  const [entier, reste] = fr.split(',');
  return entier.replace(/\D/g, ',') + (reste ? '.' + reste : '');   // les milliers : une virgule, quel que soit le signe posé par `enSol`
}
function rendre(x) {
  if (x === null || x === undefined || x === false) return '';
  if (typeof x === 'string') return x;
  if (typeof x === 'number') return String(x);
  if (Array.isArray(x)) return x.map(rendre).filter((s) => s).join(' ');
  if (Array.isArray(x.suite)) return x.suite.map(rendre).filter((s) => s).join(x.sep);
  if (typeof x.sol === 'string') return montant(x.sol);
  if (typeof x.jour === 'number') {
    // Une date qui ne s'écrit pas (hors des bornes d'une date, ou illisible) ne casse pas l'écran : elle s'efface.
    const quand = new Date(x.jour * 1000);
    if (!Number.isFinite(quand.getTime())) return '';
    try { return quand.toLocaleDateString(REGIONS[langue], { day: 'numeric', month: x.court ? 'short' : 'long', year: 'numeric' }); } catch (_) { return ''; }
  }
  if (x.operation !== undefined) return texteOperation(x.operation, langue);
  if (typeof x.cle === 'string') {
    const v = {};
    if (x.v) for (const n of Object.keys(x.v)) v[n] = rendre(x.v[n]);
    return texte(langue, x.cle, v, SUR_TELEPHONE);
  }
  return '';
}
// Les clés d'une phrase, les siennes et celles de ses valeurs : posées sur la case (`data-cle`), elles disent ce qui
// y est écrit sans dépendre de la langue.
function cles(x, liste = []) {
  if (!x || typeof x !== 'object') return liste;
  if (Array.isArray(x)) { for (const y of x) cles(y, liste); return liste; }
  if (Array.isArray(x.suite)) { for (const y of x.suite) cles(y, liste); return liste; }
  if (typeof x.cle === 'string') { liste.push(x.cle); if (x.v) for (const n of Object.keys(x.v)) cles(x.v[n], liste); }
  return liste;
}
const ecrits = new Map();   // ce qui est écrit dans chaque case : la phrase, pas le texte
function poser(e, propriete, valeur) {
  if (propriete === 'ariaLabel' && typeof e.setAttribute === 'function') e.setAttribute('aria-label', valeur);
  else e[propriete] = valeur;
}
// Écrire une phrase dans une case (son texte, ou une autre propriété : l'invite d'un champ, son nom pour un lecteur
// d'écran). Rien, ou un texte vide, efface la case.
function ecrire(id, phrase, propriete) {
  const e = $(id), p = propriete || 'textContent';
  const vide = phrase === null || phrase === undefined || phrase === '' || phrase === false;
  if (vide) ecrits.delete(id + ' ' + p); else ecrits.set(id + ' ' + p, { id, p, phrase });
  poser(e, p, rendre(phrase));
  if (p === 'textContent' && e.dataset) e.dataset.cle = cles(phrase).join(' ');
  return e;
}
function dire(id, phrase, sorte) { ecrire(id, phrase).className = 'status' + (sorte ? ' ' + sorte : ''); }
// La marque en haut, « édité par » et les trois liens en bas : hors de toute carte, donc sur chaque écran. Les liens
// suivent la langue. Chacun s'ouvre dans un autre onglet, sans lui donner de lien vers cette fenêtre (`noopener`) et
// sans dire d'où l'on vient (`noreferrer`) ; cette fenêtre, elle, garde le sien avec le jeu qui l'a ouverte.
function habillerMarque() {
  $('t-marque').hidden = !MARQUE;
  ecrire('t-marque', MARQUE || '');
  $('z-fourni').hidden = !MARQUE;
  ecrire('t-fourni', MARQUE && EDITEUR ? t('edite', { marque: MARQUE, editeur: EDITEUR }) : '');
  for (const nom of Object.keys(CASES_LIENS)) {
    const e = $(CASES_LIENS[nom]), adresse = MARQUE ? lienPublic(nom, langue) : null;
    ecrire(CASES_LIENS[nom], adresse ? t(TEXTES_LIENS[nom]) : '');
    e.hidden = !adresse;
    if (adresse) { e.href = adresse; e.target = '_blank'; e.rel = 'noopener noreferrer'; }
    else if (typeof e.removeAttribute === 'function') e.removeAttribute('href');
    else delete e.href;
  }
}
function habillerLangue() {
  try { if (document.documentElement) document.documentElement.lang = langue; } catch (_) { /* pas de document à marquer */ }
  // Le titre du document porte la marque, sur tous les écrans : « Mon compte {marque} ».
  try { document.title = MARQUE ? texte(langue, 'titre_marque', { marque: MARQUE }, SUR_TELEPHONE) : texte(langue, 'titre', null, SUR_TELEPHONE); } catch (_) { /* pas de titre à écrire */ }
  habillerMarque();
  for (const l of Object.keys(LANGUES)) {
    const b = $('b-langue-' + l);
    b.textContent = LANGUES[l]; b.className = l === langue ? 'actif' : '';
    if (typeof b.setAttribute === 'function') b.setAttribute('aria-pressed', l === langue ? 'true' : 'false');
  }
}
function changerLangue(l) {
  if (!langueConnue(l)) return;
  try { localStorage.setItem(CLE_LANGUE, l); } catch (_) { /* pas gardée sur l'appareil : elle vaut pour la page ouverte */ }
  if (l === langue) return;
  langue = l;
  habillerLangue();
  for (const { id, p, phrase } of ecrits.values()) poser($(id), p, rendre(phrase));
}
// Le nom donné à la clé d'accès : c'est le système de l'appareil qui le montre au joueur, dans sa liste (la feuille
// d'Apple ou de Google, au moment de choisir une clé). Quand la page connaît l'adresse e-mail que le joueur vient de
// confirmer pour CE compte (`email`), le nom est cette adresse, en entier : avec plusieurs comptes, c'est elle qui
// permet de s'y retrouver (demande du titulaire, 26/11/2026). Sinon, le nom d'avant : « Mon compte » et la date.
const nomCle = (email) => (typeof email === 'string' && email.length <= 254 && formeEmail(email) ? email
  : texte(langue, 'nom_cle', { date: new Date().toLocaleString(REGIONS[langue], { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) }, SUR_TELEPHONE));
// Les clés déjà créées gardent leur nom. Quand la page connaît l'adresse e-mail du compte qui vient d'entrer (elle est
// sûre que c'est la sienne : voir les appels), elle demande au navigateur, s'il le sait, de renommer les clés de ce
// compte (`signalCurrentUserDetails`, l'API « Signal » de WebAuthn : Chrome 132 et Safari 26 d'après les tables de
// compatibilité de MDN, pas Firefox ; non mesuré ici). Une simple demande : la page n'attend aucune réponse, et un
// navigateur qui ne l'a pas ne change rien. `compte` : l'identifiant d'utilisateur des clés (en base64url, tel qu'il a
// servi à les créer). Le relevé note la demande, jamais l'adresse.
// L'identifiant WebAuthn de la clé de cette copie : sa poignée si elle en a une (une clé ajoutée sous Windows, client.mjs,
// `compteDeLaConnexion`), le numéro du compte sinon (toutes les autres, comme avant).
const idWebAuthn = (f) => (f && typeof f.poignee === 'string' ? f.poignee : f && f.compte);
function renommerCles(compte, email) {
  try {
    const P = window.PublicKeyCredential;
    if (!P || typeof P.signalCurrentUserDetails !== 'function' || typeof compte !== 'string' || !compte || typeof email !== 'string' || !formeEmail(email)) return false;
    const r = P.signalCurrentUserDetails({ rpId: REGLAGES.rpId, userId: compte, name: email, displayName: email });
    if (r && typeof r.catch === 'function') r.catch(() => { /* le navigateur refuse : les clés gardent leur nom */ });
    noter('[cles] le nom des cles de ce compte est propose au navigateur (son adresse e-mail)');
    return true;
  } catch (_) { return false; }
}
// Les textes qui ne changent pas d'état : la case, sa clé, et la propriété quand ce n'est pas le texte.
const FIXES = [
  ['t-titre', 'titre'], ['t-essai', 'essai'], ['z-langue', 'langue', 'ariaLabel'],
  ['t-adm-titre', 'adm_titre'], ['t-adm-texte', 'adm_texte'], ['code-testeur', 'adm_titre', 'ariaLabel'], ['b-code', 'adm_bouton'],
  ['b-jeu', 'j_bouton'], ['b-jeu-refus', 'j_refus'], ['b-op-confirmer', 'op_confirmer'], ['b-op-refuser', 'op_refuser'], ['b-op-retour', 'retour_jeu'], ['t-op-details', 'op_details'], ['b-jeu-retour', 'retour_jeu'], ['t-attente', 'attente_jeu'],
  ['b-jap-ajouter', 'ap_ajouter'], ['b-jap-plus-tard', 'ap_plus_tard'], ['b-op-connecter', 'j_bouton'], ['b-op-ajouter', 'ap_ajouter'], ['b-op-plus-tard', 'ap_plus_tard'],
  ['t-ja-google', 'a_google'], ['t-ja-discord', 'a_discord'], ['ja-adresse', 'ph_email', 'placeholder'], ['ja-adresse', 'aria_email', 'ariaLabel'], ['b-ja-code', 'b_recevoir_code'],
  ['ja-code', 'ph_code', 'placeholder'], ['ja-code', 'ph_code', 'ariaLabel'], ['b-ja-valider', 'b_valider_code'], ['t-ja-spams', 'code_spams'], ['b-ja-refuser', 'ja_refuser'], ['b-ja-autre-adresse', 'u_changer_email'],
  ['t-porte-google', 'a_google'], ['t-porte-discord', 'a_discord'], ['t-porte-email', 'a_email'], ['p-identite', 'a_identite'],
  ['email', 'ph_email', 'placeholder'], ['email', 'aria_email', 'ariaLabel'], ['b-envoyer-code', 'b_recevoir_code'],
  ['code-email', 'ph_code', 'placeholder'], ['code-email', 'ph_code', 'ariaLabel'], ['b-valider-code', 'b_valider_code'], ['t-code-spams', 'code_spams'],
  ['b-creer', 'a_creer'], ['t-wallet', 'a_wallet'], ['p-wallet', 'a_wallet_note'], ['b-connecter', 'a_deja'], ['b-sinscrire', 'a_inscrire'], ['b-retour-accueil', 'a_retour'], ['b-retrouver', 'a_perdu'], ['a-pied', 'a_pied'],
  ['t-r-email-titre', 'r_email_titre'], ['t-r-email-texte', 'r_email_texte'], ['r-adresse', 'ph_email', 'placeholder'], ['r-adresse', 'aria_email', 'ariaLabel'],
  ['b-r-code', 'b_recevoir_code'], ['r-code', 'ph_code', 'placeholder'], ['r-code', 'ph_code', 'ariaLabel'], ['b-r-valider', 'b_valider_code'], ['t-r-spams', 'code_spams'], ['t-r-meme-compte', 'r_meme_compte'],
  ['t-r-mots-titre', 'r_mots_titre'], ['t-r-mots-texte', 'r_mots_texte'], ['b-r-retrouver', 'r_valider'], ['b-r-aide', 'r_aide'],
  ['t-r-garder-titre', 'r_garder_titre'], ['t-r-adresse', 'c_adresse'], ['t-r-garder-texte', 'r_garder_texte'], ['t-r-portee', 'r_portee'], ['t-r-ancien', 'r_ancien'],
  ['b-r-garder', 'r_garder'], ['b-r-annuler', 'b_annuler'],
  ['t-c-titre', 'c_titre'], ['t-c-adresse', 'c_adresse'], ['b-copier-adresse', 'c_copier'], ['b-doublon', 'c_doublon_retirer'], ['b-renvoyer', 'c_renvoyer'],
  ['b-deja-creation', 'c_deja_me_connecter'], ['b-cle-creation', 'c_me_connecter_cle'], ['b-recommencer-inscription', 'c_recommencer_inscription'],
  ['b-adresses', 's_adresses'], ['t-ap-titre', 'ap_titre'], ['t-an-titre', 'an_titre'], ['t-an-plus-tard', 'an_plus_tard'], ['b-appareils', 'd_titre'],
  ['t-d-titre', 'd_titre'], ['t-d-texte', 'd_texte'], ['t-d-note', 'd_note'], ['b-d-terminer', 'd_terminer'], ['b-d-annuler', 'b_annuler'], ['b-d-actualiser', 'd_actualiser'], ['b-d-fermer', 'd_fermer'],
  ['t-c-plus', 'c_plus'], ['t-c-adresse-entiere', 'c_adresse_entiere'], ['b-reconnecter', 'c_tester'], ['b-ouvrir', 'c_tester_local'], ['b-oublier', 'c_oublier'],
  ['t-ad-titre', 'ad_titre'], ['t-ad-texte', 'ad_texte'], ['t-ad-note', 'ad_note'], ['b-a-terminer', 'ad_terminer'], ['b-a-changer-1', 'ad_changer_1'],
  ['b-a-regler-2', 'ad_ajouter_2'], ['b-a-retirer-2', 'ad_retirer_2'], ['a-adresse', 'ph_email', 'placeholder'], ['a-adresse', 'aria_email', 'ariaLabel'],
  ['b-a-code', 'b_recevoir_code'], ['a-code', 'ph_code', 'placeholder'], ['a-code', 'ph_code', 'ariaLabel'], ['b-a-enregistrer', 'ad_enregistrer'], ['t-a-spams', 'code_spams'],
  ['b-a-retour', 'ad_retour'], ['b-a-fermer', 'ad_fermer'],
  ['t-m-titre', 'm_titre'], ['t-m-intro', RECUPERATION ? 'm_intro' : 'm_intro_sans'], ['t-m-seul', 'm_seul'], ['t-m-pourquoi-titre', 'm_pourquoi_titre'], ['t-m-pourquoi', 'm_pourquoi'], ['b-m-voir', 'm_voir'],
  ['t-m-mots-titre', 'm_mots_titre'], ['t-m-mots-texte', 'm_mots_texte'], ['b-m-note', 'm_note'],
  ['t-m-cartes-titre', 'm_cartes_titre'], ['t-m-cartes-texte', 'm_cartes_texte'], ['b-m-valider', 'm_valider'], ['b-m-retirer', 'm_retirer'], ['b-m-revoir', 'm_revoir'],
  ['t-m-email-titre', 'm_email_titre'], ['t-m-email-ok', 'm_email_ok'], ['t-m-email-texte', 'm_email_texte'], ['m-adresse', 'ph_email', 'placeholder'], ['m-adresse', 'aria_email', 'ariaLabel'],
  ['b-m-code', 'b_recevoir_code'], ['m-code', 'ph_code', 'placeholder'], ['m-code', 'ph_code', 'ariaLabel'], ['b-m-finir', 'm_finir'], ['t-m-spams', 'code_spams'], ['b-m-annuler', 'b_annuler'],
  ['b-sortie', 'x_titre'], ['t-x-ailleurs', 'x_ailleurs'], ['t-x-titre', 'x_titre'], ['t-x-wallet', 'x_wallet'], ['t-x-quoi', 'x_quoi'], ['t-x-compte', 'x_compte'],
  ['t-x-personne', 'x_personne'], ['t-x-vider', 'x_vider'], ['t-x-hors', 'x_hors'], ['b-x-annuler', 'b_annuler'],
  ['t-x-pret-titre', 'x_pret_titre'], ['b-x-copier', 'x_copier'], ['t-x-importer', 'x_importer'], ['t-x-delai', 'x_delai'], ['b-x-fini', 'x_fini'],
  // Le chemin unique d'un jeu qui a donné son indice.
  ['s-email', 'ph_email', 'placeholder'], ['s-email', 'aria_email', 'ariaLabel'], ['b-s-code', 'b_recevoir_code'],
  ['s-code', 'ph_code', 'placeholder'], ['s-code', 'ph_code', 'ariaLabel'], ['b-s-valider', 'b_valider_code'], ['t-s-spams', 'code_spams'],
  ['t-s-google', 'a_google'], ['b-s-cle', 'u_continuer'], ['b-s-connecter', 'a_deja'], ['b-s-pas-moi', 'u_pas_moi'], ['b-s-renvoyer', 'u_rien_recu'], ['b-s-retour', 'retour_jeu'], ['b-s-refus', 'j_refus'],
  ['t-s-details', 'op_details'],
];
function poserLesTextes() {
  habillerLangue();
  for (const [id, cle, propriete] of FIXES) ecrire(id, t(cle), propriete);
  for (let i = 1; i <= 12; i++) ecrire('r-mot-' + i, t('aria_mot', { n: i }), 'ariaLabel');
  // « Tes comptes sur cet appareil » : le titre (dans « Plus d'options » et sur l'accueil), et chaque ligne.
  ecrire('t-k-titre', t('k_titre')); ecrire('t-kc-titre', t('k_titre')); ecrire('b-ajouter-compte', t('k_ajouter'));
  ecrire('b-jeu-changer', t('k_changer')); ecrire('b-op-changer', t('k_changer')); ecrire('b-jeu-autre', t('j_autre_appareil'));
  ecrire('b-jeu-autre-compte', t('j_utiliser_autre'));
  for (let i = 1; i <= COMPTES_MAX; i++) { ecrire('k-actif-' + i, t('k_actif')); ecrire('b-k-' + i, t('k_utiliser')); ecrire('b-kc-' + i, t('k_utiliser')); }
  // De quels 12 mots il s'agit : ceux du compte de cette marque (ou « de ce compte », sur une page sans marque). Dit à
  // la mission, quand ils sont montrés, et à la récupération, avant toute saisie : jamais les mots d'un autre wallet.
  ecrire('t-m-mots-seuls', MARQUE ? t('m_mots_seuls', { marque: MARQUE }) : t('m_mots_seuls_sans'));
  ecrire('t-r-mots-lesquels', MARQUE ? t('r_mots_lesquels', { marque: MARQUE }) : t('r_mots_lesquels_sans'));
  // « Ce service est fourni par … pour … » : posée quand un jeu demande (sa carte, ou celle d'une opération).
  $('jeu-relation').hidden = true; $('t-fourni-jeu').hidden = true;
}
// Qui fournit le service : sur la carte du jeu ou dans le pied des parcours simplifiés.
function direRelation(id, d) {
  $(id).hidden = !MARQUE;
  ecrire(id, MARQUE ? t('relation', { marque: MARQUE, jeu: d.nom }) : '');
}

// ---------- L'habillage du jeu qui a ouvert cette fenêtre : ses couleurs et son logo, rien d'autre. Ce qui ne change
// jamais : notre marque et son cadenas, « Ce service est fourni par … pour … », le nom et le site du jeu, ce qu'il
// recevra, les avertissements, le pied de page et tous les textes. Les couleurs passent par des variables CSS posées
// sur le document ; la feuille de style est la nôtre (style.css), et la règle de contenu ne change pas.
// Chaque valeur est relue ici, comme la marque : une couleur hors de sa forme, une clé inconnue, un logo mal nommé, et
// RIEN n'est appliqué (jamais la moitié d'un habillage).
const COULEUR_HABILLAGE = /^#[0-9a-f]{6}$/;
const CLES_HABILLAGE = ['logo', 'bouton', 'texteBouton', 'grandTexte', 'clair', 'sombre'];
// Pour chaque mode : la clé des réglages, et la fin du nom de sa variable CSS.
const CLES_MODE_HABILLAGE = [['fond', 'fond'], ['texte', 'texte'], ['secondaire', 'secondaire'], ['trait', 'trait'], ['accent', 'accent'], ['accentTexte', 'accent-texte']];
function lireHabillage(h) {
  if (!h || typeof h !== 'object' || Array.isArray(h) || Object.keys(h).some((k) => !CLES_HABILLAGE.includes(k))) return null;
  const variables = [];
  if ((h.bouton === undefined) !== (h.texteBouton === undefined)) return null;
  if (h.bouton !== undefined) {
    if (!COULEUR_HABILLAGE.test(h.bouton) || !COULEUR_HABILLAGE.test(h.texteBouton)) return null;
    variables.push(['--jeu-bouton', h.bouton], ['--jeu-bouton-texte', h.texteBouton]);
  }
  // Le texte du bouton n'atteint que 3:1 sur sa couleur : il s'écrit en grand texte gras (18,66 px au moins, WCAG AA).
  if (h.grandTexte !== undefined) {
    if (h.grandTexte !== true || h.bouton === undefined) return null;
    variables.push(['--jeu-bouton-taille', '19px'], ['--jeu-bouton-graisse', '700']);
  }
  const modes = ['clair', 'sombre'].filter((m) => h[m] !== undefined);
  for (const m of modes) {
    const x = h[m];
    if (!x || typeof x !== 'object' || Array.isArray(x) || Object.keys(x).length !== CLES_MODE_HABILLAGE.length) return null;
    for (const [cle, nom] of CLES_MODE_HABILLAGE) {
      if (typeof x[cle] !== 'string' || !COULEUR_HABILLAGE.test(x[cle])) return null;
      variables.push(['--jeu-' + m + '-' + nom, x[cle]]);
    }
  }
  // Le logo : un PNG du paquet, et rien d'autre (les logos SVG ne sont pas admis : habillage.mjs).
  if (h.logo !== undefined && (typeof h.logo !== 'string' || !/^jeu-[0-9a-f]{16}\.png$/.test(h.logo))) return null;
  if (!variables.length && h.logo === undefined) return null;
  // Un seul mode donné : la fenêtre le prend, quel que soit celui de l'appareil (jamais le fond sombre d'un jeu avec nos
  // couleurs claires).
  const fonds = {};
  for (const m of modes) fonds[m] = h[m].fond;
  return { variables, logo: h.logo === undefined ? null : h.logo, theme: modes.length === 1 ? modes[0] : null, fonds };
}
let habille = null;   // rien tant qu'aucune demande n'est arrivée ; ensuite l'origine du jeu habillé, ou faux
function habillerPourLeJeu(origine) {
  if (habille !== null) return;   // une fois par fenêtre : elle ne sert qu'à une demande, d'un seul jeu
  habille = false;
  const jeux = REGLAGES.jeux && typeof REGLAGES.jeux === 'object' ? REGLAGES.jeux : null;
  if (!HABILLAGES || !jeux || typeof origine !== 'string' || !Object.prototype.hasOwnProperty.call(jeux, origine) || !Object.prototype.hasOwnProperty.call(HABILLAGES, origine)) return;
  const h = lireHabillage(HABILLAGES[origine]);
  if (!h) { noter('[jeu] habillage de ' + origine + ' illisible : la page garde le sien'); return; }
  const racine = document.documentElement, style = racine && racine.style;
  if (h.variables.length && (!style || typeof style.setProperty !== 'function')) { noter('[jeu] habillage de ' + origine + ' impossible ici : la page garde le sien'); return; }
  for (const [nom, valeur] of h.variables) style.setProperty(nom, valeur);
  if (h.theme) racine.className = 'theme-' + h.theme;
  // La couleur de la barre du navigateur (sur un téléphone) : le fond du jeu, pour le mode de chaque balise ; avec un
  // seul mode donné, le sien pour les deux. Rien d'autre n'est touché dans l'en-tête.
  try {
    for (const meta of document.querySelectorAll('meta[name="theme-color"]')) {
      const mode = h.theme || (/dark/.test(String(meta.getAttribute('media') || '')) ? 'sombre' : 'clair');
      if (h.fonds[mode]) meta.setAttribute('content', h.fonds[mode]);
    }
  } catch (_) { /* pas d'en-tête à suivre : la barre garde sa couleur */ }
  // Le logo : un fichier de la page, à côté de ses modules. À côté du nom du jeu, sur sa carte et sur celle d'une opération.
  if (h.logo) { const src = new URL(h.logo, import.meta.url).href; for (const id of ['jeu-logo', 'op-logo', 'simple-logo']) { const e = $(id); e.src = src; e.hidden = false; } }
  habille = origine;
  noter('[jeu] habillage de ' + origine + ' pose : ' + [h.variables.length ? 'couleurs' : '', h.theme ? 'mode ' + h.theme + ' seul' : '', h.logo ? 'logo' : ''].filter((x) => x).join(', '));
}

function montrer(id) { ecran++; for (const v of VUES) $(v).hidden = v !== id; }
// ---------- Le relevé d'essai. Il sert à ceux qui essaient la page : lui et ses lignes restent en français, quelle
// que soit la langue de la page.
// Ce relevé se copie pour le support ou un essai : les adresses entières des autres comptes de ce navigateur y
// relieraient tous les comptes d'une même personne (relectures du 29/11/2026). Il ne donne donc que leur NOMBRE ; et
// dans le journal, l'adresse d'un wallet que cette page a vu dans ce navigateur (compte ouvert ou réserve, à un moment
// ou un autre) n'est écrite en entier que si c'est celle du compte ouvert : les autres en forme courte, quelle que soit
// la ligne qui les a notées (un changement de compte, une connexion, un lien…). Le journal lui-même n'est pas changé.
const walletsVus = new Set();
const courtReleve = (a) => a.slice(0, 4) + '...' + a.slice(-4);
function texteResultat() {
  for (const f of [fiche].concat(reserve)) { const a = adresseDe(f); if (a) walletsVus.add(a); }
  const ouverte = adresseDe(fiche);
  const autres = [...walletsVus].filter((a) => a !== ouverte);
  const masquer = (ligne) => autres.reduce((l, a) => l.split(a).join(courtReleve(a)), String(ligne));
  return ['RESULTAT COMPTE temps 1', 'page : version ' + REGLAGES.version, 'date : ' + new Date().toISOString(), 'navigateur : ' + navigator.userAgent,
    'coffre sur cet appareil : ' + (fiche ? 'oui, adresse ' + fiche.coffre.adresse + ' | garde chez nous ' + (fiche.garde ? 'oui' : 'non') : 'non'),
    'autres comptes dans ce navigateur : ' + (autresComptes().length ? String(autresComptes().length) : 'aucun'), '---'].concat(journal.map(masquer)).join('\n');
}
function noter(ligne) { journal.push(ligne); $('resultat').value = texteResultat(); }

// ---------- Les refus : une phrase par nom (les clés `e_…` de textes.mjs).
// « Trop d'essais » est le seul refus qui dit combien de temps attendre.
const attente = (e) => { const n = e && Number.isSafeInteger(e.attente) ? Math.max(1, Math.ceil(e.attente / 60)) : 30; return t(n > 1 ? 'e_trop_n' : 'e_trop_1', { n }); };
function phraseRefus(nom) {
  if (typeof nom !== 'string' || !nom) return null;
  if (nom === 'IdentiteRequise' && IDENTITE_EXIGEE && !PAR_EMAIL) return t('e_IdentiteRequise_portes');
  return existe('e_' + nom) ? t('e_' + nom) : null;
}
// « Un code est déjà parti » : la page n'a rien redemandé (client.mjs, `demanderCode`) ; elle dit dans combien de minutes
// elle le pourra, calculé au toucher, et, si un code demandé ici peut encore servir, qu'il peut être saisi. Ce n'est pas un
// échec : la phrase s'écrit en attente, la case du code se montre, et ce qui y est tapé reste.
const dejaParti = (e) => !!e && e.name === 'CodeDejaParti';
const minutesAvant = (e) => Math.max(1, Math.ceil((Number.isSafeInteger(e && e.attente) && e.attente > 0 ? e.attente : 60) / 60));
const expliquer = (e) => (e && e.name === 'TropDEssais' ? attente(e) : dejaParti(e) ? t(e.valide === false ? 'e_CodeDejaParti_plus_tard' : 'e_CodeDejaParti', { minutes: minutesAvant(e) }) : phraseRefus(e && e.name)) || t('e_inconnu', { nom: (e && e.name) || 'erreur' });
// La raison d'un envoi non abouti, quand elle se glisse dans une autre phrase : sa phrase, ou son nom tel quel.
const raison = (nom) => phraseRefus(nom) || (nom ? String(nom) : '');
const detail = (e) => (e && e.name ? e.name : 'erreur') + (e && e.detail ? ' (' + e.detail + ')' : '');
// Le résultat d'une demande est inconnu : la réponse n'est pas arrivée, ou le serveur a eu une panne en route.
// La logique de la page a gardé la demande : retoucher le bouton la renvoie telle quelle.
const incertain = (e) => !!e && ['ReseauCoupe', 'Indisponible', 'Erreur'].includes(e.name);
const formeEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);

// ---------- Le stockage de l'appareil. Inscrire refuse d'écraser ; remplacer et effacer n'agissent que sur la
// fiche que la page connaît, lecture et écriture dans la même transaction.
function base() {
  return new Promise((ok, non) => {
    let d;
    try { d = indexedDB.open('compte', 1); } catch (_) { non(new K.Refus('StockageRefuse')); return; }
    d.onupgradeneeded = () => d.result.createObjectStore('v1');
    d.onsuccess = () => ok(d.result);
    d.onerror = d.onblocked = () => non(new K.Refus('StockageRefuse'));
  });
}
async function transaction(mode, action) {
  const db = await base();
  try {
    return await new Promise((ok, non) => {
      const tx = db.transaction('v1', mode);
      let resultat, refus = null;
      action(tx.objectStore('v1'), (v) => { resultat = v; }, (nom) => { refus = nom; tx.abort(); });
      tx.oncomplete = () => ok(resultat);
      tx.onabort = tx.onerror = () => non(new K.Refus(refus || 'StockageRefuse'));
    });
  } finally { db.close(); }
}
const meme = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// Plusieurs comptes dans un même navigateur (demande du titulaire, 26/11/2026 : cinq ou six comptes du jeu, un seul
// iPhone ; avis de conception du contrôleur du même jour). Le rangement garde :
//   - le compte OUVERT sous `fiche`, comme avant : tout ce qui lit ou écrit un compte (cette page, client.mjs) ne voit
//     que lui, et rien n'y change ;
//   - les autres comptes de ce navigateur dans une RÉSERVE, sous `reserve` : { fiches: [fiche, …] }, une fiche par
//     wallet, la dernière mise de côté d'abord. Ce sont les fiches complètes, telles qu'elles étaient ouvertes (garde,
//     états en attente : ajout, retrait, envoi), rien de plus : rien qui ouvre un compte sans sa clé d'accès, ni adresse
//     e-mail.
// Les règles :
//   - un même wallet n'est jamais deux fois dans le rangement. Quand un compte de la réserve revient par une connexion
//     (`inscrire`), sa copie de la réserve part dans la même transaction, si elle était sauvegardée (`garde`). Une copie
//     de la réserve qui ne l'est pas est peut-être la seule : elle n'est jamais remplacée ni effacée ainsi ; la
//     connexion est refusée (`CopieNonSauvegardee`), et la page dit de choisir ce compte dans la liste ;
//   - passer d'un compte à l'autre, mettre le compte ouvert de côté : une seule transaction, qui ne change rien si
//     l'INVENTAIRE ENTIER (compte ouvert ET réserve) n'est plus exactement celui que la page a lu et montré
//     (`StockChange`) : un autre onglet a pu changer l'un ou l'autre entre-temps. Rien n'est jamais « remis » par-dessus ;
//   - huit comptes au plus dans ce navigateur, le compte ouvert compris. Le refus (`TropDeComptes`) vient avant toute
//     écriture : la page ne met pas un compte de côté s'il n'y a plus de place pour un autre, et n'en efface jamais un
//     d'elle-même ;
//   - une copie de la réserve qui porte une écriture en attente (un ajout de clé, un retrait de clé : `ajout`,
//     `retrait`) n'est jamais remplacée par une connexion : cette écriture peut encore aboutir, et seule la connexion de
//     CETTE copie la tranche (client.mjs, `accepter`). La connexion est refusée (`CopieEnAttente`), et la page dit de
//     choisir ce compte dans la liste (relecture du contrôleur du 29/11/2026) ;
//   - une copie PROVISOIRE (pas encore sauvegardée chez nous : une création, ou la clé de cet appareil ajoutée après une
//     récupération, que le service n'a pas encore acceptée) ne touche pas à la réserve : la copie du même wallet qui y
//     attend reste, intacte, jusqu'à la confirmation (`remplacer` d'une copie provisoire par une copie sauvegardée). Si
//     le service refuse pour de bon, la copie provisoire s'efface, et celle de la réserve revient telle quelle. Pendant
//     ce temps, le même wallet est donc deux fois dans le rangement : ouvert (provisoire) et en réserve. Aucun
//     changement de compte, et aucun « Ajouter un compte », ne se fait alors : ils mettraient la copie provisoire dans
//     la réserve à côté de l'autre (`StockChange` ; la page ne les propose pas). À la confirmation, les copies du même
//     wallet en réserve partent : le service vient d'accepter une version plus récente que la leur, faite sur l'état
//     qu'il gardait, et une écriture qu'elles portaient encore ne peut plus aboutir (son état de départ est dépassé) ;
//   - une copie sauvegardée de la réserve ne part (une connexion, `inscrire` ; une confirmation, `remplacer`) que pour une
//     copie entrante AU MOINS AUSSI RÉCENTE, jugé dans la même transaction (relecture du contrôleur du 29/11/2026) : une
//     version plus grande, ou la même version et le même état (même empreinte). Sinon rien n'est écrit ni effacé :
//     `RetourEnArriere` (plus ancienne), `Divergence` (même version, autre état, ou une version illisible). Une réponse
//     ancienne du service, acceptée sans fiche ouverte, n'efface donc jamais une copie plus récente de la réserve.
const COMPTES_MAX = 8;
const adresseDe = (f) => (f && f.coffre && typeof f.coffre.adresse === 'string' ? f.coffre.adresse : null);
const reserveLue = (v) => (v && Array.isArray(v.fiches) ? v.fiches : []).filter((f) => adresseDe(f) !== null);
const ficheOuRien = (f) => (f === undefined ? null : f);   // une fiche absente : `null`, des deux côtés d'une comparaison
const enAttenteDans = (f) => !!(f && (f.ajout || f.retrait));   // une écriture d'accès qui attend sa réponse
// La version d'une copie et l'empreinte de son état, lues sans calcul (dans une transaction, rien ne s'attend) : la
// version est relue dans l'état canonique lui-même (`K.lireCanonique`, `K.validerEtat`), et doit être celle que la copie
// annonce (`version`, `coffre.version`) ; l'empreinte est celle que le client a calculée sur ces mêmes octets en les
// relisant (`accepter`, ou la fabrication de l'état). Une copie où tout cela ne s'accorde pas n'a pas de version : null.
const te = new TextEncoder();
function versionLue(f) {
  try {
    if (!f || typeof f.etat !== 'string' || typeof f.empreinte !== 'string' || !f.empreinte || !f.coffre) return null;
    const v = K.validerEtat(K.lireCanonique(te.encode(f.etat), K.TAILLE_ETAT)).coffre.version;
    return Number.isSafeInteger(v) && v === f.version && v === f.coffre.version ? { version: v, empreinte: f.empreinte } : null;
  } catch (_) { return null; }
}
// La copie entrante peut-elle prendre la place de la copie sauvegardée `ancienne`, du même wallet, dans la réserve ?
// Rend null si oui (au moins aussi récente), sinon le nom du refus.
function pasPlusAncienne(entrante, ancienne) {
  const e = versionLue(entrante), a = versionLue(ancienne);
  if (!e || !a) return 'Divergence';
  if (e.version < a.version) return 'RetourEnArriere';
  if (e.version === a.version && e.empreinte !== a.empreinte) return 'Divergence';
  return null;
}
// Le premier refus que donne l'une des copies `memes`, ou null.
const refusDeVersion = (entrante, memes) => memes.map((x) => pasPlusAncienne(entrante, x)).find((r) => r !== null) || null;
// La copie ouverte est provisoire et une copie du même wallet attend dans la réserve (voir les règles plus haut).
const ouverteEnDouble = (active, reserve) => !!active && reserve.some((x) => adresseDe(x) === adresseDe(active));
// Lire la fiche ouverte puis la réserve, dans une même transaction ; `suite(active, reserve)` décide et écrit.
const avecLesDeux = (m, suite) => { const r = m.get('fiche'); r.onsuccess = () => { const rr = m.get('reserve'); rr.onsuccess = () => suite(ficheOuRien(r.result), reserveLue(rr.result)); }; };
// L'inventaire est-il exactement celui que la page attend (`attendu` : { active, reserve }, tel qu'elle l'a lu) ?
const memeInventaire = (active, reserve, attendu) => !!attendu && meme(active, ficheOuRien(attendu.active)) && meme(reserve, Array.isArray(attendu.reserve) ? attendu.reserve : null);
const stock = {
  lire: () => transaction('readonly', (m, rendu) => { const r = m.get('fiche'); r.onsuccess = () => rendu(r.result); }),
  // Le compte ouvert et la réserve, lus ensemble : { active (ou null), reserve }.
  tout: () => transaction('readonly', (m, rendu) => avecLesDeux(m, (active, reserve) => rendu({ active, reserve }))),
  inscrire: (f) => transaction('readwrite', (m, rendu, refuser) => {
    const r = m.add(f, 'fiche');
    r.onerror = (ev) => { ev.preventDefault(); refuser('DejaUnCoffre'); };
    r.onsuccess = () => {
      // Une copie provisoire : la réserve n'est pas touchée (la copie du même wallet, s'il y en a une, y reste).
      if (f.garde !== true) return;
      const rr = m.get('reserve');
      rr.onsuccess = () => {
        const avant = reserveLue(rr.result), memes = avant.filter((x) => adresseDe(x) === adresseDe(f));
        if (!memes.length) return;
        // Ce wallet était dans la réserve. Sauvegardée, sa copie part : la fiche ouverte est maintenant la sienne. Pas
        // sauvegardée : elle est peut-être la seule ; rien ne change, et la connexion est refusée. Avec une écriture qui
        // attend sa réponse : elle peut encore aboutir ; rien ne change, et la connexion est refusée.
        if (memes.some((x) => x.garde !== true)) { refuser('CopieNonSauvegardee'); return; }
        if (memes.some(enAttenteDans)) { refuser('CopieEnAttente'); return; }
        // Plus ancienne que la copie de la réserve, ou de même version avec un autre état : rien ne change.
        const vieille = refusDeVersion(f, memes);
        if (vieille) { refuser(vieille); return; }
        m.put({ fiches: avant.filter((x) => adresseDe(x) !== adresseDe(f)) }, 'reserve');
      };
    };
  }),
  // La confirmation d'une copie provisoire (elle devient sauvegardée) : dans la même transaction, les copies du même
  // wallet qui attendaient dans la réserve partent, si elle est au moins aussi récente qu'elles (voir les règles plus
  // haut). Rien d'autre ne touche à la réserve.
  remplacer: (ancienne, f) => transaction('readwrite', (m, rendu, refuser) => {
    const r = m.get('fiche');
    r.onsuccess = () => {
      if (!meme(r.result, ancienne)) { refuser('StockChange'); return; }
      m.put(f, 'fiche');
      if (!f || f.garde !== true || !ancienne || ancienne.garde === true) return;
      const rr = m.get('reserve');
      rr.onsuccess = () => {
        const avant = reserveLue(rr.result), reste = avant.filter((x) => adresseDe(x) !== adresseDe(f));
        if (reste.length === avant.length) return;
        // La confirmation est plus ancienne qu'une copie du même wallet en réserve, ou de même version avec un autre
        // état : toute la transaction est annulée, la copie provisoire comprise ; rien n'est effacé.
        const vieille = refusDeVersion(f, avant.filter((x) => adresseDe(x) === adresseDe(f)));
        if (vieille) { refuser(vieille); return; }
        m.put({ fiches: reste }, 'reserve');
      };
    };
  }),
  effacer: (ancienne) => transaction('readwrite', (m, rendu, refuser) => { const r = m.get('fiche'); r.onsuccess = () => { if (!meme(r.result, ancienne)) refuser('StockChange'); else m.delete('fiche'); }; }),
  // Passer au compte de la réserve dont le wallet est `vers`. `attendu` : l'inventaire que la page a lu et montré. La
  // fiche ouverte (s'il y en a une) part dans la réserve, et celle de `vers` est ouverte. Rend la nouvelle fiche ouverte.
  // `PasEnReserve` si ce wallet n'est pas dans la réserve.
  changer: (vers, attendu) => transaction('readwrite', (m, rendu, refuser) => avecLesDeux(m, (active, reserve) => {
    if (!memeInventaire(active, reserve, attendu)) { refuser('StockChange'); return; }
    if (ouverteEnDouble(active, reserve)) { refuser('StockChange'); return; }   // une copie provisoire ne part pas en réserve à côté de l'autre
    const voulue = reserve.find((x) => adresseDe(x) === vers);
    if (!voulue) { refuser('PasEnReserve'); return; }
    const reste = reserve.filter((x) => adresseDe(x) !== vers);
    m.put({ fiches: active ? [active].concat(reste) : reste }, 'reserve');
    m.put(voulue, 'fiche');
    rendu(voulue);
  })),
  // Mettre le compte ouvert de côté (« Ajouter un compte », ou « Changer de compte » quand un jeu attend un compte que
  // ce navigateur n'a pas) : il part, tel quel, dans la réserve, et plus aucun compte n'est ouvert. Refusé avant toute
  // écriture (`TropDeComptes`) quand ce navigateur garde déjà huit comptes : un de plus n'y tiendrait pas.
  mettreDeCote: (attendu) => transaction('readwrite', (m, rendu, refuser) => avecLesDeux(m, (active, reserve) => {
    if (!active || !memeInventaire(active, reserve, attendu)) { refuser('StockChange'); return; }
    if (ouverteEnDouble(active, reserve)) { refuser('StockChange'); return; }
    if (reserve.length + 1 >= COMPTES_MAX) { refuser('TropDeComptes'); return; }
    m.put({ fiches: [active].concat(reserve) }, 'reserve');
    m.delete('fiche');
  })),
  // La copie d'un compte (par son identifiant de compte) que la réserve garde, ou rien : la référence d'une connexion
  // à ce compte quand un autre est ouvert ici (`ouvrirAPlace`).
  copieEnReserve: (compte) => transaction('readonly', (m, rendu) => avecLesDeux(m, (active, reserve) => rendu(reserve.find((x) => x.compte === compte) || null))),
  // Le chemin unique d'un jeu qui a donné son indice : la clé d'un AUTRE compte que celui ouvert vient de répondre, et le
  // service a dit que c'est le compte de l'identité confirmée (client.mjs, `connecter`, `ouverte`). Dans une seule
  // écriture : le compte ouvert (`active`, tel qu'il a été lu au départ) part dans la réserve, la nouvelle copie
  // s'ouvre, et la copie de ce compte que la réserve gardait (`base`, telle qu'elle a été lue) en part. Rien ne change
  // si l'un des deux a bougé entre-temps (`StockChange`), si la réserve n'aurait plus de place (`TropDeComptes`), ou
  // si une copie de ce compte qui y attend n'est pas sauvegardée, a une écriture en attente, ou est plus récente
  // (mêmes règles que `inscrire`).
  ouvrirAPlace: (active, base, nouvelle) => transaction('readwrite', (m, rendu, refuser) => avecLesDeux(m, (ouverte, reserve) => {
    if (!meme(ouverte, active) || ouverteEnDouble(ouverte, reserve)) { refuser('StockChange'); return; }
    const memes = reserve.filter((x) => adresseDe(x) === adresseDe(nouvelle) || x.compte === nouvelle.compte);
    if (!meme(memes.find((x) => x.compte === nouvelle.compte) || null, ficheOuRien(base))) { refuser('StockChange'); return; }
    if (memes.some((x) => x.garde !== true)) { refuser('CopieNonSauvegardee'); return; }
    if (memes.some(enAttenteDans)) { refuser('CopieEnAttente'); return; }
    const vieille = refusDeVersion(nouvelle, memes);
    if (vieille) { refuser(vieille); return; }
    const reste = reserve.filter((x) => !memes.includes(x));
    if (reste.length + 1 >= COMPTES_MAX) { refuser('TropDeComptes'); return; }
    m.put({ fiches: [ouverte].concat(reste) }, 'reserve');
    m.put(nouvelle, 'fiche');
  })),
};
// Ce que le client lit du rangement est lié au compte pour lequel la page agit (`compteTenu`, voir `seul`) : une action
// commencée sous le compte A, qui reprend après une attente alors qu'un autre onglet a ouvert le compte B (ou n'en a plus
// aucun d'ouvert), ne lit pas B. Elle reçoit `StockChange`, et s'arrête là : ni lecture, ni clé, ni preuve, ni écriture
// dans l'autre compte. Les écritures, elles, comparent déjà la fiche entière (`remplacer`, `effacer`).
let compteTenu = null;
// Deux lectures ont déjà leur propre garde du wallet, avec leurs propres mots, et la gardent : la liste des clés d'accès
// (jugée sur elle-même une fois lue, `listeDuCompte`) et « Sortir ma clé » (le wallet montré dans l'avertissement,
// `adresseAttendue`, revérifié par le client avant et après le geste). Elles se font sans la liaison générale.
const sansLiaison = async (fn) => { const avant = compteTenu; compteTenu = null; try { return await fn(); } finally { compteTenu = avant; } };
const stockDuClient = Object.assign({}, stock, {
  lire: async () => {
    const f = await stock.lire();
    if (compteTenu !== null && adresseDe(f) !== compteTenu) { noter('[comptes] le compte ouvert a change pendant l\'action (un autre onglet) : elle s\'arrete, rien n\'est lu ni ecrit pour l\'autre'); throw new K.Refus('StockChange'); }
    return f;
  },
});
// Le rappel « clé sortie d'ici, tel jour » : à côté de la copie du compte, sous sa propre étiquette. Un simple rappel
// pour le joueur : rien n'en dépend. Il ne porte que des adresses de wallet (publiques) et des dates. Jamais la clé.
// Une ligne par wallet (un appareil peut avoir servi à plusieurs comptes), la plus récente d'abord, huit au plus ; il
// reste quand le compte est retiré de l'appareil. Ce qui est relu est filtré : une ligne mal formée n'est pas montrée.
const RAPPELS_GARDES = 8;
const rappelsLus = (v) => (v && Array.isArray(v.sorties) ? v.sorties : []).filter((x) => x && typeof x.adresse === 'string' && Number.isSafeInteger(x.le) && x.le > 0)
  .map((x) => ({ adresse: x.adresse, le: x.le })).slice(0, RAPPELS_GARDES);
const rappelSortie = {
  lire: () => transaction('readonly', (m, rendu) => { const r = m.get('sortie'); r.onsuccess = () => rendu(rappelsLus(r.result)); }),
  garder: (adresse, le) => transaction('readwrite', (m, rendu) => {
    const r = m.get('sortie');
    r.onsuccess = () => { const sorties = [{ adresse, le }].concat(rappelsLus(r.result).filter((x) => x.adresse !== adresse)).slice(0, RAPPELS_GARDES); m.put({ sorties }, 'sortie'); rendu(sorties); };
  }),
};

// ---------- Le serveur et l'appareil
// Le code des testeurs : tapé par le testeur, gardé pour l'onglet seulement, jamais écrit dans la page publiée.
const codeTesteur = {
  lire() { try { return sessionStorage.getItem('code-testeur') || ''; } catch (_) { return codeTesteur.memoire || ''; } },
  garder(v) { codeTesteur.memoire = v; try { sessionStorage.setItem('code-testeur', v); } catch (_) { /* gardé en mémoire */ } },
};
async function api(chemin, objet) {
  let reponse;
  const entetes = { 'content-type': 'application/json' };
  const code = codeTesteur.lire();
  if (code) entetes.authorization = 'Bearer ' + code;
  try {
    reponse = await fetch(REGLAGES.api + chemin, { method: 'POST', headers: entetes, body: JSON.stringify(objet),
      credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer' });
  } catch (_) { throw new K.Refus('ReseauCoupe'); }
  let corps = null;
  try { corps = await reponse.json(); } catch (_) { /* réponse illisible */ }
  if (!reponse.ok || !corps) {
    const refus = (corps && typeof corps.refus === 'string' && corps.refus) || 'ReseauCoupe';
    if (refus === 'AdmissionRefusee') demanderCode();
    const r = new K.Refus(refus);
    if (corps && Number.isSafeInteger(corps.attente)) r.attente = corps.attente;
    throw r;
  }
  return corps;
}
function demanderCode() { $('v-admission').hidden = false; dire('s-admission', codeTesteur.lire() ? t('adm_faux') : '', 'ko'); }
function validerCode() {
  const v = $('code-testeur').value.trim();
  if (!/^[\x21-\x7e]{1,200}$/.test(v)) { dire('s-admission', t('adm_forme'), 'ko'); return; }
  codeTesteur.garder(v);
  $('code-testeur').value = '';
  $('v-admission').hidden = true;
  noter('[page] code de testeur saisi');
  // Le message se pose à côté du bouton à retoucher, et il remplace le refus affiché juste avant : sinon le
  // testeur lit encore « cette version demande un code » sous le bouton et s'arrête là (essai du 13/11 sur iPhone).
  const retoucher = (cle) => t('adm_ok_bouton', { bouton: t(cle) });
  if (operation) dire('s-operation', operation.fini ? '' : retoucher('op_confirmer'), 'ok');
  else if (demandeJeu() && fiche) { dire('s-coffre', ''); dire('s-jeu', adresseJeu ? t('adm_ok') : retoucher('j_bouton'), 'ok'); }
  else if (!$('v-mission').hidden) dire('s-mission', mission === null ? retoucher('m_voir') : t('adm_ok'), 'ok');
  else if (!$('v-retrouver').hidden) dire('s-retrouver', t('adm_ok'), 'ok');
  else if (!$('v-adresses').hidden) dire('s-adresses', t('adm_ok'), 'ok');
  else if (!$('v-sortie').hidden) dire('s-sortie', sortie && sortie.cle === null ? retoucher('x_sortir') : t('adm_ok'), 'ok');
  else dire(fiche ? 's-coffre' : 's-accueil', t('adm_ok'), 'ok');
}
const appareil = {
  creer: (o) => navigator.credentials.create({ publicKey: o }),
  demander: (o) => navigator.credentials.get({ publicKey: o }),
};
// Le système de l'appareil, tel que le navigateur le dit. Il ne sert qu'à choisir la forme d'une demande de clé
// d'accès (voir `demander` dans client.mjs). Un navigateur qui ne le dit pas reçoit la forme habituelle.
function systeme() {
  try { const p = navigator.userAgentData && navigator.userAgentData.platform; if (typeof p === 'string' && p) return p; } catch (_) { /* pas dit */ }
  return /Windows NT/.test(navigator.userAgent || '') ? 'Windows' : '';
}
// Le rangement de cette fenêtre, pour la tentative en cours par une autre porte : le stockage de session, propre à
// l'onglet et à cette origine. Rien d'autre n'y va, et rien de durable. S'il est refusé, aucune porte ne part.
const CLE_TENTATIVE = 'tentative-porte';
const rangement = {
  lire() { try { const x = sessionStorage.getItem(CLE_TENTATIVE); return x ? JSON.parse(x) : null; } catch (_) { return null; } },
  garder(o) { try { sessionStorage.setItem(CLE_TENTATIVE, JSON.stringify(o)); return sessionStorage.getItem(CLE_TENTATIVE) === JSON.stringify(o); } catch (_) { return false; } },
  effacer() { try { sessionStorage.removeItem(CLE_TENTATIVE); } catch (_) { /* rien */ } },
};
// La langue des 12 mots d'un compte neuf est celle de la page au moment où il se crée : le client la lit à cet
// instant. Un compte qui existe déjà garde la sienne (elle est écrite dans le compte).
const c = client({ api, appareil, stock: stockDuClient, noter, rangement,
  reglages: { origine: location.origin, rpId: REGLAGES.rpId, environnement: REGLAGES.environnement, projet: REGLAGES.projet, get langue() { return langue; }, identite: REGLAGES.identite,
    recuperation: REGLAGES.recuperation, systeme: systeme(), portes: PORTES, adresseIdentite: REGLAGES.adresseIdentite,
    // L'origine du service : celle que la clé du wallet engage quand un jeu demande à reconnaître le joueur.
    emetteur: REGLAGES.emetteur } });

// ---------- L'écran
// Une adresse en court : ses quatre premiers et ses quatre derniers caractères. Le signe invisible après les points
// de suspension empêche le navigateur de couper l'adresse en deux lignes à cet endroit.
const court = (adresse) => adresse.slice(0, 4) + '…⁠' + adresse.slice(-4);
const enDouble = () => !!fiche && !fiche.garde && doublon === fiche.coffre.adresse;
// Combien d'autres appareils que celui-ci peuvent entrer dans ce compte, d'après la copie de cet appareil.
function autresAppareils(f) {
  try { const liste = JSON.parse(f.etat).passkeys; return Array.isArray(liste) ? Math.max(0, liste.length - 1) : 0; } catch (_) { return 0; }
}
// Un message vient d'être écrit loin du bouton touché (une autre carte) : l'amener à l'écran, sans à-coup.
function amener(id) { const e = $(id); try { if (typeof e.scrollIntoView === 'function') e.scrollIntoView({ block: 'nearest' }); } catch (_) { /* tant pis */ } }
async function afficher(message, sorte) {
  ecran++;
  try { const tout = await stock.tout(); fiche = tout.active; reserve = tout.reserve; }
  catch (e) { fiche = null; reserve = []; noter('[page] stockage indisponible : ' + detail(e)); }
  // L'inscription d'un jeu arrivée avant cette première lecture : maintenant la page sait si ce navigateur a un compte.
  rangementLu = true;
  if (inscriptionEnAttente) { const d = inscriptionEnAttente; inscriptionEnAttente = null; if (d === demandeJeu()) commencerSimple(d); }
  // Un compte est sur cet appareil : la prochaine fois que l'accueil se montre (le compte retiré d'ici), il repart
  // du premier écran. Et le lien « Mes clés d'accès » arrivé sans compte ne vaut plus : seul `connecter` s'en sert,
  // pour la connexion qui suit ce lien.
  if (fiche) { inscription = false; clesApresConnexion = null; }
  $('resultat').value = texteResultat();
  if (appareils) { desarmerLigne(); appareils = null; }   // l'écran des appareils se quitte ici, quoi qu'il s'affiche ensuite
  if (sortie) quitterSortie();   // celui de la clé aussi : elle ne reste jamais sous une autre carte
  adressesDe = null;   // et celui des adresses de secours : il reste lié au compte qu'il montrait (voir `adressesDe`)
  if (mainRendue || operation) return;   // la main est rendue au jeu, ou une opération est à confirmer : cette fenêtre ne montre plus que cette carte
  if (cheminUnique()) { dessinerSimple(message, sorte); return; }   // le chemin unique : un jeu qui a donné son indice, ou une inscription
  rafraichirJeu();
  rafraichirAccueil();
  dessinerComptes();
  dire('s-appareil', ''); dire('s-plus', '');
  if (!fiche) {
    doublon = null;
    // Aucun compte ouvert, et le jeu attend un compte de la réserve : la carte du jeu seule, avec « Continuer ».
    const versReserve = cibleDuJeu(demandeJeu()) === 'reserve';
    montrer(versReserve ? null : 'v-accueil');
    if (!versReserve) dire('s-accueil', message, sorte); else if (message) dire('s-jeu', message, sorte);
    return;
  }
  const d = demandeJeu(), double = enDouble();
  // Cet appareil a été retiré du compte, depuis un autre : la page le dit, garde sa copie, et montre le chemin.
  const retire = fiche.garde && fiche.retire === true;
  $('adresse').textContent = fiche.coffre.adresse;
  $('adresse-courte').textContent = court(fiche.coffre.adresse);
  // Un compte en attente après une récupération : il est bien sauvegardé, c'est cet appareil qui n'est pas encore enregistré.
  // Un compte fabriqué en double : il n'est sauvegardé nulle part, et la page ne laisse pas croire le contraire.
  // Un appareil retiré : dit calmement (ce n'est pas une panne), en deux paragraphes : ce qui s'est passé, puis le chemin.
  // Une création en cours (son envoi attend la confirmation du service) ; et, si le service vient de refuser cet envoi
  // pour de bon, les deux chemins à la place de « Sauvegarder ». Pas pendant la demande d'un jeu : sa carte parle.
  const enCreation = !fiche.garde && !!fiche.envoi && !fiche.vers && !fiche.ajout && !double;
  if (envoiSansIssue && (!enCreation || envoiSansIssue.adresse !== fiche.coffre.adresse)) envoiSansIssue = null;
  const sansIssue = !!envoiSansIssue;
  dire('garde', retire ? suite([t('c_retire'), t(RECUPERATION ? 'c_retire_suite' : 'c_retire_suite_sans')], '\n\n') : fiche.garde ? t('c_sauve') : double ? [t('c_doublon'), t('c_doublon_suite')] : fiche.vers ? t('c_appareil_pas_enregistre') : sansIssue ? t('c_inscription_bloquee') : t('c_pas_sauve'), retire ? 'wait' : fiche.garde ? 'ok' : sansIssue ? 'wait' : 'ko');
  $('b-renvoyer').hidden = fiche.garde || double || sansIssue;
  $('b-deja-creation').hidden = !enCreation || sansIssue || !!d;
  $('b-cle-creation').hidden = !sansIssue || !!d;
  $('b-recommencer-inscription').hidden = !sansIssue || !!d;
  $('b-doublon').hidden = !double;
  desarmerDoublon();
  $('b-reconnecter').hidden = !fiche.garde || !!d;   // un jeu attend : un seul bouton, celui de sa carte
  // La protection : faite ou à faire. Elle se fait hors de la demande d'un jeu, sur un compte déjà sauvegardé.
  const [phraseSecours, fait, boutonSecours, principal] = etatSecours(fiche);
  ecrire('t-s-titre', t(fait ? 's_titre_fait' : 's_titre')).className = fait ? 'fait' : '';
  ecrire('secours', phraseSecours);
  ecrire('b-mission', boutonSecours).className = principal ? '' : 'second';
  $('b-mission').hidden = !fiche.garde || !!d || retire;
  $('c-protection').hidden = !fiche.garde || !!d || retire;
  // La clé a répondu depuis ailleurs que cet appareil (un autre téléphone, ou une clé de sécurité : le navigateur ne
  // dit pas lequel) : la page propose d'ajouter cet appareil. Pas pendant la demande d'un jeu.
  // Sous Windows, aussi une clé d'un gestionnaire de mots de passe (`gestionnaireIci`), avec sa propre phrase.
  const emprunt = fiche.garde && !retire && (!!fiche.distante || !!fiche.ajout || gestionnaireIci(fiche));
  ecrire('appareil', !emprunt ? '' : fiche.ajout ? t('ap_en_attente') : t(gestionnaireIci(fiche) ? 'ap_texte_w' : 'ap_texte'));
  ecrire('b-ajouter', fiche.ajout ? t('ap_reessayer') : t('ap_ajouter'));
  $('b-ajouter').hidden = !emprunt || !!d;
  $('c-appareil').hidden = !emprunt || !!d;
  desarmerAjout();
  // Les adresses de secours se règlent une fois la protection faite avec une adresse. Pas pendant la demande d'un jeu.
  $('b-adresses').hidden = !(RECUPERATION && fiche.garde && fiche.secours && fiche.secours.lie === true) || !!d || retire;
  // « Mes clés d'accès » : sur un compte sauvegardé, hors de la demande d'un jeu.
  $('b-appareils').hidden = !fiche.garde || !!d || retire;
  // « Sortir ma clé » : sur un compte sauvegardé, hors de la demande d'un jeu, et jamais dans une fenêtre ouverte par
  // un autre site : là, la page dit seulement comment y venir. La règle est tenue aussi par `ouvrirSortie`, par
  // `sortirLaCle` et par le client, pas seulement par ce bouton caché.
  const sortable = fiche.garde && !retire && !d;
  $('b-sortie').hidden = !sortable || !horsJeu();
  $('t-x-ailleurs').hidden = !sortable || !OUVERTE_PAR_UN_SITE;
  dessinerRappel();
  // Le rappel gardé sur cet appareil se relit une fois, à part : l'écran ne l'attend pas.
  if (rappels === undefined) { rappels = null; rappelSortie.lire().then((lus) => { if (rappels === null) rappels = lus; dessinerRappel(); }, () => { /* pas de rappel lisible : rien à montrer */ }); }
  // L'ancien appareil, juste après avoir retrouvé son compte ici : un bouton pour le retirer (ou la liste, s'il y en
  // a plusieurs). La proposition reste tant qu'il y a un autre appareil et que la page n'a pas été rechargée.
  const autres = fiche.garde && !retire ? autresAppareils(fiche) : 0;
  const proposer = ancienAProposer && autres > 0 && !d;
  $('c-ancien').hidden = !proposer;
  if (proposer) { ecrire('an-texte', t(autres === 1 ? 'an_texte' : 'an_texte_n')); ecrire('b-ancien', t(autres === 1 ? 'an_retirer' : 'an_voir')); }
  // Sur un appareil retiré, le chemin passe par « Retirer mon compte de cet appareil » : la liste d'options s'ouvre.
  $('b-ouvrir').hidden = retire;
  if (retire) { try { $('c-plus').open = true; } catch (_) { /* le joueur l'ouvrira */ } }
  desarmer();
  // Un jeu attend, et le compte est prêt (ou c'est un autre compte que le jeu attend) : une seule carte à l'écran, celle
  // du jeu. Le message s'écrit alors chez elle.
  const carteDuJeu = !!d && (fiche.garde || cibleDuJeu(d) === 'reserve' || cibleDuJeu(d) === 'autre');
  montrer(carteDuJeu ? null : 'v-coffre');
  if (carteDuJeu) { dire('s-coffre', ''); if (message) dire('s-jeu', message, sorte); }
  else { dire('s-coffre', message, sorte); if (message) amener('s-coffre'); }
}
// ---------- Plusieurs comptes dans ce navigateur (voir `stock`). « Tes comptes dans ce navigateur » : dans « Plus
// d'options », quand il y en a plus d'un, le compte ouvert marqué et un bouton pour passer à chacun des autres ; sur
// l'accueil, quand aucun compte n'est ouvert mais que la réserve en garde, la même liste pour en reprendre un. Passer
// d'un compte à l'autre ne demande aucun geste de l'appareil : la page montre l'autre compte, et c'est sa connexion,
// ensuite, qui demandera le geste ; la page y désigne sa clé (ce que l'appareil en montre ne dépend pas d'elle). Rien de
// cela pendant la demande d'un jeu : la carte du jeu dit quel compte il attend, et le changement se fait au toucher du
// joueur, sur cette carte (`prendrePourLeJeu`, `changerPourLeJeu`).
// Les adresses montrées par la liste, dans l'ordre des lignes : un bouton agit sur celle de sa ligne, rien d'autre.
let comptesMontres = [];
function dessinerComptes() {
  const libreDeJeu = !demandeJeu() && !operation && !mainRendue;
  // Une copie provisoire du compte ouvert, dont la copie sauvegardée attend en réserve (une récupération dont le
  // service n'a pas encore accepté la clé de cet appareil) : le même compte, une seule ligne ; et ni changement de
  // compte ni « Ajouter un compte » tant qu'elle n'est pas tranchée (le rangement les refuserait).
  const enDoubleIci = ouverteEnDouble(fiche, reserve);
  const liste = fiche ? [fiche].concat(autresComptes()) : reserve;
  const dansPlus = libreDeJeu && !!fiche && liste.length > 1 && !enDoubleIci;
  const surAccueil = libreDeJeu && !fiche && reserve.length > 0 && !inscription && !identite;
  $('z-comptes').hidden = !dansPlus;
  $('c-comptes').hidden = !surAccueil;
  $('b-ajouter-compte').hidden = !libreDeJeu || !fiche || enDoubleIci;
  comptesMontres = dansPlus || surAccueil ? liste.slice(0, COMPTES_MAX).map(adresseDe) : [];
  if (liste.length > COMPTES_MAX && (dansPlus || surAccueil)) noter('[comptes] plus de ' + COMPTES_MAX + ' comptes dans ce navigateur : les derniers ne sont pas montres (rien n\'est efface)');
  for (let i = 1; i <= COMPTES_MAX; i++) {
    const a = comptesMontres[i - 1];
    // Dans « Plus d'options » : la première ligne est le compte ouvert, marqué, sans bouton.
    $('k-ligne-' + i).hidden = !dansPlus || !a;
    $('k-nom-' + i).textContent = dansPlus && a ? court(a) : '';
    $('k-actif-' + i).hidden = !dansPlus || !a || i !== 1;
    $('b-k-' + i).hidden = !dansPlus || !a || i === 1;
    // Sur l'accueil : aucun compte ouvert, chaque ligne a son bouton.
    $('kc-ligne-' + i).hidden = !surAccueil || !a;
    $('kc-nom-' + i).textContent = surAccueil && a ? court(a) : '';
    $('b-kc-' + i).hidden = !surAccueil || !a;
  }
}
// Ce qui ne vaut que pour le compte qui était à l'écran : les écrans sensibles et leurs états (la mission et ses mots,
// le réglage d'une adresse, la liste des clés, la clé sortie), l'ancien appareil à proposer après une récupération, le
// lien « Mes clés d'accès » en attente, un bouton armé. Appelé à chaque changement de compte, avant de redessiner.
function oublierCeQuiTientAuCompte() {
  ancienAProposer = false; clesApresConnexion = null; emailConnexion = null; emailAjout = null;
  quitterMission(); reglage = null;
  if (appareils) { desarmerLigne(); appareils = null; }
  if (sortie) quitterSortie();
  desarmer(); desarmerDoublon(); desarmerAjout();
}
// L'inventaire tel que la page l'a lu et montré : c'est lui qu'un changement doit retrouver, à l'identique.
const inventaire = () => ({ active: fiche, reserve });
// Les AUTRES comptes de ce navigateur : la réserve, sans la copie du compte ouvert qui peut y attendre (voir `stock`).
function autresComptes() { return reserve.filter((x) => adresseDe(x) !== adresseDe(fiche)); }
// Passer à un autre compte de ce navigateur : un toucher, aucun geste de l'appareil.
async function passerA(adresse) {
  if (!adresse || demandeJeu() || operation || mainRendue || adresseDe(fiche) === adresse) return;
  try {
    await stock.changer(adresse, inventaire());
    noter('[comptes] passage au compte ' + adresse + ' (sans geste : sa connexion demandera sa propre cle)');
    oublierCeQuiTientAuCompte();
    await afficher(t('k_passe', { adresse: court(adresse) }), 'ok');
  } catch (e) { noter('[comptes] passage refuse : ' + detail(e)); await afficher(expliquer(e), 'ko'); }
}
// « Ajouter un compte » : le compte ouvert passe dans la réserve, et le premier écran (« S'inscrire », « Se
// connecter ») s'affiche. Rien n'est perdu, sauvegardé ou non : il revient d'un toucher, dans la liste.
async function ajouterUnCompte() {
  if (!fiche || demandeJeu() || operation || mainRendue) return;
  const avant = adresseDe(fiche);
  try { await stock.mettreDeCote(inventaire()); }
  catch (e) {
    noter('[comptes] ajout d\'un compte refuse : ' + detail(e));
    if (e && e.name === 'TropDeComptes') { dire('s-plus', expliquer(e), 'ko'); return; }
    await afficher(expliquer(e), 'ko'); return;
  }
  noter('[comptes] le compte ' + courtReleve(avant) + ' passe dans la reserve : place a un autre compte');
  oublierCeQuiTientAuCompte();
  inscription = false; emailOuvert = false;
  await afficher(t('k_ajout', { adresse: court(avant) }), 'ok');
}
// Pas plus de huit comptes : avant de créer, de retrouver ou de connecter un compte quand aucun n'est ouvert, la page le
// vérifie aussi (une seconde barrière : `mettreDeCote` refuse déjà de faire la place).
const navigateurPlein = () => !fiche && reserve.length >= COMPTES_MAX;
// Le compte qu'un jeu nomme (`attendue`), au regard de ce que la page a lu de ce navigateur. Rien n'est écrit ici :
//   'libre'   le jeu ne nomme aucun wallet ;
//   'ouvert'  c'est le compte ouvert ;
//   'reserve' c'est un autre compte de ce navigateur : le toucher du joueur sur la carte (« Continuer », ou
//             « Confirmer » pour une opération) passe d'abord à lui ;
//   'autre'   un autre compte est ouvert, et celui-ci n'est pas dans ce navigateur : la carte propose « Changer de
//             compte » ; rien ne bouge tant que le joueur ne l'a pas touché, et aucun compte n'est créé pour lui ;
//   'aucun'   aucun compte n'est ouvert, et celui-ci n'est pas dans la réserve : « Se connecter », comme avant.
// Rien de la réserve n'est jamais dit au jeu.
// Le jeu vient de refuser le wallet du compte ouvert ici (`refuse`) : « Continuer » ne le propose pas, et son action le
// refuse aussi (`entrerDansLeJeu`, puis le client, qui juge encore la clé qui répond). Une indication du jeu, rien de
// plus : ni le wallet attendu ni la preuve n'en dépendent, et le serveur du jeu reste seul juge.
const refuseIci = (d) => !!d && typeof d.refuse === 'string' && !!fiche && adresseDe(fiche) === d.refuse;
function cibleDuJeu(d) {
  if (!d || !d.attendue) return 'libre';
  if (adresseDe(fiche) === d.attendue) return 'ouvert';
  if (reserve.some((x) => adresseDe(x) === d.attendue)) return 'reserve';
  return fiche ? 'autre' : 'aucun';
}
// Au toucher « Continuer » d'une demande qui nomme un compte de la réserve : la page passe à lui, avec l'inventaire
// qu'elle a montré. Rend vrai quand la demande peut continuer (avec ce compte ouvert). Un inventaire changé entre-temps
// (`StockChange`) : rien ne bouge, la carte se redessine, et le joueur retouche. La demande retirée ou remplacée pendant
// ce temps : rien ne continue (le compte reste celui que le joueur a choisi ; rien n'est remis).
async function prendrePourLeJeu(d) {
  const cible = cibleDuJeu(d);
  if (cible === 'autre') { rafraichirJeu(); return false; }   // jamais d'un simple « Continuer » : la carte propose d'en changer
  if (cible !== 'reserve') return true;
  try { await stock.changer(d.attendue, inventaire()); }
  catch (e) {
    noter('[comptes] passage au compte que le jeu attend refuse : ' + detail(e));
    await afficher();
    if (memeDemande(d)) dire('s-jeu', expliquer(e), 'ko');
    return false;
  }
  noter('[comptes] le joueur continue avec le compte que le jeu attend, dans ce navigateur : il est ouvert | adresse ' + d.attendue + ' (sa cle sera demandee)');
  oublierCeQuiTientAuCompte();
  compteTenu = d.attendue;   // la suite de cette action agit pour lui
  await afficher();
  return memeDemande(d);
}
// « Changer de compte » : le jeu attend un compte que ce navigateur n'a pas, et un autre est ouvert. Au toucher, le
// compte ouvert passe dans la réserve (sauvegardé ou non, il n'est pas perdu) ; la carte demande alors de se connecter.
// Aucun geste ici, rien n'est créé, rien ne part au jeu.
async function changerPourLeJeu() { return mettreDeCotePourLeJeu('autre'); }
// « Utiliser un autre compte » : le jeu ne nomme aucun compte, et un compte est ouvert ici. Au toucher seulement, il passe
// dans la réserve, la demande du jeu reste, et l'accueil propose de créer sa protection ou d'ouvrir un autre compte.
async function autreComptePourLeJeu() {
  if (lien) lien.relire();
  if (autreClePourLeJeu(demandeJeu())) return entrerDansLeJeu({ autreCle: true });
  return mettreDeCotePourLeJeu('libre');
}
async function mettreDeCotePourLeJeu(cas) {
  if (lien) lien.relire();
  const d = demandeJeu();
  if (!d || !fiche || mainRendue || tenue || adresseJeu || cibleDuJeu(d) !== cas) return;
  const avant = adresseDe(fiche);
  try { await stock.mettreDeCote(inventaire()); }
  catch (e) {
    noter('[comptes] changement de compte pour le jeu refuse : ' + detail(e));
    if (e && e.name === 'TropDeComptes') { if (memeDemande(d)) dire('s-jeu', t('k_plein_jeu'), 'ko'); return; }
    await afficher();
    if (memeDemande(d)) dire('s-jeu', expliquer(e), 'ko');
    return;
  }
  noter('[comptes] le joueur change de compte pour le jeu : le compte ' + courtReleve(avant) + ' passe dans la reserve');
  oublierCeQuiTientAuCompte();
  c.oublierIdentite();
  identite = null; emailCreation = null; porteDeCreation = null; adresseConfirmee = null;
  inscription = false; emailOuvert = false;
  $('email').value = ''; $('code-email').value = ''; $('z-code').hidden = true;
  $('b-envoyer-code').className = '';
  await afficher();
  if (memeDemande(d)) dire('s-jeu', cas === 'libre' ? t('j_autre_mis_de_cote', { adresse: court(avant), jeu: d.nom }) : t('k_autre_reste', { adresse: court(avant) }), 'ok');
}
// Ce que la page dit de la protection : [la phrase, « c'est fait », le bouton, « c'est l'action à faire »]. Elle ne
// dit « protégé » sans réserve que si le wallet se retrouve vraiment sans appareil : avec la récupération, il faut
// un compte au format 3 et une déclaration qui désigne une adresse e-mail.
// Quand la récupération est éteinte, la page ne promet rien : les mots sont notés, le titre ne dit jamais
// « protégé », et chaque phrase dit que retrouver son compte sans appareil n'est pas encore possible ici.
function etatSecours(f) {
  if (!f.secours) return [t(RECUPERATION ? 's_a_faire' : 's_a_faire_sans'), false, t('s_commencer'), true];
  if (!RECUPERATION) return [t('s_fait_mots'), false, t('s_refaire'), false];
  if (f.coffre.v !== 3) return [t('s_ancien'), false, t('s_refaire'), false];
  if (f.secours.lie !== true) return [t('s_a_completer'), false, t('s_terminer'), true];
  return [t('s_fait'), true, t('s_refaire'), false];
}
// Une seule action à la fois. Et plus aucune une fois la main rendue au jeu, ni pendant qu'une opération est à
// confirmer : la règle est tenue ici, pas seulement par des boutons cachés.
// Chaque action agit pour le compte que la page montre au moment du toucher (`compteTenu`, voir `stockDuClient`) : si un
// autre onglet en ouvre un autre pendant qu'elle attend, elle s'arrête sans rien lire ni écrire pour lui.
const seul = (fn) => async () => { if (occupe || mainRendue || operation) return; occupe = true; compteTenu = adresseDe(fiche); try { await fn(); } finally { occupe = false; compteTenu = null; } };
// Les boutons qui ne font que changer d'écran (ouvrir la protection, les adresses, la récupération) : ils n'attendent
// rien, mais ils n'agissent pas pendant qu'une action est en cours. Changer d'écran, ou de choix, pendant qu'une
// action attend une réponse du service ou un geste changerait ce qu'elle va écrire à son retour (défaut reproduit le
// 17/11 : un code validé pour la seconde adresse de secours, appliqué à l'adresse principale). Même règle une fois
// la main rendue, ou pendant une opération. Chaque action tient en plus son propre objet (voir `tenir`).
const libre = (fn) => () => { if (occupe || mainRendue || operation) return; fn(); };
// La seconde barrière, dans chaque action qui attend : elle retient l'objet sur lequel elle a commencé (le réglage,
// la mission, la récupération en cours) et, après chaque attente, vérifie que c'est encore lui. Sinon elle s'arrête
// là : ni geste demandé, ni écriture, ni écran touché. `lire` rend l'objet courant.
const tenir = (lire, ou) => { const tenu = lire(); return { tenu, courant: () => { if (tenu && lire() === tenu) return true; noter('[' + ou + '] action abandonnee : l\'ecran a change pendant l\'attente, rien n\'est ecrit'); return false; } }; };
// Les deux boutons d'une opération à confirmer, eux, n'agissent que pendant une demande d'opération encore ouverte.
const seulOperation = (fn) => async () => { if (occupe || !operation || operation.fini || !operation.cle) return; occupe = true; compteTenu = adresseDe(fiche); try { await fn(); } finally { occupe = false; compteTenu = null; } };
// Avant la lecture d'une opération (l'appareil n'a pas encore ce compte) : le même garde, sans la lecture.
const seulOperationSansLecture = (fn) => async () => { if (occupe || !operation || operation.fini) return; occupe = true; compteTenu = adresseDe(fiche); try { await fn(); } finally { occupe = false; compteTenu = null; } };
// Quand la clé de ce compte n'est pas sur cet appareil. Si c'est celle d'un autre téléphone, certains appareils ne
// montrent pas le QR code d'emblée : la page le dit avant le geste. Elle ne sait pas de quelle sorte de clé il s'agit.
const attenteCle = () => (fiche && fiche.distante ? t('attente_ailleurs') : t('attente'));

// ---------- Un jeu a ouvert cette fenêtre pour connecter le joueur. La preuve ne part qu'à ce jeu, et seulement
// si le compte est gardé par le serveur. Si le jeu annonce le wallet déjà lié au joueur, ou dit seulement que le
// joueur a déjà son compte, on n'en crée pas d'autre.
const demandeJeu = () => { const d = lien && lien.demande(); return d && !d.retiree ? d : null; };
const sansCreation = (d) => !!(d && (d.attendue || d.existant));
const phraseWalletRefuse = (d) => t(sansCreation(d) ? 'j_refuse_existant' : 'j_refuse', { jeu: d.nom });
// Ce que le jeu reçoit quand il demande aussi à reconnaître le joueur : l'adresse du wallet, un identifiant propre à
// ce jeu, et l'adresse e-mail si elle vient d'être confirmée ici (toujours, quand le jeu l'exige). La carte le dit
// avant tout geste : rien de ce qui est partagé n'est passé sous silence.
// Quand l'adresse vient d'être confirmée ici, la carte dit LAQUELLE (l'adresse tapée, ou le compte du fournisseur), et
// quel jeu la recevra : c'est le récapitulatif sur lequel le joueur donne son accord.
const partage = (d) => {
  if (!d.identite) return null;
  const exigee = d.identite.adresseRequise === true, a = adresseConfirmee;
  if (a && typeof a.email === 'string') return [t('ji_texte'), t(exigee ? 'ji_recevra_adresse' : 'ji_peut_recevoir_adresse', { jeu: d.nom, email: a.email })];
  if (a && typeof a.porte === 'string' && NOMS_PORTES[a.porte]) return [t('ji_texte'), t(exigee ? 'ji_recevra_porte' : 'ji_peut_recevoir_porte', { jeu: d.nom, service: NOMS_PORTES[a.porte] })];
  return [t('ji_texte'), t(exigee ? 'ji_adresse_exigee' : 'ji_adresse_si')];
};
// Le choix d'une autre clé reste lié à la demande du jeu et au compte montré lors du refus.
const autreClePourLeJeu = (d) => !!d && adresseJeu?.autreCle === d && !!fiche && adresseJeu.adresse === adresseDe(fiche);
// L'étape de l'adresse quitte l'écran : ce qui y était tapé est effacé.
function cacherAdresseJeu() {
  adresseJeu = null;
  $('z-jeu-adresse').hidden = true; $('b-ja-refuser').hidden = true; $('b-ja-autre-adresse').hidden = true;
  $('ja-adresse').value = ''; $('ja-code').value = ''; $('z-ja-code').hidden = true;
}
// L'étape de l'adresse, dans la carte du jeu : qui la demande et ce qu'il en fera, puis les façons de la confirmer
// que cette page a (une porte, un code reçu par e-mail). Si elle n'en a aucune, elle le dit, et il reste « Pas maintenant ».
function habillerAdresseJeu(d) {
  const autreCle = autreClePourLeJeu(d);
  $('b-ja-autre-adresse').hidden = !autreCle;
  if (autreCle) {
    $('z-jeu-adresse').hidden = true; $('b-ja-refuser').hidden = false; $('b-jeu-refus').hidden = true;
    ecrire('jeu-texte', partage(d));
    return;
  }
  const parPorte = adresseJeu.sansPortes ? [] : PORTES;
  const possible = parPorte.length > 0 || PAR_CODE;
  $('z-jeu-adresse').hidden = !possible;
  for (const p of Object.keys(NOMS_PORTES)) $(BOUTONS_ADRESSE[p]).hidden = !parPorte.includes(p);
  $('z-ja-email').hidden = !PAR_CODE;
  // Le code est l'action principale quand il est seul, ou une fois parti ; sinon les portes passent devant.
  $('b-ja-code').className = parPorte.length > 0 || !$('z-ja-code').hidden ? 'second' : '';
  $('b-ja-refuser').hidden = !possible; $('b-jeu-refus').hidden = possible;
  ecrire('jeu-texte', t(possible ? 'ja_texte' : 'ja_impossible', { jeu: d.nom }));
}
function ouvrirAdresseJeu(d, message, sorte) {
  if (!adresseJeu) { adresseJeu = { sansPortes: false }; noter('[jeu] le jeu demande l\'adresse e-mail du joueur : elle est a confirmer ici, rien ne part avant'); }
  $('ja-code').value = ''; $('z-ja-code').hidden = true;   // une demande neuve : le code d'avant ne sert plus
  rafraichirJeu();
  dire('s-jeu', message || '', sorte);
}
// La carte du jeu dit toujours qui demande (son nom et son site, tels que cette page les tient) et ce qu'il verra.
// Sans compte ici, elle invite à en créer un ou à s'y connecter : la carte de l'accueil est juste en dessous.
function rafraichirJeu() {
  if (mainRendue) return;
  if (cheminUnique()) { $('v-jeu').hidden = true; $('v-simple').hidden = false; return; }
  $('v-simple').hidden = true;
  const d = demandeJeu();
  $('v-jeu').hidden = !d;
  // Pendant la demande d'un jeu, c'est lui qui dit quel compte il attend : pas de liste des comptes, pas d'ajout.
  if (d) { $('c-comptes').hidden = true; $('z-comptes').hidden = true; $('b-ajouter-compte').hidden = true; }
  if (fiche) {
    $('b-reconnecter').hidden = !fiche.garde || !!d; $('b-mission').hidden = !fiche.garde || !!d;
    if (d) { $('b-deja-creation').hidden = true; $('b-cle-creation').hidden = true; $('b-recommencer-inscription').hidden = true; }
    if (d) {
      $('b-ajouter').hidden = true; $('b-adresses').hidden = true; $('c-protection').hidden = true; $('c-appareil').hidden = true;
      $('b-appareils').hidden = true; $('c-ancien').hidden = true;
      // « Mes clés d'accès » ne reste pas ouvert pendant la demande d'un jeu. Un retrait en cours de geste s'arrête de
      // lui-même : il redemande à la page, avant de signer, si son écran est toujours là.
      if (appareils) { desarmerLigne(); appareils = null; $('v-appareils').hidden = true; }
      // « Sortir ma clé » n'existe pas pendant la demande d'un jeu : ni son bouton, ni la phrase qui dit comment y
      // venir, ni son écran (il ne s'ouvre déjà pas dans une fenêtre ouverte par un autre site : seconde barrière).
      $('b-sortie').hidden = true; $('t-x-ailleurs').hidden = true;
      if (sortie) { quitterSortie(); $('v-sortie').hidden = true; }
      // Un jeu attend : une seule carte, la sienne (aussi quand il attend un autre compte que celui-ci).
      if ((fiche.garde || (d.attendue && adresseDe(fiche) !== d.attendue)) && !$('v-coffre').hidden) $('v-coffre').hidden = true;
    }
  }
  if (!d) { $('b-jeu-changer').hidden = true; $('b-jeu-autre').hidden = true; $('b-jeu-autre-compte').hidden = true; return; }
  ecrire('jeu-titre', t('j_titre', { jeu: d.nom }));
  $('jeu-site').textContent = d.jeu;
  direRelation('jeu-relation', d);
  // Le compte que le jeu attend, quand il le nomme : en court, sur sa carte. Plusieurs comptes peuvent être dans ce
  // navigateur ; celui-ci peut ne pas être le compte ouvert (voir `cibleDuJeu`).
  ecrire('jeu-compte', d.attendue ? t('j_compte', { adresse: court(d.attendue) }) : ''); $('jeu-compte').hidden = !d.attendue;
  const cible = cibleDuJeu(d);
  if (adresseJeu?.autreCle && !autreClePourLeJeu(d)) {
    adresseConfirmee = null;
    c.oublierIdentite();
    cacherAdresseJeu();
    dire('s-jeu', '');
  }
  // L'adresse ne se demande que pour une demande d'identité, sur un compte sauvegardé : sinon l'étape se retire.
  const etapeAdresse = !!adresseJeu && !!d.identite && !!fiche && fiche.garde && cible !== 'autre';
  if (!etapeAdresse) cacherAdresseJeu();
  // Le compte attendu est dans la réserve, et aucun n'est ouvert : « Continuer » passe à lui, comme quand un autre l'est.
  const avecCompte = !!fiche || cible === 'reserve';
  $('b-jeu').hidden = !avecCompte || etapeAdresse || !!tenue || cible === 'autre' || (cible === 'libre' && refuseIci(d));
  $('b-jeu-refus').hidden = !avecCompte;
  if (cible === 'reserve' && !fiche) $('v-accueil').hidden = true;   // pas de « Se connecter » à côté : un seul chemin
  // Un autre compte est ouvert, et celui que le jeu attend n'est pas dans ce navigateur : « Changer de compte », au
  // toucher ; « Continuer » ne le fait jamais à sa place.
  $('b-jeu-changer').hidden = cible !== 'autre' || !!tenue;
  // Un compte est ouvert et le jeu n'en nomme aucun : « Continuer » le prendrait. « Utiliser un autre compte », au
  // toucher, le met de côté pour en créer ou en ouvrir un autre (le piège du 29/11/2026 : un compte déjà relié à un
  // autre compte du jeu était proposé, et le jeu l'a refusé).
  $('b-jeu-autre-compte').hidden = !fiche || cible !== 'libre' || !!tenue || (etapeAdresse && !autreClePourLeJeu(d));
  // La clé de cette copie n'est plus reconnue : « Confirmer avec un autre appareil » remplace « Continuer », qui
  // redemanderait la même clé.
  const autre = peutAutreAppareil(d) && !etapeAdresse && !tenue;
  $('b-jeu-autre').hidden = !autre;
  if (autre) $('b-jeu').hidden = true;
  if (etapeAdresse) { habillerAdresseJeu(d); return; }
  if (tenue && tenue.d === d) return;   // le choix « Ajouter cet appareil » est à l'écran : sa carte parle
  if (cible === 'autre') { ecrire('jeu-texte', [t('j_autre_ouvert'), t('j_changer', { jeu: d.nom })]); return; }
  // La protection ouverte vient d'être refusée par le jeu : la carte le dit, et propose « Utiliser un autre compte ».
  if (cible === 'libre' && refuseIci(d)) { ecrire('jeu-texte', phraseWalletRefuse(d)); return; }
  if (autre) { ecrire('jeu-texte', t('j_cle_refusee')); return; }
  // Un autre compte de ce navigateur : « Continuer » passe d'abord à lui.
  if (cible === 'reserve') { ecrire('jeu-texte', [d.appareil ? t('j_appareil') : partage(d) || t('j_texte'), t('j_passe_ici')]); return; }
  if (fiche && !fiche.garde && envoiSansIssue?.adresse === adresseDe(fiche)) {
    $('b-jeu').hidden = true;
    ecrire('jeu-texte', t('j_inscription_bloquee'));
    return;
  }
  ecrire('jeu-texte', d.appareil && (!fiche || fiche.garde) ? t('j_appareil') : !fiche ? [d.attendue ? t('j_inv_attendue') : d.existant ? t('j_inv_existant') : t(MARQUE ? 'j_inv_protection' : 'j_inv_protection_simple', { jeu: d.nom, marque: MARQUE || '' }), partage(d)]
    : fiche.garde ? (partage(d) || t('j_texte')) : enDouble() ? t('j_doublon') : t('j_non_garde'));
}
// « Créer mon compte » n'est proposé que si rien ne dit que ce joueur en a déjà un : ni le jeu, ni son identité.
// Et, quand le service demande de dire qui on est, seulement après le code validé.
// « Continuer avec mon e-mail » a été touché : la case de l'adresse est montrée à la place du bouton.
let emailOuvert = false;
// « S'inscrire » a été touché sur le premier écran : l'entrée pour créer un compte est montrée.
let inscription = false;
function rafraichirAccueil() {
  const d = demandeJeu();
  // Le premier écran (demande du titulaire, 24/11/2026) : deux choix, « S'inscrire » et « Se connecter », et presque
  // rien à lire. Seulement quand le service demande de dire qui on est pour créer, et qu'une création est possible
  // ici. « S'inscrire » ouvre l'entrée (l'adresse e-mail, ou les portes) ; « Se connecter » demande la clé d'accès,
  // sans aucun code (la connexion n'en demande jamais). L'écran s'efface dès que la personne a dit qui elle est.
  const premier = IDENTITE_EXIGEE && !sansCreation(d) && !inscription && !identite;
  const enInscription = IDENTITE_EXIGEE && !sansCreation(d) && inscription && !identite;
  $('b-sinscrire').hidden = !premier;
  $('b-retour-accueil').hidden = !enInscription;
  // Le choix des portes (Google, Discord…) : seulement pour créer, donc ni après avoir dit qui on est, ni
  // quand le jeu attend un compte existant, ni sur le premier écran. Sans autre porte que l'e-mail, sa case est
  // montrée directement.
  const choix = PORTES.length > 0 && !identite && !sansCreation(d) && !premier;
  $('z-portes').hidden = !choix;
  for (const p of Object.keys(NOMS_PORTES)) $(BOUTONS_PORTES[p]).hidden = !PORTES.includes(p);
  $('b-porte-email').hidden = !PAR_EMAIL || emailOuvert;
  $('z-identite').hidden = premier || !PAR_EMAIL || !!identite || sansCreation(d) || (choix && !emailOuvert);   // l'adresse ne sert qu'à créer
  // Moins de texte (le titulaire, 24/11/2026) : le titre « S'inscrire » et la case de l'adresse suffisent.
  $('p-identite').hidden = true;
  // Revenu d'une porte où il était parti depuis un jeu : pas de création sans la demande de ce jeu.
  $('b-creer').hidden = sansCreation(d) || (venuDUnJeu && !d) || (IDENTITE_EXIGEE && (!identite || identite.coffre));
  $('b-retrouver').hidden = !RECUPERATION || enInscription;
  // « J'ai déjà un wallet » : seulement quand le jeu qui attend ici le propose dans sa demande encore vivante.
  const parWallet = !!(d && d.wallet);
  $('b-wallet').hidden = !parWallet; $('p-wallet').hidden = !parWallet;
  // « Se connecter » : sur le premier écran, un bouton secondaire sous « S'inscrire » ; quand c'est la seule action de
  // l'écran, un vrai bouton ; sinon un lien sous les autres choix. Pendant l'inscription, il se cache (« ‹ Retour »
  // ramène au premier écran).
  const seule = $('b-creer').hidden && !choix && $('z-identite').hidden && !parWallet && !premier;
  // Ouverte par un jeu, le joueur a déjà son compte du jeu : les boutons parlent de sa protection, pas d'inscription
  // (demande du titulaire, 29/11/2026). La page seule garde « S'inscrire » et « Se connecter ».
  // Après « une création de compte est déjà en cours » (`CreationEnCours`, voir `creer`) : « Recommencer » à la place
  // de « Créer », et « Se connecter » en vrai bouton, avec ou sans jeu.
  const enCours = !!identite && identite.enCours === true && !identite.coffre && !$('b-creer').hidden;
  ecrire('b-sinscrire', t(d ? 'a_inscrire_jeu' : 'a_inscrire'));
  ecrire('b-connecter', t(enCours ? 'a_deja' : d ? 'a_deja_jeu' : 'a_deja'));
  ecrire('b-creer', t(enCours ? 'a_recommencer' : d ? 'a_creer_jeu' : 'a_creer'));
  $('b-connecter').hidden = enInscription;
  $('b-connecter').className = enCours ? 'second' : seule ? '' : premier ? 'second' : 'lien';
  // Le titre et la phrase d'accueil. Quand un jeu demande, c'est sa carte qui parle : ils se taisent. Ils ne
  // promettent pas de créer à qui a déjà un compte, ni quand le jeu en attend un qui existe. Sur le premier écran et
  // pendant l'inscription, le titre seul.
  const toi = !!identite && !identite.coffre;
  ecrire('accueil-titre', t(toi ? 'a_titre_toi' : enInscription ? 'a_inscrire' : 'a_titre'));
  ecrire('p-accueil', t(toi ? 'a_texte_toi' : IDENTITE_EXIGEE ? 'a_texte' : 'a_texte_simple'));
  $('accueil-titre').hidden = !!d;
  // « Encore un geste… » ne vaut pas quand une autre création est en cours : aucun geste ne sera demandé.
  $('p-accueil').hidden = !!d || (!!identite && !!identite.coffre) || premier || enInscription || enCours;
}
// ---------- « J'ai déjà un wallet » : le joueur a déjà un wallet Solana et veut entrer avec lui. Cette page ne
// l'appelle pas et ne signe rien : elle dit au jeu « ce joueur choisit son wallet », pour la demande vivante, une
// seule fois, puis ne propose plus rien. C'est le jeu qui lui fera toucher son propre bouton, sur sa propre page.
// Le jeu accuse réception : la fenêtre se ferme. Sans accusé (la page du jeu a disparu), la page le dit et reste.
const ATTENTE_ACCUSE = 3000;   // millisecondes
function fermerBientot() { setTimeout(() => { try { window.close(); } catch (_) { /* le joueur fermera */ } }, 1500); }
// « Revenir au jeu » : un bouton sur chaque fin d'une demande du jeu (un refus, une réussite, une demande retirée ou
// expirée), pour que le joueur ne reste jamais devant un écran sans issue (sur un téléphone, cette fenêtre est un
// onglet : remarque du titulaire, 25/11/2026). Il ferme cette fenêtre, et rien d'autre : ni réponse au jeu, ni
// signature. Si le navigateur ne la ferme pas, la page dit de revenir à l'onglet du jeu.
function montrerRetour(id) { if (lien) $(id).hidden = false; }
function revenirAuJeu(statut) {
  try { window.close(); } catch (_) { /* le navigateur refuse : la phrase ci-dessous le dit */ }
  setTimeout(() => {
    let fermee = false;
    try { fermee = window.closed === true; } catch (_) { fermee = false; }
    if (!fermee) dire(statut, t('retour_onglet'), 'wait');
  }, 300);
}
// ---------- L'attente d'une demande du jeu. Ouverte par le kit d'un jeu, cette fenêtre porte un nom qui commence par
// « coffre- » (`coffre-jeu.mjs`) : la page le lit au premier rendu, et montre tout de suite un écran d'attente neutre,
// aux couleurs de Walipo, au lieu de la carte du compte (remarque du titulaire, 25/11/2026 : « Mon compte » s'affichait
// un instant avant l'opération). CE NOM N'EST QU'UNE AIDE D'AFFICHAGE : n'importe quel site peut le donner, il
// n'ouvre, ne prouve et ne choisit rien. L'habillage du jeu attend toujours une demande valable (`habillerPourLeJeu`).
// L'attente finit à l'arrivée d'une demande, d'une opération ou d'un retrait, ou au bout de ATTENTE_DEMANDE : la page
// reprend alors son affichage, préparé dessous pendant ce temps.
const ATTENTE_DEMANDE = 5000;
let attenteJeu = null;
function commencerAttente() {
  const racine = document.documentElement;
  if (!racine) return;
  racine.className = (typeof racine.className === 'string' && racine.className ? racine.className + ' ' : '') + 'attente-jeu';
  $('v-attente').hidden = false;
  attenteJeu = setTimeout(finirAttente, ATTENTE_DEMANDE);
}
function finirAttente() {
  if (attenteJeu === null) return;
  clearTimeout(attenteJeu); attenteJeu = null;
  const racine = document.documentElement;
  if (racine && typeof racine.className === 'string') racine.className = racine.className.split(' ').filter((c) => c && c !== 'attente-jeu').join(' ');
  $('v-attente').hidden = true;
}
// Cette fenêtre a rendu la main au jeu : il ne reste que sa carte, sans bouton.
function neGarderQueLeJeu() {
  for (const v of VUES) $(v).hidden = true;
  $('v-simple').hidden = true;
  $('v-admission').hidden = true;
  $('v-jeu').hidden = false; $('b-jeu').hidden = true; $('b-jeu-refus').hidden = true; $('b-jeu-changer').hidden = true; $('b-jeu-autre').hidden = true; $('b-jeu-autre-compte').hidden = true;
  cacherAdresseJeu();
  ecrire('jeu-texte', '');
}
function choisirWallet() {
  const d = demandeJeu();
  if (mainRendue || !d || !d.wallet) return;
  if (!lien.choisir('wallet')) { rafraichirAccueil(); return; }   // demande expirée ou retirée : sa carte le dit déjà
  mainRendue = true;
  noter('[jeu] le joueur choisit son wallet : la main est rendue au jeu, rien n\'est signe ici');
  neGarderQueLeJeu();
  dire('s-jeu', t('w_note', { jeu: d.nom }), 'wait');
  setTimeout(() => {
    if (lien.accuse()) return;
    noter('[jeu] le jeu n\'a pas accuse reception du choix');
    dire('s-jeu', t('w_sans_reponse', { jeu: d.nom }), 'ko');
    montrerRetour('b-jeu-retour');
  }, ATTENTE_ACCUSE);
}
function choixRecu(d) {
  ecran++;
  dire('s-jeu', t('w_recu', { jeu: d.nom }), 'ok');
  montrerRetour('b-jeu-retour');
  fermerBientot();
}
// « Pas maintenant » : le joueur ne veut pas entrer dans ce jeu. Le jeu reçoit un refus, rien d'autre : ni adresse,
// ni preuve. La fenêtre ne propose plus rien pour cette demande, et se ferme.
function pasMaintenant() {
  const d = demandeJeu();
  if (mainRendue || !d) return;
  if (!lien.renoncer('pas maintenant')) return;   // demande expirée, retirée ou déjà servie : sa carte le dit déjà
  mainRendue = true;
  noter('[jeu] le joueur renonce : le jeu recoit un refus, aucune preuve ne part');
  neGarderQueLeJeu();
  dire('s-jeu', t('j_renonce'), 'wait');
  montrerRetour('b-jeu-retour');
  fermerBientot();
}
// ---------- Un jeu demande de confirmer une opération. Deux genres, jugés par la même porte (`lireDemande`) :
//   - un envoi ordinaire : la page lit elle-même les octets du message, dit au joueur ce qui sortirait de son
//     wallet, et ne fait signer que ce qu'elle comprend en entier (aujourd'hui, un envoi de SOL fait par le joueur) ;
//   - une opération NOMMÉE du jeu (une instruction de son propre programme) : la page exige la forme que la fiche de
//     ce jeu déclare pour ce nom, et vérifie les signatures du studio sur la transaction reçue. Elle ne comprend pas
//     ce que fait le programme : l'écran dit « opération du jeu », ce qui est lisible, et rien de plus.
// Les fiches des jeux sont dans les réglages de la page (`operations` : origine du jeu -> fiche) : elles ne viennent
// jamais du jeu. Un jeu qui a une fiche ne peut demander un envoi ordinaire que si sa fiche le lui permet.
// Tout le reste est refusé avant tout geste, et le jeu reçoit un refus.
// Pendant cette demande, la fenêtre ne propose rien d'autre : ni créer, ni se connecter, ni les réglages du compte.
// La page ne diffuse rien et ne dit jamais que l'envoi est fait : elle rend une signature au jeu, qui s'en charge.
// L'écran ne perd jamais, quelle que soit la langue : qui demande (son nom et son site), ce qui est demandé, à qui
// cela part, ce que cela coûte, et ce que la fenêtre a vérifié ou ne lit pas.
// La carte est simple (demande du titulaire, 01/12/2026) : en haut, ce qui est demandé (le nom de l'opération, ou
// « Confirmer un envoi »), ce que cela coûte et ce qui sort du wallet (montant et destinataire, jamais replié), puis qui
// le demande (« Demandé par » et le site du jeu, toujours écrit) ; « Confirmer », et « Refuser » en simple lien. Le
// reste est sous « Détails », replié au départ : le nom du jeu et sa phrase, le compte attendu,
// d'où vient le nom de l'opération, ce qui est lisible dans la demande, la limite, et quoi faire si elle n'était pas
// attendue. Rien de ce qui est écrit ne change : seulement où c'est écrit.
function cacherBoutonsOperation() { $('b-op-confirmer').hidden = true; $('b-op-refuser').hidden = true; $('op-rappel').hidden = true; ecrire('op-rappel', ''); }
// « Confirmer » apparaît : juste au-dessus, collé à lui, ce qui sort du wallet (le montant et le destinataire, en court)
// et, pour une opération du jeu, son nom : `rappel`, une ou plusieurs lignes. Quoi que fasse la fenêtre du jeu (une
// petite hauteur, un fragment, un défilement), ce qui est confirmé est écrit au-dessus du bouton. La fenêtre est remise
// en haut et le focus retiré ; et pendant une seconde, « Confirmer » n'agit pas (`GARDE_CONFIRMER`) : un toucher ou une
// touche arrivés tout de suite après l'affichage (la fenêtre rechargée par le jeu avec un autre montant, par exemple) ne
// confirment rien (relecture de Fable du 02/12/2026, défaut 7, et mineur M11). L'heure de la garde est celle de
// `performance.now()` : une horloge de la page, qui ne recule pas.
const GARDE_CONFIRMER = 1000;
const instant = () => { try { return performance.now(); } catch (_) { return Date.now(); } };
function montrerBoutonsOperation(rappel) {
  ecrire('op-rappel', rappel);
  $('op-rappel').hidden = false;
  $('b-op-confirmer').hidden = false; $('b-op-refuser').hidden = false;
  operation.montree = instant();
  remettreEnHaut();
}
// Le site du jeu, tel que la carte d'une opération l'écrit : son nom d'hôte (et son port) quand il est en https,
// l'origine entière sinon (un essai sur cet ordinateur : « http:// » reste écrit). L'origine est celle des réglages de la
// page, jamais une adresse donnée par le jeu.
function siteDuJeu(origine) {
  try { const u = new URL(origine); return u.protocol === 'https:' && u.host ? u.host : String(origine); } catch (_) { return String(origine); }
}
// La demande est finie sans signature : le jeu reçoit le refus, la page dit pourquoi.
function finirOperation(motif, phrase, sorte) {
  if (!operation || operation.fini) return;
  operation.fini = true;
  cacherBoutonsOperation();
  if (tenueOp && tenueOp.o === operation) { tenueOp.main.fermer(); tenueOp = null; }
  $('z-op-appareil').hidden = true; $('b-op-connecter').hidden = true; $('b-op-changer').hidden = true;
  lien.refuserOperation(motif);
  noter('[operation] pas de signature : ' + motif);
  dire('s-operation', phrase, sorte || 'ko');
  montrerRetour('b-op-retour');
}
// Quoi qu'il arrive pendant la lecture ou l'affichage, la demande finit par un refus : jamais un bouton sur une
// carte à moitié remplie, jamais une erreur laissée sans réponse au jeu.
async function operationArrivee(d) {
  // Une action de cette fenêtre est déjà en cours (ou la main est rendue) : la demande n'est pas prise. Le numéro de
  // l'écran avance quand même : une lecture en cours qui la voit passer ne montre plus rien (voir `ecranInchange`).
  ecran++;
  finirAttente();
  if (occupe || mainRendue || operation) { lien.refuserOperation('echec'); return; }
  operation = { d, fini: false, octets: null, lecture: null, cle: null };
  habillerPourLeJeu(d.jeu);   // une demande valable de ce jeu, prise par la page : la fenêtre prend son habillage
  // « Mes clés d'accès » ne reste pas ouvert sous la carte d'une opération (comme sous celle d'une demande : voir
  // `rafraichirJeu`) : sa ligne armée ne se redessine plus sur un écran fermé.
  if (appareils) { desarmerLigne(); appareils = null; }
  try { await montrerOperation(d); }
  catch (e) {
    noter('[operation] erreur pendant la lecture : ' + detail(e));
    operation.cle = null;
    finirOperation('echec', t('op_illisible'));
  }
}
async function montrerOperation(d) {
  const nommee = d.operation !== null && d.operation !== undefined;
  ecran++;
  for (const v of VUES) $(v).hidden = true;
  $('v-jeu').hidden = true; $('v-admission').hidden = true;
  for (const id of ['op-cout', 'op-sorties', 'op-destinataires', 'op-faits', 'op-frais', 'op-total', 'op-limite', 'op-declare', 'op-inattendue']) ecrire(id, '');
  $('op-cout').className = 'cout-operation';
  $('op-limite').hidden = true;
  // « Détails » est replié à chaque demande, et à chaque relecture de la même demande.
  $('op-details').open = false;
  cacherBoutonsOperation();
  $('b-op-retour').hidden = true; $('b-op-connecter').hidden = true; $('b-op-changer').hidden = true; $('z-op-appareil').hidden = true; $('op-appareil-note').hidden = true;
  // Pendant la lecture (et sur un refus), le titre ne nomme rien : le nom d'une opération n'est écrit qu'une fois sa
  // demande lue et jugée conforme à la fiche du jeu.
  ecrire('op-titre', t(nommee ? 'op_titre_jeu' : 'op_titre_envoi'));
  ecrire('op-phrase', t(nommee ? 'op_phrase_jeu' : 'op_phrase_envoi'));
  $('op-nom').textContent = d.nom;
  ecrire('op-site', t('op_demande_par', { site: siteDuJeu(d.jeu) }));
  direRelation('t-fourni-jeu', d);
  $('v-operation').hidden = false;
  dire('s-operation', t('op_lecture'), 'wait');
  noter('[operation] demande de ' + d.jeu);
  try { const tout = await stock.tout(); fiche = tout.active; reserve = tout.reserve; }
  catch (e) { fiche = null; reserve = []; noter('[page] stockage indisponible : ' + detail(e)); }
  $('resultat').value = texteResultat();
  if (operation.fini || d.retiree) return;   // retirée ou expirée pendant la lecture : sa carte le dit déjà
  // Le compte que l'opération attend, en court, sur sa carte : il peut être un autre compte de ce navigateur.
  ecrire('op-compte', t('j_compte', { adresse: court(d.attendue) })); $('op-compte').hidden = false;
  // Ce compte est dans la réserve : l'opération se lit et se montre pour lui, SANS rien changer au rangement ; c'est
  // « Confirmer » qui passe d'abord à lui (voir `confirmerOperation`). Un autre compte est ouvert, et celui-ci n'est pas
  // dans ce navigateur : la carte propose d'en changer, et rien ne bouge avant le toucher du joueur.
  const cible = cibleDuJeu(d);
  operation.dansLaReserve = cible === 'reserve';
  const f = cible === 'ouvert' ? fiche : cible === 'reserve' ? reserve.find((x) => adresseDe(x) === d.attendue) : null;
  if (cible === 'autre') { proposerChangementOperation(d); return; }
  // Pas encore ce compte sur cet appareil : se connecter d'abord (la demande et ses octets attendent), au lieu d'un
  // refus (demande du titulaire, 25/11/2026). Voir `connecterPourOperation`.
  if (!f) { proposerConnexionOperation(d); return; }
  if (f.coffre.adresse !== d.attendue) { finirOperation('autre-wallet', t('op_autre_wallet')); return; }
  if (!f.garde) { finirOperation('non-garde', t('op_non_garde')); return; }
  // Le genre de demande, le jeu, sa fiche, l'opération et les octets sont jugés ensemble, ici, avant tout affichage ;
  // le client puis le compte ouvert referont exactement ce jugement avant de signer.
  const ficheDuJeu = FICHES && Object.prototype.hasOwnProperty.call(FICHES, d.jeu) ? FICHES[d.jeu] : undefined;
  let octets, contexte, jugement;
  try {
    if (nommee && !ficheDuJeu) throw new K.Refus('OperationInconnue', 'ce jeu n\'a aucune fiche');
    contexte = nommee ? { jeu: d.jeu, fiche: ficheDuJeu, operation: d.operation, version: d.version } : ficheDuJeu ? { jeu: d.jeu, fiche: ficheDuJeu } : undefined;
    octets = K.deB64u(nommee ? d.transaction : d.message);
    jugement = await lireDemande(octets, { wallet: f.coffre.adresse, contexte });
  } catch (e) {
    noter('[operation] refusee avant tout geste : ' + detail(e));
    finirOperation('illisible', t(nommee ? 'op_refus_nommee' : e && e.name === 'EnvoiLibreRefuse' ? 'op_refus_libre' : 'op_refus_incompris'));
    return;
  }
  if (operation.fini || d.retiree) return;   // retirée ou expirée pendant le jugement : sa carte le dit déjà
  const lecture = jugement.lecture;
  Object.assign(operation, { octets, lecture, cle: jugement.cle, contexte });
  if (jugement.genre === 'operation') { montrerOperationDuJeu(d, lecture); return; }
  ecrire('op-titre', t('op_titre_envoi'));
  ecrire('op-phrase', t('op_phrase_envoi'));
  $('op-limite').hidden = true;
  // Ce qui sort du wallet : une ligne par envoi, montant exact. L'adresse entière de chaque destinataire est en dessous.
  ecrire('op-sorties', suite(lecture.sorties.map((x) => t('op_sortie', { montant: sol(x.lamports), vers: court(x.vers) })), '\n'));
  ecrire('op-destinataires', suite(lecture.sorties.map((x, i) => (lecture.sorties.length > 1 ? t('op_destinataire_n', { n: i + 1, adresse: x.vers }) : t('op_destinataire', { adresse: x.vers }))), '\n'));
  const fraisMax = String(BigInt(lecture.frais.base) + BigInt(lecture.frais.prioriteMax));
  ecrire('op-frais', lecture.joueurPaie ? t('op_frais_joueur', { montant: sol(fraisMax) }) : t('op_frais_autre', { payeur: court(lecture.payeur) }));
  ecrire('op-total', t('op_total', { montant: sol(totalJoueur(lecture)) }));
  // Sous « Détails » : vérifier le montant et le destinataire, et « Refuser » sinon.
  ecrire('op-inattendue', t('op_verifie'));
  noter('[operation] lue : ' + lecture.sorties.length + ' envoi(s) de SOL | total au plus ' + totalJoueur(lecture) + ' lamports | frais payes par ' + (lecture.joueurPaie ? 'le joueur' : 'un autre compte'));
  montrerBoutonsOperation(suite(lecture.sorties.map((x) => t('op_sortie', { montant: sol(x.lamports), vers: court(x.vers) })), '\n'));
  // Le message d'état ne dit plus que ce que « Confirmer » fera de plus : passer d'abord au compte attendu.
  dire('s-operation', operation.dansLaReserve ? t('op_passe_ici') : '', 'wait');
}
// Une opération nommée d'un jeu. L'écran dit ce qui est lisible dans les octets, et rien de plus : le nom est celui
// que le jeu a déclaré dans sa fiche, pas une description vérifiée de ce que fera son programme.
const PAS_ENVIRON = 100000n;   // le dix-millième de SOL, en lamports : le pas d'un montant annoncé avec « environ »
function montrerOperationDuJeu(d, lecture) {
  // Le titre : le nom de l'opération, tel que le jeu l'a déclaré dans sa fiche (dans la langue du joueur). Sous
  // « Détails », toujours : ce nom est celui que le jeu a déclaré.
  ecrire('op-titre', t('op_titre_nomme', { nom: nomOperation(lecture.texte) }));
  ecrire('op-phrase', t('op_phrase_jeu'));
  ecrire('op-declare', t('op_nom_declare'));
  // Ce que cela coûte, juste sous le titre. Tout ce qui SORT du wallet du joueur est écrit là, jamais replié : son
  // montant exact et son destinataire, abrégé puis entier. Ce que le jeu lui verse (l'avance d'une rente) ne l'est pas :
  // c'est une entrée, pas une dépense, et l'écran reste simple (décision du titulaire, 24/11/2026). Le lecteur, lui,
  // exige toujours cette avance et la plafonne (operation.mjs) : seul l'affichage l'ignore. Elle reste dans le relevé
  // d'essai, plus bas.
  // Rien de lisible ne sort du wallet : la ligne reste vide, et l'écran ne parle ni de frais ni de coût (décision du
  // titulaire du 01/12/2026, au soir : « Le jeu paie les frais. » parlait encore de crypto ; il garde l'écran sans elle).
  // La limite, sous « Détails », dit toujours ce que la fenêtre ne lit pas.
  const envois = lecture.sorties.map((x) => t('op_envoi', { montant: sol(x.lamports), vers: court(x.vers), adresse: x.vers }));
  ecrire('op-cout', envois.length ? suite(envois, '\n') : '');
  $('op-cout').className = 'cout-operation';
  // Sous « Détails » : ce qui est lisible dans la demande quand rien n'en sort. Un compte en lecture seule qui ne paie
  // pas les frais : cette transaction ne peut pas débiter ses SOL. La phrase ne dit rien de plus : ni des jetons, ni des
  // objets, ni du SOL enveloppé (voir la limite, juste en dessous).
  const faits = [];
  if (!envois.length) faits.push(t('op_aucun_envoi'));
  if (!lecture.walletInscriptible && !lecture.joueurPaie) faits.push(t('op_sol_fixe'));
  ecrire('op-faits', faits.length ? suite(faits, '\n') : '');
  // Les frais du réseau : dits seulement quand c'est le joueur qui les paie, sous le coût. Payés par le jeu, ils ne lui
  // coûtent rien : l'écran n'en parle pas (même décision).
  // Quand la fiche DÉCLARE la rente de l'objet créé (ce que le réseau prend au joueur, en plus, pour ranger cet objet),
  // la ligne annonce le total des coûts du réseau, avec « environ » : la rente n'est pas lue dans le message, et rien
  // ici ne la borne. Le total est arrondi au dix-millième de SOL supérieur : jamais moins que le maximum des frais
  // plus la rente déclarée. Une seule ligne, et rien qui dise que le jeu prélève quoi que ce soit (décision du
  // titulaire du 24/11/2026). Sans rente déclarée : le maximum des frais, tel qu'il est lu dans le message.
  const fraisMax = BigInt(lecture.frais.base) + BigInt(lecture.frais.prioriteMax);
  const rente = lecture.joueurPaie && typeof lecture.rente === 'string' && /^[1-9][0-9]{0,8}$/.test(lecture.rente) ? BigInt(lecture.rente) : 0n;
  ecrire('op-frais', !lecture.joueurPaie ? '' : rente > 0n ? t('op_frais_joueur_creation', { montant: sol(String(((fraisMax + rente + PAS_ENVIRON - 1n) / PAS_ENVIRON) * PAS_ENVIRON)) })
    : t('op_frais_joueur', { montant: sol(String(fraisMax)) }));
  ecrire('op-total', '');
  // Même en lecture seule, le wallet signe : les programmes appelés par l'opération peuvent agir sur ses jetons et ses objets avec cette
  // signature. La page ne le lit pas, elle le dit, sous « Détails ».
  ecrire('op-limite', t(lecture.walletInscriptible ? 'op_limite_ecriture' : 'op_limite_lecture'));
  $('op-limite').hidden = false;
  ecrire('op-inattendue', t('op_inattendue'));
  noter('[operation] operation du jeu « ' + lecture.operation + ' » (version ' + lecture.revision + ', fiche ' + lecture.fiche + ', ' + lecture.reseau + ') : forme et cosignatures verifiees | '
    + lecture.signatures + ' signatures | frais payes par ' + (lecture.joueurPaie ? 'le joueur' : 'le jeu') + ' | envois lisibles : ' + lecture.sorties.length + ' | avances : ' + lecture.avances.length);
  // Le rappel au-dessus de « Confirmer » : le nom de l'opération, puis ce qui sort du wallet, s'il y a quelque chose.
  montrerBoutonsOperation(suite([t('op_titre_nomme', { nom: nomOperation(lecture.texte) })].concat(lecture.sorties.map((x) => t('op_sortie', { montant: sol(x.lamports), vers: court(x.vers) }))), '\n'));
  dire('s-operation', operation.dansLaReserve ? t('op_passe_ici') : '', 'wait');
}
async function confirmerOperation() {
  const o = operation;
  // Moins d'une seconde après l'affichage de « Confirmer » : ce toucher ne confirme rien (voir `GARDE_CONFIRMER`). Le
  // bouton reste ; un toucher suivant, une fois la carte lue, agit.
  if (!(Number.isFinite(o.montree) && instant() - o.montree >= GARDE_CONFIRMER)) { noter('[operation] « Confirmer » touche trop tot apres l\'affichage : rien ne se passe'); return; }
  lien.relire();   // l'heure est relue ici : une demande dont le minuteur dormait expire avant tout geste, et sa carte le dit
  if (o.d.retiree) return;
  // Le compte attendu est un autre compte de ce navigateur : ce toucher passe d'abord à lui, avec l'inventaire que la page
  // a lu et montré. Changé entre-temps : rien ne bouge, l'opération se relit et sa carte se redessine.
  if (o.dansLaReserve) {
    try { await stock.changer(o.d.attendue, inventaire()); }
    catch (e) { noter('[operation] passage au compte attendu refuse : ' + detail(e)); await reprendreOperation(o, expliquer(e)); return; }
    noter('[operation] le joueur confirme : le compte attendu, dans ce navigateur, est ouvert | adresse ' + o.d.attendue + ' (sa cle sera demandee)');
    o.dansLaReserve = false;
    oublierCeQuiTientAuCompte();
    compteTenu = o.d.attendue;
    try { const tout = await stock.tout(); fiche = tout.active; reserve = tout.reserve; } catch (_) { /* la signature relira le rangement */ }
    if (lien.relire() !== true || operation !== o || o.fini || o.d.retiree) return;   // retirée, expirée ou remplacée pendant ce temps
  }
  dire('s-operation', attenteCle(), 'wait');
  try {
    // Le client relit les octets avant le geste, et le compte ouvert les relit encore juste avant de signer : la
    // lecture doit être exactement celle qui est à l'écran. `encoreValide` : la demande peut expirer, ou être
    // retirée, pendant que le joueur confirme sur son appareil ; le client repose la question juste avant de signer,
    // l'heure relue. Si la demande ne vit plus, rien n'est signé (`OperationExpiree`).
    const r = await c.signerOperation({ octets: o.octets, lecture: o.cle, adresse: o.d.attendue, contexte: o.contexte,
      encoreValide: () => lien.relire() === true && !o.fini && !o.d.retiree });
    if (o.fini) { noter('[operation] demande finie pendant le geste : la signature n\'est pas envoyee'); return; }
    o.fini = true;
    cacherBoutonsOperation();
    if (!lien.rendre({ adresse: r.adresse, signature: K.b64u(r.signature) })) {
      // La demande a dépassé sa durée à l'instant de répondre (sa carte vient de le dire : « aucune signature
      // envoyée »), ou le jeu l'a retirée : rien n'est parti.
      noter('[operation] la demande ne vit plus : la signature n\'est pas envoyee');
      if (!o.d.expiree) dire('s-operation', t('op_retire_rien'), 'wait');
      montrerRetour('b-op-retour');
      return;
    }
    noter('[operation] confirmee par le joueur, signature rendue au jeu (rien n\'est diffuse d\'ici)');
    dire('s-operation', t('op_confirme', { jeu: o.d.nom }), 'ok');
    montrerRetour('b-op-retour');
    fermerBientot();
  } catch (e) {
    noter('[operation] echec : ' + detail(e));
    if (o.fini) return;   // retirée ou expirée pendant le geste : sa carte le dit déjà
    // Geste annulé, ou code de testeur à donner : la demande reste ouverte, le joueur peut réessayer ou refuser.
    if (e && e.name === 'NotAllowedError') { dire('s-operation', t('op_annule'), 'wait'); return; }
    if (e && e.name === 'AdmissionRefusee') { dire('s-operation', t('e_AdmissionRefusee'), 'ko'); return; }
    // La demande est morte pendant le geste : la page ne sait pas dire « rien n'a été signé », elle dit ce qui est sûr.
    if (e && e.name === 'OperationExpiree') { finirOperation('expiree', t('e_OperationExpiree'), 'wait'); return; }
    finirOperation(e && e.name === 'AutreWallet' ? 'autre-wallet' : 'echec', [phraseRefus(e && e.name) || t('op_signature_echec'), t('op_rien_envoye')]);
  }
}
function refuserOperation() {
  finirOperation('refusee', t('op_refusee'), 'wait');
  fermerBientot();
}
// Le jeu a retiré sa demande, ou elle a dépassé sa durée : plus aucune signature ne partira pour elle. Cela peut
// arriver pendant que le joueur confirme sur son appareil : la page dit « aucune signature envoyée », jamais
// « rien n'a été signé ».
function operationRetiree(d) {
  if (!operation || operation.d !== d) return;
  if (tenueOp && tenueOp.o.d === d) { tenueOp.main.fermer(); tenueOp = null; }
  $('z-op-appareil').hidden = true; $('b-op-connecter').hidden = true; $('b-op-changer').hidden = true;
  operation.fini = true;
  cacherBoutonsOperation();
  $('v-admission').hidden = true;
  dire('s-operation', t(d.expiree ? 'op_expiree' : 'op_retiree'), 'wait');
  montrerRetour('b-op-retour');
}
// ---------- Dire qui on est par une autre porte (Google, Discord…). La fenêtre part chez le fournisseur et revient :
// la page se recharge entre les deux. Rien du code ni du vérifieur ne va au relevé, au stockage de l'appareil ou au jeu.
async function partirPar(porte) {
  dire('s-accueil', t('un_instant'), 'wait');
  try {
    const adresse = await c.partirParPorte(porte, { parUnJeu: !!lien });
    dire('s-accueil', t('a_depart', { service: NOMS_PORTES[porte] }), 'wait');
    location.assign(adresse);
  } catch (e) { noter('[identite] depart refuse : ' + detail(e)); dire('s-accueil', expliquer(e), 'ko'); }
}
async function retourDePorte() {
  if (RETOUR_PORTE === null || operation) return;
  // Un départ du chemin unique (la tentative le retient) : son retour reprend ce chemin, qu'un compte soit ouvert ici
  // ou non. Sans fenêtre ouverte par un jeu, il ne sert à rien : la tentative est effacée, rien n'est envoyé.
  const tentativeSimple = rangement.lire();
  if (tentativeSimple && tentativeSimple.simple) {
    if (!lien) { c.oublierPorte(); return; }
    await seul(() => retourSimple(tentativeSimple.simple))();
    return;
  }
  // Un compte est déjà sur cet appareil. Si le joueur était parti confirmer son adresse pour le jeu qui a ouvert
  // cette fenêtre, ce retour sert à cela et à rien d'autre ; sinon il ne sert à rien : la tentative est effacée,
  // rien n'est envoyé.
  if (fiche) {
    const tentative = rangement.lire();
    if (!lien || !tentative || tentative.adresse !== true) { c.oublierPorte(); return; }
    await seul(retourPourAdresse)();
    return;
  }
  dire('s-accueil', t('verification'), 'wait');
  try {
    const r = await c.revenirDePorte(RETOUR_PORTE);
    identite = { coffre: r.coffre };
    venuDUnJeu = r.parUnJeu;
    porteDeCreation = r.porte;
    emailCreation = null; emailConnexion = null;   // par une porte, la page ne connaît pas l'adresse : la clé garde le nom d'avant
    rafraichirAccueil();
    if (identite.coffre) { dire('s-accueil', [t('a_deja_compte'), RECUPERATION ? t('a_deja_perdu') : null], 'ok'); return; }
    dire('s-accueil', t('a_cest_toi'), 'ok');
  // Un retour refusé (annulé chez le fournisseur, sans tentative ici, en panne) : le joueur était parti s'inscrire,
  // il retrouve l'entrée de l'inscription, pas le premier écran.
  } catch (e) { noter('[identite] retour refuse : ' + detail(e)); inscription = true; rafraichirAccueil(); dire('s-accueil', expliquer(e), 'ko'); return; }
  // L'identité est confirmée et n'a pas de compte : la création s'enchaîne, sous le même garde que le bouton.
  await seul(() => enchainerCreation(venuDUnJeu))();
}
// ---------- Les boutons qui demandent un code (décision du titulaire du 03/12/2026 : « un tempo de 40 sec »). Après une
// demande, le bouton de cette adresse est inactif pendant quarante secondes et dit le temps qui reste (« Recevoir mon
// code (38 s) »). Le temps vient du client (`delaiCode`, l'heure de la page) ; une minuterie d'une seconde réécrit le
// TEXTE du bouton (jamais du HTML), et s'arrête quand plus aucun bouton n'attend. Une autre adresse dans la case : le
// bouton revient à la seconde suivante. La borne de la demi-heure ne désactive rien : un toucher dit alors dans combien
// de minutes (`CodeDejaParti`). Tous les écrans qui demandent un code passent par `demanderUnCode`.
const BOUTONS_CODE = [['b-envoyer-code', () => $('email').value, 'b_recevoir_code'], ['b-ja-code', () => $('ja-adresse').value, 'b_recevoir_code'],
  ['b-s-code', () => $('s-email').value, 'b_recevoir_code'], ['b-s-renvoyer', () => (simple && simple.email) || '', 'u_rien_recu'],
  ['b-m-code', () => $('m-adresse').value, 'b_recevoir_code'], ['b-r-code', () => $('r-adresse').value, 'b_recevoir_code'], ['b-a-code', () => $('a-adresse').value, 'b_recevoir_code']];
let minuterieCode = null;
function rafraichirBoutonsCode() {
  if (minuterieCode) clearTimeout(minuterieCode);
  minuterieCode = null;
  let attend = false;
  for (const [id, adresse, cle] of BOUTONS_CODE) {
    const email = String(adresse() || '').trim(), n = formeEmail(email) ? c.delaiCode(email).ecart : 0;
    $(id).disabled = n > 0;
    ecrire(id, n > 0 ? t('b_code_attente', { bouton: t(cle), n }) : t(cle));
    if (n > 0) attend = true;
  }
  if (attend) minuterieCode = setTimeout(rafraichirBoutonsCode, 1000);
}
async function demanderUnCode(email) {
  const demande = c.demanderCode(email);
  rafraichirBoutonsCode();   // la demande est partie (ou refusée) : le bouton attend dès maintenant, pendant la réponse aussi
  try { await demande; } finally { rafraichirBoutonsCode(); }
}
// ---------- Dire qui on est : une adresse e-mail, puis le code reçu. L'adresse n'est ni gardée ni écrite au relevé.
async function envoyerCode() {
  const email = $('email').value.trim();
  if (!formeEmail(email)) { dire('s-accueil', t('email_forme'), 'ko'); return; }
  dire('s-accueil', t('envoi'), 'wait');
  try {
    await demanderUnCode(email);
    $('z-code').hidden = false; $('b-envoyer-code').className = 'second';   // le code est parti : l'action à faire est de le valider
    noter('[identite] code demande');
    dire('s-accueil', t('code_parti'), 'ok');
  } catch (e) {
    noter('[identite] echec : ' + detail(e));
    if (dejaParti(e)) { $('z-code').hidden = false; $('b-envoyer-code').className = 'second'; dire('s-accueil', expliquer(e), 'wait'); return; }
    dire('s-accueil', expliquer(e), 'ko');
  }
}
async function validerLeCode() {
  const email = $('email').value.trim(), code = $('code-email').value.replace(/\D/g, '');
  if (code.length !== 6) { dire('s-accueil', t('code_six'), 'ko'); return; }
  dire('s-accueil', t('verification'), 'wait');
  try {
    identite = await c.validerCode(email, code);
    porteDeCreation = null;
    // L'adresse confirmée nommera la clé d'accès du compte qui va être créé (`nomCle`). Un compte existe déjà pour
    // elle : rien n'est créé, elle ne sert pas.
    emailCreation = identite.coffre ? null : email;
    emailConnexion = identite.coffre ? email : null;
    $('code-email').value = ''; $('z-code').hidden = true;
    noter('[identite] adresse confirmee | coffre existant ' + (identite.coffre ? 'oui' : 'non'));
    rafraichirAccueil();
    if (identite.coffre) { dire('s-accueil', t('a_deja_compte'), 'ok'); return; }
  } catch (e) { noter('[identite] echec : ' + detail(e)); dire('s-accueil', expliquer(e), 'ko'); return; }
  // L'adresse est confirmée et n'a pas de compte : la création s'enchaîne (ce toucher-ci tient déjà le garde).
  await enchainerCreation(false);
}

// ---------- « Ajouter cet appareil » depuis le jeu (`appareil` dans sa demande ; demande du titulaire du 25/11/2026,
// relecture du contrôleur du même jour). Un geste : la connexion au compte que le jeu attend, que le client TIENT
// (`tenirConnexion`). Puis, seulement si la clé qui vient de répondre n'est pas de cet appareil, le joueur choisit :
// « Ajouter cet appareil » (deux confirmations de plus, ici) ou « Plus tard ». Rien n'est ajouté sans ce choix.
// Ensuite, la preuve de connexion ordinaire part au jeu, par la connexion tenue, si sa demande vit encore ; sinon
// aucune preuve ne part, l'accès ajouté reste, et la page dit de repartir du jeu. La clé de cet appareil a répondu
// elle-même : il n'y a rien à ajouter, et la page le dit (jamais sur la seule présence d'un compte ici).
const vivante = (d) => lien.relire() === true && memeDemande(d);
// `autre` : « Confirmer avec un autre appareil » (voir `peutAutreAppareil`) ; la demande ne désigne pas la clé de cette
// copie, refusée par le service.
async function entrerPourAppareil(d, autre) {
  if (tenue) return;
  dire('s-jeu', autre ? t('attente_ailleurs') : attenteCle(), 'wait');
  let main;
  try {
    main = await c.tenirConnexion({ adresseAttendue: d.attendue, autreAppareil: autre === true, avantGeste: () => { if (!vivante(d)) throw new K.Refus('DemandeRetiree'); } });
  } catch (e) {
    noter('[appareil] connexion : ' + detail(e));
    await afficher();
    if (!memeDemande(d)) return;   // la demande est morte entre-temps : sa carte le dit déjà
    // La clé qui a répondu est celle d'un autre compte (un autre wallet, ou, pour une demande ouverte, un autre compte
    // que celui de cette copie) : refus, rien n'a été rangé ni envoyé.
    if (e && (e.name === 'AutreWallet' || (autre === true && e.name === 'CandidatRefuse'))) { refuserAutreCompte(d); return; }
    if (cleRefusee(d, e)) return;
    dire('s-jeu', aideEchec(expliquer(e), e), e && e.name === 'NotAllowedError' ? 'wait' : 'ko');
    return;
  }
  if (!vivante(d)) { main.fermer(); await afficher(); return; }
  const x = { main, d, phase: 'connexion' };
  tenue = x;
  await afficher();
  // L'affichage a pris du temps : la demande, et cette connexion tenue, sont rejugées avant de montrer le choix
  // (relecture du contrôleur du 25/11/2026). Un retrait pendant ce temps ne fait pas revenir les boutons.
  if (tenue !== x || !vivante(d)) { if (tenue === x) tenue = null; main.fermer(); return; }
  // « Déjà » seulement quand le navigateur annonce explicitement la clé de cet appareil ; une réponse muette
  // (« inconnu ») propose l'ajout, avec une phrase prudente.
  // Sous Windows, une clé synchronisable qui se dit de cet appareil (`main.gestionnaire`) n'est pas « déjà ici ».
  if (main.attache === 'ici' && !main.gestionnaire) { noter('[appareil] la cle de cet appareil a repondu : rien a ajouter'); await rendreAuJeuTenue(d, t('ap_deja_ici'), 'ok'); return; }
  x.phase = 'choix';
  $('b-jeu').hidden = true; $('b-jeu-refus').hidden = true;
  $('z-jeu-appareil').hidden = false;
  ecrire('jeu-texte', t(main.gestionnaire ? 'ap_avant_w' : 'ap_avant'));
  dire('s-jeu', t(main.gestionnaire ? 'ap_proposer_w' : main.attache === 'ailleurs' ? 'ap_proposer' : 'ap_proposer_inconnu'), 'wait');
}
// Au clic qui commence l'ajout (ou « Plus tard ») : la même demande, vivante (l'heure relue), dans la même phase
// (le choix à l'écran). Sinon rien ne s'engage : la page renvoie au jeu, sans nouveau geste.
function choixTenuEncore() {
  const x = tenue;
  if (!x || x.phase !== 'choix') return null;
  if (vivante(x.d) && tenue === x) return x;
  if (tenue === x) { tenue = null; x.main.fermer(); }
  $('z-jeu-appareil').hidden = true;
  dire('s-jeu', t('ap_repartir'), 'wait');
  montrerRetour('b-jeu-retour');
  return null;
}
// Le résultat d'un ajout, en une phrase. « Ajouté » seulement quand le service l'a confirmé et que la nouvelle clé a
// répondu (le client ne rend `garde` qu'alors).
// Un ajout qui n'a pas abouti : « déjà » seulement pour une clé de cet appareil établie (`DejaUneCle`) ; un rangement
// changé entre-temps (`StockChange` : un autre onglet, une autre clé) le dit, et demande de recommencer la connexion.
function issueErreurAjout(e) {
  if (e && e.name === 'DejaUneCle') return { message: t('ap_deja_jeu'), sorte: 'ok' };
  if (e && e.name === 'StockChange') return { message: t('ap_fiche_changee'), sorte: 'ko' };
  return { message: expliquer(e), sorte: 'ko' };
}
function phraseAjout(r) {
  if (r.garde) return { message: t('ap_fait_jeu'), sorte: 'ok' };
  if (r.inconnu) return { message: t('c_inconnu'), sorte: 'wait' };
  if (r.annule) return { message: t('ap_refuse', { raison: raison(r.raison) }), sorte: 'ko' };
  return { message: t('ap_pas_fini', { raison: raison(r.raison) }), sorte: 'ko' };
}
async function ajouterDepuisLeJeu() {
  const x = choixTenuEncore();
  if (!x) return;
  x.phase = 'ajout';
  $('z-jeu-appareil').hidden = true;
  x.enCours = true;
  dire('s-jeu', aideCreation(t('ap_deux_gestes')), 'wait');
  let issue;
  try { const r = await x.main.ajouter(nomCle()); issue = phraseAjout(r); noter('[appareil] ajout depuis le jeu : ' + (r.garde ? 'fait' : 'pas fait (' + (r.raison || 'inconnu') + ')')); }
  catch (e) { noter('[appareil] ajout : ' + detail(e)); issue = issueErreurAjout(e); }
  await afficher();
  await rendreAuJeuTenue(x.d, issue.message, issue.sorte);
}
async function plusTardDepuisLeJeu() {
  const x = choixTenuEncore();
  if (!x) return;
  x.phase = 'plus-tard';
  $('z-jeu-appareil').hidden = true;
  noter('[appareil] plus tard : la connexion ordinaire part au jeu');
  await rendreAuJeuTenue(x.d, '', 'ok');
}
// La preuve ordinaire, par la connexion tenue, si la demande vit encore. Sinon, rien ne part.
async function rendreAuJeuTenue(d, message, sorte) {
  const x = tenue;
  tenue = null;
  $('z-jeu-appareil').hidden = true;
  try {
    if (!x || x.d !== d || !vivante(d)) {
      noter('[appareil] la demande du jeu ne vit plus : aucune preuve ne part');
      dire('s-jeu', [message, t('ap_repartir')].filter((m) => m), 'wait');
      montrerRetour('b-jeu-retour');
      return;
    }
    const r = await x.main.prouver({ jeu: d.jeu, defi: d.defi });
    if (envoyerAuJeu(d, r.adresse, r.preuve) === true && message) dire('s-jeu', [message, t('j_envoye', { jeu: d.nom })], sorte === 'ko' ? 'wait' : sorte);
  } catch (e) {
    noter('[appareil] preuve : ' + detail(e));
    dire('s-jeu', [message, expliquer(e)].filter((m) => m), 'ko');
    montrerRetour('b-jeu-retour');
  } finally { if (x) x.main.fermer(); }
}
// ---------- Une opération reçue sur un appareil qui n'a pas encore ce compte (le Mac du 25/11/2026). La demande et
// ses octets attendent ; le joueur se connecte au compte que l'opération attend (un geste), puis, si la clé qui a
// répondu n'est pas de cet appareil, il choisit « Ajouter cet appareil » ou « Plus tard ». Ensuite la page reprend
// la lecture de CETTE opération et son bouton « Confirmer » : rien n'est signé sans lui, et jamais une preuve de
// connexion ne part à la place d'une signature. Un autre compte : le refus d'avant (`autre-wallet`).
// Un autre compte est ouvert dans ce navigateur, et celui que l'opération attend n'y est pas : la carte le dit et
// propose « Changer de compte ». Rien ne bouge avant ce toucher.
function proposerChangementOperation(d) {
  if (!operation || operation.d !== d || operation.fini) return;
  ecrire('b-op-changer', t('k_changer'));
  $('b-op-changer').hidden = false; $('b-op-refuser').hidden = false;
  dire('s-operation', [t('j_autre_ouvert'), t('j_changer', { jeu: d.nom })], 'wait');
  noter('[operation] un autre compte est ouvert dans ce navigateur : changement de compte propose');
}
async function changerPourOperation() {
  const o = operation;
  if (!o || o.fini || cibleDuJeu(o.d) !== 'autre') return;
  lien.relire();
  if (o.d.retiree) return;
  const avant = adresseDe(fiche);
  try { await stock.mettreDeCote(inventaire()); }
  catch (e) {
    noter('[operation] changement de compte refuse : ' + detail(e));
    if (o.fini || operation !== o) return;
    if (e && e.name === 'TropDeComptes') { dire('s-operation', t('k_plein_jeu'), 'ko'); return; }
    await reprendreOperation(o, expliquer(e)); return;
  }
  noter('[operation] le joueur change de compte : le compte ' + courtReleve(avant) + ' passe dans la reserve');
  oublierCeQuiTientAuCompte();
  fiche = null;
  try { reserve = (await stock.tout()).reserve; } catch (_) { /* la liste se relira plus tard */ }
  if (o.fini || operation !== o || lien.relire() !== true) return;
  $('b-op-changer').hidden = true;
  proposerConnexionOperation(o.d, avant);
}
function proposerConnexionOperation(d, deCote) {
  if (!operation || operation.d !== d || operation.fini) return;
  $('b-op-connecter').hidden = false; $('b-op-refuser').hidden = false;
  dire('s-operation', deCote ? [t('op_compte_ailleurs'), t('k_autre_reste', { adresse: court(deCote) })] : t('op_compte_ailleurs'), 'wait');
  noter('[operation] ce compte n\'est pas encore sur cet appareil : connexion proposee');
}
async function connecterPourOperation() {
  const o = operation;
  if (!o || o.fini || tenueOp) return;
  if (navigateurPlein()) { dire('s-operation', t('k_plein_jeu'), 'ko'); return; }
  lien.relire();
  if (o.d.retiree) return;
  $('b-op-connecter').hidden = true;
  dire('s-operation', attenteCle(), 'wait');
  let main;
  try {
    main = await c.tenirConnexion({ adresseAttendue: o.d.attendue, avantGeste: () => { if (!(lien.relire() === true && operation === o && !o.fini)) throw new K.Refus('OperationExpiree'); } });
  } catch (e) {
    noter('[operation] connexion : ' + detail(e));
    if (o.fini || operation !== o) return;   // retirée ou expirée : sa carte le dit déjà
    if (e && e.name === 'AutreWallet') { finirOperation('autre-wallet', t('op_autre_wallet')); return; }
    if (e && e.name === 'OperationExpiree') return;
    $('b-op-connecter').hidden = false;
    dire('s-operation', expliquer(e), e && e.name === 'NotAllowedError' ? 'wait' : 'ko');
    return;
  }
  try { fiche = (await stock.lire()) || null; } catch (_) { /* la lecture de l'opération le redira */ }
  if (o.fini || operation !== o || lien.relire() !== true) { main.fermer(); return; }
  if (main.attache === 'ici' && !main.gestionnaire) { main.fermer(); await reprendreOperation(o, t('ap_deja_ici')); return; }
  tenueOp = { main, o, phase: 'choix' };
  $('z-op-appareil').hidden = false; $('b-op-refuser').hidden = false;
  dire('s-operation', [t(main.gestionnaire ? 'ap_proposer_w' : main.attache === 'ailleurs' ? 'ap_proposer' : 'ap_proposer_inconnu'), t(main.gestionnaire ? 'ap_avant_w' : 'ap_avant')], 'wait');
}
// Au clic qui commence l'ajout (ou « Plus tard ») pour une opération : la même opération, vivante (l'heure relue),
// et le choix à l'écran. Sinon rien ne s'engage (sa carte dit déjà qu'elle est retirée ou expirée).
function choixOpEncore() {
  const x = tenueOp;
  if (!x || x.phase !== 'choix') return null;
  if (x.o === operation && !x.o.fini && lien.relire() === true && tenueOp === x) return x;
  if (tenueOp === x) { tenueOp = null; x.main.fermer(); }
  $('z-op-appareil').hidden = true;
  return null;
}
async function ajouterPourOperation() {
  const x = choixOpEncore();
  if (!x) return;
  tenueOp = null;
  $('z-op-appareil').hidden = true;
  dire('s-operation', t('ap_deux_gestes'), 'wait');
  let issue;
  try { const r = await x.main.ajouter(nomCle()); issue = phraseAjout(r); noter('[operation] ajout de cet appareil : ' + (r.garde ? 'fait' : 'pas fait (' + (r.raison || 'inconnu') + ')')); }
  catch (e) { noter('[operation] ajout : ' + detail(e)); issue = issueErreurAjout(e); }
  finally { x.main.fermer(); }
  try { fiche = (await stock.lire()) || null; } catch (_) { /* la lecture de l'opération le redira */ }
  if (x.o.fini || operation !== x.o || lien.relire() !== true) {
    dire('s-operation', [issue.message, t('ap_repartir')], 'wait');
    montrerRetour('b-op-retour');
    return;
  }
  await reprendreOperation(x.o, issue.message);
}
async function plusTardPourOperation() {
  const x = choixOpEncore();
  if (!x) return;
  tenueOp = null;
  $('z-op-appareil').hidden = true;
  x.main.fermer();
  noter('[operation] plus tard : la lecture de l\'operation reprend');
  await reprendreOperation(x.o, '');
}
// La même opération, relue depuis ses octets d'origine, et son bouton « Confirmer ». Une note, au-dessus, dit ce qui
// vient de se passer pour l'appareil.
async function reprendreOperation(o, note) {
  if (operation !== o || o.fini) return;
  try { await montrerOperation(o.d); }
  catch (e) { noter('[operation] erreur pendant la lecture : ' + detail(e)); o.cle = null; finirOperation('echec', t('op_illisible')); return; }
  if (note && !o.fini) { ecrire('op-appareil-note', note); $('op-appareil-note').hidden = false; }
}
// ---------- La clé de cette copie n'est plus reconnue (retirée depuis un autre appareil, par exemple : le Seeker du
// 26/11/2026, la clé d'aminvest retirée depuis l'iPhone). Dans la fenêtre d'un jeu qui attend CE compte, la page ne
// laisse pas le joueur devant un refus : sa carte propose « Confirmer avec un autre appareil ». Une connexion qui ne
// désigne pas la clé refusée (le navigateur propose ses clés et le QR code d'un autre appareil), tenue comme pour
// « Ajouter cet appareil » : le wallet doit être celui attendu (sinon refus, rien n'est rangé), puis le joueur choisit
// d'ajouter cet appareil ou « Plus tard », et la preuve ordinaire part au jeu, rien avant. La copie refusée n'est ni
// effacée ni mise de côté : c'est la même fiche, remplacée par celle que rend le service (même compte, même wallet).
// Pas pour une demande qui porte une identité : sa remise suit un autre chemin (`entrerDansLeJeu`).
const REFUS_DE_CLE = ['PasskeyRefusee', 'AccesRetire', 'AccesNonReconnu'];
const peutAutreAppareil = (d) => !!d && !!d.attendue && !d.identite && !!fiche && fiche.retire === true && adresseDe(fiche) === d.attendue;
// Après un refus de la clé de cette copie : si l'autre appareil peut prendre le relais, la carte le dit (son bouton est
// posé par `rafraichirJeu`). Rend vrai si c'est le cas.
function cleRefusee(d, e) {
  if (!e || !REFUS_DE_CLE.includes(e.name) || !peutAutreAppareil(d)) return false;
  noter('[appareil] la cle de cette copie n\'est pas reconnue : la carte propose un autre appareil');
  dire('s-jeu', t('j_cle_refusee'), 'wait');
  return true;
}
async function autreAppareilPourLeJeu() {
  if (lien) lien.relire();
  const d = demandeJeu();
  if (!peutAutreAppareil(d) || tenue) return;
  noter('[appareil] « confirmer avec un autre appareil » : une demande qui ne designe pas la cle refusee');
  await entrerPourAppareil(d, true);
}
// Ce compte n'est pas celui que le jeu attend : le jeu reçoit un refus, rien d'autre.
function refuserAutreCompte(d) {
  lien.renoncer('autre coffre');
  noter('[jeu] ce coffre n\'est pas celui que le jeu attend : rien n\'est envoye');
  $('b-jeu-refus').hidden = true; $('b-jeu-changer').hidden = true; $('b-jeu-autre').hidden = true; $('b-jeu-autre-compte').hidden = true;
  dire('s-jeu', t('j_autre_compte', { jeu: d.nom }), 'ko');
  montrerRetour('b-jeu-retour');
}
// `remise` : le code que le service a rendu pour ce jeu, quand sa demande porte une identité. Une telle demande ne
// reçoit JAMAIS de réponse sans lui : pas de repli sur la seule preuve du wallet, que le jeu prendrait pour ce
// qu'elle n'est pas. Une demande sans identité, elle, ne reçoit jamais de code.
function envoyerAuJeu(d, adresse, preuve, remise) {
  if (d.attendue && adresse !== d.attendue) { refuserAutreCompte(d); return; }
  const reponse = { adresse, message: K.b64u(preuve.message), signature: K.b64u(preuve.signature) };
  if (d.identite) {
    if (typeof remise !== 'string' || !remise) {
      noter('[jeu] pas de code de remise pour une demande d\'identite : rien n\'est envoye');
      dire('s-jeu', t('ji_sans_remise'), 'ko');
      montrerRetour('b-jeu-retour');
      return;
    }
    reponse.remise = remise;
  }
  if (!lien.repondre(reponse)) {
    dire('s-jeu', t('j_retire_rien_envoye'), 'wait');
    montrerRetour('b-jeu-retour');
    return;
  }
  $('b-jeu').hidden = true; $('b-jeu-refus').hidden = true;
  // La fenêtre a envoyé la preuve, rien de plus : c'est le jeu qui la vérifie et qui annonce la connexion.
  dire('s-jeu', t('j_envoye', { jeu: d.nom }), 'ok');
  montrerRetour('b-jeu-retour');
  fermerBientot();
  return true;
}
// Une action de la carte du jeu retient au départ la demande sur laquelle elle agit (et l'étape de l'adresse, si elle
// en vient), puis repose la question après chaque attente (le service, un geste) : est-ce encore la demande vivante
// de ce jeu, la même, et la même étape ? Sinon elle s'arrête là : ni geste, ni écriture à l'écran, ni réponse au
// jeu. La carte dit déjà ce qui s'est passé (demande retirée, expirée, main rendue).
const memeDemande = (d, etape) => !mainRendue && demandeJeu() === d && (etape === undefined || adresseJeu === etape);
// Quand la demande du jeu porte une identité (`d.identite`), la clé du wallet engage tout son contexte, le service
// rend un code de remise, et c'est avec lui que la page répond. Si le service répond que ce jeu exige une adresse
// e-mail qui vient d'être confirmée (`AdresseRequise`), rien ne part : la carte passe à l'étape de l'adresse.
// `options.enchaine` : le joueur vient de confirmer son adresse pour ce jeu, et la page enchaîne sans toucher de
// plus, comme pour une création. Certains navigateurs refusent alors le geste : le bouton de la carte reste.
async function entrerDansLeJeu(options) {
  if (lien) lien.relire();   // une demande dont le minuteur dormait expire ici, avant tout geste : sa carte le dit
  const d = demandeJeu();
  if (!d) return;
  const autreCle = options?.autreCle === true;
  if (autreCle !== autreClePourLeJeu(d)) return;
  // Le wallet ouvert ici vient d'être refusé par le jeu pour ce compte : rien n'est demandé, la carte le redit.
  if (!d.attendue && refuseIci(d)) { rafraichirJeu(); dire('s-jeu', phraseWalletRefuse(d), 'ko'); return; }
  // Le jeu nomme un autre compte de ce navigateur : ce toucher passe d'abord à lui (`prendrePourLeJeu`), et c'est sa clé
  // que la page désigne ensuite. Un compte que ce navigateur n'a pas, un autre étant ouvert : rien ne bouge, la carte
  // propose « Changer de compte ».
  if (d.attendue && !(await prendrePourLeJeu(d))) return;
  // Aucun compte ouvert, et ce navigateur en garde déjà huit : un de plus n'y tiendrait pas. Rien n'est demandé.
  if (navigateurPlein()) { dire('s-jeu', t('k_plein_jeu'), 'ko'); return; }
  if (d.appareil) return entrerPourAppareil(d);
  const enchaine = !!(options && options.enchaine === true), confirmee = adresseConfirmee;
  if (d.identite && fiche && fiche.garde) {
    // Le wallet que le jeu attend est connu d'avance : un autre compte ne coûte ni geste ni remise.
    if (d.attendue && fiche.coffre.adresse !== d.attendue) { refuserAutreCompte(d); return; }
    // Le jeu exige l'adresse et la page n'a rien à présenter : la demander d'abord, pas de geste pour rien.
    if (d.identite.adresseRequise && !confirmee && !c.identiteEnMain(fiche.coffre.adresse)) { ouvrirAdresseJeu(d); return; }
  }
  if (adresseJeu && !confirmee) return;   // l'étape de l'adresse est à l'écran : c'est elle qui continue, ou le refus
  dire('s-jeu', enchaine && confirmee && typeof confirmee.email === 'string' ? t('ja_confirmee_email', { email: confirmee.email }) : enchaine ? t('ja_confirmee') : attenteCle(), 'wait');
  // L'accord du joueur porte sur l'adresse que la carte montrait à cet instant (`confirmee`). Si elle change pendant
  // l'attente, cet accord ne vaut plus : rien n'est signé, la carte se redessine avec la nouvelle, et il retouche.
  const memeAdresse = () => adresseConfirmee === confirmee;
  try {
    // `encoreVoulue` : le client repose la question juste avant le geste, puis juste avant la preuve et la remise.
    // L'heure est relue à chaque fois : une demande qui a dépassé sa durée expire là, et rien n'est demandé pour elle.
    // `attendue` : le client refuse une autre clé que celle de ce wallet (`AutreWallet`) AVANT de ranger quoi que ce soit
    // sur l'appareil. Sans compte actif ici, la demande est ouverte : l'appareil propose toutes ses clés.
    const r = await c.prouver(Object.assign(d.identite ? { jeu: d.jeu, defi: d.defi, identite: d.identite, encoreVoulue: () => lien.relire() === true && memeDemande(d) && memeAdresse() } : { jeu: d.jeu, defi: d.defi },
      d.attendue ? { attendue: d.attendue } : {}, d.refuse ? { exclue: d.refuse } : {},
      autreCle ? { exigerCeCompte: true, ouverte: true } : {}));
    adresseConfirmee = null;
    cacherAdresseJeu();
    await afficher();
    // L'adresse tapée et confirmée ici pour ce jeu, et acceptée par le service pour ce compte (il a rendu la remise) :
    // c'est la sienne. Le navigateur peut alors renommer ses clés d'après elle (`renommerCles`).
    if (confirmee && typeof confirmee.email === 'string' && typeof r.remise === 'string' && fiche && adresseDe(fiche) === r.adresse) renommerCles(idWebAuthn(fiche), confirmee.email);
    envoyerAuJeu(d, r.adresse, r.preuve, r.remise);   // la réponse revérifie la demande au dernier moment (`lien.repondre`)
  } catch (e) {
    noter('[jeu] echec : ' + detail(e));
    // La clé choisie est celle d'un autre compte que celui que le jeu attend : rien n'a été rangé ni envoyé.
    if (e && e.name === 'AutreWallet') { await afficher(); if (memeDemande(d)) refuserAutreCompte(d); return; }
    // La clé choisie est celle du wallet que le jeu vient de refuser : rien n'a été rangé ni envoyé.
    if (e && e.name === 'WalletRefuse') { await afficher(); if (memeDemande(d)) { rafraichirJeu(); dire('s-jeu', phraseWalletRefuse(d), 'ko'); } return; }
    if (e && REFUS_DE_CLE.includes(e.name)) { await afficher(); if (!memeDemande(d) || cleRefusee(d, e)) return; }
    if (d.identite && !memeAdresse()) {
      noter('[jeu] l\'adresse confirmee a change pendant l\'attente : rien n\'est envoye, la carte la montre de nouveau');
      await afficher();
      if (memeDemande(d)) { rafraichirJeu(); dire('s-jeu', t('ja_changee', { jeu: d.nom }), 'ko'); }
      return;
    }
    if (autreCle) {
      // La clé choisie a pu ouvrir son compte avant un refus de la remise. Un autre onglet peut aussi
      // avoir changé le compte. Relire le rangement avant de reproposer un choix.
      await afficher();
      if (!memeDemande(d)) return;
      if (!autreClePourLeJeu(d)) { dire('s-jeu', expliquer(e), 'ko'); return; }
      if (e?.name === 'IdentiteRequise' || e?.name === 'AdresseRequise') {
        recommencerAdresseJeu(d, t('ja_encore', { jeu: d.nom }));
      } else {
        const refusDeChoix = e?.name === 'AutreCle' || e?.name === 'NotAllowedError';
        dire('s-jeu', aideEchec(refusDeChoix ? t('ja_autre_cle') : expliquer(e), e), 'ko');
      }
      return;
    }
    if (d.identite && e && e.name === 'AdresseRequise') {
      // Un refus après un code ne désigne pas le compte de la clé. Avec l'accord du joueur, le sélecteur
      // se rouvrira et le client exigera que le service confirme le lien entre la clé et l'adresse.
      if (confirmee?.porte === null && fiche?.garde && !d.attendue && !d.appareil && memeDemande(d)) {
        adresseJeu = { autreCle: d, adresse: adresseDe(fiche) };
        rafraichirJeu();
        dire('s-jeu', t('ja_autre_cle'), 'ko');
        return;
      }
      adresseConfirmee = null;
      await afficher();
      if (!memeDemande(d)) return;   // la demande est morte pendant l'attente : sa carte le dit déjà
      if (!confirmee) { ouvrirAdresseJeu(d); return; }
      // Une porte qui ne fait pas autorité laisse le code. Si le jeu désigne un compte, sa clé reste imposée.
      const resteLeCode = typeof confirmee.porte === 'string' && PAR_CODE;
      adresseJeu = { sansPortes: resteLeCode };
      ouvrirAdresseJeu(d, resteLeCode ? t('ja_par_code', { service: NOMS_PORTES[confirmee.porte] }) : t('ja_pas_rattachee'), 'ko');
      return;
    }
    // L'adresse est confirmée (elle reste en main) : la carte reprend son bouton, pour un nouveau geste.
    const sansGeste = enchaine && !!e && e.name === 'NotAllowedError';
    if (confirmee) cacherAdresseJeu();
    await afficher();
    // Une demande d'identité morte pendant l'attente : rien n'est réécrit par-dessus ce que sa carte dit déjà.
    if (d.identite && !memeDemande(d)) return;
    dire('s-jeu', sansGeste ? t('ja_toucher') : aideEchec(expliquer(e), e), sansGeste ? 'ok' : 'ko');
  }
}
// ---------- Le jeu demande l'adresse e-mail du joueur, et elle n'est pas confirmée. Il la confirme dans cette
// fenêtre, par une porte (il part chez le fournisseur et revient : le jeu redonne alors sa demande) ou par un code
// reçu par e-mail ; ou il refuse, et le jeu reçoit ce refus, rien d'autre. L'adresse n'est ni gardée ni écrite au
// relevé. Elle ne part au jeu que par le service, dans l'identité qu'il signe, jamais par cette page.
// Chacune de ces actions passe par le garde `seul` (une seule à la fois : pendant qu'une attend, les autres boutons
// de la carte ne font rien), retient la demande et l'étape au départ, et les revérifie après chaque attente.
async function partirPourAdresse(porte) {
  if (lien) lien.relire();
  const d = demandeJeu(), etape = adresseJeu;
  if (!d || !etape || !fiche) return;
  dire('s-jeu', t('un_instant'), 'wait');
  try {
    const adresse = await c.partirParPorte(porte, { parUnJeu: true, pourAdresse: true });
    // La demande est morte pendant l'attente : personne ne part (la tentative rangée ne servira à rien, elle est effacée).
    if (!memeDemande(d, etape)) { c.oublierPorte(); return; }
    dire('s-jeu', t('a_depart', { service: NOMS_PORTES[porte] }), 'wait');
    location.assign(adresse);
  } catch (e) { noter('[jeu] depart refuse : ' + detail(e)); if (memeDemande(d, etape)) dire('s-jeu', expliquer(e), 'ko'); }
}
async function codeAdresseJeu() {
  const d = demandeJeu(), etape = adresseJeu;
  if (!d || !etape) return;
  const email = $('ja-adresse').value.trim();
  if (!formeEmail(email)) { dire('s-jeu', t('email_forme'), 'ko'); return; }
  dire('s-jeu', t('envoi'), 'wait');
  try {
    await demanderUnCode(email);
    noter('[jeu] code demande, pour l\'adresse que le jeu attend');
    if (!memeDemande(d, etape)) return;   // la demande est morte pendant l'envoi : la carte le dit déjà, rien n'est réécrit
    $('z-ja-code').hidden = false; $('b-ja-code').className = 'second';   // le code est parti : l'action à faire est de le valider
    dire('s-jeu', t('code_parti'), 'ok');
  } catch (e) {
    noter('[jeu] echec : ' + detail(e));
    if (!memeDemande(d, etape)) return;
    if (dejaParti(e)) { $('z-ja-code').hidden = false; $('b-ja-code').className = 'second'; dire('s-jeu', expliquer(e), 'wait'); return; }
    dire('s-jeu', expliquer(e), 'ko');
  }
}
async function validerAdresseJeu() {
  const d = demandeJeu(), etape = adresseJeu;
  if (!d || !etape) return;
  const email = $('ja-adresse').value.trim(), code = $('ja-code').value.replace(/\D/g, '');
  if (code.length !== 6) { dire('s-jeu', t('code_six'), 'ko'); return; }
  dire('s-jeu', t('verification'), 'wait');
  try { await c.validerCode(email, code); }
  catch (e) { noter('[jeu] echec : ' + detail(e)); if (memeDemande(d, etape)) dire('s-jeu', expliquer(e), 'ko'); return; }
  noter('[jeu] adresse confirmee par un code, pour le jeu');
  // La demande est morte pendant la vérification : pas de geste, rien n'est écrit ni envoyé. L'adresse confirmée
  // reste en main, pour rien : cette fenêtre ne sert qu'à cette demande.
  if (!memeDemande(d, etape)) return;
  $('ja-adresse').value = ''; $('ja-code').value = ''; $('z-ja-code').hidden = true;
  adresseConfirmee = { porte: null, email };
  // La carte montre maintenant l'adresse qui partira, et le jeu qui la recevra (le joueur vient de la taper et de
  // toucher « Valider ») ; la connexion au jeu s'enchaîne (ce toucher-ci tient déjà le garde).
  cacherAdresseJeu(); rafraichirJeu();
  await entrerDansLeJeu({ enchaine: true });
}
function recommencerAdresseJeu(d, message) {
  adresseConfirmee = null;
  c.oublierIdentite();
  cacherAdresseJeu();
  ouvrirAdresseJeu(d, message);
}
function autreAdressePourLeJeu() {
  if (lien) lien.relire();
  const d = demandeJeu();
  if (autreClePourLeJeu(d)) recommencerAdresseJeu(d);
}
// « Je préfère ne pas la donner » : le jeu reçoit un refus qui dit pourquoi, et rien d'autre. La fenêtre se ferme.
function refuserAdresseJeu() {
  const d = demandeJeu();
  if (mainRendue || !d || !adresseJeu) return;
  if (!lien.renoncer('adresse-refusee')) return;   // demande expirée, retirée ou déjà servie : sa carte le dit déjà
  mainRendue = true; adresseConfirmee = null;
  if (adresseJeu?.autreCle) c.oublierIdentite();
  noter('[jeu] le joueur ne donne pas son adresse : le jeu recoit un refus, aucune preuve ne part');
  neGarderQueLeJeu();
  dire('s-jeu', t('ja_refuse', { jeu: d.nom }), 'wait');
  montrerRetour('b-jeu-retour');
  fermerBientot();
}
// Le retour d'une porte où le joueur était parti confirmer son adresse pour un jeu, son compte étant sur cet
// appareil. Rien ne se crée ici. Le jeu redonne sa demande à la page rechargée : elle l'attend un instant, puis
// enchaîne la connexion. Sans demande (le lien s'est perdu en route), rien ne part : la page dit de repartir du jeu.
async function retourPourAdresse() {
  dire('s-coffre', t('verification'), 'wait');
  let refus = null;
  try { adresseConfirmee = { porte: (await c.revenirDePorte(RETOUR_PORTE)).porte }; noter('[jeu] retour de ' + adresseConfirmee.porte + ', pour l\'adresse que le jeu attend'); }
  catch (e) { refus = e; noter('[identite] retour refuse : ' + detail(e)); }
  const fin = Date.now() + ATTENTE_JEU;
  while (lien && !demandeJeu() && Date.now() < fin) await new Promise((ok) => setTimeout(ok, 100));
  const d = demandeJeu();
  await afficher();
  if (d && !memeDemande(d)) return;   // la demande est morte pendant l'affichage : sa carte le dit déjà
  if (refus) { dire(d && fiche && fiche.garde ? 's-jeu' : 's-coffre', expliquer(refus), 'ko'); return; }
  if (!d) { noter('[jeu] adresse confirmee, mais le jeu ne redonne pas sa demande : rien ne part'); dire('s-coffre', t('ja_sans_jeu'), 'wait'); return; }
  if (!d.identite || !fiche || !fiche.garde) return;   // sa carte dit déjà quoi faire
  // Pas d'enchaînement ici : le joueur a donné son accord AVANT de partir, sans savoir quel compte il choisirait chez
  // le fournisseur. Cet accord ne vaut plus. La carte se redessine avec ce que le jeu recevra, et il retouche
  // « Continuer » (son appareil lui demande alors de confirmer).
  noter('[jeu] adresse confirmee par ' + adresseConfirmee.porte + ' : la carte attend un nouvel accord');
  rafraichirJeu();
  dire('s-jeu', t('ja_porte_revue', { service: NOMS_PORTES[adresseConfirmee.porte] || adresseConfirmee.porte, jeu: d.nom }), 'ok');
}

// L'inscription mène au wallet : dès que le joueur a dit qui il est (une porte comme Google, ou son code e-mail), la
// page lance elle-même la création du compte, sans attendre un toucher de plus. Elle ne dit « créé » qu'après la
// création réelle et son rangement. Certains navigateurs refusent de créer une clé d'accès sans toucher, et un joueur
// peut annuler : le bouton « Créer mon compte » reste alors, avec une phrase calme (pas une erreur).
// `parUnJeu` : le joueur revient d'une porte où il était parti depuis la fenêtre d'un jeu. Ce jeu redonne sa demande
// à chaque annonce de la page : elle l'attend, et ne crée qu'avec elle (la création et la preuve se font alors dans
// le même geste). Le délai ne sert qu'à décider quoi écrire à l'écran : passé ce délai sans demande, la page ne crée
// rien et dit de repartir du jeu. Si la demande arrive plus tard, le bouton revient (voir `demandeArrivee`).
const ATTENTE_JEU = 1500;   // millisecondes
function direSansLeJeu() {
  sansLeJeu = true;
  noter('[creer] venu d\'un jeu, sans demande de ce jeu : rien n\'est cree');
  rafraichirAccueil();
  dire('s-accueil', t('a_sans_jeu'), 'wait');
}
// La demande du jeu arrive (ou change). Si la page avait dit « le jeu ne répond plus », cette phrase n'est plus vraie.
// C'est une demande valable de ce jeu (lien-jeu.mjs l'a jugée) : la fenêtre prend son habillage, s'il en a un.
function demandeArrivee(d) {
  finirAttente();
  $('b-jeu-retour').hidden = true;
  if (d) habillerPourLeJeu(d.jeu);
  ecran++;   // avant tout ce qui s'affiche : une lecture en cours ne montre plus rien (voir `ecranInchange`)
  // Un indice que la page sait suivre : le chemin unique, à la place de la carte et de l'accueil.
  if (d) commencerSimple(d);
  if (cheminUnique()) { dessinerSimple(); return; }
  // Rien ne change dans le rangement à l'arrivée d'une demande : la carte dit quel compte le jeu attend, et c'est le
  // toucher du joueur qui, s'il le faut, change de compte (`cibleDuJeu`).
  rafraichirJeu(); rafraichirAccueil(); dessinerComptes();
  if (!sansLeJeu || !demandeJeu()) return;
  sansLeJeu = false;
  if (!fiche) dire('s-accueil', $('b-creer').hidden ? '' : t('a_jeu_revenu'), 'ok');
}
// ---------- Le chemin unique (décision du titulaire du 29/11/2026, maquette validée ; relecture du contrôleur du même
// jour). Un jeu qui connaît déjà le joueur donne un indice dans sa demande (`indice`, lien-jeu.mjs) : l'adresse e-mail
// de son compte du jeu, ou « ce compte vient de Google ». La fenêtre ne montre alors qu'un chemin, une phrase par
// écran, et aucun choix : « C'est bien toi ? » avec l'adresse déjà écrite, le code reçu, puis la clé d'accès. C'est
// l'identité confirmée qui décide : pas de compte pour elle, il se crée (un geste) ; un compte, il s'ouvre (un geste),
// et seulement s'il est bien celui de cette identité (le service le dit : `exigerCeCompte`, client.mjs). Puis la
// preuve part au jeu, et la fenêtre se ferme. L'indice ne prouve rien : seuls le code, ou Google, prouvent.
// L'adresse e-mail reste en mémoire, ici seulement : ni rangée, ni au relevé. Sans indice, ou avec un indice que la
// page ne peut pas suivre (sa porte éteinte), rien ne change : l'accueil ordinaire.
// `simple` : { d (la demande), mode ('email' ou 'google'), etape ('email', 'google', 'code', 'cle', 'fini'), email,
// toucher (le geste enchaîné n'a pas pu se faire : « Continuer » le redemande), deCote (le wallet du compte que ce
// chemin a mis dans la réserve pour en créer un, à remettre si la création n'aboutit pas) ; et, pour une inscription
// (voir plus bas) : inscription (vrai), connexion (le joueur a touché « J'ai déjà un compte »), aucun (l'identité
// confirmée n'a pas de compte, et il l'avait dit : la création attend son toucher), sansGoogle (Google n'est pas
// allumé chez le service : son bouton se retire) }.
let simple = null;
// Un retour de Google de ce chemin est en cours : la demande du jeu, redonnée après le rechargement, reprend à la clé.
let simpleRetour = false;
// ---------- L'inscription demandée par un jeu (demande du titulaire, 01/12/2026, après le retour d'un vrai nouveau
// joueur : « trop de messages qui parlent de sécurité et de wallet »). Le jeu exige l'identité ET l'adresse e-mail
// (le premier lien : `identite` avec `adresse: true`), sans indice, sans compte attendu ni « il en a un », sans
// « ajouter cet appareil » ; et ce navigateur n'a encore aucun compte (ni ouvert, ni dans la réserve), ce que la page
// ne sait qu'après sa première lecture du rangement. La fenêtre prend alors le chemin unique, en mode e-mail, la case
// vide : « Crée ton compte {jeu} » (et Google en second choix s'il est allumé), le code, la clé d'accès, puis la
// fenêtre se ferme. Ce que le jeu recevra, qui fournit ce service et le site qui le demande sont sous « Détails »,
// replié. Rien d'autre ne change : c'est l'identité confirmée qui décide (pas de compte pour elle, il se crée ; un
// compte, il s'ouvre, et seulement le sien : `exigerCeCompte`), avec les mêmes gardes, la même preuve, la même remise.
// Un navigateur qui a déjà un compte garde la carte ordinaire : elle sait entrer avec ce compte et lui faire confirmer
// l'adresse que le jeu demande, sans en créer un second en douce.
let rangementLu = false;          // la première lecture du rangement est faite (`afficher`)
let inscriptionEnAttente = null;  // une inscription arrivée avant cette lecture : `afficher` la reprend
const inscriptionDuJeu = (d) => !!d && !d.indice && !!d.identite && d.identite.adresseRequise === true && !d.attendue && !d.existant && !d.appareil;
function modeSimple(d) {
  if (!d || d.attendue || d.existant || d.appareil || mainRendue) return null;
  if (d.indice) {
    if (typeof d.indice.email === 'string' && PAR_EMAIL) return 'email';
    if (d.indice.porte === 'google' && PORTES.includes('google')) return 'google';
    return null;
  }
  if (!inscriptionDuJeu(d) || !rangementLu || fiche || reserve.length) return null;
  return PAR_EMAIL ? 'email' : PORTES.includes('google') ? 'google' : null;
}
// Ce chemin passe-t-il par Google pour cette demande : un indice « Google », ou une inscription qui le propose.
const googleDuChemin = (d) => { const mode = modeSimple(d); return mode === 'google' || (mode === 'email' && inscriptionDuJeu(d) && PORTES.includes('google')); };
const cheminUnique = () => !!simple && !mainRendue && (simple.etape === 'fini' || demandeJeu() === simple.d);
function commencerSimple(d) {
  if (d && !rangementLu && inscriptionDuJeu(d)) { inscriptionEnAttente = d; return; }
  const mode = modeSimple(d);
  if (!mode || (simple && simple.d === d)) return;
  const inscrit = !d.indice;
  simple = { d, mode, etape: simpleRetour ? 'cle' : mode, email: mode === 'email' && !inscrit ? d.indice.email : null, toucher: false, deCote: null,
    inscription: inscrit, connexion: false, aucun: false, sansGoogle: false };
  if (mode === 'email') { $('s-email').value = inscrit ? '' : d.indice.email; $('s-code').value = ''; }
  $('s-details').open = false;   // « Détails » est replié au départ de chaque demande
  noter('[simple] chemin unique : ' + (inscrit ? 'inscription demandee par le jeu' : mode === 'email' ? 'adresse e-mail donnee par le jeu' : 'compte Google'));
}
function quitterSimple() { simple = null; $('v-simple').hidden = true; }
// L'écran du chemin unique : il prend la place de tout le reste.
function dessinerSimple(message, sorte) {
  if (!simple) return;
  montrer(null);
  $('v-jeu').hidden = true; $('v-simple').hidden = false;
  const e = simple.etape, s = simple;
  const titre = e === 'code' ? 'u_code_titre' : e === 'cle' ? 'u_derniere' : e === 'fini' ? 'u_fait_titre' : !s.inscription ? 'u_titre' : s.connexion ? 'u_connexion_titre' : 'u_inscrire_titre';
  ecrire('simple-titre', t(titre, { jeu: s.d.nom }));
  ecrire('simple-texte', e === 'code' ? t('u_code_demande', { email: s.email }) : e === 'cle' ? t(s.coffre ? 'u_cle_ouvrir' : 'u_cle_creer') : e === 'fini' ? t('j_envoye', { jeu: s.d.nom }) : '');
  $('simple-texte').hidden = e === 'email' || e === 'google';
  $('z-s-email').hidden = e !== 'email';
  $('z-s-code').hidden = e !== 'code';
  // Une inscription propose Google en second choix, sous l'adresse e-mail, quand la page et le service l'ont.
  $('b-s-google').hidden = !(e === 'google' || (s.inscription && e === 'email' && PORTES.includes('google') && !s.sansGoogle));
  $('b-s-cle').hidden = e !== 'cle' || !s.toucher;
  // Après « une création de compte est déjà en cours » : « Recommencer », et « Se connecter » (voir `simpleCreer`).
  ecrire('b-s-cle', t(s.enCours ? 'a_recommencer' : 'u_continuer'));
  $('b-s-connecter').hidden = e !== 'cle' || !s.enCours;
  $('b-s-pas-moi').hidden = s.mode !== 'email' || !s.email || !(e === 'email' || e === 'code' || (e === 'cle' && s.aucun));
  ecrire('b-s-pas-moi', t(s.inscription ? 'u_changer_email' : 'u_pas_moi'));
  // « J'ai déjà un compte », en lien, sur le premier écran d'une inscription ; il devient « Je n'ai pas encore de compte ».
  $('b-s-deja').hidden = !s.inscription || (e !== 'email' && e !== 'google');
  ecrire('b-s-deja', s.inscription ? t(s.connexion ? 'u_nouveau' : 'u_deja') : '');
  $('b-s-retour').hidden = e !== 'fini';
  $('b-s-refus').hidden = e === 'fini';
  // Le pied attribue le service. « Détails » indique ce que le jeu recevra et le site qui le demande.
  direRelation('t-fourni-jeu', s.d);
  $('s-details').hidden = !s.inscription || e === 'fini';
  if (s.inscription) {
    ecrire('s-recevra', t('u_recevra', { jeu: s.d.nom }));
    ecrire('s-site', t('op_demande_par', { site: siteDuJeu(s.d.jeu) }));
  }
  dire('s-simple', message || '', sorte);
}
// « J'ai déjà un compte » / « Je n'ai pas encore de compte » : le titre change, et rien d'autre, sauf qu'avec le premier
// une identité confirmée sans compte n'en crée pas un sans un toucher de plus (`simpleDecider`).
function simpleBasculer() {
  if (!simple || !simple.inscription || (simple.etape !== 'email' && simple.etape !== 'google')) return;
  simple.connexion = !simple.connexion;
  noter('[simple] le joueur dit ' + (simple.connexion ? 'avoir deja un compte' : 'ne pas en avoir encore'));
  dessinerSimple();
}
// La case se vide, et tout ce qui avait été confirmé est abandonné. Un code déjà parti expire seul.
function saisirSimple(message, sorte) {
  c.oublierIdentite(); identite = null; emailCreation = null; emailConnexion = null;
  simple.email = null; simple.mode = 'email'; simple.etape = 'email'; simple.toucher = false; simple.aucun = false;
  $('s-email').value = ''; $('s-code').value = '';
  dessinerSimple(message, sorte);
  const champ = $('s-email'); if (champ && typeof champ.focus === 'function') champ.focus();
}
function simplePasMoi() {
  if (!simple || simple.mode !== 'email') return;
  noter('[simple] le joueur change d\'adresse : la confirmation precedente est abandonnee');
  saisirSimple();
}
const identiteSimpleRefusee = (e) => e && (e.name === 'IdentiteRequise' || e.name === 'IdentiteRefusee');
function reprendreIdentiteSimple() {
  c.oublierIdentite(); identite = null; porteDeCreation = null; emailCreation = null; emailConnexion = null;
  simple.etape = simple.mode; simple.toucher = false; simple.aucun = false;
  $('s-code').value = '';
  dessinerSimple(t('u_identite_reprendre'), 'ko');
}
async function simpleCode() {
  if (!simple || simple.mode !== 'email' || simple.etape !== 'email') return;
  const d = simple.d, email = $('s-email').value.trim();
  if (!formeEmail(email) || email.length > 254) { dire('s-simple', t('email_forme'), 'ko'); return; }
  // Une autre adresse que la précédente : ce qui avait été confirmé pour elle ne sert plus.
  if (simple.email !== null && simple.email !== email) { c.oublierIdentite(); identite = null; }
  dire('s-simple', t('envoi'), 'wait');
  try {
    await demanderUnCode(email);
    if (!simple || simple.d !== d || !memeDemande(d)) return;
    simple.email = email; simple.etape = 'code';
    noter('[simple] code demande');
    dessinerSimple();
    const champ = $('s-code'); if (champ && typeof champ.focus === 'function') champ.focus();
  } catch (e) {
    noter('[simple] echec : ' + detail(e));
    if (dejaParti(e) && simple && simple.d === d && memeDemande(d)) { simple.email = email; simple.etape = 'code'; dessinerSimple(expliquer(e), 'wait'); return; }
    dire('s-simple', expliquer(e), 'ko');
  }
}
// « Je n'ai rien reçu » : un nouveau code pour la même adresse. Le service garde ses limites (trois codes par adresse
// sur une demi-heure, puis les plafonds) et répond pareil qu'un code parte ou non : la phrase ne promet donc pas l'envoi.
async function simpleRenvoyer() {
  if (!simple || simple.mode !== 'email' || simple.etape !== 'code' || !simple.email) return;
  const tentative = simple, { d, email } = tentative;
  const encoreVoulue = () => simple === tentative && simple.etape === 'code' && simple.email === email && vivante(d);
  if (!encoreVoulue()) return;
  dire('s-simple', t('envoi'), 'wait');
  try {
    await demanderUnCode(email);
    if (!encoreVoulue()) return;
    $('s-code').value = '';
    noter('[simple] nouveau code demande');
    dire('s-simple', t('u_renvoye'), 'ok');
    const champ = $('s-code'); if (champ && typeof champ.focus === 'function') champ.focus();
  } catch (e) { noter('[simple] echec : ' + detail(e)); if (encoreVoulue()) dire('s-simple', expliquer(e), dejaParti(e) ? 'wait' : 'ko'); }
}
async function simpleValider() {
  if (!simple || simple.etape !== 'code') return;
  const d = simple.d, email = simple.email, code = $('s-code').value.replace(/\D/g, '');
  if (code.length !== 6) { dire('s-simple', t('code_six'), 'ko'); return; }
  dire('s-simple', t('verification'), 'wait');
  try {
    identite = await c.validerCode(email, code);
    $('s-code').value = '';
    porteDeCreation = null; emailCreation = null; emailConnexion = null;
    noter('[simple] adresse confirmee | compte existant ' + (identite.coffre ? 'oui' : 'non'));
  } catch (e) { noter('[simple] echec : ' + detail(e)); dire('s-simple', expliquer(e), 'ko'); return; }
  if (!simple || simple.d !== d || !memeDemande(d)) return;
  await simpleDecider(true);
}
// Après l'identité confirmée : le compte se crée, ou s'ouvre. `enchaine` : sans toucher de plus (certains navigateurs
// refusent alors le geste : « Continuer » le redemande).
async function simpleDecider(enchaine) {
  if (lien) lien.relire();
  if (!simple || !identite) return;
  const d = simple.d;
  if (!memeDemande(d)) return;
  simple.enCours = false; simple.apresEnCours = false;   // « Recommencer » : la réponse de cette demande-ci dira s'il faut le reproposer
  // Le joueur a dit « J'ai déjà un compte », et l'identité qu'il vient de confirmer n'en a pas : rien ne se crée sans
  // un toucher de plus. « Continuer » accepte de créer pour cette identité ; changer d'adresse garde le choix de se connecter.
  const inscriptionApresConnexion = simple.connexion && identite.coffre !== true;
  if (inscriptionApresConnexion && (enchaine || !simple.aucun)) {
    simple.aucun = true;
    simple.etape = 'cle'; simple.coffre = false; simple.toucher = true;
    noter('[simple] « j\'ai deja un compte », et cette identite n\'en a pas : rien n\'est cree sans un toucher de plus');
    dessinerSimple(simple.email ? t('u_aucun_compte', { email: simple.email }) : t('u_aucun_compte_porte'), 'wait');
    return;
  }
  simple.aucun = inscriptionApresConnexion;
  simple.etape = 'cle'; simple.coffre = identite.coffre === true; simple.toucher = false;
  dessinerSimple(simple.coffre ? attenteCle() : aideCreation(t('attente')), 'wait');
  return simple.coffre ? simpleOuvrir(d, enchaine) : simpleCreer(d, enchaine);
}
// La preuve part au jeu ; la fenêtre se ferme (`envoyerAuJeu`). Si la demande ne vit plus, la carte du jeu le dit.
async function simpleEnvoyer(d, adresse, preuve, remise) {
  if (!memeDemande(d)) { quitterSimple(); await afficher(); return; }
  if (envoyerAuJeu(d, adresse, preuve, remise) === true) { simple.etape = 'fini'; simple.toucher = false; dessinerSimple(); return; }
  quitterSimple(); $('v-jeu').hidden = false;
}
// Le compte que ce chemin a mis dans la réserve pour en créer un autre revient, si rien n'a été créé.
async function remettreDeCote(tentative = simple) {
  const vers = tentative?.deCote;
  if (!vers) return;
  tentative.deCote = null;
  try { const tout = await stock.tout(); if (!tout.active && tout.reserve.some((x) => adresseDe(x) === vers)) { await stock.changer(vers, tout); noter('[simple] rien n\'a ete cree : le compte mis de cote revient'); } }
  catch (e) { noter('[simple] le compte mis de cote reste dans la reserve : ' + detail(e)); }
}
async function simpleCreer(d, enchaine) {
  const tentative = simple;
  if (!tentative || !vivante(d)) return;
  // Un compte est ouvert ici, et l'identité confirmée n'en a pas : il passe dans la réserve (il revient si rien ne se
  // crée), et le compte neuf prend sa place.
  if (fiche && !tentative.deCote) {
    const avant = adresseDe(fiche);
    try {
      await stock.mettreDeCote(inventaire());
      tentative.deCote = avant;
      noter('[simple] le compte ouvert passe dans la reserve : place au compte neuf');
      oublierCeQuiTientAuCompte();
    } catch (e) { noter('[simple] mise de cote refusee : ' + detail(e)); dessinerSimple(e && e.name === 'TropDeComptes' ? t('k_plein_jeu') : expliquer(e), 'ko'); return; }
  }
  try {
    const tout = await stock.tout(); fiche = tout.active; reserve = tout.reserve;
    if (!vivante(d)) throw new K.Refus('CreationRetiree');
    if (navigateurPlein()) throw new K.Refus('TropDeComptes');
    const r = await sansLiaison(() => c.creer(nomCle(tentative.mode === 'email' ? tentative.email : null), { connexion: Object.assign({ jeu: d.jeu, defi: d.defi }, d.identite ? { identite: d.identite, encoreVoulue: () => vivante(d) } : {}), encorePermis: () => vivante(d) }));
    identite = null;
    const apres = await stock.tout(); fiche = apres.active; reserve = apres.reserve;
    tentative.deCote = null;   // un compte existe maintenant ici : celui de la réserve y reste
    if (r.preuve) { await simpleEnvoyer(d, r.adresse, r.preuve, r.remise); return; }
    // Le compte est créé et gardé, mais le jeu n'a pas pu recevoir son identité : la carte ordinaire reprend.
    if (r.garde && r.remiseRefusee) { quitterSimple(); await afficher(); remiseApresCreation(d, r.remiseRefusee); return; }
    const double = !r.garde && r.raison === 'DejaUnCoffre';
    if (double) noterDoublon(r.adresse);
    retenirSansIssue(r);
    quitterSimple(); await afficher(r.garde ? t('c_cree') : double ? '' : t('c_cree_pas_sauve', { raison: raison(r.raison) }), r.garde ? 'ok' : 'ko');
  } catch (e) {
    noter('[simple] creation : ' + detail(e));
    if (enchaine && e && e.name === 'NotAllowedError' && vivante(d)) { tentative.toucher = true; dessinerSimple(t('u_toucher'), 'ok'); return; }
    await remettreDeCote(tentative);
    const tout = await stock.tout(); fiche = tout.active; reserve = tout.reserve;
    if (!simple || !memeDemande(d)) return;
    if (identiteSimpleRefusee(e)) { reprendreIdentiteSimple(); return; }
    // Une inscription hors de la liste des invités (le palier fermé) : refusée avant tout geste. « Continuer » n'y
    // changerait rien ; la page le dit, et redemande l'adresse (celle qui a reçu l'invitation).
    if (simple.inscription && e && e.name === 'PasInvite') {
      if (simple.mode === 'email') { saisirSimple(expliquer(e), 'ko'); return; }
      c.oublierIdentite(); identite = null; porteDeCreation = null;
      simple.etape = simple.mode; simple.toucher = false; dessinerSimple(expliquer(e), 'ko'); return;
    }
    // Une autre création attend pour cette personne (`CreationEnCours`, voir `creer`) : rien n'a été demandé à
    // l'appareil, la preuve reste. « Recommencer » et « Se connecter », au toucher ; la fenêtre reste ouverte.
    if (e && e.name === 'CreationEnCours') {
      simple.toucher = true; simple.enCours = true;
      noter('[simple] une creation de compte est deja en cours ailleurs pour cette identite : aucun geste, rien n\'est cree, rien ne part au jeu');
      dessinerSimple(expliquer(e), 'ko'); return;
    }
    simple.toucher = true; dessinerSimple(expliquer(e), 'ko');
  }
}
// « Se connecter », après « une création de compte est déjà en cours » : elle a peut-être abouti ailleurs depuis ; la
// clé d'accès de cet autre appareil ouvre alors le compte, et seulement celui de l'identité confirmée (`simpleOuvrir`).
async function simpleSeConnecter() {
  if (!simple || !simple.enCours || simple.etape !== 'cle' || !identite) return;
  const d = simple.d;
  if (!memeDemande(d)) return;
  simple.enCours = false; simple.apresEnCours = true; simple.coffre = true; simple.toucher = false;
  noter('[simple] une creation etait en cours ailleurs : le joueur choisit de se connecter');
  dessinerSimple(attenteCle(), 'wait');
  return simpleOuvrir(d, false);
}
async function simpleOuvrir(d, enchaine) {
  try {
    // La demande part sans désigner la clé du compte ouvert ici ; la clé qui répond doit être celle du compte de
    // l'identité confirmée (sinon `AutreCle`, et rien ne bouge ici). Le wallet que le jeu vient de refuser l'est encore.
    const r = await c.prouver(Object.assign({ jeu: d.jeu, defi: d.defi, exigerCeCompte: true, ouverte: true, encoreVoulue: () => vivante(d) },
      d.identite ? { identite: d.identite } : {}, d.refuse ? { exclue: d.refuse } : {}));
    const tout = await stock.tout(); fiche = tout.active; reserve = tout.reserve;
    // Le service a dit que cette identité est celle de CE compte : ses clés peuvent prendre l'adresse pour nom.
    if (simple && simple.mode === 'email' && simple.email && fiche && adresseDe(fiche) === r.adresse) { renommerCles(idWebAuthn(fiche), simple.email); emailAjout = { adresse: r.adresse, email: simple.email }; }
    await simpleEnvoyer(d, r.adresse, r.preuve, r.remise);
  } catch (e) {
    noter('[simple] connexion : ' + detail(e));
    const tout = await stock.tout(); fiche = tout.active; reserve = tout.reserve;
    if (!simple || !memeDemande(d)) return;
    // Après « Se connecter » sur une création en cours ailleurs : l'adresse confirmée tout à l'heure a servi à cette
    // création, sur l'autre appareil (le service n'en garde qu'une en attente par adresse) ; le compte est ouvert ici, et
    // le jeu la demande encore. La carte le dit sans parler d'un échec, et redemande l'adresse.
    if (e && e.name === 'AdresseRequise') {
      const encore = simple.apresEnCours === true;
      quitterSimple(); await afficher();
      if (memeDemande(d)) ouvrirAdresseJeu(d, encore ? t('ja_encore', { jeu: d.nom }) : t('ja_pas_rattachee'), encore ? 'wait' : 'ko');
      return;
    }
    if (identiteSimpleRefusee(e)) { reprendreIdentiteSimple(); return; }
    simple.toucher = true;
    if (e && e.name === 'AutreCle') { dessinerSimple(simple.email ? t('u_autre_cle', { email: simple.email }) : t('u_autre_cle_simple'), 'ko'); return; }
    if (e && e.name === 'WalletRefuse') { dessinerSimple(phraseWalletRefuse(d), 'ko'); return; }
    if (enchaine && e && e.name === 'NotAllowedError') { dessinerSimple(t('u_toucher'), 'ok'); return; }
    dessinerSimple(aideEchec(expliquer(e), e), 'ko');
  }
}
function simpleParEmail(e) {
  if (!PAR_EMAIL || !e || !['PorteEteinte', 'RangementRefuse', 'ConnexionAnnulee', 'FournisseurRefuse', 'ConnexionEchouee'].includes(e.name)) return false;
  // Une inscription garde Google en second choix, sauf s'il n'est pas allumé chez le service.
  if (simple && simple.inscription && e.name === 'PorteEteinte') simple.sansGoogle = true;
  saisirSimple(expliquer(e), 'wait');
  return true;
}
// La demande redonnée doit être celle du départ. Ni l'adresse e-mail ni la durée annoncée, qui diminue, n'entrent
// dans cette empreinte. La limite du départ est conservée à part pour que le rechargement ne rallonge pas sa vie.
const empreinteSimple = (d) => K.empreinte(te.encode(JSON.stringify([d.jeu, d.id, d.defi, d.wallet, d.refuse, d.identite])));
// « Continuer avec Google » : le joueur part chez Google et revient ; la page se recharge entre les deux, et la demande
// du jeu lui est redonnée (coffre-jeu.mjs).
async function simpleGoogle() {
  if (!simple) return;
  // Le seul bouton d'un indice « Google » ; ou le second choix d'une inscription, sur son premier écran.
  const ici = simple.mode === 'google' ? simple.etape === 'google' : simple.inscription && simple.etape === 'email' && PORTES.includes('google') && !simple.sansGoogle;
  if (!ici) return;
  const { d, inscription, connexion } = simple;
  if (!vivante(d)) return;
  dire('s-simple', t('un_instant'), 'wait');
  try {
    const contexte = { cle: await empreinteSimple(d), fin: d.recue + d.limite, connexion: inscription && connexion };
    if (!vivante(d)) return;
    const adresse = await c.partirParPorte('google', { parUnJeu: true, simple: contexte });
    if (!vivante(d)) { c.oublierPorte(); return; }
    dire('s-simple', t('a_depart', { service: NOMS_PORTES.google }), 'wait');
    location.assign(adresse);
  } catch (e) {
    noter('[simple] depart refuse : ' + detail(e));
    if (vivante(d) && !simpleParEmail(e)) dire('s-simple', expliquer(e), 'ko');
  }
}
// Le retour de Google attend que la même demande soit redonnée avant d'échanger l'identité.
async function retourSimple(contexte) {
  simpleRetour = true;
  const fin = Number.isSafeInteger(contexte.fin) ? Math.min(Date.now() + ATTENTE_JEU, contexte.fin) : 0;
  while (!lien.demande() && Date.now() < fin) await new Promise((ok) => setTimeout(ok, 100));
  simpleRetour = false;
  const d = demandeJeu();
  const cle = googleDuChemin(d) && Date.now() < contexte.fin ? await empreinteSimple(d) : null;
  if (!cle || contexte.cle !== cle || Date.now() >= contexte.fin || !vivante(d)) {
    c.oublierPorte(); quitterSimple(); direSansLeJeu(); await afficher(t('a_sans_jeu'), 'wait'); return;
  }
  commencerSimple(d);
  if (simple && simple.inscription) simple.connexion = contexte.connexion === true;
  try {
    const r = await c.revenirDePorte(RETOUR_PORTE);
    if (!vivante(d)) { c.oublierIdentite(); return; }
    if (Date.now() >= contexte.fin) {
      c.oublierIdentite(); quitterSimple(); direSansLeJeu(); await afficher(t('a_sans_jeu'), 'wait'); return;
    }
    identite = { coffre: r.coffre }; porteDeCreation = r.porte; emailCreation = null; emailConnexion = null;
  } catch (e) {
    noter('[simple] retour refuse : ' + detail(e));
    if (vivante(d) && !simpleParEmail(e)) { simple.etape = simple.mode; dessinerSimple(expliquer(e), 'ko'); }
    return;
  }
  await simpleDecider(true);
}
// « Pas maintenant » sur ce chemin : le compte mis de côté revient, puis le jeu reçoit le refus ordinaire.
async function simpleRefus() {
  await remettreDeCote();
  quitterSimple();
  const tout = await stock.tout(); fiche = tout.active; reserve = tout.reserve;
  pasMaintenant();
}
async function enchainerCreation(parUnJeu) {
  if (fiche || !identite || identite.coffre) return;
  if (parUnJeu) {
    const fin = Date.now() + ATTENTE_JEU;
    while (lien && !demandeJeu() && Date.now() < fin) await new Promise((ok) => setTimeout(ok, 100));
    if (!demandeJeu()) { direSansLeJeu(); return; }
  }
  rafraichirAccueil();
  if ($('b-creer').hidden) return;   // le jeu attend un compte qui existe déjà : rien à créer ici
  await creer({ enchaine: true });
}
// Le service a répondu « ce joueur a déjà un compte » à l'envoi d'un compte qui vient d'être fabriqué ici : deux
// façons de se connecter ont créé presque en même temps, et l'autre est arrivée la première. Le compte de cet
// appareil reste où il est (c'est sa seule copie, la page ne l'efface jamais d'elle-même) ; l'écran dit qu'il n'est
// pas sauvegardé et ne le sera pas, et propose de le retirer, puis de se connecter au compte qui existe.
function noterDoublon(adresse) {
  doublon = adresse;
  identite = { coffre: true };   // le service vient de le dire : ce joueur a déjà un compte, on ne lui propose plus d'en créer
  noter('[creer] ce joueur a deja un compte : celui de cet appareil est en double, il n\'est pas garde chez nous');
}
// Le compte vient d'être créé et sauvegardé, mais le service n'a pas rendu de code de remise pour le jeu : rien n'est
// parti. Si le jeu exige une adresse confirmée, la carte passe à cette étape ; sinon elle dit pourquoi, et son
// bouton reste pour réessayer (le compte existe : c'est le chemin d'un compte existant qui reprend).
function remiseApresCreation(d, nom) {
  noter('[jeu] compte cree, remise refusee (' + nom + ') : rien n\'est envoye au jeu');
  if (!memeDemande(d)) return;   // la demande est morte entre-temps : sa carte le dit déjà
  if (nom === 'AdresseRequise') {
    // Le joueur vient de passer par une porte, et elle n'a pas suffi pour l'adresse : il reste le code, s'il existe.
    const resteLeCode = typeof porteDeCreation === 'string' && Object.prototype.hasOwnProperty.call(NOMS_PORTES, porteDeCreation) && PAR_CODE;
    if (resteLeCode) adresseJeu = { sansPortes: true };
    ouvrirAdresseJeu(d, resteLeCode ? [t('ja_cree'), t('ja_par_code', { service: NOMS_PORTES[porteDeCreation] })] : t('ja_cree'), 'ok');
    return;
  }
  dire('s-jeu', [t('ji_cree_pas_envoye'), phraseRefus(nom) || t('e_inconnu', { nom })], 'ko');
  montrerRetour('b-jeu-retour');
}
async function creer(options) {
  const enchaine = !!(options && options.enchaine);
  const d = demandeJeu();
  if (navigateurPlein()) { dire('s-accueil', t('e_TropDeComptes'), 'ko'); return; }
  // Le bouton est caché dans ces deux cas ; la règle est tenue ici aussi.
  if (sansCreation(d)) { dire('s-accueil', t('a_existant_demande'), 'ko'); return; }
  if (venuDUnJeu && !d) { direSansLeJeu(); return; }
  // Sans jeu, le titre et la phrase de l'accueil disent déjà « c'est bien toi » ; avec un jeu, ils se taisent.
  dire('s-accueil', aideCreation(t(enchaine && d ? 'a_confirme' : 'attente')), 'wait');
  if (identite) identite.enCours = false;   // « Recommencer » : la réponse de cette demande-ci dira s'il faut le reproposer
  try {
    // `encorePermis` : la demande du jeu peut arriver, ou changer, pendant que le joueur confirme sur son appareil.
    // Le client repose la question après le geste, juste avant de fabriquer le compte puis juste avant de le ranger.
    // Avec une demande d'identité, la clé du wallet signe la preuve qui engage son contexte, et le client demande
    // la remise une fois le compte gardé : le résultat porte alors la preuve ET son code, ou le nom du refus.
    // `encoreVoulue` : la création prend du temps ; si la demande du jeu est morte entre-temps, la remise n'est pas demandée.
    // Le nom de la clé : l'adresse que le joueur vient de confirmer par un code pour ce compte, sinon celui d'avant.
    const r = await c.creer(nomCle(identite && !identite.coffre ? emailCreation : null), { connexion: d ? Object.assign({ jeu: d.jeu, defi: d.defi }, d.identite ? { identite: d.identite, encoreVoulue: () => lien.relire() === true && memeDemande(d) } : {}) : undefined, encorePermis: () => !sansCreation(demandeJeu()) });
    identite = null; emailCreation = null;   // la preuve d'identité a servi, et l'adresse a nommé la clé
    // Le joueur était parti chez un fournisseur depuis la fenêtre d'un jeu, et la demande de ce jeu, vivante au
    // départ de la création, ne l'est plus à la fin (retirée ou expirée pendant le geste) : la page le renvoie au
    // jeu. Elle ne le dit qu'ici, après la création réelle et son rangement sur l'appareil et chez nous ; rien n'est
    // envoyé au jeu sans une demande vivante.
    const versLeJeu = venuDUnJeu && !demandeJeu() && r.garde;
    if (r.garde) venuDUnJeu = false;
    const double = !r.garde && r.raison === 'DejaUnCoffre';
    if (double) noterDoublon(r.adresse);
    retenirSansIssue(r);
    const bloque = !r.garde && !!envoiSansIssue && envoiSansIssue.adresse === r.adresse;   // la carte dit les deux chemins
    await afficher(versLeJeu ? t('c_cree_vers_jeu') : r.garde ? t('c_cree') : double || bloque ? '' : t('c_cree_pas_sauve', { raison: raison(r.raison) }), r.garde ? 'ok' : 'ko');
    if (d && r.preuve) envoyerAuJeu(d, r.adresse, r.preuve, r.remise);
    else if (d && r.garde && r.remiseRefusee) remiseApresCreation(d, r.remiseRefusee);
    else if (d) dire('s-jeu', '');   // pas de preuve sans sauvegarde : la carte du jeu dit déjà pourquoi (voir `rafraichirJeu`)
  } catch (e) {
    // La confirmation de l'adresse ne sert qu'une fois et ne dure pas : si elle manque, la page la redemande.
    // Elle manque : l'accueil montre l'entrée de l'inscription (l'adresse), pas le premier écran.
    if (e && (e.name === 'IdentiteRequise' || e.name === 'IdentiteRefusee')) { identite = null; emailCreation = null; emailConnexion = null; inscription = true; }
    if (e && e.name === 'DejaUnCoffre' && identite) identite.coffre = true;   // le serveur vient de le dire
    // Une autre création de compte attend déjà pour cette personne, dans une autre fenêtre ou sur un autre appareil (le
    // service, à la réservation : `CreationEnCours`). Le client s'est arrêté avant tout geste : aucune clé d'accès n'est
    // demandée, rien n'est créé, et la preuve d'identité reste (le service ne l'a pas consommée). La page le dit, et
    // propose deux boutons : « Recommencer », qui redemande la réservation avec la même preuve tant qu'elle vit (après,
    // le service répond qu'elle a expiré, et la page redemande un code : `IdentiteRefusee`, ci-dessus), et « Se
    // connecter » (si la création a abouti ailleurs, la clé d'accès de cet autre appareil ouvre le compte). Aucune
    // reprise d'elle-même. Venue d'un jeu, la fenêtre reste ouverte et rien ne part au jeu.
    if (e && e.name === 'CreationEnCours') {
      if (identite) identite.enCours = true;
      noter('[creer] une creation de compte est deja en cours ailleurs pour cette identite : aucun geste, rien n\'est cree, rien ne part au jeu');
      await afficher(expliquer(e), 'ko');
      return;
    }
    // Le jeu a demandé un compte existant pendant le geste : rien n'a été fabriqué ni rangé. La clé d'accès que
    // l'appareil vient de créer ne sert à rien et peut y rester : la page ne sait pas la retirer.
    if (e && e.name === 'CreationRetiree') { noter('[creer] le jeu demande un coffre existant : rien n\'est cree (une cle d\'acces inutile a pu rester sur l\'appareil)'); await afficher(t('a_existant_demande'), 'wait'); return; }
    // Lancée sans toucher, la création peut être refusée par le navigateur, ou annulée par le joueur : rien n'est
    // perdu (la page garde sa réservation), le bouton reste, et la page dit simplement de le toucher.
    if (enchaine && e && e.name === 'NotAllowedError') { noter('[creer] pas de geste, ou annule : le bouton reste'); await afficher(t('a_toucher_creer'), 'ok'); return; }
    noter('[creer] echec : ' + detail(e)); await afficher(expliquer(e), 'ko');
  }
}
async function connecter() {
  if (demandeJeu()) return entrerDansLeJeu();
  const ici = !!fiche;
  if (navigateurPlein()) { dire('s-accueil', t('e_TropDeComptes'), 'ko'); return; }
  // Venu du lien « Mes clés d'accès » sans compte sur cet appareil : la liste s'ouvre juste après cette connexion.
  const versLesCles = ici ? null : clesApresConnexion;
  dire(ici ? 's-plus' : 's-accueil', attenteCle(), 'wait');
  // L'adresse que le joueur vient de confirmer pour un compte qui existe déjà : elle accompagne cette connexion, et ne
  // sert qu'une fois (voir `emailConnexion`).
  const nommer = emailConnexion;
  try {
    const s = await c.connecter(nommer ? { nommer: true } : undefined);
    const adresse = s.adresse, ceCompte = s.identiteDuCompte === true; s.fermer();
    emailConnexion = null;
    noter('[connecter] ok : adresse ' + adresse + ' | coffre ouvert, preuve faite');
    await afficher(t(ici ? 'c_connecte' : 'c_retrouve'), 'ok');
    // Le service dit que l'adresse confirmée est celle de CE compte : ses clés prennent ce nom. Sinon rien.
    if (nommer && ceCompte && fiche && fiche.coffre.adresse === adresse) { renommerCles(idWebAuthn(fiche), nommer); emailAjout = { adresse, email: nommer }; }
    if (versLesCles) await clesApresLaConnexion(versLesCles);
  } catch (e) {
    noter('[connecter] echec : ' + detail(e));
    // La clé choisie n'est pas reconnue (inconnue, ou peut-être retirée : le service ne dit pas laquelle). Avec le
    // compte sur l'appareil et sa propre clé refusée, sa carte le dit et montre le chemin ; sans compte (l'accueil),
    // la page dit d'en choisir une autre, ou de retrouver son compte sans appareil.
    if (e && (e.name === 'PasskeyRefusee' || e.name === 'AccesRetire')) {
      await afficher();
      if (!fiche) { dire('s-accueil', [expliquer(e), t('a_retire'), RECUPERATION ? t('a_deja_perdu') : ''], 'wait'); return; }
      if (fiche.retire) return;
    }
    await afficher(aideEchec(expliquer(e), e), 'ko');
  }
}
// Le résultat d'un envoi de création : refusé pour de bon, il est retenu (la carte montre les deux chemins) ; gardé, oublié.
function retenirSansIssue(r) {
  if (r && !r.garde && ENVOI_SANS_ISSUE.includes(r.raison)) envoiSansIssue = { adresse: r.adresse, raison: r.raison };
  else if (r && r.garde) envoiSansIssue = null;
}
// « J'ai déjà un compte : me connecter » (une création en cours) et « Me connecter avec ma clé d'accès » (son envoi
// refusé) : la demande part sans désigner de clé (client.mjs, `toutesLesCles`). La clé de cette création, si le service
// la connaît : la copie devient gardée et son envoi part ; la clé d'un autre compte : il s'ouvre, et la création en cours
// part dans la réserve, telle quelle. Rien n'est effacé.
async function connecterCreation() {
  dire('s-coffre', attenteCle(), 'wait');
  try {
    const s = await c.connecter({ toutesLesCles: true });
    const adresse = s.adresse; s.fermer();
    envoiSansIssue = null;
    noter('[connecter] ok, une creation etait en cours ici : adresse ' + adresse);
    await afficher(t('c_retrouve'), 'ok');
  } catch (e) { noter('[connecter] echec : ' + detail(e)); await afficher(aideEchec(expliquer(e), e), 'ko'); }
}
// « Recommencer mon inscription » : la copie provisoire garde son wallet et son envoi dans la réserve de cet appareil.
// L'accueil redemande l'adresse et un code pour la nouvelle réservation.
async function recommencerInscription() {
  if (!fiche || fiche.garde || envoiSansIssue?.adresse !== adresseDe(fiche) || demandeJeu() || operation || mainRendue) return;
  try { await stock.mettreDeCote(inventaire()); }
  catch (e) { noter('[creer] recommencer refuse : ' + detail(e)); await afficher(expliquer(e), 'ko'); return; }
  oublierCeQuiTientAuCompte();
  c.oublierIdentite();
  envoiSansIssue = null; identite = null; emailCreation = null; inscription = true; emailOuvert = true; porteDeCreation = null;
  noter('[creer] inscription recommencee : la copie provisoire reste dans la reserve');
  await afficher(t('a_recommencer_inscription'), 'wait');
}
async function renvoyer() {
  dire('s-coffre', t('envoi'), 'wait');
  const apresRecuperation = !!fiche && fiche.vers === '/acces/ajouter';
  try {
    const r = await c.renvoyer();
    if (r.garde && apresRecuperation) ancienAProposer = true;
    // Même repli que dans `creer` : le compte vient d'être sauvegardé, et le jeu d'où le joueur était parti ne demande plus rien.
    const versLeJeu = r.garde && venuDUnJeu && !demandeJeu();
    if (r.garde) venuDUnJeu = false;
    const double = !r.garde && !r.inconnu && !r.efface && !r.annule && r.raison === 'DejaUnCoffre';
    if (double) noterDoublon(r.adresse);
    if (!apresRecuperation) retenirSansIssue(r);
    if (envoiSansIssue && envoiSansIssue.adresse === r.adresse) { noter('[renvoyer] le service refuse cet envoi pour de bon (' + r.raison + ') : la carte propose la cle d\'acces ou une nouvelle inscription'); await afficher(); return; }
    await afficher(versLeJeu ? t('c_sauve_vers_jeu')
      : r.garde ? t('c_sauve_fait')
      : r.inconnu ? t('c_inconnu')
      : r.efface ? t('c_appareil_refuse', { raison: raison(r.raison) })
      : r.annule ? t('ap_refuse', { raison: raison(r.raison) })
      : double ? ''
      : t('c_toujours_pas', { raison: raison(r.raison) }), r.garde ? 'ok' : r.inconnu ? 'wait' : 'ko');
  } catch (e) { noter('[renvoyer] echec : ' + detail(e)); await afficher(expliquer(e), 'ko'); }
}
async function ouvrir() {
  dire('s-plus', attenteCle(), 'wait');
  try {
    const s = await c.ouvrirLocal(); s.fermer();
    noter('[ouvrir] ok sans le serveur : adresse ' + s.adresse);
    dire('s-plus', t('c_teste_local'), 'ok');
  } catch (e) { noter('[ouvrir] echec : ' + detail(e)); dire('s-plus', expliquer(e), 'ko'); }
}
async function copierAdresse() {
  if (!fiche) return;
  try { await navigator.clipboard.writeText(fiche.coffre.adresse); dire('s-coffre', t('c_copie'), 'ok'); }
  catch (_) { try { $('c-plus').open = true; } catch (_e) { /* le joueur l'ouvrira */ } dire('s-coffre', t('c_copie_impossible'), 'wait'); }
}
// Ajouter cet appareil : une fois, puis il n'a plus besoin de l'autre. C'est un accès durable :
// la page le dit et demande de confirmer, avant tout geste. Son accès se retire ensuite dans « Mes clés d'accès ».
function desarmerAjout() { if (armeAjouter) clearTimeout(armeAjouter); armeAjouter = null; }
async function ajouterAppareil() {
  const pc = gestionnaireIci(fiche);   // sous Windows : les phrases du PC (aucune autre clé n'est en jeu)
  if (fiche && !fiche.ajout && !armeAjouter) {
    ecrire('b-ajouter', t('ap_confirmer'));
    dire('s-appareil', t(pc ? 'ap_avant_w' : 'ap_avant'), 'wait');
    armeAjouter = setTimeout(() => { desarmerAjout(); ecrire('b-ajouter', t('ap_ajouter')); dire('s-appareil', ''); }, 12000);
    return;
  }
  desarmerAjout();
  dire('s-appareil', fiche && fiche.ajout ? t('envoi') : aideCreation(t(pc ? 'ap_gestes_w' : 'ap_gestes')), 'wait');
  try {
    const r = await c.ajouterCetAppareil(nomCle(emailPour(fiche)));
    if (r.garde) { emailAjout = null; noter('[appareil] cet appareil a maintenant sa propre cle'); await afficher(t(pc ? 'ap_fait_w' : 'ap_fait'), 'ok'); }
    else if (r.inconnu) await afficher(t('c_inconnu'), 'wait');
    else if (r.annule) await afficher(t('ap_refuse', { raison: raison(r.raison) }), 'ko');
    else await afficher(t('ap_pas_fini', { raison: raison(r.raison) }), 'ko');
  } catch (e) {
    noter('[appareil] echec : ' + detail(e));
    await afficher(e && e.name === 'DejaUneCle' ? t('ap_deja') : expliquer(e), 'ko');
  }
}
function desarmer() { if (armeOublier) clearTimeout(armeOublier); armeOublier = null; ecrire('b-oublier', t('c_oublier')); }
async function oublier() {
  if (!armeOublier) {
    ecrire('b-oublier', t('c_oublier_confirmer'));
    // Seul le compte montré part (son adresse est dite) : les autres comptes de ce navigateur restent dans la réserve.
    // L'avertissement d'une copie non sauvegardée reste le même : la retirer d'ici, c'est la perdre.
    dire('s-plus', [t(fiche.garde ? 'c_oublier_sauve' : 'c_oublier_danger'), autresComptes().length ? t('c_oublier_seul', { adresse: court(fiche.coffre.adresse) }) : null], fiche.garde ? 'wait' : 'ko');
    armeOublier = setTimeout(() => { desarmer(); dire('s-plus', ''); }, 8000);
    return;
  }
  desarmer();
  try {
    await stock.effacer(fiche); noter('[oublier] coffre retire de cet appareil (les autres comptes de cet appareil restent)');
    oublierCeQuiTientAuCompte();
    await afficher(t('c_oublie'), 'ok');
    // D'autres comptes restent ici : l'accueil le dit, et montre leur liste juste en dessous.
    if (!fiche && reserve.length) dire('s-accueil', [t('c_oublie'), t('c_oublie_reste')], 'ok');
  } catch (e) { noter('[oublier] echec : ' + detail(e)); await afficher(expliquer(e), 'ko'); }
}
// Retirer de cet appareil le compte fabriqué en double : deux touchers, la page dit d'abord ce qui va partir.
// Rien n'est retiré sans ce geste du joueur. Ensuite, l'accueil ne propose plus que de se connecter au compte qui existe.
function desarmerDoublon() { if (armeDoublon) clearTimeout(armeDoublon); armeDoublon = null; ecrire('b-doublon', t('c_doublon_retirer')); }
async function retirerDoublon() {
  if (!enDouble()) return;
  if (!armeDoublon) {
    ecrire('b-doublon', t('c_oublier_confirmer'));
    dire('s-coffre', t('c_doublon_avant'), 'wait');
    armeDoublon = setTimeout(() => { desarmerDoublon(); dire('s-coffre', ''); }, 8000);
    return;
  }
  desarmerDoublon();
  try {
    await stock.effacer(fiche);
    noter('[oublier] coffre en double retire de cet appareil, a la demande du joueur');
    await afficher(t('c_doublon_retire'), 'ok');
    if (!fiche && reserve.length) dire('s-accueil', [t('c_doublon_retire'), t('c_oublie_reste')], 'ok');
  } catch (e) { noter('[oublier] echec : ' + detail(e)); await afficher(expliquer(e), 'ko'); }
}
// ---------- Protéger son compte, avec 12 mots : les voir une fois, puis les remettre dans l'ordre en touchant des cartes.
// Aucun indice en route : un mot touché va à la place suivante, sans que la page dise s'il est bien placé. Sinon il
// suffirait d'essayer les cartes une à une pour trouver l'ordre, sans avoir rien noté. La seule vérification vient
// à la fin : une vraie restauration du compte par les mots donnés. La réponse est oui ou non.
// Les étapes se comptent à partir des mots : les noter, les remettre dans l'ordre, puis l'adresse e-mail quand le
// compte se retrouve avec elle.
function avancerMission(n) {
  const total = mission && mission.m.identiteRequise ? 3 : 2;
  $('m-progres').hidden = !n;
  for (let i = 1; i <= 3; i++) { const e = $('m-pas-' + i); e.className = i <= n ? 'fait' : ''; e.hidden = i > total; }
  ecrire('m-etape', n ? t('etape', { n, total }) : '');
}
const etape = (id) => { for (const e of ETAPES) $(e).hidden = e !== id; avancerMission(ETAPES.indexOf(id)); };
function effacerMission() {
  for (let i = 1; i <= 12; i++) {
    $('m-mot-' + i).textContent = ''; $('m-place-' + i).textContent = '';
    const b = $('m-carte-' + i); b.textContent = ''; b.disabled = false; b.className = 'carte';
  }
  ecrire('m-avance', ''); ecrire('m-mots-langue', ''); $('b-m-valider').disabled = true; $('b-m-retirer').disabled = true;
  $('m-adresse').value = ''; $('m-code').value = ''; $('m-code').hidden = true; $('m-z-adresse').hidden = false; $('b-m-finir').hidden = true; $('b-m-code').className = '';
}
function quitterMission() { if (mission) { mission.m.fermer(); mission = null; } effacerMission(); }
function ouvrirMission() { quitterMission(); dire('s-mission', ''); etape('m-intro'); montrer('v-mission'); }
async function voirMots() {
  if (mission) { montrerMots(); return; }
  dire('s-mission', attenteCle(), 'wait');
  try {
    const m = await c.mission();
    mission = { m, cartes: [], poses: [] };
    noter('[mission] mots affiches');
    montrerMots();
    dire('s-mission', '');
  } catch (e) { noter('[mission] echec a l\'ouverture : ' + detail(e)); dire('s-mission', expliquer(e), 'ko'); }
}
function montrerMots() {
  if (!mission) return;
  effacerMission();
  mission.poses = [];
  for (let i = 0; i < 12; i++) $('m-mot-' + (i + 1)).textContent = mission.m.mots[i];
  // La langue des mots : celle de la liste dans laquelle ce compte les écrit (le client la lit dans le compte ouvert).
  // Elle peut différer de celle de la page (un compte créé en français, la page lue en anglais) : la phrase le dit dans
  // la langue de la page, et se redit quand le joueur change de langue.
  ecrire('m-mots-langue', ({ fr: t('m_mots_langue_fr'), en: t('m_mots_langue_en') })[mission.m.langue] || '');
  dire('s-mission', '');
  etape('m-mots');
}
function lancerCartes() {
  if (!mission) return;
  effacerMission();   // les mots ne restent pas affichés pendant le jeu
  mission.poses = [];
  mission.cartes = melanger(mission.m.mots.slice());
  for (let i = 0; i < 12; i++) $('m-carte-' + (i + 1)).textContent = mission.cartes[i];
  dessinerPlaces();
  dire('s-mission', '');
  etape('m-cartes');
}
function dessinerPlaces() {
  for (let k = 0; k < 12; k++) $('m-place-' + (k + 1)).textContent = k < mission.poses.length ? mission.cartes[mission.poses[k]] : '';
  ecrire('m-avance', t('m_avance', { n: mission.poses.length }));
  $('b-m-valider').disabled = mission.poses.length !== 12;
  $('b-m-retirer').disabled = mission.poses.length === 0;
}
function toucher(i) {
  if (!mission || occupe || mission.poses.includes(i) || mission.poses.length >= 12 || !mission.cartes.length) return;
  mission.poses.push(i);
  const b = $('m-carte-' + (i + 1)); b.disabled = true; b.className = 'carte posee';
  dessinerPlaces();
}
function retirer() {
  if (!mission || occupe || !mission.poses.length) return;
  const b = $('m-carte-' + (mission.poses.pop() + 1)); b.disabled = false; b.className = 'carte';
  dessinerPlaces();
}
// Le mauvais ordre : tout repart de zéro. Aucune carte ne reste posée, rien ne dit laquelle était à sa place.
function ordreRefuse() {
  noter('[mission] ordre refuse');
  for (let i = 1; i <= 12; i++) { const b = $('m-carte-' + i); b.disabled = false; b.className = 'carte'; }
  mission.poses = []; mission.verifie = null;
  dessinerPlaces();
  etape('m-cartes');
  dire('s-mission', t('m_ordre_refuse'), 'ko');
}
async function missionReussie() {
  const lie = !!(mission && mission.m.identiteRequise);
  noter('[mission] secours fait');
  quitterMission();
  await afficher(t(lie ? 'm_reussie_lie' : 'm_reussie'), 'ok');
}
async function validerMission() {
  const { tenu: m0, courant } = tenir(() => mission, 'mission');
  if (!m0 || m0.poses.length !== 12) return;
  const donnes = m0.poses.map((i) => m0.cartes[i]);
  dire('s-mission', t('m_verif'), 'wait');
  try {
    if (m0.m.identiteRequise) {
      // D'abord les mots, par une vraie réouverture du compte, sans rien envoyer. L'adresse e-mail vient ensuite :
      // la déclaration ne part qu'avec elle.
      await m0.m.verifier(donnes);
      if (!courant()) return;
      m0.verifie = donnes;
      noter('[mission] ordre accepte, adresse e-mail demandee');
      dire('s-mission', '');
      etape('m-email');
      return;
    }
    await m0.m.valider(donnes);
    if (!courant()) return;
  } catch (e) {
    if (!courant()) return;
    if (e && e.name === 'MotsRefuses') { ordreRefuse(); return; }
    noter('[mission] echec : ' + detail(e));
    dire('s-mission', t('m_echec', { raison: expliquer(e) }), 'ko');
    return;
  }
  await missionReussie();
}
// L'adresse e-mail de la protection : un code, puis la déclaration. L'adresse n'est ni gardée ni écrite au relevé.
async function codeMission() {
  const { tenu: m0, courant } = tenir(() => mission, 'mission');
  if (!m0 || !m0.verifie) return;
  const email = $('m-adresse').value.trim();
  if (!formeEmail(email)) { dire('s-mission', t('email_forme'), 'ko'); return; }
  dire('s-mission', t('envoi'), 'wait');
  try {
    await demanderUnCode(email);
    if (!courant()) return;
    m0.confirme = false;
    $('m-code').hidden = false; $('b-m-finir').hidden = false; $('b-m-code').className = 'second';
    noter('[mission] code demande');
    dire('s-mission', t('code_parti'), 'ok');
  } catch (e) {
    noter('[mission] echec du code : ' + detail(e));
    if (!courant()) return;
    if (dejaParti(e)) { m0.confirme = false; $('m-code').hidden = false; $('b-m-finir').hidden = false; $('b-m-code').className = 'second'; dire('s-mission', expliquer(e), 'wait'); return; }
    dire('s-mission', expliquer(e), 'ko');
  }
}
async function finirMission() {
  const { tenu: m0, courant } = tenir(() => mission, 'mission');
  if (!m0 || !m0.verifie) return;
  dire('s-mission', t('verification'), 'wait');
  try {
    if (!m0.confirme) {
      const code = $('m-code').value.replace(/\D/g, '');
      if (code.length !== 6) { dire('s-mission', t('code_six'), 'ko'); return; }
      await c.validerCode($('m-adresse').value.trim(), code);
      if (!courant()) return;
      m0.confirme = true;
      $('m-code').value = ''; $('m-code').hidden = true; $('m-z-adresse').hidden = true;
      noter('[mission] adresse confirmee');
    }
    await m0.m.valider(m0.verifie);
    if (!courant()) return;
  } catch (e) {
    if (!courant()) return;
    if (e && e.name === 'MotsRefuses') { ordreRefuse(); return; }
    noter('[mission] echec : ' + detail(e));
    if (incertain(e)) { dire('s-mission', [expliquer(e), t('retouche', { bouton: t('m_finir') })], 'ko'); return; }
    // Tout autre refus après le code : la confirmation de l'adresse ne vaut plus, ou cette adresse ne convient pas.
    if (e && e.name !== 'CodeRefuse') { m0.confirme = false; $('m-z-adresse').hidden = false; $('m-code').hidden = true; $('b-m-finir').hidden = true; }
    dire('s-mission', expliquer(e), 'ko');
    return;
  }
  await missionReussie();
}
async function annulerMission() { quitterMission(); await afficher(); }

// ---------- Retrouver son compte sans appareil, en trois étapes : l'adresse e-mail donnée en le protégeant et son
// code ; les 12 mots ; puis cet appareil, qu'il faut enregistrer.
// Aucun jugement pendant la saisie des mots : la page ne dit ni qu'un mot est inconnu, ni qu'il est mal placé. La
// réponse vient à la fin, d'un seul mot. Les mots ne partent jamais : ils signent ici, et rouvrent ici le compte remis.
function etapeR(id) {
  const n = ETAPES_RETROUVER.indexOf(id) + 1;
  for (const e of ETAPES_RETROUVER) $(e).hidden = e !== id;
  for (let i = 1; i <= 3; i++) $('r-pas-' + i).className = i <= n ? 'fait' : '';
  ecrire('r-etape', t('etape', { n, total: 3 }));
  ecrire('r-suite', n === 1 ? t('r_suite_1') : n === 2 ? t('r_suite_2') : '');
}
const motsSaisis = () => { const m = []; for (let i = 1; i <= 12; i++) m.push($('r-mot-' + i).value.trim().toLowerCase()); return m; };
function cacherCodeRetrouver() { $('r-code').value = ''; $('r-code').hidden = true; $('b-r-valider').hidden = true; $('b-r-code').className = ''; }
function effacerRetrouver() {
  ecrire('r-mots-langue', '');
  for (let i = 1; i <= 12; i++) $('r-mot-' + i).value = '';
  $('r-adresse').value = ''; cacherCodeRetrouver();
  $('r-wallet').textContent = '';
}
function quitterRetrouver() { c.abandonner(); retrouvaille = null; effacerRetrouver(); }
function ouvrirRetrouver() { quitterRetrouver(); retrouvaille = { confirme: false, trouve: false }; dire('s-retrouver', ''); etapeR('r-email'); montrer('v-retrouver'); }
// La confirmation de l'adresse ne vaut plus, ou cette adresse ne retrouve rien : retour à la première étape. Les mots
// déjà tapés restent dans leurs cases, pour ne pas avoir à les retaper.
function revenirAdresse() { retrouvaille.confirme = false; cacherCodeRetrouver(); ecrire('r-mots-langue', ''); etapeR('r-email'); }
// La langue des 12 mots, au-dessus des cases de l'étape « Tes 12 mots », comme à la mission : seulement quand la page
// connaît la liste attendue (le service l'annonce avec le défi de la récupération : `c.langueAttendue`). Sinon, rien
// n'est affirmé. Elle est dite dans la langue de la page, et suit un changement de langue.
function ecrireLangueRetrouver() {
  const l = retrouvaille && retrouvaille.confirme && !retrouvaille.trouve ? c.langueAttendue() : null;
  ecrire('r-mots-langue', ({ fr: t('m_mots_langue_fr'), en: t('m_mots_langue_en') })[l] || '');
}
async function codeRetrouver() {
  const { tenu: x0, courant } = tenir(() => retrouvaille, 'retrouver');
  if (!x0 || x0.trouve) return;
  const email = $('r-adresse').value.trim();
  if (!formeEmail(email)) { dire('s-retrouver', t('email_forme'), 'ko'); return; }
  dire('s-retrouver', t('envoi'), 'wait');
  try {
    await demanderUnCode(email);
    if (!courant()) return;
    x0.confirme = false;
    $('r-code').hidden = false; $('b-r-valider').hidden = false; $('b-r-code').className = 'second';
    noter('[retrouver] code demande');
    dire('s-retrouver', t('code_parti'), 'ok');
  } catch (e) {
    noter('[retrouver] echec du code : ' + detail(e));
    if (!courant()) return;
    if (dejaParti(e)) { x0.confirme = false; $('r-code').hidden = false; $('b-r-valider').hidden = false; $('b-r-code').className = 'second'; dire('s-retrouver', expliquer(e), 'wait'); return; }
    dire('s-retrouver', expliquer(e), 'ko');
  }
}
async function validerRetrouver() {
  const { tenu: x0, courant } = tenir(() => retrouvaille, 'retrouver');
  if (!x0 || x0.trouve || x0.confirme) return;
  const code = $('r-code').value.replace(/\D/g, '');
  if (code.length !== 6) { dire('s-retrouver', t('code_six'), 'ko'); return; }
  dire('s-retrouver', t('verification'), 'wait');
  try {
    const email = $('r-adresse').value.trim();
    await c.validerCode(email, code);
    if (!courant()) return;
    x0.confirme = true;
    x0.email = email;   // l'adresse de secours de ce compte, confirmée : le nom de la clé de cet appareil (`garderIci`)
    cacherCodeRetrouver();
    noter('[retrouver] adresse confirmee');
    dire('s-retrouver', '');
    ecrireLangueRetrouver();
    etapeR('r-mots');
  } catch (e) { noter('[retrouver] echec du code : ' + detail(e)); if (!courant()) return; dire('s-retrouver', expliquer(e), 'ko'); return; }
  // Le défi de la récupération, demandé tout de suite : il annonce la langue des mots (et ressert à leur validation).
  await c.preparerRetrouver();
  if (courant() && x0.confirme && !x0.trouve) ecrireLangueRetrouver();
}
async function retrouver() {
  const { tenu: x0, courant } = tenir(() => retrouvaille, 'retrouver');
  if (!x0 || x0.trouve) return;
  if (!x0.confirme) { revenirAdresse(); dire('s-retrouver', ''); return; }
  if (motsSaisis().some((m) => !m)) { dire('s-retrouver', t('r_mots_manquants'), 'ko'); return; }
  dire('s-retrouver', t('verification'), 'wait');
  try {
    const r = await c.retrouver(motsSaisis());
    if (!courant()) return;
    x0.trouve = true;
    for (let i = 1; i <= 12; i++) $('r-mot-' + i).value = '';   // ils ne restent pas dans la page
    $('r-wallet').textContent = r.adresse;
    dire('s-retrouver', '');
    etapeR('r-garder');
  } catch (e) {
    noter('[retrouver] echec : ' + detail(e));
    if (!courant()) return;
    ecrireLangueRetrouver();   // la langue a pu être apprise avec le défi de cette validation
    // Un seul non, quelle que soit la raison. Les mots restent dans leurs cases, pour être corrigés.
    if (e && e.name === 'MotsRefuses') { dire('s-retrouver', t('r_mots_refuses'), 'ko'); return; }
    if (incertain(e)) { dire('s-retrouver', [expliquer(e), t('retouche', { bouton: t('r_valider') })], 'ko'); return; }
    if (e && e.name === 'TropDEssais') { dire('s-retrouver', attente(e), 'ko'); return; }
    // La confirmation de l'adresse ne vaut plus (expirée, ou sans compte à retrouver) : la page la redemande.
    revenirAdresse();
    dire('s-retrouver', expliquer(e), 'ko');
  }
}
function aideRetrouver() { if (retrouvaille) dire('s-retrouver', t('r_aide_texte'), 'wait'); }
async function garderIci() {
  const { tenu: x0, courant } = tenir(() => retrouvaille, 'retrouver');
  if (!x0 || !x0.trouve) return;
  if (navigateurPlein()) { dire('s-retrouver', t('e_TropDeComptes'), 'ko'); return; }
  dire('s-retrouver', aideCreation(t('attente')), 'wait');
  try {
    const r = await c.garder(nomCle(x0.email));
    if (!courant()) return;
    quitterRetrouver();
    if (r.garde) {
      noter('[retrouver] wallet garde sur cet appareil'); ancienAProposer = true; await afficher(t('r_retour'), 'ok');
      // Ce compte vient d'être retrouvé avec cette adresse : ses autres clés (celles du même gestionnaire) peuvent
      // prendre ce nom aussi.
      if (fiche && adresseDe(fiche) === r.adresse) renommerCles(idWebAuthn(fiche), x0.email);
    }
    else if (r.inconnu) await afficher(t('c_inconnu'), 'wait');
    else if (r.efface) await afficher(t('c_appareil_refuse', { raison: raison(r.raison) }), 'ko');
    else await afficher(t('r_pas_fini', { raison: raison(r.raison) }), 'ko');
  } catch (e) {
    noter('[retrouver] echec en gardant : ' + detail(e));
    if (!courant()) return;
    if (e && e.name === 'RienARetrouver') { ouvrirRetrouver(); dire('s-retrouver', expliquer(e), 'ko'); return; }
    dire('s-retrouver', expliquer(e), 'ko');   // un geste annulé se retente : le compte retrouvé reste en mémoire
  }
}
async function annulerRetrouver() { quitterRetrouver(); await afficher(); }

// ---------- Mes adresses de secours : changer l'adresse principale, ajouter, changer ou retirer la seconde.
// Le compte s'ouvre pour chaque réglage (un geste) : c'est la clé du wallet qui le signe. L'ancienne adresse n'est
// jamais demandée. La page ne montre aucune adresse : le serveur ne les a pas, seulement leur date d'inscription.
// Cet écran est lié au compte qu'il montrait à son ouverture : son numéro chez nous et son wallet (relecture du
// contrôleur du 29/11/2026). Plusieurs comptes vivent dans ce navigateur : une autre fenêtre peut en ouvrir un autre
// pendant que cet écran montre celui-ci. Tout ce qui part de cet écran agit pour CE couple : le client le reçoit
// (`pour`) et refuse (`StockChange`) si la fiche qu'il lit est celle d'un autre compte ; la page le revérifie avant
// d'envoyer ou de valider un code, et après chaque attente. Au moindre écart, le geste est suspendu : l'écran se quitte
// et la page se relit (`afficher`), avec une phrase qui le dit. Rien n'est repris, préparé, signé ni écrit pour l'autre.
// `adressesDe` (déclaré en haut du module) : { compte, adresse } tant que cet écran est ouvert ; `afficher` le vide.
const coupleDe = (f) => (f && typeof f.compte === 'string' && adresseDe(f) ? { compte: f.compte, adresse: adresseDe(f) } : null);
const memeCouple = (f, p) => !!f && !!p && f.compte === p.compte && adresseDe(f) === p.adresse;
async function quitterAdressesPourRelire() {
  noter('[adresses] le compte ouvert a change (une autre fenetre) : le geste est suspendu, rien n\'est fait pour l\'autre ; la page se relit');
  adressesDe = null; reglage = null; effacerSaisieAdresse(); desarmerRetrait();
  await afficher(t('ad_compte_change'), 'ko');
}
// Le compte ouvert est-il toujours celui de cet écran (`pour`, tel qu'à son ouverture) ? Oui : la page relit sa fiche
// (ce que la liste dessinera) et rend vrai. Non (ou l'écran n'est plus lié à lui) : l'écran se quitte, la page se relit,
// et rend faux.
async function adressesTiennent(pour) {
  let f = null;
  try { f = (await stock.lire()) || null; } catch (_) { f = null; }
  if (pour && adressesDe === pour && memeCouple(f, pour)) { fiche = f; return true; }
  await quitterAdressesPourRelire();
  return false;
}
const etapeA = (id) => { for (const e of ETAPES_ADRESSES) $(e).hidden = e !== id; };
function desarmerRetrait() { if (armeRetirer) clearTimeout(armeRetirer); armeRetirer = null; ecrire('b-a-retirer-2', t('ad_retirer_2')); }
function effacerSaisieAdresse() { $('a-adresse').value = ''; $('a-code').value = ''; $('a-code').hidden = true; $('a-z-adresse').hidden = false; $('b-a-enregistrer').hidden = true; $('b-a-code').className = ''; }
function dessinerAdresses() {
  const liste = (fiche && fiche.recuperation && fiche.recuperation.adresses) || [];
  const a1 = liste.find((a) => a.rang === 1), a2 = liste.find((a) => a.rang === 2);
  dire('a-rang-1', a1 ? t('ad_principale_le', { date: jour(a1.cree) }) : t('ad_principale'), 'ok');
  dire('a-rang-2', a2 ? t('ad_seconde_le', { date: jour(a2.cree) }) : t('ad_seconde_aucune'), a2 ? 'ok' : 'wait');
  ecrire('b-a-regler-2', t(a2 ? 'ad_changer_2' : 'ad_ajouter_2'));
  $('b-a-retirer-2').hidden = !a2;
  desarmerRetrait();
  // Un réglage dont la réponse s'est perdue : tant qu'il n'est pas terminé, lui seul peut repartir. Les autres
  // boutons sont retirés, pour qu'un nouveau réglage ne reçoive jamais la réponse de celui-là.
  const enAttente = adressesDe ? c.reglageEnAttente(adressesDe.adresse, adressesDe.compte) : null;   // celui du compte de l'écran : un autre compte a le sien
  $('a-attente').hidden = !enAttente; $('b-a-terminer').hidden = !enAttente;
  $('b-a-changer-1').hidden = !!enAttente; $('b-a-regler-2').hidden = !!enAttente;
  if (enAttente) {
    $('b-a-retirer-2').hidden = true;
    dire('a-attente', t('ad_attente', { quoi: nomReglage(enAttente) }), 'wait');
  }
}
// Ce qu'un réglage voulait faire, et ce qu'il a fait, dit d'après ce que le client a réellement conclu : jamais
// d'après le dernier bouton touché.
const nomReglage = (r) => t(r.retirer ? 'ad_quoi_retirer' : r.rang === 1 ? 'ad_quoi_1' : 'ad_quoi_2');
function messageReglage(r) {
  if (r.depasse) return [t('ad_depasse'), 'wait'];
  return [t(r.retire ? 'ad_retiree' : r.rang === 1 ? 'ad_changee_1' : 'ad_enregistree_2'), 'ok'];
}
async function terminerReglage() {
  const pour = adressesDe;
  if (!pour) return;
  dire('s-adresses', t('envoi'), 'wait');
  try {
    const r = await c.reprendreReglage({ pour });
    noter('[adresses] reglage en attente termine');
    if (!(await adressesTiennent(pour))) return;
    ouvrirAdresses(...messageReglage(r));
  } catch (e) {
    noter('[adresses] reglage en attente : ' + detail(e));
    if (!(await adressesTiennent(pour))) return;
    if (incertain(e)) { dire('s-adresses', [expliquer(e), t('retouche', { bouton: t('ad_terminer') })], 'ko'); return; }
    // Pas confirmé sur cet appareil (réponse incohérente, ou stockage refusé) : il attend toujours, la liste le montre.
    if (e && e.name === 'ReglageAConfirmer') { ouvrirAdresses(expliquer(e), 'wait'); return; }
    // Le serveur refuse pour de bon. La page ne dit pas « non enregistré » : elle ne le sait pas.
    ouvrirAdresses(t('ad_non_confirme', { raison: expliquer(e) }), 'ko');
  }
}
// L'écran (re)dessiné pour le compte auquel il est lié, et seulement pour lui : sinon il se quitte et la page se relit.
function ouvrirAdresses(message, sorte) {
  if (!memeCouple(fiche, adressesDe)) { void quitterAdressesPourRelire(); return; }
  reglage = null; effacerSaisieAdresse(); dessinerAdresses(); etapeA('a-liste'); dire('s-adresses', message || '', sorte); montrer('v-adresses');
}
// Le bouton « Mes adresses de secours » : l'écran se lie au compte que la page montre à ce moment.
function ouvrirAdressesDuCompte() { adressesDe = coupleDe(fiche); if (adressesDe) ouvrirAdresses(); }
function choisirRang(rang) {
  reglage = { rang, confirme: false, pour: adressesDe };
  effacerSaisieAdresse();
  ecrire('a-titre', t(rang === 1 ? 'ad_saisie_1' : 'ad_saisie_2'));
  dire('s-adresses', '');
  etapeA('a-saisie');
}
async function codeAdresse() {
  const { tenu: r0, courant } = tenir(() => reglage, 'adresses');
  if (!r0) return;
  const email = $('a-adresse').value.trim();
  if (!formeEmail(email)) { dire('s-adresses', t('email_forme'), 'ko'); return; }
  // Aucun code ne part pour un réglage qui n'aurait pas lieu : le compte de l'écran doit être le compte ouvert.
  if (!(await adressesTiennent(r0.pour)) || !courant()) return;
  dire('s-adresses', t('envoi'), 'wait');
  try {
    await demanderUnCode(email);
    if (!courant()) return;
    r0.confirme = false;
    $('a-code').hidden = false; $('b-a-enregistrer').hidden = false; $('b-a-code').className = 'second';
    noter('[adresses] code demande');
    dire('s-adresses', t('code_parti'), 'ok');
  } catch (e) {
    noter('[adresses] echec du code : ' + detail(e));
    if (!courant()) return;
    if (dejaParti(e)) { r0.confirme = false; $('a-code').hidden = false; $('b-a-enregistrer').hidden = false; $('b-a-code').className = 'second'; dire('s-adresses', expliquer(e), 'wait'); return; }
    dire('s-adresses', expliquer(e), 'ko');
  }
}
// Le rang réglé est celui du réglage sur lequel cette action a commencé, jamais celui qui serait à l'écran à son
// retour : le code confirme une adresse POUR un rang, et c'est ce rang-là que la clé du wallet signe.
async function enregistrerAdresse() {
  const { tenu: r0, courant } = tenir(() => reglage, 'adresses');
  if (!r0) return;
  dire('s-adresses', t('verification'), 'wait');
  try {
    if (!r0.confirme) {
      const code = $('a-code').value.replace(/\D/g, '');
      if (code.length !== 6) { dire('s-adresses', t('code_six'), 'ko'); return; }
      // Le code ne s'use pas pour un autre compte : le compte de l'écran doit être le compte ouvert.
      if (!(await adressesTiennent(r0.pour)) || !courant()) return;
      await c.validerCode($('a-adresse').value.trim(), code);
      if (!courant()) return;
      r0.confirme = true;
      $('a-code').value = ''; $('a-code').hidden = true; $('a-z-adresse').hidden = true;
      noter('[adresses] adresse confirmee');
    }
    dire('s-adresses', attenteCle(), 'wait');
    const r = await c.reglerAdresse(r0.rang, { pour: r0.pour });
    noter('[adresses] adresse enregistree au rang ' + r.rang);
    if (!(await adressesTiennent(r0.pour))) return;
    ouvrirAdresses(...messageReglage(r));
  } catch (e) {
    noter('[adresses] echec : ' + detail(e));
    if (!courant()) return;
    if (!(await adressesTiennent(r0.pour))) return;
    if (incertain(e)) { dire('s-adresses', [expliquer(e), t('retouche', { bouton: t('ad_enregistrer') })], 'ko'); return; }
    // Un autre réglage attend sa réponse : retour à la liste, qui le montre et ne propose que de le terminer.
    if (e && e.name === 'ReglageEnAttente') { ouvrirAdresses(expliquer(e), 'ko'); return; }
    if (e && e.name === 'ReglageAConfirmer') { ouvrirAdresses(expliquer(e), 'wait'); return; }
    // Un geste annulé se retente sans redemander de code ; tout autre refus après le code fait redemander l'adresse.
    if (e && !['CodeRefuse', 'NotAllowedError', 'AdmissionRefusee'].includes(e.name)) { r0.confirme = false; $('a-z-adresse').hidden = false; $('a-code').hidden = true; $('b-a-enregistrer').hidden = true; }
    dire('s-adresses', expliquer(e), 'ko');
  }
}
async function retirerSeconde() {
  const pour = adressesDe;
  if (!pour) return;
  if (!armeRetirer) {
    ecrire('b-a-retirer-2', t('ad_retirer_confirmer'));
    dire('s-adresses', t('ad_retirer_avant'), 'wait');
    armeRetirer = setTimeout(() => { desarmerRetrait(); dire('s-adresses', ''); }, 8000);
    return;
  }
  desarmerRetrait();
  dire('s-adresses', attenteCle(), 'wait');
  try {
    const r = await c.reglerAdresse(2, { retirer: true, pour });
    noter('[adresses] seconde adresse retiree');
    if (!(await adressesTiennent(pour))) return;
    ouvrirAdresses(...messageReglage(r));
  } catch (e) {
    noter('[adresses] echec du retrait : ' + detail(e));
    if (!(await adressesTiennent(pour))) return;
    // Réponse perdue : le retrait attend. La liste le montre, et ne propose que de le terminer.
    if (incertain(e) || (e && (e.name === 'ReglageEnAttente' || e.name === 'ReglageAConfirmer'))) { ouvrirAdresses(expliquer(e), e.name === 'ReglageAConfirmer' ? 'wait' : 'ko'); return; }
    dire('s-adresses', expliquer(e), 'ko');
  }
}
async function fermerAdresses() { adressesDe = null; reglage = null; effacerSaisieAdresse(); desarmerRetrait(); await afficher(); }

// ---------- Mes clés d'accès : celles qui peuvent entrer dans ce compte, une ligne chacune ; retirer celles dont on
// ne veut plus. Une clé d'accès n'est pas un téléphone : une clé synchronisée vit sur plusieurs appareils, et la
// retirer retire l'accès de tout ce groupe. Chaque ligne : son numéro court (celui du relevé ; le service ne garde
// aucun nom de clé), la date de son inscription quand elle est connue, « Utilisée ici » pour celle qui ouvre le
// compte ici, « Retirer » pour les autres. La liste est celle de la dernière connexion de cet appareil ; chaque
// retrait commence par une connexion, qui la met à jour.
// Retirer : deux touchers. Le premier dit ce que cela fait, et ce que cela ne fait pas ; le second demande le geste
// (un seul), et c'est la clé du wallet qui signe. Un retrait dont la réponse s'est perdue : la liste ne propose plus
// que de le terminer (la même demande repart, sans geste), jamais d'en fabriquer un autre.
const LIGNES = 8;
const DELAI_RETRAIT = 30000;   // millisecondes : le temps de lire les deux phrases avant de confirmer
// L'appareil en main d'abord, puis les autres dans l'ordre où ils ont été ajoutés.
const ranger = (liste) => liste.filter((x) => x.ici).concat(liste.filter((x) => !x.ici));
function desarmerLigne() { if (!appareils) return; if (appareils.minuterie) clearTimeout(appareils.minuterie); appareils.minuterie = null; appareils.arme = null; }
function dessinerAppareils() {
  const a = appareils;
  if (!a) return;
  for (let i = 1; i <= LIGNES; i++) {
    const x = a.liste[i - 1];
    $('d-ligne-' + i).hidden = !x;
    if (!x) continue;
    ecrire('d-nom-' + i, t('d_nom', { numero: x.numero }));
    ecrire('d-date-' + i, x.cree ? t('d_ajoute', { date: jourCourt(x.cree) }) : '');
    // Une clé synchronisable vit sur plusieurs appareils : la page le dit quand elle le sait (elle ne le sait que de
    // la clé qui vient de répondre ici). Elle ne déduit jamais un appareil ni un modèle de quoi que ce soit.
    ecrire('d-sync-' + i, x.synchro === true ? t('d_synchro') : '');
    ecrire('d-ici-' + i, t('d_ici'));
    $('d-ici-' + i).hidden = !x.ici;
    ecrire('b-d-retirer-' + i, t(a.arme === x.cred ? 'd_confirmer' : 'd_retirer')).className = a.arme === x.cred ? 'petit arme' : 'petit';
    // Pas de « Retirer » : sur l'appareil en main, quand il est le seul, ni pendant qu'un retrait attend sa réponse.
    $('b-d-retirer-' + i).hidden = x.ici || !!a.attente || a.liste.length < 2;
  }
  $('d-attente').hidden = !a.attente; $('b-d-terminer').hidden = !a.attente;
  $('b-d-annuler').hidden = !a.arme;
  const enAttente = a.attente && a.liste.find((x) => x.cred === a.attente);
  if (a.attente) dire('d-attente', t('d_attente', { numero: enAttente ? enAttente.numero : '…' }), 'wait');
}
// Une liste ne vaut que pour le compte d'où elle vient. `etat.adresse` est le wallet de la fiche que `c.appareils()`
// vient de lire : le même état que la liste. Elle ne s'affiche que s'il est celui du compte que la page montre et, quand
// un wallet est attendu (celui que nomme le lien `#mes-cles`, ou celui pour lequel l'écran déjà ouvert l'a été), celui-là
// aussi. Entre la lecture de la page et celle de la liste, un autre onglet a pu mettre un autre compte sur cet appareil :
// la page juge donc la liste elle-même, une fois lue, et non ce qu'elle avait vérifié avant de l'attendre.
const listeDuCompte = (etat, attendu) => !!fiche && !!etat && etat.adresse === fiche.coffre.adresse && (!attendu || etat.adresse === attendu);
const CHANGE_PENDANT_LA_LISTE = '[appareils] le compte de cet appareil a change pendant la lecture de la liste : rien ne s\'affiche';
// Une liste ne vaut aussi que pour l'écran d'où elle a été demandée. Pendant qu'elle se lit, un jeu peut écrire à cette
// fenêtre (une demande de connexion, une opération, la fin d'une demande), et ce qui s'affiche alors ferme cet écran,
// ou en montre un autre. Le verrou des boutons (`seul`) n'y peut rien : un message n'est pas un toucher. Après
// l'attente, la page revérifie donc tout le contexte, et jette la liste lue s'il a changé, sans rien afficher :
//   - le numéro de l'écran retenu avant l'attente (`vu`) n'a pas bougé : ni affichage, ni autre écran, ni message
//     d'un jeu (`ecran`). C'est lui qui couvre la mission, les adresses de secours et la récupération : leurs objets
//     peuvent rester en mémoire après leur écran, ils ne disent donc pas à eux seuls ce qui est à l'écran ;
//   - et, à part, ce qui ferme cet écran à coup sûr : un jeu qui demande quelque chose ici, la main rendue au jeu, une
//     opération à confirmer, l'écran de la clé. Une seconde barrière, au cas où un chemin oublierait le numéro.
const ecranInchange = (vu) => ecran === vu && !demandeJeu() && !mainRendue && !operation && !sortie;
const ECRAN_CHANGE_PENDANT_LA_LISTE = '[appareils] l\'ecran a change pendant la lecture de la liste (un jeu a ecrit, ou un autre ecran s\'est montre) : rien ne s\'affiche';
// Relire la liste dans la copie de l'appareil (une connexion ou un retrait vient de la changer). Rend faux quand elle
// n'est plus celle du compte pour lequel l'écran a été ouvert (`a.adresse`) : l'écran se ferme, la page se remet à
// jour, et l'appelant s'arrête là. La page relit sa fiche juste avant : sans `a.adresse`, la page et la liste diraient
// toutes deux le nouveau compte, et l'écran ouvert pour l'ancien montrerait les clés du nouveau.
// Elle rend faux aussi, sans rien afficher, quand cet écran n'est plus là (`appareils` n'est plus `a` : chaque fermeture
// le vide, chaque ouverture en fait un neuf) ou que le contexte a changé pendant la lecture (`ecranInchange`).
async function relireAppareils(a) {
  if (appareils !== a) return false;   // l'écran s'est déjà fermé (un échec l'a remis à jour) : rien à relire pour lui
  const vu = ecran;
  fiche = (await stock.lire()) || null;
  const etat = fiche ? await sansLiaison(() => c.appareils()).catch((e) => { if (e && e.name === 'PasDeCoffre') return null; throw e; }) : null;
  if (appareils !== a || !ecranInchange(vu)) { noter(ECRAN_CHANGE_PENDANT_LA_LISTE); return false; }
  if (!listeDuCompte(etat, a.adresse)) { noter(CHANGE_PENDANT_LA_LISTE); await afficher(); return false; }
  a.liste = ranger(etat.liste); a.attente = etat.attente;
  desarmerLigne();
  dessinerAppareils();
  return true;
}
// `armer` : la clé d'une ligne à présenter déjà au second toucher (le premier a eu lieu sur un autre bouton).
// `attendu` : le wallet que doit être la liste, quand le lien `#mes-cles` en nomme un ; rien pour le bouton.
async function ouvrirAppareils(armer, attendu) {
  if (!fiche || !fiche.garde || fiche.retire || demandeJeu()) return;
  const vu = ecran;
  let etat;
  try { etat = await sansLiaison(() => c.appareils()); }
  catch (e) {
    noter('[appareils] liste illisible : ' + detail(e));
    if (!ecranInchange(vu)) { noter(ECRAN_CHANGE_PENDANT_LA_LISTE); return; }
    // Le compte a quitté cet appareil pendant la lecture (un autre onglet) : la page se remet à jour.
    if (e && e.name === 'PasDeCoffre') { await afficher(); return; }
    dire('s-plus', expliquer(e), 'ko'); return;
  }
  // Un jeu a écrit à cette fenêtre, ou un autre écran s'est montré, pendant la lecture : la liste lue ne vaut plus pour
  // ce qui est à l'écran. Rien ne s'affiche : ce qui a changé l'écran a déjà montré ce qu'il fallait (la carte du jeu).
  if (!ecranInchange(vu)) { noter(ECRAN_CHANGE_PENDANT_LA_LISTE); return; }
  // Un autre compte est arrivé sur cet appareil pendant la lecture : rien ne s'affiche. La page se remet à jour ; venue
  // du lien, elle dit que ce lien concerne un autre compte que celui de cet appareil.
  if (!listeDuCompte(etat, attendu)) {
    noter(CHANGE_PENDANT_LA_LISTE);
    await afficher();
    if (attendu && fiche && fiche.coffre.adresse !== attendu) dire('s-coffre', t('d_lien_autre_compte'), 'ko');
    return;
  }
  appareils = { liste: ranger(etat.liste), attente: etat.attente, arme: null, minuterie: null, adresse: etat.adresse };
  dessinerAppareils();
  dire('s-appareils', etat.liste.length < 2 ? t('d_seul') : '', 'wait');
  montrer('v-appareils');
  const x = armer && !etat.attente ? etat.liste.find((l) => l.cred === armer && !l.ici) : null;
  if (x) armerLigne(appareils, x);
}
// Le premier toucher : la page dit ce que le retrait fait, et ce qu'il ne fait pas. Aucun geste, rien ne part.
function armerLigne(a, x) {
  desarmerLigne();
  a.arme = x.cred;
  a.minuterie = setTimeout(() => { if (appareils !== a || a.arme !== x.cred || occupe) return; desarmerLigne(); dessinerAppareils(); dire('s-appareils', ''); }, DELAI_RETRAIT);
  dessinerAppareils();
  dire('s-appareils', suite([t('d_avant', { numero: x.numero }), t('d_limite'), t('d_grave')], '\n\n'), 'wait');
  amener('s-appareils');
}
// « Annuler » : le retrait qui attendait sa confirmation n'attend plus. Rien n'était parti.
function annulerRetrait() { if (!appareils || !appareils.arme) return; desarmerLigne(); dessinerAppareils(); dire('s-appareils', ''); }
// Ce que la page dit après un retrait envoyé, d'après ce que le client a réellement conclu.
async function conclureRetrait(r, a) {
  if (r.fait) noter('[appareils] appareil retire');
  if (!(await relireAppareils(a))) return;
  if (r.fait) {
    if (!autresAppareils(fiche || {})) ancienAProposer = false;
    dire('s-appareils', t('d_fait'), 'ok');
  } else if (r.inconnu) dire('s-appareils', t('d_inconnu'), 'wait');
  else if (r.annule) dire('s-appareils', t('d_annule', { raison: raison(r.raison) }), 'ko');
  else dire('s-appareils', t('d_pas_fini', { raison: raison(r.raison) }), 'ko');
}
// Un retrait, ou sa reprise, a échoué : chaque cas dit ce qui est vrai, et jamais « retiré » ni « refusé » sans réponse.
async function echecRetrait(e, a, bouton) {
  noter('[appareils] echec : ' + detail(e));
  // La clé de cet appareil n'est plus reconnue (peut-être retirée depuis un autre) : sa carte le dit.
  if (e && ['PasskeyRefusee', 'AccesRetire', 'AccesNonReconnu'].includes(e.name)) { await afficher(); if (fiche && fiche.retire) return; }
  if (!(await relireAppareils(a))) return;
  // L'appareil à retirer n'y est déjà plus (retiré ailleurs) : la liste vient d'être mise à jour.
  if (e && e.name === 'AccesAbsent') { dire('s-appareils', t('d_deja_parti'), 'ok'); return; }
  // Un accusé qui ne dit pas ce qui a été signé : le retrait attend toujours, la liste le montre.
  if (e && e.name === 'AccuseRefuse') { dire('s-appareils', t('d_inconnu'), 'wait'); return; }
  if (incertain(e)) { dire('s-appareils', [expliquer(e), t('retouche', { bouton: t(bouton) })], 'ko'); return; }
  dire('s-appareils', expliquer(e), 'ko');
}
async function retirerLigne(i) {
  const { tenu: a0, courant } = tenir(() => appareils, 'appareils');
  if (!a0) return;
  const x = a0.liste[i - 1];
  if (!x || x.ici || a0.attente || a0.liste.length < 2) return;
  if (a0.arme !== x.cred) { armerLigne(a0, x); return; }
  desarmerLigne();
  dessinerAppareils();
  dire('s-appareils', attenteCle(), 'wait');
  try {
    // La question est reposée par le client après le geste, juste avant que la clé du wallet signe : si cet écran
    // n'est plus là (un jeu vient de demander la fenêtre), rien n'est signé et rien ne part.
    const r = await c.retirerAcces(x.cred, { encoreVoulu: () => appareils === a0 });
    if (!courant()) return;
    await conclureRetrait(r, a0);
  } catch (e) { if (!courant()) { noter('[appareils] echec : ' + detail(e)); return; } await echecRetrait(e, a0, 'd_retirer'); }
}
async function terminerRetrait() {
  const { tenu: a0, courant } = tenir(() => appareils, 'appareils');
  if (!a0 || !a0.attente) return;
  dire('s-appareils', t('envoi'), 'wait');
  try {
    const r = await c.terminerRetrait();
    if (!courant()) return;
    await conclureRetrait(r, a0);
  } catch (e) { if (!courant()) { noter('[appareils] echec : ' + detail(e)); return; } await echecRetrait(e, a0, 'd_terminer'); }
}
// Mettre la liste à jour : une connexion (un geste). Elle dit aussi ce qu'est devenu un retrait resté en attente.
async function actualiserAppareils() {
  const { tenu: a0, courant } = tenir(() => appareils, 'appareils');
  if (!a0) return;
  const attendu = a0.attente;
  desarmerLigne();
  dessinerAppareils();
  dire('s-appareils', attenteCle(), 'wait');
  try {
    const s = await c.connecter(); s.fermer();
    if (!courant()) return;
    if (!(await relireAppareils(a0))) return;
    noter('[appareils] liste mise a jour');
    const tranche = attendu && !a0.attente, encoreLa = tranche && a0.liste.some((l) => l.cred === attendu);
    dire('s-appareils', t(!tranche ? 'd_a_jour' : encoreLa ? 'd_pas_retire' : 'd_fait'), encoreLa ? 'ko' : 'ok');
  } catch (e) { if (!courant()) { noter('[appareils] echec : ' + detail(e)); return; } await echecRetrait(e, a0, 'd_actualiser'); }
}
async function fermerAppareils() { desarmerLigne(); appareils = null; await afficher(); }
// Le bouton proposé juste après avoir retrouvé son compte : s'il n'y a qu'un autre appareil, sa ligne est présentée
// prête à confirmer (ce toucher-ci est le premier des deux) ; sinon la liste, et le joueur choisit.
// Sa première lecture (choisir la ligne à présenter) suit la même règle que celle de `ouvrirAppareils` : si le contexte a
// changé pendant qu'elle se lisait, rien ne s'ouvre, et rien ne s'écrit.
async function retirerAncien() {
  if (!fiche || !fiche.garde || fiche.retire || demandeJeu()) return;
  const vu = ecran;
  let etat;
  try { etat = await sansLiaison(() => c.appareils()); }
  catch (e) {
    noter('[appareils] liste illisible : ' + detail(e));
    if (!ecranInchange(vu)) { noter(ECRAN_CHANGE_PENDANT_LA_LISTE); return; }
    dire('s-coffre', expliquer(e), 'ko'); return;
  }
  if (!ecranInchange(vu)) { noter(ECRAN_CHANGE_PENDANT_LA_LISTE); return; }
  const autres = etat.liste.filter((l) => !l.ici);
  await ouvrirAppareils(autres.length === 1 ? autres[0].cred : null);
}

// ---------- Sortir ma clé : la clé du wallet, pour l'ouvrir dans une autre application de wallet (SORTIE-CLE.md).
// Le compte ne change pas. C'est l'action la plus grave de cette page : qui tient cette clé commande le wallet, et
// rien ne la reprend. D'où ses règles, toutes tenues ici et dans le client, pas seulement par des boutons cachés :
//   - jamais dans une fenêtre ouverte par un autre site, jamais pendant la demande d'un jeu ou une opération, et
//     aucun message d'un jeu n'y mène (`horsJeu`) ;
//   - d'abord l'avertissement, qui reste à l'écran un temps avant que le bouton n'agisse (DELAI_LECTURE) : une
//     arnaque se joue vite, en dictant les gestes ; ce temps-là est celui où le joueur lit « personne ne doit te
//     demander cette clé ». L'heure est relue au toucher : un bouton réactivé à la main n'y change rien ;
//   - puis un geste NEUF de l'appareil (le client le demande ; la session d'une connexion précédente ne sert pas) ;
//   - la clé arrive cachée. Elle ne vit que dans `sortie.cle` et, quand le joueur touche « Afficher », dans sa case.
//     Elle n'est écrite ni au relevé, ni dans un stockage, ni vers le service ;
//   - elle s'efface seule : au bout de DELAI_EFFACEMENT, dès que la page passe en arrière-plan (le système en garde
//     alors une image), et dès qu'on quitte cet écran, de quelque façon que ce soit (`afficher` le fait).
// Après une sortie, l'appareil garde un rappel (une adresse, une date), que la carte du compte montre. Les autres
// appareils du joueur ne le savent pas : rien n'est dit au service dans ce lot.
const DELAI_LECTURE = 8000;        // millisecondes : l'avertissement reste au moins ce temps avant le geste
const DELAI_EFFACEMENT = 60000;    // millisecondes : la clé quitte l'écran d'elle-même
const BATTEMENT = 500;             // millisecondes : le rythme auquel l'écran relit l'heure
const horsJeu = () => !OUVERTE_PAR_UN_SITE && !lien && !venuDUnJeu && !mainRendue && !operation && !demandeJeu();
const etapeX = (id) => { for (const e of ETAPES_SORTIE) $(e).hidden = e !== id; $('b-x-annuler').hidden = id !== 'x-avant'; };
function dessinerRappel() {
  const n = fiche && fiche.garde && Array.isArray(rappels) ? rappels.find((x) => x.adresse === fiche.coffre.adresse) : null;
  ecrire('c-sortie', n ? t('x_note', { date: jour(n.le) }) : '');
  $('c-sortie').hidden = !n;
}
// Retenir une sortie. C'est ici qu'un second lot ajoutera la déclaration « clé sortie le … », signée par la clé du
// wallet et gardée par le service, pour que les autres appareils du joueur le sachent aussi (SORTIE-CLE.md).
async function retenirSortie(adresse, quand) {
  rappels = [{ adresse, le: quand }].concat((rappels || []).filter((x) => x.adresse !== adresse));
  try { rappels = await rappelSortie.garder(adresse, quand); } catch (_) { noter('[sortie] le rappel n\'a pas pu etre garde sur cet appareil'); }
}
// La case de la clé : vide tant que le joueur n'a pas touché « Afficher », et vidée dès qu'il la cache.
function dessinerCle() {
  const montree = !!(sortie && sortie.cle !== null && sortie.vue);
  $('x-valeur').textContent = montree ? sortie.cle : '';
  $('x-valeur').hidden = !montree;
  ecrire('t-x-pret-texte', t(montree ? 'x_montree_texte' : 'x_pret_texte'));   // affichée : « ne la montre à personne »
  ecrire('b-x-afficher', t(montree ? 'x_cacher' : 'x_afficher'));
}
// L'écran relit l'heure : le compte à rebours du bouton, puis l'effacement de la clé.
function dessinerSortie() {
  const s = sortie;
  if (!s) return;
  if (s.cle !== null) { if (Date.now() - s.obtenu >= DELAI_EFFACEMENT) finirSortie('x_efface', 'wait').catch(() => {}); return; }
  const reste = Math.ceil((DELAI_LECTURE - (Date.now() - s.ouvert)) / 1000);
  $('b-x-sortir').disabled = reste > 0;
  ecrire('b-x-sortir', reste > 0 ? t('x_patience', { n: reste }) : t('x_sortir'));
}
// L'EFFACEMENT DE LA CLÉ NE DÉPEND D'AUCUNE ACTION EN COURS : il se juge à chaque battement, même pendant qu'une copie
// attend le presse-papiers (réserve du contrôleur du 24/11/2026). Seul le compte à rebours du bouton attend son tour.
function battre(s) {
  s.minuterie = setTimeout(() => {
    if (sortie !== s) return;
    if (s.cle !== null && Date.now() - s.obtenu >= DELAI_EFFACEMENT) { finirSortie('x_efface', 'wait').catch(() => {}); return; }
    if (!occupe) dessinerSortie();
    if (sortie === s) battre(s);
  }, BATTEMENT);
}
// Quitter l'écran : la clé s'en va de la mémoire de la page et de sa case, la minuterie s'arrête.
function quitterSortie() {
  const s = sortie;
  sortie = null;
  if (s) {
    if (s.minuterie) clearTimeout(s.minuterie);
    if (s.cle !== null) noter('[sortie] la cle quitte l\'ecran et la memoire de la page');
    s.cle = null; s.vue = false;
  }
  $('x-valeur').textContent = ''; $('x-valeur').hidden = true;
  $('b-x-sortir').disabled = true;
}
async function finirSortie(cle, sorte) { quitterSortie(); await afficher(cle ? t(cle) : undefined, sorte); }
function ouvrirSortie() {
  if (!fiche || !fiche.garde || fiche.retire || !horsJeu()) return;
  quitterSortie();
  // Le wallet dont la clé va sortir : en court, puis en entier. Le joueur sait lequel, avant tout geste. Cette
  // adresse est FIGÉE ici, avec l'écran : c'est elle que le client compare au compte rangé juste avant le geste, au
  // compte que le service accepte, puis à la clé lue ; et la page la rejuge encore avant de garder la clé (réserve du
  // contrôleur du 25/11/2026 : une autre page de cet appareil pouvait ranger un autre compte pendant l'avertissement).
  sortie = { ouvert: Date.now(), adresse: fiche.coffre.adresse, cle: null, obtenu: 0, vue: false, demande: false, minuterie: null };
  $('x-adresse-courte').textContent = court(sortie.adresse);
  $('x-adresse').textContent = sortie.adresse;
  dire('s-sortie', '');
  etapeX('x-avant');
  dessinerCle();
  dessinerSortie();
  montrer('v-sortie');
  battre(sortie);
}
async function sortirLaCle() {
  const { tenu: s0, courant } = tenir(() => sortie, 'sortie');
  if (!s0 || s0.cle !== null) return;
  if (!horsJeu()) { await finirSortie('e_SortieRefusee', 'ko'); return; }
  // Le temps de lire n'est pas écoulé : rien n'est demandé à l'appareil.
  if (Date.now() - s0.ouvert < DELAI_LECTURE) { dessinerSortie(); dire('s-sortie', t('x_lis'), 'wait'); return; }
  dire('s-sortie', attenteCle(), 'wait');
  try {
    // `demande` : un geste ou une réponse du service sont attendus. Si la page passe en arrière-plan à ce moment-là,
    // cette sortie est abandonnée (voir `auDepartDeLaPage`) : la clé n'arrive jamais dans une page cachée.
    s0.demande = true;
    let r;
    try { r = await sansLiaison(() => c.sortirCle({ horsJeu, encoreVoulue: () => sortie === s0, adresseAttendue: s0.adresse })); } finally { s0.demande = false; }
    if (!courant()) return;   // l'écran a changé pendant l'attente : la clé reçue est lâchée ici, sans être montrée
    // La clé reçue doit être celle du wallet annoncé : sinon elle est lâchée, et la carte du compte rangé maintenant
    // se montre, avec une phrase qui le dit.
    if (!r || r.adresse !== s0.adresse) { r = null; noter('[sortie] la cle recue n\'est pas celle du wallet annonce : rien n\'est montre'); await finirSortie('e_SortieAutreWallet', 'ko'); return; }
    s0.cle = r.cle; s0.obtenu = Date.now(); s0.vue = false;
    noter('[sortie] cle du wallet sortie, cachee a l\'ecran (elle n\'est jamais ecrite dans ce releve)');
    await retenirSortie(r.adresse, r.quand);
    if (!courant()) return;
    dire('s-sortie', '');
    etapeX('x-cle');
    dessinerCle();
  } catch (e) {
    noter('[sortie] echec : ' + detail(e));
    if (!courant()) return;
    // La clé d'accès de cet appareil n'est plus reconnue (peut-être retirée depuis un autre) : sa carte le dit.
    if (e && ['PasskeyRefusee', 'AccesRetire', 'AccesNonReconnu'].includes(e.name)) { quitterSortie(); await afficher(); if (!(fiche && fiche.retire)) dire('s-coffre', expliquer(e), 'ko'); return; }
    if (e && e.name === 'SortieRefusee') { await finirSortie('e_SortieRefusee', 'ko'); return; }
    // Le compte de cet appareil n'est plus celui que l'avertissement nommait : l'avertissement se ferme, la carte du
    // compte rangé maintenant se montre (relue par `afficher`), et le joueur recommence s'il le veut.
    if (e && e.name === 'SortieAutreWallet') { await finirSortie('e_SortieAutreWallet', 'ko'); return; }
    // Le joueur a annulé le geste : ce n'est pas une panne, et rien n'est sorti. Le bouton reste.
    dire('s-sortie', expliquer(e), e && e.name === 'NotAllowedError' ? 'wait' : 'ko');
  }
}
// « Afficher » / « Cacher » : la clé n'entre dans sa case qu'à la demande, et en ressort dès qu'on la cache.
function basculerCle() {
  const s = sortie;
  if (!s || s.cle === null) return;
  if (Date.now() - s.obtenu >= DELAI_EFFACEMENT) { finirSortie('x_efface', 'wait').catch(() => {}); return; }
  s.vue = !s.vue;
  dessinerCle();
}
async function copierCle() {
  const { tenu: s0, courant } = tenir(() => sortie, 'sortie');
  if (!s0 || s0.cle === null) return;
  if (Date.now() - s0.obtenu >= DELAI_EFFACEMENT) { await finirSortie('x_efface', 'wait'); return; }
  try {
    await navigator.clipboard.writeText(s0.cle);
    if (!courant()) return;
    noter('[sortie] cle copiee par le joueur');
    dire('s-sortie', t('x_copiee'), 'wait');
  } catch (_) { if (!courant()) return; dire('s-sortie', t('x_copie_impossible'), 'wait'); }
}
// La page passe en arrière-plan (le joueur change d'application, ou verrouille son appareil) :
//   - avec la clé en main : elle s'efface tout de suite. Le système garde une image de l'écran à ce moment-là ;
//   - pendant que le geste ou la réponse du service sont attendus : LA SORTIE EN COURS EST ABANDONNÉE. Sans cela, la
//     clé arriverait dans une page cachée, et s'afficherait au retour sans nouveau geste (réserve du contrôleur du
//     24/11/2026). L'écran est quitté ici : le client, qui repose la question avant de lire la clé et avant de la
//     rendre, la lâche (`SortieAbandonnee`), et la suite de `sortirLaCle` ne retrouve plus son écran.
// Devant l'avertissement seul (ni demande, ni clé), rien ne change.
function auDepartDeLaPage() {
  if (!sortie) return;
  if (sortie.cle !== null) { noter('[sortie] la page passe en arriere-plan : la cle s\'efface'); finirSortie('x_efface', 'wait').catch(() => {}); return; }
  if (sortie.demande) { noter('[sortie] la page passe en arriere-plan pendant la demande : la sortie est abandonnee'); finirSortie('e_SortieAbandonnee', 'wait').catch(() => {}); }
}

// Les liens « Sortir ma clé » et « Mes clés d'accès » qui nomment un wallet d'un AUTRE compte de ce navigateur (dans la
// réserve) : la page ne change pas de compte pour un lien (choix du 26/11/2026). Un lien s'ouvre sans toucher sur la
// page, et n'importe quel site peut en écrire un : s'il suffisait à changer le compte ouvert, il le changerait aussi
// dans les autres onglets. La page garde donc le refus d'avant (rien ne s'ouvre), mais dit où est ce compte : la liste
// « Tes comptes », dépliée, où un toucher passe à lui ; le joueur rouvre ensuite le lien. Rend vrai si c'est le cas.
function lienPourUnAutreCompte(adresse, quoi) {
  if (!adresse || adresseDe(fiche) === adresse || !reserve.some((x) => adresseDe(x) === adresse)) return false;
  noter(quoi + ' le lien nomme un autre compte de ce navigateur : rien ne s\'ouvre, la liste des comptes est montree | adresse ' + courtReleve(adresse));
  if (fiche) { try { $('c-plus').open = true; } catch (_) { /* le joueur l'ouvrira */ } }
  dire(fiche ? 's-coffre' : 's-accueil', t('k_lien_autre', { adresse: court(adresse) }), 'wait');
  amener(fiche ? 's-coffre' : 's-accueil');
  return true;
}
// La page a été ouverte par le lien direct « Sortir ma clé » (`#sortir-ma-cle`, déjà retiré de l'adresse). Il mène à
// l'avertissement, rien de plus : le temps de lire, puis un geste neuf de l'appareil, comme depuis « Plus d'options ».
//   - dans une fenêtre ouverte par un autre site (un jeu, ou n'importe lequel) : rien ne s'ouvre, la page dit d'ouvrir
//     ce lien soi-même ; c'est la règle de toujours (`horsJeu`) ;
//   - sans compte sur cet appareil : l'accueil, et une phrase qui dit de se connecter d'abord ;
//   - le lien nomme un wallet, et ce n'est pas celui du compte de cet appareil : sa carte, et une phrase qui le dit.
//     Rien ne s'ouvre : la clé d'un autre wallet que celui que le jeu a relié ne se propose pas ;
//   - avec un compte pas encore sauvegardé : sa carte, et une phrase qui le dit. Un appareil retiré : sa carte le dit.
// Dans tous les cas où l'avertissement s'ouvre, il montre l'adresse du wallet dont la clé va sortir (`ouvrirSortie`).
async function ouvrirParLien() {
  if (!LIEN_SORTIE) return;
  noter('[sortie] page ouverte par le lien « sortir ma cle »' + (LIEN_SORTIE.adresse ? ' pour le wallet ' + LIEN_SORTIE.adresse : ', sans wallet nomme') + ' (fragment retire de l\'adresse)');
  if (OUVERTE_PAR_UN_SITE) { noter('[sortie] fenetre ouverte par un autre site : rien ne s\'ouvre'); dire(fiche ? 's-coffre' : 's-accueil', t('x_lien_fenetre'), 'wait'); return; }
  // Le wallet nommé est celui d'un autre compte de ce navigateur : rien ne s'ouvre, la page dit où il est.
  if (lienPourUnAutreCompte(LIEN_SORTIE.adresse, '[sortie]')) return;
  if (!fiche) { dire('s-accueil', t('x_lien_sans_compte'), 'wait'); return; }
  if (LIEN_SORTIE.adresse && LIEN_SORTIE.adresse !== fiche.coffre.adresse) { noter('[sortie] le lien vise un autre wallet que celui de cet appareil : rien ne s\'ouvre'); dire('s-coffre', t('x_lien_autre_wallet'), 'ko'); return; }
  if (fiche.retire) return;
  if (!fiche.garde) { dire('s-coffre', t('x_lien_pas_sauve'), 'wait'); return; }
  if (occupe || !horsJeu()) return;
  noter('[sortie] l\'avertissement s\'ouvre directement');
  ouvrirSortie();
}

// La page a été ouverte par le lien direct « Mes clés d'accès » (`#mes-cles`, déjà retiré de l'adresse). Il mène à la
// liste, rien de plus, exactement comme le bouton de « Plus d'options » : aucune demande à l'appareil ni au service ;
// la liste est celle de la dernière connexion de cet appareil (« Mettre la liste à jour » la rafraîchit, un geste) ;
// retirer une clé demande toujours deux touchers et un geste ; la clé en main ici et la seule clé du compte n'ont pas
// de bouton « Retirer », et le service les refuse de toute façon (`AccesEnCours`, `DernierAcces`).
//   - dans une fenêtre ouverte par un autre site (un jeu, ou n'importe lequel) : rien ne s'ouvre, la page dit d'ouvrir
//     ce lien soi-même. La même règle que pour « Sortir ma clé » : un site qui ouvre lui-même cette page sur cet
//     écran garde un lien vers sa fenêtre (il peut la mener ailleurs pendant que le joueur lit). La règle porte sur le
//     lien, pas sur l'écran : le bouton de « Plus d'options » reste offert dans une telle fenêtre tant qu'aucun jeu n'y
//     demande rien, comme avant ;
//   - sans compte sur cet appareil : l'accueil, et une phrase qui dit de se connecter d'abord ; la liste s'ouvre juste
//     après la connexion (`clesApresLaConnexion`), si c'est le wallet nommé. « Sortir ma clé » ne fait pas ce second
//     pas : là, ouvrir l'avertissement d'office après la connexion abrégerait le chemin vers la clé ; ici, la liste
//     n'engage rien ;
//   - le lien nomme un wallet, et ce n'est pas celui du compte de cet appareil : sa carte, et une phrase qui le dit.
//     Rien ne s'ouvre : la liste d'un autre compte que celui que le jeu a relié ne se propose pas. La comparaison se
//     refait sur la liste elle-même, une fois lue (`ouvrirAppareils` reçoit le wallet nommé) : un autre onglet a pu
//     changer de compte pendant cette lecture ;
//   - avec un compte pas encore sauvegardé (ou pas encore enregistré sur cet appareil) : sa carte, et une phrase qui
//     dit que la liste s'affichera une fois le compte prêt ici. Un appareil retiré : sa carte le dit.
async function ouvrirClesParLien() {
  if (!LIEN_CLES) return;
  noter('[appareils] page ouverte par le lien « mes cles d\'acces »' + (LIEN_CLES.adresse ? ' pour le wallet ' + LIEN_CLES.adresse : ', sans wallet nomme') + ' (fragment retire de l\'adresse)');
  if (OUVERTE_PAR_UN_SITE) { noter('[appareils] fenetre ouverte par un autre site : rien ne s\'ouvre'); dire(fiche ? 's-coffre' : 's-accueil', t('d_lien_fenetre'), 'wait'); return; }
  if (lienPourUnAutreCompte(LIEN_CLES.adresse, '[appareils]')) return;
  if (!fiche) { clesApresConnexion = { adresse: LIEN_CLES.adresse }; dire('s-accueil', t('d_lien_sans_compte'), 'wait'); return; }
  if (LIEN_CLES.adresse && LIEN_CLES.adresse !== fiche.coffre.adresse) { noter('[appareils] le lien vise un autre wallet que celui de cet appareil : rien ne s\'ouvre'); dire('s-coffre', t('d_lien_autre_compte'), 'ko'); return; }
  if (fiche.retire) return;
  if (!fiche.garde) { dire('s-coffre', t('d_lien_pas_sauve'), 'wait'); return; }
  if (!horsJeu()) return;
  noter('[appareils] la liste s\'ouvre directement');
  await seul(() => ouvrirAppareils(null, LIEN_CLES.adresse))();
}
// Juste après « Se connecter », sur un appareil où le lien « Mes clés d'accès » est arrivé sans compte : le compte
// qui vient d'arriver est-il celui que le lien nomme ? Si oui (ou si le lien n'en nomme aucun), la liste ; sinon,
// rien ne s'ouvre et la carte du compte le dit. Le compte connecté reste sur l'appareil : c'est le joueur qui l'a choisi.
async function clesApresLaConnexion(l) {
  if (!fiche) return;
  if (l.adresse && l.adresse !== fiche.coffre.adresse) { noter('[appareils] connecte a un autre wallet que celui du lien : rien ne s\'ouvre'); dire('s-coffre', t('d_lien_autre_compte'), 'ko'); return; }
  if (fiche.retire || !fiche.garde || !horsJeu()) return;
  noter('[appareils] connecte apres le lien « mes cles d\'acces » : la liste s\'ouvre');
  await ouvrirAppareils(null, l.adresse);
}

// Le relevé d'essai se copie : ses deux messages restent en français, comme lui.
async function copier() {
  try { await navigator.clipboard.writeText(texteResultat()); dire('s-resultat', 'Copié.', 'ok'); }
  catch (_) { $('resultat').select(); dire('s-resultat', 'Sélectionné : copie-le à la main.', 'wait'); }
}

// La page ne peut pas servir ici : elle le dit dans la langue du joueur ; le relevé, lui, le note en français.
function bloquer(cle) { ecran++; finirAttente(); for (const v of VUES) $(v).hidden = true; ecrire('blocage', t(cle)); $('blocage').hidden = false; noter('[page] bloquee : ' + texte('fr', cle, null, false)); }
poserLesTextes();
for (const l of Object.keys(LANGUES)) $('b-langue-' + l).addEventListener('click', () => changerLangue(l));
$('b-copier').addEventListener('click', copier);
$('b-code').addEventListener('click', validerCode);
if (window.top !== window.self) bloquer('bloc_cadre');
else if (!window.isSecureContext || !window.PublicKeyCredential || !window.crypto || !crypto.subtle || !window.indexedDB) bloquer('bloc_navigateur');
else {
  $('b-creer').addEventListener('click', seul(creer));
  $('b-connecter').addEventListener('click', seul(connecter));
  // Le premier écran : « S'inscrire » ouvre l'entrée ; « ‹ Retour » y ramène, et efface ce qui était commencé (un code
  // déjà parti expire seul, dans dix minutes).
  $('b-sinscrire').addEventListener('click', libre(() => {
    inscription = true; dire('s-accueil', ''); rafraichirAccueil();
    const e = $('email'); if (!$('z-identite').hidden && e && typeof e.focus === 'function') e.focus();
  }));
  $('b-retour-accueil').addEventListener('click', libre(() => {
    inscription = false; emailOuvert = false; emailCreation = null; emailConnexion = null;
    $('z-code').hidden = true; $('code-email').value = ''; $('b-envoyer-code').className = '';
    dire('s-accueil', ''); rafraichirAccueil();
  }));
  $('b-reconnecter').addEventListener('click', seul(connecter));
  $('b-renvoyer').addEventListener('click', seul(renvoyer));
  $('b-deja-creation').addEventListener('click', seul(connecterCreation));
  $('b-cle-creation').addEventListener('click', seul(connecterCreation));
  $('b-recommencer-inscription').addEventListener('click', seul(recommencerInscription));
  $('b-doublon').addEventListener('click', seul(retirerDoublon));
  $('b-copier-adresse').addEventListener('click', libre(copierAdresse));
  $('b-ouvrir').addEventListener('click', seul(ouvrir));
  $('b-oublier').addEventListener('click', seul(oublier));
  // Plusieurs comptes sur cet appareil : passer à l'un d'eux (la ligne touchée), ou en ajouter un.
  for (let i = 1; i <= COMPTES_MAX; i++) { $('b-k-' + i).addEventListener('click', seul(() => passerA(comptesMontres[i - 1]))); $('b-kc-' + i).addEventListener('click', seul(() => passerA(comptesMontres[i - 1]))); }
  $('b-ajouter-compte').addEventListener('click', seul(ajouterUnCompte));
  $('b-jeu-changer').addEventListener('click', seul(changerPourLeJeu));
  $('b-jeu-autre-compte').addEventListener('click', seul(autreComptePourLeJeu));
  $('b-jeu-autre').addEventListener('click', seul(autreAppareilPourLeJeu));
  $('b-op-changer').addEventListener('click', seulOperationSansLecture(changerPourOperation));
  $('b-jeu').addEventListener('click', seul(() => entrerDansLeJeu()));
  $('b-jeu-refus').addEventListener('click', seul(async () => pasMaintenant()));
  // Le chemin unique.
  $('b-s-code').addEventListener('click', seul(simpleCode));
  $('b-s-valider').addEventListener('click', seul(simpleValider));
  $('b-s-pas-moi').addEventListener('click', libre(simplePasMoi));
  $('b-s-renvoyer').addEventListener('click', seul(simpleRenvoyer));
  $('b-s-google').addEventListener('click', seul(simpleGoogle));
  $('b-s-cle').addEventListener('click', seul(() => simpleDecider(false)));
  $('b-s-connecter').addEventListener('click', seul(simpleSeConnecter));
  $('b-s-refus').addEventListener('click', seul(simpleRefus));
  $('b-s-deja').addEventListener('click', libre(simpleBasculer));
  $('b-s-retour').addEventListener('click', () => revenirAuJeu('s-simple'));
  $('b-op-retour').addEventListener('click', () => revenirAuJeu('s-operation'));
  $('b-jeu-retour').addEventListener('click', () => revenirAuJeu('s-jeu'));
  for (const p of Object.keys(NOMS_PORTES)) $(BOUTONS_ADRESSE[p]).addEventListener('click', seul(() => partirPourAdresse(p)));
  $('b-ja-code').addEventListener('click', seul(codeAdresseJeu));
  $('b-ja-valider').addEventListener('click', seul(validerAdresseJeu));
  $('b-ja-refuser').addEventListener('click', seul(async () => refuserAdresseJeu()));
  $('b-ja-autre-adresse').addEventListener('click', seul(autreAdressePourLeJeu));
  $('b-op-confirmer').addEventListener('click', seulOperation(confirmerOperation));
  $('b-op-refuser').addEventListener('click', seulOperationSansLecture(async () => refuserOperation()));
  $('b-op-connecter').addEventListener('click', seulOperationSansLecture(connecterPourOperation));
  $('b-op-ajouter').addEventListener('click', seulOperationSansLecture(ajouterPourOperation));
  $('b-op-plus-tard').addEventListener('click', seulOperationSansLecture(plusTardPourOperation));
  $('b-jap-ajouter').addEventListener('click', seul(ajouterDepuisLeJeu));
  $('b-jap-plus-tard').addEventListener('click', seul(plusTardDepuisLeJeu));
  $('b-mission').addEventListener('click', libre(ouvrirMission));
  $('b-m-voir').addEventListener('click', seul(voirMots));
  $('b-m-note').addEventListener('click', libre(lancerCartes));
  $('b-m-revoir').addEventListener('click', libre(montrerMots));
  $('b-m-retirer').addEventListener('click', libre(retirer));
  $('b-m-valider').addEventListener('click', seul(validerMission));
  $('b-m-annuler').addEventListener('click', seul(annulerMission));
  $('b-ajouter').addEventListener('click', seul(ajouterAppareil));
  $('b-adresses').addEventListener('click', libre(ouvrirAdressesDuCompte));
  $('b-appareils').addEventListener('click', seul(() => ouvrirAppareils()));
  $('b-ancien').addEventListener('click', seul(retirerAncien));
  for (let i = 1; i <= LIGNES; i++) $('b-d-retirer-' + i).addEventListener('click', seul(() => retirerLigne(i)));
  $('b-d-terminer').addEventListener('click', seul(terminerRetrait));
  $('b-d-annuler').addEventListener('click', libre(annulerRetrait));
  $('b-d-actualiser').addEventListener('click', seul(actualiserAppareils));
  $('b-d-fermer').addEventListener('click', seul(fermerAppareils));
  $('b-sortie').addEventListener('click', libre(ouvrirSortie));
  $('b-x-sortir').addEventListener('click', seul(sortirLaCle));
  $('b-x-afficher').addEventListener('click', libre(basculerCle));
  // « Copier » ne tient pas la page occupée pendant que le presse-papiers répond : « Cacher », « J'ai fini » et
  // l'effacement n'attendent pas cette réponse (réserve du contrôleur du 24/11/2026).
  $('b-x-copier').addEventListener('click', libre(() => { copierCle().catch(() => {}); }));
  // « J'ai fini » et « Annuler » n'agissent que depuis cet écran : touchés d'ailleurs, ils ne changent rien.
  $('b-x-fini').addEventListener('click', seul(async () => { if (sortie && sortie.cle !== null) await finirSortie('x_termine', 'ok'); }));
  $('b-x-annuler').addEventListener('click', seul(async () => { if (sortie && sortie.cle === null) await finirSortie(); }));
  // La clé ne reste pas à l'écran quand la page passe en arrière-plan, ou qu'on la quitte.
  window.addEventListener('pagehide', auDepartDeLaPage);
  if (typeof document.addEventListener === 'function') document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') auDepartDeLaPage(); });
  $('b-a-changer-1').addEventListener('click', libre(() => choisirRang(1)));
  $('b-a-regler-2').addEventListener('click', libre(() => choisirRang(2)));
  $('b-a-retirer-2').addEventListener('click', seul(retirerSeconde));
  $('b-a-terminer').addEventListener('click', seul(terminerReglage));
  $('b-a-code').addEventListener('click', seul(codeAdresse));
  $('b-a-enregistrer').addEventListener('click', seul(enregistrerAdresse));
  $('b-a-retour').addEventListener('click', libre(() => ouvrirAdresses()));
  $('b-a-fermer').addEventListener('click', seul(fermerAdresses));
  $('b-m-code').addEventListener('click', seul(codeMission));
  $('b-m-finir').addEventListener('click', seul(finirMission));
  $('b-retrouver').addEventListener('click', libre(() => { if (!fiche) ouvrirRetrouver(); }));   // un compte est déjà ici : rien à retrouver
  $('b-r-code').addEventListener('click', seul(codeRetrouver));
  $('b-r-valider').addEventListener('click', seul(validerRetrouver));
  $('b-r-retrouver').addEventListener('click', seul(retrouver));
  $('b-r-aide').addEventListener('click', libre(aideRetrouver));
  $('b-r-garder').addEventListener('click', seul(garderIci));
  $('b-r-annuler').addEventListener('click', seul(annulerRetrouver));
  for (let i = 0; i < 12; i++) $('m-carte-' + (i + 1)).addEventListener('click', () => toucher(i));
  $('b-envoyer-code').addEventListener('click', seul(envoyerCode));
  $('b-valider-code').addEventListener('click', seul(validerLeCode));
  for (const p of Object.keys(NOMS_PORTES)) $(BOUTONS_PORTES[p]).addEventListener('click', seul(() => partirPar(p)));
  $('b-wallet').addEventListener('click', seul(async () => choisirWallet()));
  $('b-porte-email').addEventListener('click', libre(() => { emailOuvert = true; rafraichirAccueil(); dire('s-accueil', ''); const e = $('email'); if (e && typeof e.focus === 'function') e.focus(); }));
  // Ouverte par un autre site, dans sa propre fenêtre : on n'écoute que les jeux enregistrés.
  if (window.opener && REGLAGES.jeux && Object.keys(REGLAGES.jeux).length) {
    lien = lienJeu({ fenetre: window, ouvreur: window.opener, jeux: REGLAGES.jeux, noter,
      surDemande: demandeArrivee,
      surOperation: operationArrivee,
      surAccuse: choixRecu,
      surRetrait: (d) => { ecran++; finirAttente(); if (d && d.genre === 'operation') { operationRetiree(d); return; }
        if (simple && simple.d === d) {
          const tentative = simple;
          quitterSimple();
          // Une création déjà en cours remet elle-même le compte de côté en cas d’arrêt.
          if (!occupe && tentative.deCote) void remettreDeCote(tentative);
        }
        // La connexion tenue se referme, sauf pendant un ajout déjà engagé : il va jusqu'au bout (l'accès ajouté reste),
        // et aucune preuve ne partira (`rendreAuJeuTenue`).
        if (tenue && tenue.d === d && !tenue.enCours) { tenue.main.fermer(); tenue = null; } $('z-jeu-appareil').hidden = true;
        $('v-jeu').hidden = false; $('b-jeu').hidden = true; $('b-jeu-refus').hidden = true; $('b-jeu-changer').hidden = true; $('b-jeu-autre').hidden = true; $('b-jeu-autre-compte').hidden = true;
        if (adresseJeu?.autreCle) {
          adresseConfirmee = null;
          c.oublierIdentite();
        }
        cacherAdresseJeu();
        ecrire('jeu-texte', '');
        dire('s-jeu', t(d && d.expiree ? 'j_expire' : 'j_retire'), 'wait');
        montrerRetour('b-jeu-retour');
        // La carte du compte avait laissé la place à celle du jeu : elle revient, sous le message.
        if (fiche && !mainRendue && VUES.every((v) => $(v).hidden)) $('v-coffre').hidden = false; } });
    // Le nom que le kit d'un jeu donne à cette fenêtre : une aide d'affichage, rien de plus (voir `commencerAttente`).
    let nommee = false;
    try { nommee = typeof window.name === 'string' && window.name.startsWith('coffre-'); } catch (_) { nommee = false; }
    if (nommee) commencerAttente();
    lien.annoncer();
    // Au retour d'arrière-plan, l'heure est relue : les minuteurs y dorment, et une demande qui a dépassé sa durée
    // doit le dire tout de suite, avant que le joueur ne touche un bouton pour rien.
    const auRetour = () => { lien.relire(); };
    window.addEventListener('pageshow', auRetour);
    window.addEventListener('focus', auRetour);
    if (typeof document.addEventListener === 'function') document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') auRetour(); });
  }
  crypto.subtle.generateKey({ name: 'Ed25519' }, false, ['sign', 'verify']).then(async () => { await afficher(); await retourDePorte(); await ouvrirParLien(); await ouvrirClesParLien(); }, () => bloquer('bloc_signatures'));
}

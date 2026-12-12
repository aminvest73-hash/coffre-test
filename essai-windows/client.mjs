// Ce que fait la page, sans l'écran : créer un coffre et le confier au serveur, se connecter, et n'accepter
// ce que rend le serveur qu'après l'avoir réellement ouvert. Il ne dépend ni de l'écran ni du navigateur :
// on lui fournit l'accès au serveur, à l'appareil (les passkeys) et au stockage local.
//
//   api(chemin, objet)   -> la réponse du serveur, ou lève un refus
//   appareil.creer / appareil.demander   -> comme navigator.credentials.create / get, avec leur partie publicKey
//   stock.lire() / inscrire(fiche) / remplacer(ancienne, fiche) / effacer(ancienne)
//   reglages : { origine, rpId, environnement, projet, langue }   -> ce que la page sait d'elle-même
//              `identite: 'email'` si le service demande de dire qui on est avant de créer ;
//              `recuperation: 'email'` si un coffre se retrouve sans appareil, avec les 12 mots et un code reçu ;
//              `systeme: 'Windows'` si l'appareil est sous Windows (la forme d'une demande de clé en dépend) ;
//              `portes: ['google', …]` si le joueur peut dire qui il est par une autre porte que l'e-mail, et
//              `adresseIdentite`, l'origine où le service sert ces portes ;
//              `emetteur` : l'origine du service, quand des jeux reçoivent de lui une identité (à défaut :
//              `adresseIdentite`). C'est elle que la clé du wallet engage dans la preuve de connexion version 2 ;
//   rangement.lire() / garder(objet) / effacer()   -> un petit rangement propre à CETTE fenêtre (le stockage de session
//              de la page), pour la tentative en cours par une autre porte. Sans lui, aucune porte n'est proposée.
//              (et `horloge`, pour les essais seulement : l'heure de l'appareil, en secondes)
//
// Règle : tout ce que rend le serveur est un candidat. La copie de l'appareil n'est remplacée qu'après les
// contrôles, l'ouverture réelle et la preuve locale.

import * as K from './contrat.mjs';
import * as N from './noyau.mjs';
import * as O from './operation.mjs';

const te = new TextEncoder();
const refuser = (nom, detail) => { throw new K.Refus(nom, detail); };
const octets = (x) => new Uint8Array(x);
const ALGORITHMES = { [-7]: 'ES256', [-257]: 'RS256' };

// Ce qui part au serveur d'une réponse de passkey. Les résultats d'extension n'y sont jamais :
// c'est là que se trouve la sortie qui ouvre le coffre.
const pourCreation = (c) => {
  const id = K.b64u(octets(c.rawId));
  return { id, rawId: id, type: 'public-key', response: { clientDataJSON: K.b64u(octets(c.response.clientDataJSON)), attestationObject: K.b64u(octets(c.response.attestationObject)) } };
};
const pourConnexion = (a) => {
  const id = K.b64u(octets(a.rawId));
  return { id, rawId: id, type: 'public-key', response: { clientDataJSON: K.b64u(octets(a.response.clientDataJSON)),
    authenticatorData: K.b64u(octets(a.response.authenticatorData)), signature: K.b64u(octets(a.response.signature)), userHandle: K.b64u(octets(a.response.userHandle || new ArrayBuffer(0))) } };
};
// Les drapeaux d'une réponse de passkey (un octet), ou null s'ils sont illisibles.
function drapeauxDe(reponse) {
  const r = reponse.response || {};
  const d = r.authenticatorData || (r.getAuthenticatorData ? r.getAuthenticatorData() : null);
  if (!d || d.byteLength < 37) return null;
  return octets(d)[32];
}
// L'appareil doit avoir vérifié la personne : on le relit dans sa réponse. Oui, non, ou illisible.
function personneVerifiee(reponse) {
  const d = drapeauxDe(reponse);
  return d === null ? null : (d & 0x04) !== 0;
}
// La clé est-elle « synchronisable » : rangée dans un gestionnaire de clés (celui de Google, d'Apple, de Microsoft…)
// et non dans le seul appareil. Oui, non, ou illisible.
function synchronisable(reponse) {
  const d = drapeauxDe(reponse);
  return d === null ? null : (d & 0x08) !== 0;
}
function sortiePrf(reponse) {
  const ext = reponse.getClientExtensionResults ? reponse.getClientExtensionResults() : {};
  const s = ext && ext.prf && ext.prf.results && ext.prf.results.first;
  return s && s.byteLength === 32 ? octets(s) : null;
}

// ---------- LA POIGNÉE (11/12/2026 ; service de la branche windows-poignee-service, f35c7ea ; contrat.mjs,
// `poigneeDuDefi`). Une clé ajoutée sous Windows est créée sous un identifiant d'utilisateur à elle (32 octets, 43
// caractères), pas sous le numéro du compte (16 octets, 22 caractères) : le gestionnaire de Google, qui garde une clé
// par site et par identifiant, ne peut donc pas écraser l'ancienne. Sa réponse (`userHandle`) porte alors la poignée.
// Le compte d'une connexion se lit donc ainsi, SUR TOUS LES APPAREILS (une clé à poignée créée sous Windows peut être
// synchronisée ailleurs par Google) :
//   - une clé sans poignée : son identifiant d'utilisateur, EXACTEMENT comme avant ; si le service rend un compte
//     (`rendu.compte`), ce doit être celui-là ;
//   - une clé à poignée : le compte que rend le service, sous la forme d'un numéro de compte. Il n'est cru qu'avec le
//     reste : `accepter` exige ensuite que l'état SIGNÉ PAR LA CLÉ DU WALLET nomme ce compte et contienne la clé qui
//     vient de répondre, et que la copie de l'appareil, s'il y en a une, soit de ce compte.
// Le userHandle n'est jamais pris pour un compte quand il a la forme d'une poignée.
const FORME_POIGNEE = /^[A-Za-z0-9_-]{43}$/, FORME_COMPTE = /^[A-Za-z0-9_-]{22}$/;
const deLongueur = (x, n) => { try { K.deB64u(x, n); return true; } catch (_) { return false; } };
const estPoignee = (x) => typeof x === 'string' && FORME_POIGNEE.test(x) && deLongueur(x, 32);
const estCompte = (x) => typeof x === 'string' && FORME_COMPTE.test(x) && deLongueur(x, 16);
function compteDeLaConnexion(rendu, userHandle) {
  if (!estPoignee(userHandle)) {
    if (rendu && rendu.compte !== undefined && rendu.compte !== userHandle) refuser('CandidatRefuse', 'compte');
    return { compte: userHandle, poignee: null };
  }
  if (!rendu || !estCompte(rendu.compte)) refuser('CandidatRefuse', 'compte');
  return { compte: rendu.compte, poignee: userHandle };
}

// Pour le relevé de l'essai : quelle passkey a répondu, depuis quel appareil, et où la clé est rangée.
// Purement descriptif. Rien de secret, rien n'en part au serveur, et aucune décision n'en dépend.
async function decrire(reponse) {
  try {
    const r = reponse.response || {};
    const brut = r.authenticatorData || (r.getAuthenticatorData ? r.getAuthenticatorData() : null);
    const d = brut ? octets(brut) : new Uint8Array(0);
    const drapeaux = d.length >= 37 ? d[32] : null;
    const lieu = { platform: 'cet appareil', 'cross-platform': 'un autre appareil ou une cle externe' }[reponse.authenticatorAttachment] || 'non dit par le navigateur';
    const lignes = ['passkey ' + await N.numeroDePasskey(K.b64u(octets(reponse.rawId))), 'reponse de : ' + lieu];
    if (drapeaux !== null) lignes.push('cle synchronisable ' + (drapeaux & 0x08 ? 'oui' : 'non') + ', sauvegardee ' + (drapeaux & 0x10 ? 'oui' : 'non'));
    const transports = r.getTransports ? Array.from(r.getTransports() || []) : [];
    if (transports.length) lignes.push('transports ' + transports.map((t) => String(t).replace(/[^a-z-]/g, '')).join(','));
    if (drapeaux !== null && (drapeaux & 0x40) && d.length >= 53) {
      const h = K.hex(d.slice(37, 53));
      lignes.push('fournisseur ' + (/^0+$/.test(h) ? 'non communique' : [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20)].join('-')));
    }
    return lignes.join(' | ');
  } catch (_) { return 'passkey : description impossible'; }
}

export function client({ api, appareil, stock, reglages, noter, rangement }) {
  const dire = noter || (() => {});
  const extensionPrf = { prf: { eval: { first: N.ENTREE_PRF } } };
  const maintenant = () => (reglages.horloge ? reglages.horloge() : Math.floor(Date.now() / 1000));
  // Quand le service demande au joueur de dire qui il est : la preuve d'identité reçue après le code. Elle ne sert
  // qu'à réserver une inscription, une seule, et ne quitte pas la mémoire de la page. Elle y reste jusqu'à ce que
  // le coffre soit rangé sur l'appareil : si la réponse à la réservation se perd, la redemander rend la même.
  const parEmail = reglages.identite === 'email';
  // Les autres portes d'identité (Google, Discord…). Dès qu'il y en a une, le service n'ouvre aucune inscription sans
  // preuve d'identité : la page n'en demande donc pas sans.
  const portes = Array.isArray(reglages.portes) ? reglages.portes.filter((p) => typeof p === 'string' && /^[a-z][a-z0-9]{1,15}$/.test(p)) : [];
  const identiteExigee = parEmail || portes.length > 0;
  const avecRecuperation = reglages.recuperation === 'email';
  // La réponse n'est pas arrivée, ou le serveur a eu une panne en cours de route (« Erreur ») : on ne sait pas si
  // l'écriture a eu lieu. La demande exacte est alors gardée, pour repartir telle quelle : jamais jetée, jamais refaite.
  const coupure = (e) => !!e && ['ReseauCoupe', 'Indisponible', 'Erreur'].includes(e.name);
  // Signer une opération, entrer dans un jeu sans identité, sortir sa clé : quand le service ne répond pas, ou refuse
  // pour une raison qui ne dit rien de ce compte ni de cette clé, la copie de l'appareil suffit, comme sans réseau. Ces
  // raisons : il est plein (« Complet »), il limite cette source (« TropDeDemandes »), il est fermé pour une
  // restauration (« Restauration »), il a eu une panne (« Erreur »), il est indisponible (« Indisponible »). Sans cela,
  // une seule machine qui remplit ses défis bloquait aussi ce que l'appareil sait faire seul (relecture de Fable du
  // 02/12/2026, défaut 2). Un service hostile pouvait déjà répondre « Indisponible » : rien de neuf n'est ouvert.
  // Restent refusés : une copie dont le service a dit ne plus reconnaître la clé (`retire`, relu au moment du repli), et
  // tout refus qui parle de la clé ou du compte (PasskeyRefusee, AccesRetire…), qui arrête tout.
  const PANNES_DU_SERVICE = ['ReseauCoupe', 'Indisponible', 'Complet', 'TropDeDemandes', 'Restauration', 'Erreur'];
  const serviceEnPanne = (e) => !!e && PANNES_DU_SERVICE.includes(e.name);
  let preuveIdentite = null;
  // Le secret de la réservation (service de la branche defaut-13, b5b5181). Quand la réponse qui donne la preuve
  // d'identité l'annonce (`reservation: 'secret'`), et seulement alors (un service d'avant refuse un champ en trop), la
  // page tire 32 octets au hasard (base64url, 43 caractères) et les envoie à `/reserver` puis à `/creer`. Le même secret
  // pour une reprise de `/reserver` (la réponse perdue) et pour un renvoi de `/creer` : il va dans l'envoi de la création
  // rangé avec la fiche sur l'appareil, et part avec lui quand le compte est gardé. La base du service n'en garde qu'une
  // empreinte : qui la lit ne peut ni créer le compte réservé, ni reprendre la réservation. Jamais dans une adresse ni
  // le relevé. `secretAnnonce` : la preuve en mémoire est venue avec l'annonce ; `secretReservation` : { preuve, secret },
  // tiré pour cette preuve-là, oublié avec elle.
  let secretAnnonce = false;
  let secretReservation = null;
  const secretPourLaPreuve = () => {
    if (!secretAnnonce || !preuveIdentite) return null;
    if (!secretReservation || secretReservation.preuve !== preuveIdentite) secretReservation = { preuve: preuveIdentite, secret: K.b64u(N.hasard(32)) };
    return secretReservation.secret;
  };
  // Une réservation obtenue et pas encore utilisée : si le joueur annule son geste puis recommence, elle ressert
  // tant qu'il lui reste au moins une minute. Il n'a donc pas à redemander un code pour un Face ID annulé.
  let reservation = null;
  // Le message du code s'écrit dans la langue de la page. Le français est la langue par défaut du service : il n'est
  // pas envoyé. Une page française parle donc aussi à un service d'avant ce champ ; une page anglaise, non (le
  // service d'avant refuse un champ qu'il ne connaît pas) : le service se publie avant la page.
  // Les tentatives des derniers codes demandés. Un service qui limite par source rend une tentative avec
  // `/identite/code` (32 octets au hasard, en base64url), que le code parte ou non ; la page la renvoie telle quelle avec
  // le code (`/identite/verifier`) : les essais sont alors à elle seule, et aucune autre demande ne remplace son code
  // (relecture de Fable du 02/12/2026, défaut 3). Tous les écrans qui valident un code passent par ici (inscription,
  // adresse pour un jeu, mission, adresse de secours, récupération, chemin unique).
  // Un renvoi peut ne faire partir aucun e-mail (la fenêtre ou la réserve des envois est épuisée) : le service répond
  // pareil, sans le dire, avec une tentative qui n'a aucun code. Le code que le joueur a reçu est alors celui d'une
  // tentative d'avant (Neo, 03/12/2026 : avec la seule dernière, il était refusé et le joueur restait bloqué). La page
  // garde donc, pour l'adresse demandée, les tentatives encore valides : dix minutes chacune depuis sa réception (la vie
  // d'un code), trois au plus, les plus récentes (la page ne fait pas plus de trois demandes par adresse sur une
  // demi-heure : elle les garde donc toutes). À la validation, elle envoie la plus récente ; sur `CodeRefuse`, la
  // précédente encore valide, puis la suivante, puis la forme sans tentative (le dernier code parti pour l'adresse :
  // un onglet rechargé n'a plus ses tentatives) ; elle s'arrête au premier succès, et tout autre refus arrête tout. Chaque
  // tentative a ses propres essais ; une tentative sans code ne prend aucun essai. Un mauvais code : chacune refuse, et
  // le joueur lit le refus ordinaire.
  // En mémoire seulement : ni rangement de l'appareil, ni rangement de la fenêtre, ni relevé ; rien d'autre que ces
  // demandes ne les voit. Elles vont avec l'adresse demandée telle que la page l'a donnée, et sont oubliées quand elles
  // ont dix minutes (donc rien n'est gardé une demi-heure), quand un code est demandé ou validé pour une autre adresse,
  // quand un code est accepté, et quand le joueur quitte ce compte. Un service d'avant ce champ n'en rend pas : la page
  // envoie alors `{ email, code }`, comme avant, et un service qui la connaît accepte aussi cette forme. Une réponse qui
  // n'en porte pas efface celles d'avant ; une demande refusée (rien de reçu) ne les change pas.
  const VIE_TENTATIVE_CODE = 600;    // secondes : la vie d'un code, depuis la réception de sa tentative
  const TENTATIVES_GARDEES = 3;
  // L'adresse comme le service la range avant d'en tirer le sujet (serveur.mjs, `adresseEmail` : `trim()` puis
  // `toLowerCase()`, la même règle, rien d'autre) : les tentatives et les bornes des demandes vont avec ELLE, pas avec
  // l'écriture du joueur. « Lea@… » puis « lea@… » sont la même adresse pour le service, donc ici aussi (le contrôleur,
  // 03/12/2026). La demande, elle, part telle qu'écrite : le service la met en forme lui-même.
  const adresseDuService = (email) => String(email).trim().toLowerCase();
  let tentativesCode = null;         // { email (mise en forme), liste: [{ tentative, jusqua }], de la plus ancienne à la plus récente }
  const tentativesValides = (email) => {
    if (!tentativesCode || tentativesCode.email !== adresseDuService(email)) return [];
    tentativesCode.liste = tentativesCode.liste.filter((x) => maintenant() < x.jusqua);
    return tentativesCode.liste.slice();
  };
  // La page ne redemande pas un code inutilement (essai du titulaire du 03/12/2026 : une dizaine de touchers, trois
  // e-mails, puis sept tentatives sans code, et le dernier code reçu refusé). Pour une même adresse, depuis cette page :
  // quarante secondes au moins entre deux demandes (décision du titulaire du 03/12/2026 : « un tempo de 40 sec » ; le
  // bouton dit le temps qui reste, `delaiCode`), et trois demandes au plus sur une demi-heure (la borne du service par
  // source et par adresse : au-delà, il rend des tentatives sans code). Au-delà, rien ne part : le refus `CodeDejaParti`
  // porte `attente`, les secondes avant la prochaine demande permise (la page dit les minutes), et `valide` : une demande
  // est partie d'ici depuis moins de dix minutes, son code peut encore servir (la vie d'un code n'est pas l'attente avant
  // le prochain envoi). Une seule demande à la fois par adresse : tant que la réponse du service n'est pas arrivée, rien
  // d'autre ne part pour elle. Une demande compte dès qu'elle part, sauf si aucune réponse n'est arrivée (une coupure du
  // réseau : le joueur peut réessayer tout de suite).
  // En mémoire seulement : un rechargement de la page remet à zéro, et le service tient la vraie limite. L'adresse compte
  // mise en forme comme le fait le service (`adresseDuService`). L'heure est celle de la page qui ne recule pas
  // (`performance.now`), ou l'horloge des réglages quand elle est donnée.
  const DEMANDES_CODE = 3, FENETRE_DEMANDES = 1800, ECART_DEMANDES = 40;   // secondes
  const demandesCode = new Map();   // adresse -> instants des demandes parties d'ici, sur la demi-heure
  const enVolCode = new Set();      // les adresses dont une demande attend la réponse du service
  const instantCode = () => (reglages.horloge ? reglages.horloge() : performance.now() / 1000);
  function delais(cle) {
    const t0 = instantCode(), faites = (demandesCode.get(cle) || []).filter((x) => t0 - x < FENETRE_DEMANDES);
    demandesCode.set(cle, faites);
    const ecart = faites.length ? Math.max(0, faites[faites.length - 1] + ECART_DEMANDES - t0) : 0;
    const fenetre = faites.length >= DEMANDES_CODE ? Math.max(0, faites[faites.length - DEMANDES_CODE] + FENETRE_DEMANDES - t0) : 0;
    const valide = faites.length > 0 && t0 - faites[faites.length - 1] < VIE_TENTATIVE_CODE;
    return { ecart: Math.ceil(ecart), attente: Math.ceil(Math.max(ecart, fenetre)), valide };
  }
  // Les secondes qui restent avant qu'un code puisse repartir pour cette adresse : `ecart`, l'attente entre deux demandes
  // (le bouton la montre) ; `attente`, avec la borne de la demi-heure. Zéro : une demande peut partir.
  // Pendant qu'une demande attend la réponse du service, au moins une seconde.
  function delaiCode(email) {
    const cle = adresseDuService(email), d = delais(cle), enVol = enVolCode.has(cle);
    return { ecart: Math.max(d.ecart, enVol ? 1 : 0), attente: Math.max(d.attente, enVol ? 1 : 0) };
  }
  async function demanderCode(email) {
    const cle = adresseDuService(email), d = delais(cle), enVol = enVolCode.has(cle), attente = Math.max(d.attente, enVol ? 1 : 0);
    if (attente > 0) {
      dire('[identite] un code est deja parti pour cette adresse' + (enVol ? ' (sa reponse est attendue)' : '') + ' : aucune demande avant ' + attente + ' s');
      const e = new K.Refus('CodeDejaParti'); e.attente = attente; e.valide = d.valide || enVol; throw e;
    }
    const instant = instantCode();
    demandesCode.get(cle).push(instant);
    enVolCode.add(cle);
    let r;
    try { r = await api('/identite/code', reglages.langue === 'en' ? { email, langue: 'en' } : { email }); }
    catch (e) {
      if (e && e.name === 'ReseauCoupe') { const l = demandesCode.get(cle) || [], i = l.indexOf(instant); if (i >= 0) l.splice(i, 1); }
      throw e;
    } finally { enVolCode.delete(cle); }
    if (!(r && typeof r.tentative === 'string' && FORME_43.test(r.tentative))) { tentativesCode = null; return; }
    const avant = tentativesValides(email);
    tentativesCode = { email: adresseDuService(email), liste: avant.concat([{ tentative: r.tentative, jusqua: maintenant() + VIE_TENTATIVE_CODE }]).slice(-TENTATIVES_GARDEES) };
  }
  async function validerCode(email, code) {
    if (tentativesCode && tentativesCode.email !== adresseDuService(email)) tentativesCode = null;
    const essais = tentativesValides(email).reverse();   // la plus récente d'abord
    let r;
    for (const x of essais) {
      try { r = await api('/identite/verifier', { email, code, tentative: x.tentative }); break; }
      catch (e) {
        if (!(e && e.name === 'CodeRefuse')) throw e;
        dire('[identite] code refuse pour une demande gardee ici : essai avec la suivante');
      }
    }
    // Aucune tentative gardée ici ne connaît ce code (un onglet rechargé, dont la mémoire est vide ; une demande
    // ancienne) : la forme sans tentative, que le service garde, juge le dernier code parti pour cette adresse. Un mauvais
    // code y est refusé comme ailleurs : le joueur lit le refus ordinaire. Un service qui exige la tentative
    // (`CODE_TENTATIVE = exigee`, b5b5181) refuse cette forme (`DemandeRefusee`, sans prendre d'essai) : pour le joueur,
    // c'est aussi le refus ordinaire du code (le relevé garde le vrai nom). Limite, dite : avec ce réglage, un onglet
    // rechargé ne fait plus accepter un code demandé avant le rechargement ; il en faut un nouveau.
    if (!r) {
      try { r = await api('/identite/verifier', { email, code }); }
      catch (e) {
        if (e && e.name === 'DemandeRefusee') { dire('[identite] la forme sans tentative est refusee par ce service (DemandeRefusee) : le refus ordinaire du code'); refuser('CodeRefuse'); }
        throw e;
      }
    }
    if (!r || typeof r.preuve !== 'string') refuser('CodeRefuse');
    tentativesCode = null;   // ce code est accepté : les tentatives ont servi
    preuveIdentite = r.preuve; secretAnnonce = r.reservation === 'secret'; secretReservation = null;
    // Une identité vient d'être confirmée : une réservation gardée d'une confirmation précédente ne lui appartient
    // pas. Elle est oubliée, pour qu'un coffre ne soit jamais lié à une autre adresse que la dernière confirmée.
    reservation = null;
    return { coffre: r.coffre === true };
  }

  // Par où une clé d'accès se joint, d'après ce que l'appareil a déclaré à sa création (« internal », « hybrid »…).
  // Une liste fermée de mots : ce qui vient du navigateur n'est gardé que s'il en fait partie.
  const TRANSPORTS = ['ble', 'hybrid', 'internal', 'nfc', 'smart-card', 'usb'];
  function transportsDe(c) {
    try {
      const t = c && c.response && c.response.getTransports ? Array.from(c.response.getTransports() || []) : [];
      const connus = TRANSPORTS.filter((x) => t.includes(x));
      return connus.length ? connus : null;
    } catch (_) { return null; }
  }
  // `ailleurs` : la clé demandée vit sur un autre appareil (elle a répondu ainsi la dernière fois). C'est un indice
  // donné au navigateur pour qu'il propose d'emblée l'autre appareil ; un navigateur qui ne le connaît pas l'ignore.
  // `transports` : ce que la clé a déclaré à sa création sur CET appareil, redit au navigateur à chaque demande. Sans
  // cela, il ne sait pas où la chercher. Ce sont des aides : rien n'en dépend.
  // `ouverte` : la demande part SANS désigner la clé, et le navigateur affiche sa propre liste. Sous Windows, deux
  // endroits peuvent garder une clé d'accès : Windows lui-même, et le gestionnaire du navigateur (celui de Google
  // dans Chrome). Quand la page désigne la clé, Chrome peut ouvrir d'abord la fenêtre de Windows, qui ne la contient
  // pas (essai du 15/11 sous Windows 11 et Chrome 157 : « la première fenêtre est toujours un échec »). D'après le code
  // de Chrome lu le 15/11, ni les « transports » ni les indices n'y changent rien ; une demande sans clé désignée,
  // elle, lui fait afficher sa liste, où se trouve la clé du gestionnaire. Effet non mesuré sur un vrai Windows.
  // Dans tous les cas, quand une clé est attendue, seule sa réponse est acceptée.
  const demandeOuverte = (synchro, distante) => reglages.systeme === 'Windows' && synchro === true && !distante;
  const aidePour = (fiche) => ({ ailleurs: !!fiche.distante, transports: fiche.transports, ouverte: demandeOuverte(fiche.synchro, fiche.distante) });
  const aidePourNeuve = (c) => ({ transports: transportsDe(c), ouverte: demandeOuverte(synchronisable(c), false) });
  async function demander(defi, cred, geste, aide) {
    const { ailleurs, transports, ouverte } = aide || {};
    const voulue = cred && !ouverte ? { type: 'public-key', id: K.deB64u(cred) } : null;
    if (voulue && Array.isArray(transports) && transports.length) voulue.transports = TRANSPORTS.filter((x) => transports.includes(x));
    const options = { challenge: defi, rpId: reglages.rpId, userVerification: 'required', timeout: 120000,
      allowCredentials: voulue ? [voulue] : [], extensions: extensionPrf };
    if (ailleurs) options.hints = ['hybrid'];
    const a = await appareil.demander(options);
    dire('[' + geste + '] ' + await decrire(a) + (cred && ouverte ? ' | demande ouverte' : ''));
    // Une autre clé du même site a répondu (possible quand la demande est ouverte) : ce n'est pas celle de ce coffre.
    if (cred && K.b64u(octets(a.rawId)) !== cred) refuser('AutreCle');
    if (personneVerifiee(a) !== true) refuser('VerificationAbsente');
    const sortie = sortiePrf(a);
    if (!sortie) refuser('PrfAbsent');
    return { a, sortie };
  }

  // ---------- Dire qui on est par une autre porte (Google, Discord…). Le joueur quitte la page pour le fournisseur,
  // puis y revient : la page se recharge entre les deux. Ce qui lie le retour à CETTE fenêtre est un vérifieur tiré
  // ici, gardé dans son rangement, et dont seule l'empreinte part (S256, RFC 7636). Le code de remise que le service
  // renvoie ne s'échange qu'avec lui : le code d'un autre, ouvert ici, ne vaut rien. La limite, dite : un onglet
  // dupliqué après le départ emporte une copie du vérifieur ; le code ne sert qu'une fois, un seul des deux réussit.
  const FORME_43 = /^[A-Za-z0-9_-]{43}$/;
  const VIE_TENTATIVE = 900;   // secondes : dix minutes chez le fournisseur, deux pour la remise, et un peu de marge
  // Le départ. Rend l'adresse où envoyer la fenêtre. `options.parUnJeu` : un jeu a ouvert cette fenêtre.
  // `options.pourAdresse` : le joueur a déjà son coffre sur cet appareil, et le jeu qui attend demande son adresse
  // e-mail. Il part alors la confirmer, et rien d'autre : ce départ ne sert pas à créer (un coffre est là, et la
  // création le refuse), seulement à obtenir une preuve d'identité fraîche pour la remise au jeu. Sans cette option,
  // un coffre sur l'appareil arrête tout, comme avant.
  // `options.simple` : le chemin unique d'un jeu qui a donné son indice (`{ porte: 'google' }`) : le joueur dit qui il
  // est, puis la page décide seule de créer ou d'ouvrir son compte. Un compte déjà ouvert ici ne l'arrête pas : il
  // n'est touché qu'après, si c'est un autre compte qui s'ouvre (`connecter`, `ouverte`) ou qui se crée (la page le
  // met de côté). La tentative retient l'empreinte et la fin de vie de la demande du jeu, ainsi que le choix de se connecter.
  async function partirParPorte(porte, options) {
    if (!portes.includes(porte) || !rangement || typeof reglages.adresseIdentite !== 'string') refuser('PorteEteinte');
    const pourAdresse = !!(options && options.pourAdresse === true);
    const simple = options && options.simple;
    if (simple && (pourAdresse || typeof simple.cle !== 'string' || !FORME_43.test(simple.cle) || !Number.isSafeInteger(simple.fin))) refuser('RetourRefuse');
    if (!pourAdresse && !simple && await stock.lire()) refuser('DejaUnCoffre');
    // Le service a-t-il cette porte ? Sur un service d'essai, c'est aussi cette demande qui fait demander le code
    // des testeurs maintenant : au retour, il serait trop tard.
    const r = await api('/identite/portes', {});
    if (!r || !Array.isArray(r.portes) || !r.portes.includes(porte)) refuser('PorteEteinte');
    const v = K.b64u(N.hasard(32));
    const contexte = simple && { cle: simple.cle, fin: simple.fin, ...(simple.connexion === true ? { connexion: true } : {}) };
    // Si la fenêtre ne peut rien garder, elle ne part pas : le retour ne pourrait pas aboutir.
    let garde = false;
    try { garde = rangement.garder(Object.assign({ v, porte, heure: maintenant(), jeu: !!(options && options.parUnJeu) }, pourAdresse ? { adresse: true } : {}, contexte ? { simple: contexte } : {})) === true; } catch (_) { /* refusé ci-dessous */ }
    if (!garde) refuser('RangementRefuse');
    dire('[identite] depart par ' + porte);
    return reglages.adresseIdentite + '/identite/depart?f=' + porte + '&e=' + await K.empreinte(te.encode(v));
  }
  // Le retour. `fragment` : ce que la page a lu dans son adresse, et déjà retiré (`i=<code>` ou `i-refus=<mot>`).
  // La tentative de cette fenêtre est lue puis effacée, quoi qu'il arrive : elle ne sert qu'une fois. Sans elle,
  // rien ne part au serveur. Rend { coffre, porte, parUnJeu, pourAdresse } : la preuve d'identité, elle, reste dans
  // la mémoire de la page, à la même place que celle du code par e-mail. `pourAdresse` : ce départ servait à
  // confirmer son adresse pour un jeu, avec un coffre déjà sur l'appareil.
  async function revenirDePorte(fragment) {
    const code = /^i=([A-Za-z0-9_-]{43})$/.exec(typeof fragment === 'string' ? fragment : '');
    const refus = /^i-refus=(annule|fournisseur|erreur)$/.exec(typeof fragment === 'string' ? fragment : '');
    if (!code && !refus) refuser('RetourRefuse');   // pas un retour : la tentative en cours, s'il y en a une, n'est pas touchée
    let t = null;
    try { t = rangement ? rangement.lire() : null; } catch (_) { t = null; }
    try { if (rangement) rangement.effacer(); } catch (_) { /* rien à effacer */ }
    const age = t && Number.isSafeInteger(t.heure) ? maintenant() - t.heure : -1;
    if (!t || typeof t.v !== 'string' || !FORME_43.test(t.v) || !portes.includes(t.porte) || age < -60 || age > VIE_TENTATIVE) refuser('ConnexionAilleurs');
    if (refus) refuser({ annule: 'ConnexionAnnulee', fournisseur: 'FournisseurRefuse', erreur: 'ConnexionEchouee' }[refus[1]]);
    const r = await api('/identite/echanger', { code: code[1], verifieur: t.v });
    if (!r || typeof r.preuve !== 'string') refuser('RemiseRefusee');
    preuveIdentite = r.preuve; secretAnnonce = r.reservation === 'secret'; secretReservation = null;
    reservation = null;   // comme après un code par e-mail : une réservation d'avant n'appartient pas à cette identité
    dire('[identite] confirmee par ' + t.porte + ' | coffre existant ' + (r.coffre === true ? 'oui' : 'non'));
    return { coffre: r.coffre === true, porte: t.porte, parUnJeu: t.jeu === true, pourAdresse: t.adresse === true, simple: !!t.simple };
  }
  // Un retour dont la page ne veut pas (un coffre est déjà sur l'appareil) : la tentative est seulement effacée.
  function oublierPorte() { try { if (rangement) rangement.effacer(); } catch (_) { /* rien */ } }

  // ---------- L'identité rendue au jeu. Quand la demande d'un jeu porte un contexte d'identité (`identite` :
  // { client, nonce, e, adresseRequise }, tel que lien-jeu.mjs l'a lu), la clé du wallet signe la preuve de connexion
  // VERSION 2, qui engage ce contexte ; puis la page demande au service la remise : un code à usage unique, qu'elle
  // rend au jeu avec la preuve. C'est le serveur du jeu qui l'échangera contre l'identité signée.
  // Le jeton de continuation : rendu par le service à la création d'un coffre (quand le joueur venait de dire qui il
  // est), ou à la connexion quand il vient de le dire et ouvre un coffre qui existait. Il ne sert qu'à UNE remise,
  // pour ce wallet, et ne quitte pas la mémoire de la page. Sans lui, la remise se fait quand même : le jeu saura
  // seulement quel wallet et quel joueur, pas par quelle porte ni avec quelle adresse.
  let continuation = null;   // { jeton, adresse }
  const retenirContinuation = (jeton, adresse) => { if (typeof jeton === 'string' && FORME_43.test(jeton)) continuation = { jeton, adresse }; };
  // La page a-t-elle en main de quoi dire au service qui est le joueur, pour la remise au jeu ? Vrai s'il vient de
  // dire qui il est dans cette fenêtre (une preuve d'identité est en mémoire), ou si une continuation attend pour ce
  // wallet. Cela ne dit pas qu'une adresse e-mail est prouvée : seul le service le sait, à la remise. La page s'en
  // sert pour ne pas demander un geste pour rien quand le jeu exige une adresse et qu'elle n'a rien à présenter.
  function identiteEnMain(adresse) { return !!preuveIdentite || !!(continuation && continuation.adresse === adresse); }
  // Le joueur a choisi de quitter ce compte. L'accord et la réservation qui allaient avec s'arrêtent ici.
  function oublierIdentite() { preuveIdentite = null; secretAnnonce = false; secretReservation = null; reservation = null; continuation = null; tentativesCode = null; }
  // Ce que la clé du wallet engagera, à partir de la demande du jeu et de ce que la page sait d'elle-même.
  function contexteIdentite(i) {
    const emetteur = typeof reglages.emetteur === 'string' ? reglages.emetteur : reglages.adresseIdentite;
    if (!i || typeof i !== 'object' || typeof emetteur !== 'string') refuser('IdentiteEteinte');
    return { emetteur, client: i.client, nonce: i.nonce, e: i.e, intention: 'identite', portee: i.adresseRequise === true ? 'identite-adresse' : 'identite' };
  }
  // Demander la remise. Les refus du service remontent sous leur nom. Celui que la page doit savoir traiter :
  // `AdresseRequise` (ce jeu exige une adresse qui vient d'être prouvée : faire confirmer son adresse au joueur, par
  // Google ou par un code, puis recommencer). Une continuation que le service ne reconnaît plus est oubliée, et la
  // même preuve est représentée une fois sans elle (rien n'avait été écrit).
  async function remettre(preuve, adresse) {
    const corps = { message: K.b64u(preuve.message), signature: K.b64u(preuve.signature) };
    const suite = continuation && continuation.adresse === adresse ? continuation.jeton : null;
    let r;
    try { r = await api('/jeu/remise', suite ? Object.assign({ continuation: suite }, corps) : corps); }
    catch (e) {
      if (!suite || !e || e.name !== 'ContinuationRefusee') throw e;
      continuation = null;
      dire('[jeu] continuation refusee : remise demandee sans elle');
      r = await api('/jeu/remise', corps);
    }
    if (suite) continuation = null;   // elle a servi
    if (!r || typeof r.code !== 'string' || !FORME_43.test(r.code)) refuser('RemiseJeuRefusee');
    dire('[jeu] remise obtenue pour le jeu');
    return r.code;
  }

  // ---------- Créer : réserver, créer la passkey, fabriquer le coffre, le ranger sur l'appareil, l'envoyer.
  // `options.connexion`, s'il est donné : { jeu, defi }. La preuve de connexion au jeu est alors signée dans le
  // même geste, et rendue seulement si le coffre est bien gardé par le serveur.
  // Avec `options.connexion.identite` (le contexte d'identité de la demande du jeu), c'est la preuve version 2 qui est
  // signée ; une fois le coffre gardé, la remise est demandée, et le résultat porte `preuve` ET `remise`. Si la remise
  // est refusée, le coffre existe quand même : le résultat porte `remiseRefusee` (le nom du refus, par exemple
  // `AdresseRequise`), sans preuve ni remise : rien ne part au jeu, et la page reprendra par `prouver`.
  // `options.encorePermis`, s'il est donné : une fonction que la page tient à jour (par exemple « le jeu qui attend
  // ne demande pas un coffre existant »). Le geste du joueur prend du temps, et ce qui autorisait la création au
  // départ peut ne plus être vrai à la fin : la question est reposée après le geste, juste avant de fabriquer le
  // coffre, puis juste avant de le ranger. Si la réponse n'est pas oui : `CreationRetiree`, rien n'est conservé ni
  // envoyé : aucune fiche sur l'appareil, rien au serveur, la réservation reste. Au second contrôle, une paire de
  // clés a déjà pu être calculée en mémoire : elle est abandonnée là, jamais rangée. Limite dite : la clé d'accès
  // que l'appareil vient de créer peut y rester, sans coffre ; elle ne sert à rien.
  // Les comptes que ce navigateur garde déjà : le compte ouvert et ceux de la réserve (plusieurs comptes dans un même
  // navigateur), par leur identifiant de compte et par la clé d'accès de chaque copie. Sans rangement qui sache tout lire
  // (`stock.tout`), le seul compte ouvert. Une lecture qui échoue arrête la création : on ne crée pas sans savoir.
  async function comptesConnus() {
    const tout = typeof stock.tout === 'function' ? await stock.tout() : { active: await stock.lire(), reserve: [] };
    const fiches = [tout && tout.active].concat(tout && Array.isArray(tout.reserve) ? tout.reserve : []).filter((f) => f && typeof f === 'object');
    const poignees = new Set(fiches.flatMap((f) => [f.poignee, f.ajout && f.ajout.poignee]).filter((x) => typeof x === 'string'));
    return { comptes: new Set(fiches.map((f) => f.compte).filter((x) => typeof x === 'string')), poignees };
  }
  async function creer(nom, options) {
    const connexion = options && options.connexion;
    const pourIdentite = connexion && connexion.identite ? contexteIdentite(connexion.identite) : null;
    const permis = () => { if (options && typeof options.encorePermis === 'function' && options.encorePermis() !== true) refuser('CreationRetiree'); };
    if (await stock.lire()) refuser('DejaUnCoffre');
    let r = reservation;
    if (r && !(Number.isSafeInteger(r.expire) && r.expire >= maintenant() + 60)) r = reservation = null;
    if (!r) {
      if (identiteExigee && !preuveIdentite) refuser('IdentiteRequise');
      // `CreationEnCours` : une autre création attend déjà pour cette personne (une autre fenêtre, un autre appareil). Le
      // service ne rend alors ni numéro de compte ni défi, et ne consomme pas la preuve : elle reste ici, aucun geste n'a
      // lieu, et la même demande pourra repartir au toucher de « Recommencer » tant que la preuve vit.
      const secret = identiteExigee ? secretPourLaPreuve() : null;
      try { r = await api('/reserver', identiteExigee ? (secret ? { preuve: preuveIdentite, secret } : { preuve: preuveIdentite }) : {}); }
      catch (e) { if (e && (e.name === 'IdentiteRefusee' || e.name === 'DejaUnCoffre')) preuveIdentite = null; throw e; }
      if (secret) r = Object.assign({}, r, { secret });   // il suit la réservation (un geste annulé la fait resservir)
      // Le serveur ne choisit ni le service, ni l'environnement, ni le projet : la page les connaît déjà.
      if (r.service !== reglages.origine || r.environnement !== reglages.environnement || r.projet !== reglages.projet) refuser('ContexteRefuse', 'reservation');
      reservation = r;
    }
    // Le numéro de compte d'une réservation devient l'identifiant d'utilisateur de la nouvelle clé d'accès. Un
    // gestionnaire de clés n'en garde qu'une par site et par identifiant : si le service rendait le numéro d'un compte
    // que ce navigateur garde déjà, la clé créée maintenant REMPLACERAIT celle de ce wallet, sur cet appareil et sur
    // tous ceux qui la partagent. Un service honnête ne le fait jamais (un compte neuf a un numéro neuf) ; un service
    // piraté le pourrait (relecture de Fable du 02/12/2026, défaut 6). Rien n'est alors créé : ni clé, ni coffre ; la
    // réservation est oubliée. Le rangement est relu à chaque création, juste avant le geste (une réservation gardée
    // d'un geste annulé compris) ; le contrat n'admet qu'une écriture par numéro, la comparaison des textes suffit.
    // Limite, dite : un compte dont aucune copie n'est dans ce navigateur (sa clé synchronisée vient d'un autre appareil)
    // n'est pas connu ici, et ce contrôle ne le protège pas. Il faudrait que le numéro ne soit plus choisi par le service
    // seul (un aléa de la page mêlé au sien) : c'est un changement du service, pas fait ici.
    // Volontairement absente : la liste des clés à exclure (`excludeCredentials`) des autres comptes de ce navigateur.
    // Un appareil qui garde l'une d'elles refuse alors TOUTE nouvelle clé pour ce site (la règle des clés d'accès ne
    // regarde pas l'identifiant d'utilisateur) : un second compte ne pourrait plus se créer sur le même téléphone
    // (essayé le 02/12/2026 : « Ajouter un compte » échoue). Le refus du numéro, ci-dessous, couvre ces mêmes comptes.
    const compteNeuf = async () => {
      K.deB64u(r.compte, 16);
      if ((await comptesConnus()).comptes.has(r.compte)) {
        reservation = null;
        dire('[creer] le service rend le numero d\'un compte que ce navigateur garde deja : rien n\'est cree');
        refuser('ContexteRefuse', 'compte deja connu');
      }
    };
    await compteNeuf();
    // L'expiration annoncée sera signée par la clé du wallet : ni passée, ni trop lointaine, avant tout geste.
    K.controlerDuree(r.expire, maintenant());
    const defi = K.deB64u(r.defi, 32), utilisateur = K.deB64u(r.compte, 16);
    const c = await appareil.creer({
      challenge: defi, rp: { name: nom, id: reglages.rpId }, user: { id: utilisateur, name: nom, displayName: nom },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { residentKey: 'required', requireResidentKey: true, userVerification: 'required' },
      attestation: 'none', timeout: 120000, extensions: extensionPrf,
    });
    const cred = K.b64u(octets(c.rawId));
    dire('[creer] ' + await decrire(c));
    if (personneVerifiee(c) === false) refuser('VerificationAbsente');
    let sortie = personneVerifiee(c) === true ? sortiePrf(c) : null, direct = !!sortie;
    if (!sortie) {
      // La clé du coffre n'est pas sortie à la création : un second geste, avec un défi qui ne quitte pas la page.
      sortie = (await demander(N.hasard(32), cred, 'creer, second geste', aidePourNeuve(c))).sortie;
    }
    const alg = ALGORITHMES[c.response.getPublicKeyAlgorithm()];
    if (!alg) refuser('PasskeyRefusee', 'algorithme');
    const cle = await K.empreinte(octets(c.response.getPublicKey()));
    let fait;
    try {
      permis();
      K.controlerDuree(r.expire, maintenant());   // une seconde fois, juste avant de signer : le geste a pris du temps
      fait = await N.creer({ sortiePrf: sortie, passkey: { cred: octets(c.rawId), alg, cle }, langue: reglages.langue, contexte: {
        service: reglages.origine, environnement: reglages.environnement, projet: reglages.projet,
        compte: r.compte, inscription: r.inscription, defi: r.defi, expire: r.expire },
        connexion: connexion ? Object.assign({ jeu: connexion.jeu, defi: connexion.defi, maintenant: maintenant() }, pourIdentite ? { identite: pourIdentite } : {}) : undefined });
    } finally { sortie.fill(0); }
    const envoi = { inscription: r.inscription, passkey: pourCreation(c), etat: new TextDecoder().decode(fait.etat),
      message: K.b64u(fait.message), signature: K.b64u(fait.signature) };
    if (typeof r.secret === 'string') envoi.secret = r.secret;   // un renvoi de la création le présente aussi
    const fiche = { compte: r.compte, cred, coffre: fait.coffre, etat: envoi.etat, message: envoi.message, signature: envoi.signature,
      version: 1, empreinte: fait.empreinte, garde: false, envoi };
    if (transportsDe(c)) fiche.transports = transportsDe(c);
    if (synchronisable(c) === true) fiche.synchro = true;
    permis();
    await stock.inscrire(fiche);   // d'abord sur l'appareil : si l'envoi échoue, le coffre existe et la page le dit
    reservation = null; preuveIdentite = null; secretReservation = null;   // elles ont servi (le secret reste dans l'envoi rangé)
    dire('[creer] coffre fabrique et range sur l\'appareil | adresse ' + fait.coffre.adresse + ' | cle du coffre des la creation ' + (direct ? 'oui' : 'non'));
    const resultat = await envoyer(fiche);
    // Un coffre qui n'existe que sur cet appareil n'entre pas dans un jeu : la preuve n'est rendue que s'il est gardé.
    if (fait.preuve && resultat.garde && !pourIdentite) resultat.preuve = fait.preuve;
    if (fait.preuve && resultat.garde && pourIdentite) {
      // La preuve version 2 ne part jamais sans son code de remise. `connexion.encoreVoulue`, s'il est donné : la
      // même question que dans `prouver`. La création a pris du temps ; si la demande du jeu est morte entre-temps,
      // la remise n'est pas demandée (elle userait la continuation pour rien) : le coffre est créé, rien ne part.
      if (typeof connexion.encoreVoulue === 'function' && connexion.encoreVoulue() !== true) { resultat.remiseRefusee = 'DemandeRetiree'; dire('[jeu] la demande du jeu ne vit plus : pas de remise'); }
      else {
        try { resultat.remise = await remettre(fait.preuve, resultat.adresse); resultat.preuve = fait.preuve; }
        catch (e) { resultat.remiseRefusee = (e && typeof e.name === 'string' && e.name) || 'Erreur'; dire('[jeu] remise refusee apres la creation : ' + resultat.remiseRefusee); }
      }
    }
    return resultat;
  }

  // L'envoi se rejoue tel quel : la même demande rend la même réponse, que l'accusé précédent soit arrivé ou non.
  // `fiche.vers` dit où elle part : la création (par défaut), ou l'ajout d'un accès après une récupération.
  // Un ajout refusé pour de bon (défi expiré, état changé entre-temps) ne se rattrape pas : la copie de l'appareil
  // est une version que le serveur n'a pas. Elle est effacée, et la récupération reprend au début ; le coffre gardé
  // par le serveur, lui, n'a pas bougé. Une création refusée, elle, reste sur l'appareil : c'est la seule copie.
  async function envoyer(fiche) {
    const ajout = fiche.vers === '/acces/ajouter', geste = ajout ? '[garder]' : '[creer]';
    let accuse;
    try { accuse = await api(ajout ? '/acces/ajouter' : '/creer', fiche.envoi); }
    catch (e) {
      dire(geste + ' NON GARDE chez nous : ' + (e && e.name));
      const attendre = coupure(e) || ['Complet', 'AdmissionRefusee'].includes(e && e.name);
      if (ajout && !attendre) {
        // Un refus. S'il suit un envoi dont le résultat n'a jamais été connu, il ne prouve rien : l'ajout a pu aboutir
        // la première fois. La fiche reste alors ; c'est la prochaine connexion avec cette clé qui tranchera.
        // Une exception : `AccesRetire`. Le serveur dit alors lui-même ce qui s'est passé (cet accès avait été ajouté,
        // puis il a été retiré depuis un autre appareil) : il n'y a plus rien d'inconnu.
        if (fiche.incertain && !(e && e.name === 'AccesRetire')) return { adresse: fiche.coffre.adresse, garde: false, raison: e && e.name, inconnu: true };
        // Seule cette copie provisoire part : une copie sauvegardée du même compte qui attendait dans la réserve de la
        // page (plusieurs comptes dans un navigateur) n'a jamais été touchée, et revient telle quelle (page.mjs, `stock`).
        await stock.effacer(fiche);
        dire('[garder] ajout refuse pour de bon : la copie de cet appareil est effacee, le coffre garde chez nous n\'a pas change');
        return { adresse: fiche.coffre.adresse, garde: false, raison: e && e.name, efface: true };
      }
      // Le résultat de cet envoi est inconnu : la fiche le retient, pour qu'un refus ultérieur ne soit pas pris pour un échec.
      if (ajout && coupure(e) && !fiche.incertain) await stock.remplacer(fiche, Object.assign({}, fiche, { incertain: true }));
      return { adresse: fiche.coffre.adresse, garde: false, raison: e && e.name };
    }
    if (accuse.empreinte !== fiche.empreinte || accuse.adresse !== fiche.coffre.adresse || accuse.coffre !== fiche.coffre.id || accuse.version !== fiche.version) refuser('AccuseRefuse');
    if (!ajout) retenirContinuation(accuse.continuation, fiche.coffre.adresse);
    const gardee = Object.assign({}, fiche, { garde: true });
    delete gardee.envoi; delete gardee.vers; delete gardee.incertain;
    await stock.remplacer(fiche, gardee);
    dire(geste + ' garde chez nous : oui');
    return { adresse: fiche.coffre.adresse, garde: true };
  }
  // Une création en cours : la copie rangée ici attend encore la confirmation du service (son envoi est rangé avec elle).
  // Pas une clé en attente d'ajout après une récupération (`vers`), ni un ajout d'appareil (`ajout`).
  const enCreation = (f) => !!f && f.garde !== true && !!f.envoi && !f.vers && !f.ajout;
  async function renvoyer() {
    const fiche = await stock.lire();
    if (!fiche) refuser('PasDeCoffre');
    if (fiche.ajout) return envoyerAjout(fiche);
    if (fiche.garde) return { adresse: fiche.coffre.adresse, garde: true };
    return envoyer(fiche);
  }
  // Le serveur ne reconnaît pas la clé de cet appareil : elle a peut-être été retirée de son compte depuis un autre
  // appareil (il ne dit pas si elle est retirée ou inconnue). La copie de cet appareil n'est PAS effacée (rien ne
  // s'efface sans que le joueur le demande) : la fiche le retient seulement (`retire`), pour que la page le dise
  // prudemment et propose la suite. Une connexion réussie plus tard l'efface.
  async function retenirRetire(fiche, cred) {
    if (!fiche || !fiche.garde || fiche.cred !== cred || fiche.retire) return;
    try { await stock.remplacer(fiche, Object.assign({}, fiche, { retire: true })); } catch (_) { /* la page le redira à la prochaine tentative */ }
    dire('[connecter] la cle de cet appareil n\'est pas reconnue (peut-etre retiree) : la copie de cet appareil reste, rien n\'est efface');
  }

  // ---------- Se connecter : un geste. L'assertion part au serveur, la sortie qui ouvre reste ici.
  // `options.pourJeu` : la connexion sert à entrer dans un jeu qui attend une identité. Si le joueur vient de dire
  // qui il est dans cette fenêtre (une preuve d'identité est en mémoire), elle accompagne la demande : le service
  // rend alors, s'il rapproche cette identité de ce compte, un jeton de continuation. La preuve a servi à cela.
  // `options.avantGeste` : une fonction appelée après la réponse du service et juste avant de demander le geste (elle
  // peut être asynchrone : elle est attendue) ; si elle lève un refus, aucun geste n'est demandé (voir `prouver`).
  // `options.verifierDemande` : la garde synchrone du chemin unique, rappelée avant le geste, avant d'envoyer sa
  // réponse au service et avant de ranger le compte.
  // `options.avecSortie` : pour `sortirCle` seulement. Une fonction appelée une fois le compte accepté et rouvert, avec
  // { coffre (celui qui vient d'être accepté), cred (la clé d'accès qui a répondu), sortie (ce qu'elle a rendu) },
  // pendant que cette sortie existe encore : elle est effacée dès que `connecter` rend la main. Si la fonction lève
  // un refus, la session est refermée et le refus remonte.
  // `options.autreAppareil` : la clé de cette copie n'est plus reconnue (retirée depuis un autre appareil, par exemple).
  // La demande part alors SANS désigner de clé, avec l'indice « un autre appareil » : le navigateur propose ses clés et
  // le QR code d'un autre appareil. La clé qui répond doit être celle de CE compte (`accepter` compare le compte de la
  // copie, avant d'ouvrir et de ranger quoi que ce soit) ; la copie est alors remplacée par celle que rend le service.
  // `options.pour` : { compte, adresse }, le compte pour lequel l'écran agit (le réglage des adresses de secours,
  // `reglerAdresse`). Juste avant le geste, la copie lue au départ (celle dont la clé sera désignée) ET la copie
  // rangée à cet instant doivent être les siennes, sinon `StockChange` : aucun geste n'est demandé pour un autre compte.
  // `options.nommer` : le joueur vient de confirmer son adresse e-mail dans cette fenêtre, puis il ouvre un compte qui
  // existait déjà. La preuve d'identité accompagne la connexion, et la session rendue porte `identiteDuCompte: true`
  // seulement si le service répond que cette identité est celle de CE compte (`identite: 'ce-compte'`) : la page peut
  // alors nommer ses clés d'accès avec cette adresse. Rien d'autre n'en dépend (décision du titulaire du 29/11/2026).
  // `options.exigerCeCompte` : le chemin unique d'un jeu qui a donné son indice (décision du titulaire du 29/11/2026,
  // relecture du contrôleur du même jour). Le joueur vient de dire qui il est (une preuve d'identité FRAÎCHE est en
  // mémoire, sinon `IdentiteRequise`, sans geste), et c'est le compte de cette identité qui doit s'ouvrir : la preuve
  // accompagne la connexion, et sans `identite: 'ce-compte'` dans la réponse du service, refus `AutreCle` AVANT
  // d'ouvrir ou de ranger quoi que ce soit (l'appareil ne change pas, le joueur peut choisir une autre clé). Une
  // continuation ne le démontre pas : seule cette réponse compte.
  // `options.ouverte` : la demande part sans désigner la clé du compte ouvert ici : le navigateur propose ses clés.
  // Si la clé qui répond est celle d'un AUTRE compte que celui ouvert, celui-ci part dans la réserve et l'autre
  // s'ouvre, dans une seule écriture (`stock.ouvrirAPlace`) ; la copie de l'autre que la réserve gardait, s'il y en a
  // une, sert de référence (ni retour en arrière, ni divergence). Avec `exigerCeCompte`, ou avec `toutesLesCles`.
  // `options.toutesLesCles` : seulement quand la copie ouverte ici est une création EN COURS (`enCreation` : un envoi
  // rangé, pas encore confirmé par le service). La demande est ouverte, comme ci-dessus : si la clé de cette création
  // répond et que le service la connaît (la création avait abouti, son accusé s'était perdu), la copie devient gardée et
  // son envoi (secret compris) part, par `accepter` ; si c'est la clé d'un autre compte, cet autre compte s'ouvre et la
  // création en cours part dans la réserve, telle quelle, envoi compris : rien n'est effacé.
  async function connecter(options) {
    const fiche = await stock.lire();
    const exiger = !!(options && options.exigerCeCompte === true);
    const ouverte = (exiger && options.ouverte === true) || (!!options && options.toutesLesCles === true && enCreation(fiche));
    const verifierDemande = options && options.verifierDemande;
    if (exiger && !preuveIdentite) refuser('IdentiteRequise');
    const d = await api('/connexion/defi', {});
    if (options && options.pour) { tenirPour(fiche, options.pour); tenirPour(await stock.lire(), options.pour); }
    if (options && typeof options.avantGeste === 'function') await options.avantGeste();
    if (verifierDemande) verifierDemande();
    const autre = !!(options && options.autreAppareil === true);
    const { a, sortie } = await demander(K.deB64u(d.defi, 32), autre || ouverte ? null : fiche ? fiche.cred : null, autre ? 'connecter, avec un autre appareil' : ouverte ? 'connecter, demande ouverte' : 'connecter', autre ? { ailleurs: true } : ouverte ? null : fiche ? aidePour(fiche) : null);
    try {
      if (verifierDemande) verifierDemande();
      const corps = pourConnexion(a);
      const fraiche = options && (options.pourJeu === true || options.nommer === true || exiger) && preuveIdentite ? preuveIdentite : null;
      if (exiger && !fraiche) refuser('IdentiteRequise');
      let rendu;
      try { rendu = await api('/connexion', fraiche ? { defi: d.defi, passkey: corps, identite: fraiche } : { defi: d.defi, passkey: corps }); }
      catch (e) {
        // Le service a pu consommer cette preuve pour la continuation avant la coupure. Sur le chemin unique, le
        // prochain essai doit confirmer l'identité avant un nouveau geste. Une confirmation plus récente reste valide.
        if (exiger && fraiche === preuveIdentite && coupure(e)) oublierIdentite();
        if (verifierDemande) verifierDemande();
        // Une clé créée après une récupération, encore en attente d'ajout, et que le serveur ne connaît pas : l'ajout
        // n'a jamais abouti. La copie de cet appareil est une version que le serveur n'a pas : elle est effacée.
        // (Ou bien elle avait été ajoutée, puis retirée depuis un autre appareil : même conclusion pour cette copie.)
        if (fiche && fiche.vers === '/acces/ajouter' && !fiche.garde && e && (e.name === 'PasskeyRefusee' || e.name === 'AccesRetire')) {
          await stock.effacer(fiche);
          dire('[garder] cette cle n\'a jamais ete ajoutee : la copie de cet appareil est effacee, le coffre garde chez nous n\'a pas change');
          refuser('AjoutRefuse');
        }
        // Le serveur ne reconnaît pas la clé de cette copie (inconnue ou retirée : il ne dit pas laquelle). La fiche le
        // retient, pour que la page le dise prudemment ; une connexion réussie plus tard l'efface.
        if (e && (e.name === 'PasskeyRefusee' || e.name === 'AccesRetire')) await retenirRetire(fiche, corps.id);
        throw e;
      }
      // Le chemin unique : la clé qui vient de répondre doit être celle du compte de l'identité confirmée. Jugé ici, avant
      // toute ouverture et tout rangement.
      if (exiger && !(rendu && rendu.identite === 'ce-compte')) { dire('[connecter] cette cle n\'est pas celle du compte de l\'identite confirmee : rien n\'est ouvert ni range'); refuser('AutreCle'); }
      const distante = a.authenticatorAttachment === 'cross-platform';
      // Le compte de cette connexion : celui que rend le service pour une clé à poignée, l'identifiant de la clé sinon.
      const { compte, poignee } = compteDeLaConnexion(rendu, corps.response.userHandle);
      // Une autre clé que celle du compte ouvert ici a répondu à une demande ouverte : la référence est la copie de ce
      // compte en réserve (ou rien), et le rangement le met à la place de celui qui est ouvert, en une seule écriture.
      let base = fiche, ranger = null;
      if (ouverte && fiche && fiche.compte !== compte) {
        if (typeof stock.copieEnReserve !== 'function' || typeof stock.ouvrirAPlace !== 'function') refuser('StockChange');
        base = await stock.copieEnReserve(compte);
        ranger = (nouvelle) => stock.ouvrirAPlace(fiche, base, nouvelle);
      }
      const session = await accepter(rendu, { cred: corps.id, compte, poignee, sortie, fiche: base, distante, synchro: synchronisable(a), attendue: options && options.attendue, exclue: options && options.exclue, ranger, verifierDemande });
      // Pour `tenirConnexion` seulement : la clé qui a répondu, si elle est distante, et une COPIE de sa sortie, qui ne
      // quitte jamais ce client (elle servira à ajouter la clé de cet appareil sans redemander l'autre).
      // `attache` : ce que le navigateur annonce de la clé qui a répondu, en trois états (relecture du contrôleur du
      // 25/11/2026) : « ici » seulement quand il annonce explicitement la plateforme de cet appareil (`platform`),
      // « ailleurs » pour `cross-platform`, « inconnu » pour tout le reste (nul, absent, une valeur inconnue).
      const attache = a.authenticatorAttachment === 'platform' ? 'ici' : distante ? 'ailleurs' : 'inconnu';
      if (options && typeof options.garder === 'function') options.garder({ cred: corps.id, distante, attache, synchro: synchronisable(a), sortie: Uint8Array.from(sortie) });
      if (fraiche && (options.nommer === true || exiger) && rendu && rendu.identite === 'ce-compte') session.identiteDuCompte = true;
      if (fraiche && rendu && typeof rendu.continuation === 'string' && FORME_43.test(rendu.continuation)) {
        retenirContinuation(rendu.continuation, session.adresse);
        preuveIdentite = null;   // elle a servi à cette continuation
      }
      if (options && typeof options.avecSortie === 'function') {
        try { await options.avecSortie({ coffre: ACCEPTES.get(session), cred: corps.id, sortie }); }
        catch (e) { session.fermer(); throw e; }
      }
      return session;
    } finally { sortie.fill(0); }
  }

  // Ce que le serveur dit des adresses de secours d'un compte : la génération, et pour chaque rang occupé la date
  // d'inscription. Ce n'est pas signé : la page s'en sert pour afficher, et pour dire sur quelle génération porte un
  // réglage (une génération fausse fait seulement refuser le réglage). Toute autre forme est écartée.
  function lireAdresses(r) {
    if (!r || typeof r !== 'object' || !Number.isSafeInteger(r.generation) || r.generation < 1 || !Array.isArray(r.adresses) || r.adresses.length > 2) return null;
    const adresses = [];
    for (const a of r.adresses) {
      if (!a || (a.rang !== 1 && a.rang !== 2) || !Number.isSafeInteger(a.cree) || adresses.some((x) => x.rang === a.rang)) return null;
      adresses.push({ rang: a.rang, cree: a.cree });
    }
    return { generation: r.generation, adresses };
  }

  // Ce que le serveur dit des clés d'accès d'un compte : pour chacune, la date de son inscription. Ce n'est pas signé :
  // la page n'en fait qu'un affichage. Ne sont gardées que les dates des clés de l'état signé, dans son ordre ; une
  // forme inattendue, et rien n'est gardé.
  // Une date n'est gardée que si elle s'affiche : entre le 1er janvier 2020 et le 1er janvier 2100 (en secondes). Hors
  // de ces bornes, elle est omise : un formatage qui casserait, ou une date absurde, ne doit pas atteindre l'écran.
  const DATE_MIN = 1577836800, DATE_MAX = 4102444800;
  function lireDates(liste, passkeys) {
    if (!Array.isArray(liste) || liste.length > 16) return null;
    const dates = [];
    for (const k of passkeys) {
      const x = liste.find((a) => a && a.cred === k.cred);
      if (x && Number.isSafeInteger(x.cree) && x.cree >= DATE_MIN && x.cree <= DATE_MAX) dates.push({ cred: k.cred, cree: x.cree });
    }
    return dates.length ? dates : null;
  }

  // Une déclaration de secours, relue : signée par le wallet de ce coffre, pour ce compte, et désignant son accès de
  // secours actuel. `lie` dit si elle désigne aussi une identité de récupération (sans quoi le coffre ne se retrouve
  // pas sans appareil).
  async function relireSecours(s, attendu) {
    const r = await K.relireAttestation({ message: K.deB64u(s.message), signature: K.deB64u(s.signature, 64) }, attendu);
    return { message: s.message, signature: s.signature, lie: r.identite === true };
  }

  // Le seul chemin par lequel une réponse du serveur peut devenir la copie de l'appareil, quand une passkey a répondu.
  // (Après une récupération par les mots, c'est `retrouver` puis `garder`.)
  // `distante` : la passkey a répondu depuis un autre appareil (un téléphone, par QR code). La fiche le retient, pour
  // que la page propose de donner sa propre clé à cet appareil. Aucun contrôle n'en dépend.
  // `attendue` : le wallet que la demande d'un jeu attend (`tenirConnexion`). Jugé ici, AVANT l'ouverture et avant que
  // rien ne soit rangé sur l'appareil : un autre compte donne `AutreWallet`, et l'appareil ne change pas.
  // `ranger`, facultatif : la fonction qui range la nouvelle copie à la place de la copie ouverte d'un autre compte
  // (voir `connecter`, `ouverte`). Elle remplace alors les deux chemins ordinaires du rangement.
  // `poignee` : la poignée de la clé qui a répondu, si elle en a une (`compteDeLaConnexion`) ; la copie la retient, pour
  // nommer cette clé au navigateur (son identifiant d'utilisateur, page.mjs, `idWebAuthn`).
  async function accepter(rendu, { cred, compte, poignee, sortie, fiche, distante, synchro, attendue, exclue, ranger, verifierDemande }) {
    if (!rendu || typeof rendu.etat !== 'string' || typeof rendu.message !== 'string' || typeof rendu.signature !== 'string') refuser('CandidatRefuse', 'forme');
    const attendu = { service: reglages.origine, environnement: reglages.environnement, projet: reglages.projet, compte, cred };
    if (fiche) {
      // Ce que l'appareil connaît déjà ne change jamais, quel que soit le numéro de version annoncé.
      if (fiche.compte !== compte) refuser('CandidatRefuse', 'compte');
      attendu.coffre = fiche.coffre.id;
      attendu.adresse = fiche.coffre.adresse;
    }
    const lu = await K.relireEtat({ message: K.deB64u(rendu.message), signature: K.deB64u(rendu.signature, 64), etat: te.encode(rendu.etat) }, attendu);
    if (lu.gestion.compte !== compte) refuser('CandidatRefuse', 'compte');
    if (attendue !== undefined && lu.etat.coffre.adresse !== attendue) refuser('AutreWallet');
    // Le wallet que le jeu vient de refuser (`exclue`, voir `prouver`) : jugé ici aussi, avant que rien ne soit rangé.
    if (exclue !== undefined && lu.etat.coffre.adresse === exclue) refuser('WalletRefuse');
    if (rendu.version !== lu.version || rendu.empreinte !== lu.empreinte) refuser('CandidatRefuse', 'annonce');
    if (fiche) {
      if (lu.version < fiche.version) refuser('RetourEnArriere');
      if (lu.version === fiche.version && lu.empreinte !== fiche.empreinte) refuser('Divergence');
    }
    // L'ouverture réelle, preuve locale comprise. Si elle échoue, rien n'a été touché sur l'appareil.
    const session = await N.ouvrirParPasskey(lu.etat.coffre, cred, sortie);
    ACCEPTES.set(session, lu.etat.coffre);   // le coffre accepté, à côté de sa session : pour `sortirCle`, et rien d'autre
    const nouvelle = { compte, cred, coffre: lu.etat.coffre, etat: rendu.etat, message: rendu.message, signature: rendu.signature,
      version: lu.version, empreinte: lu.empreinte, garde: true };
    if (distante) nouvelle.distante = true;
    if (typeof poignee === 'string') nouvelle.poignee = poignee;
    if (fiche && fiche.cred === cred && fiche.transports) nouvelle.transports = fiche.transports;
    // « Synchronisable » : ce que la réponse vient de dire ; si elle ne le dit pas, ce que l'appareil savait de cette clé.
    if (synchro === true || (synchro == null && fiche && fiche.cred === cred && fiche.synchro === true)) nouvelle.synchro = true;
    const adresses = lireAdresses(rendu.recuperation);
    if (adresses) nouvelle.recuperation = adresses;
    // Les dates d'inscription des clés d'accès, pour l'écran « Mes clés d'accès » : seulement celles des clés que l'état
    // signé contient. Si le serveur n'en dit rien de lisible, la page n'affiche pas de date.
    const dates = lireDates(rendu.acces, lu.etat.passkeys);
    if (dates) nouvelle.acces = dates;
    // Une clé de cet appareil était en attente d'ajout. L'état gardé par le serveur, signé par la clé du wallet, tranche :
    //   - il la contient : l'ajout avait abouti (son accusé s'était perdu). C'est elle que cet appareil utilisera ;
    //   - il a atteint ou dépassé la version que cet ajout aurait produite, sans elle : cette demande n'aboutira plus
    //     (ou bien elle n'a jamais été écrite, ou bien la clé a été retirée depuis). L'ajout en attente est retiré ;
    //   - il ne la contient pas, à l'ancienne version, mais le défi de la demande est mort (son échéance, plus la
    //     tolérance d'horloge, est passée) : le service ne peut plus l'accepter, elle n'attend plus (une demande jamais
    //     partie, par exemple). C'est l'état signé ET l'échéance qui le disent, jamais un refus isolé ;
    //   - sinon il peut encore aboutir : il reste en attente.
    // Dans tous les cas, le coffre de l'appareil et la clé avec laquelle il ouvre restent : seule la demande part.
    if (fiche && fiche.ajout) {
      if (lu.etat.passkeys.some((x) => x.cred === fiche.ajout.cred)) {
        nouvelle.cred = fiche.ajout.cred; delete nouvelle.distante; delete nouvelle.transports; delete nouvelle.synchro; delete nouvelle.poignee;
        if (fiche.ajout.transports) nouvelle.transports = fiche.ajout.transports;
        if (typeof fiche.ajout.poignee === 'string') nouvelle.poignee = fiche.ajout.poignee;
        if (fiche.ajout.synchro === true) nouvelle.synchro = true;
      }
      else if (lu.version < fiche.ajout.version && !(Number.isSafeInteger(fiche.ajout.expire) && maintenant() > fiche.ajout.expire + K.TOLERANCE_HORLOGE)) nouvelle.ajout = fiche.ajout;
      else dire('[connecter] un ajout d\'appareil en attente ne peut plus aboutir : la demande est retiree, le compte et sa cle restent');
    }
    // Un retrait était en attente (sa réponse s'était perdue). L'état signé tranche de la même façon :
    //   - il ne contient plus cette clé : le retrait est fait (par cette demande, ou par une autre) ;
    //   - il la contient encore, et il a atteint la version que ce retrait aurait produite : il n'aura jamais lieu ;
    //   - il la contient encore, à l'ancienne version, mais le défi de la demande est mort : elle ne peut plus être
    //     acceptée, elle n'attend plus ;
    //   - sinon elle peut encore aboutir : elle reste en attente, et repartira telle quelle.
    if (fiche && fiche.retrait && lu.etat.passkeys.some((x) => x.cred === fiche.retrait.cred)
      && lu.version < fiche.retrait.version && !(maintenant() > fiche.retrait.expire + K.TOLERANCE_HORLOGE)) nouvelle.retrait = fiche.retrait;
    // « Secours fait » suit le compte. L'attestation rendue par le serveur est un candidat comme le reste : elle doit
    // être signée par le wallet de ce coffre et désigner son accès de secours actuel. Si le serveur n'en rend pas,
    // celle que l'appareil connaît reste, tant qu'elle vaut encore pour ce coffre.
    const pourSecours = { service: reglages.origine, environnement: reglages.environnement, projet: reglages.projet, compte, coffre: lu.etat.coffre };
    const relire = (s) => relireSecours(s, pourSecours);
    try {
      if (rendu.secours !== undefined) {
        if (!rendu.secours || typeof rendu.secours.message !== 'string' || typeof rendu.secours.signature !== 'string') refuser('CandidatRefuse', 'secours');
        nouvelle.secours = await relire(rendu.secours);
      } else if (fiche && fiche.secours) {
        try { nouvelle.secours = await relire(fiche.secours); } catch (_) { /* elle ne vaut plus pour ce coffre */ }
      }
      if (verifierDemande) verifierDemande();
    } catch (e) { session.fermer(); throw e; }
    const appris = !!nouvelle.secours && JSON.stringify(nouvelle.secours) !== JSON.stringify(fiche && fiche.secours);
    // Le rangement peut refuser (un autre compte vient d'être rangé ici, une copie non sauvegardée de ce même compte y
    // attend, ou la copie sauvegardée qui l'y attend est plus récente que cette réponse, ou de même version avec un autre
    // état : `RetourEnArriere`, `Divergence`, page.mjs) : la session ouverte se referme, et le refus remonte.
    if (typeof ranger === 'function') { try { await ranger(nouvelle); } catch (e) { session.fermer(); throw e; } dire('[connecter] un autre compte s\'ouvre ici : le compte ouvert passe dans la reserve | adresse ' + session.adresse); }
    else if (!fiche) { try { await stock.inscrire(nouvelle); } catch (e) { session.fermer(); throw e; } dire('[connecter] coffre recu du serveur et range sur cet appareil | adresse ' + session.adresse); }
    else if (lu.version > fiche.version || !fiche.garde || appris || nouvelle.cred !== fiche.cred || !!nouvelle.distante !== !!fiche.distante || !!nouvelle.synchro !== !!fiche.synchro
      || (nouvelle.poignee || null) !== (fiche.poignee || null)
      || !!nouvelle.ajout !== !!fiche.ajout || !!nouvelle.retrait !== !!fiche.retrait || !!fiche.retire
      || JSON.stringify(nouvelle.recuperation) !== JSON.stringify(fiche.recuperation)) {
      try { await stock.remplacer(fiche, nouvelle); } catch (e) { session.fermer(); throw e; }
      dire('[connecter] copie de l\'appareil mise a jour | version ' + lu.version);
    }
    else {
      // Seules les dates des clés ont pu changer : un simple affichage. Deux connexions ouvertes en même temps sur
      // cet appareil (deux fenêtres) apprennent les mêmes : la seconde trouve la copie déjà mise à jour, et ce n'est
      // pas une erreur. Rien d'autre n'est écrit sur ce chemin.
      if (JSON.stringify(nouvelle.acces) !== JSON.stringify(fiche.acces)) {
        try { await stock.remplacer(fiche, nouvelle); } catch (e) { if (!e || e.name !== 'StockChange') { session.fermer(); throw e; } }
      }
      dire('[connecter] ok : meme version que sur l\'appareil | adresse ' + session.adresse);
    }
    return session;
  }

  // ---------- Sortir la clé du wallet, à la demande du joueur (SORTIE-CLE.md) : le texte qu'une autre application de
  // wallet sait importer. Le compte ne change pas : même wallet, mêmes clés d'accès, même accès aux jeux.
  // Un geste NEUF sur la clé d'accès du compte : la session d'une connexion précédente ne sert à rien ici, et aucune
  // session ne sait rendre la clé (noyau.mjs). Le service d'abord, comme pour toute connexion : il rend la dernière
  // version du compte, et refuse une clé d'accès qu'il ne reconnaît plus. S'il ne répond pas, la copie de cet appareil
  // suffit (un geste de plus) : sortir sa clé ne doit pas dépendre de notre service. Sauf si le service a déjà dit ne
  // plus reconnaître la clé de cet appareil : alors rien ne sort d'ici (même règle que pour entrer dans un jeu).
  // RIEN N'EST ÉCRIT CHEZ LE SERVICE, ET AUCUNE ROUTE DE PLUS : seulement ce qu'une connexion fait déjà.
  //   horsJeu       OBLIGATOIRE : une fonction synchrone que la page tient à jour. Elle rend exactement `true` tant que
  //                 cette page n'a pas été ouverte par un autre site et qu'aucune demande d'un jeu n'y vit. Si elle
  //                 manque, échoue ou rend autre chose : `SortieRefusee`. La clé ne se sort jamais pour un jeu.
  //   encoreVoulue  facultatif : une fonction synchrone (« l'écran où le joueur l'a demandé est toujours là »). Si
  //                 elle ne rend pas exactement `true` : `SortieAbandonnee`.
  //   adresseAttendue  facultatif : l'adresse du wallet que la page a montrée au joueur avant de lui demander de
  //                 confirmer. Elle est comparée au compte rangé sur l'appareil au départ, puis juste avant le geste,
  //                 puis au compte que le service vient d'accepter (avant de lire la clé), et une dernière fois à la
  //                 clé lue avant de la rendre. Un écart, et rien ne sort : `SortieAutreWallet`. Sans elle, une autre
  //                 page de cet appareil qui range un autre compte entre l'avertissement et le geste ferait sortir la
  //                 clé de ce compte-là (réserve du contrôleur du 25/11/2026).
  // Les deux questions sont posées avant tout, juste avant le geste, juste avant de lire la clé, et une dernière fois
  // avant de la rendre : un refus à ce moment-là, et la clé lue est lâchée sans être rendue.
  // Rend { adresse, cle, quand } : `cle`, le texte à importer ; `quand`, l'heure de cet appareil, en secondes.
  // Ce texte ne passe par aucun autre endroit : ni le relevé, ni la copie de l'appareil, ni le service.
  // (Second lot possible : une déclaration « clé sortie le … », signée par la clé du wallet et gardée par le service.
  // Elle se signerait ici même, par la session encore ouverte, avant de la refermer ; voir SORTIE-CLE.md.)
  const ACCEPTES = new WeakMap();
  async function sortirCle({ horsJeu, encoreVoulue, adresseAttendue } = {}) {
    if (adresseAttendue !== undefined && (typeof adresseAttendue !== 'string' || !adresseAttendue)) refuser('SortieAutreWallet');
    const visee = adresseAttendue;
    const viseeTenue = (adresse) => { if (visee !== undefined && adresse !== visee) refuser('SortieAutreWallet'); };
    const permis = () => {
      let seule = false;
      try { seule = typeof horsJeu === 'function' && horsJeu() === true; } catch (_) { seule = false; }
      if (!seule) refuser('SortieRefusee', 'jeu');
      if (encoreVoulue !== undefined) {
        let voulue = false;
        try { voulue = typeof encoreVoulue === 'function' && encoreVoulue() === true; } catch (_) { voulue = false; }
        if (!voulue) refuser('SortieAbandonnee');
      }
    };
    permis();
    const fiche = await stock.lire();
    if (!fiche) refuser('PasDeCoffre');
    if (!fiche.garde) refuser('NonGarde');
    viseeTenue(fiche.coffre && fiche.coffre.adresse);
    let cle = null, adresse = null;
    const lire = async ({ coffre, cred, sortie }) => {
      permis();
      if (!coffre || typeof cred !== 'string') refuser('OuvertureRefusee', 'compte');
      viseeTenue(coffre.adresse);   // le compte que le service vient d'accepter : avant de lire la clé
      const texte = await N.sortirCle(coffre, cred, sortie);
      cle = texte; adresse = coffre.adresse;
    };
    let session = null;
    // Juste avant le geste : les deux questions, et le compte rangé à cet instant, s'il y a un wallet attendu.
    const avantGeste = async () => {
      permis();
      if (visee === undefined) return;
      const rangee = await stock.lire();
      viseeTenue(rangee && rangee.coffre && rangee.coffre.adresse);
      permis();
    };
    try { session = await connecter({ avantGeste, avecSortie: lire }); }
    catch (e) {
      cle = null;
      if (!serviceEnPanne(e)) throw e;
      // C'EST L'ÉTAT COURANT DE L'APPAREIL QUI DÉCIDE, relu ici, pas la fiche lue au départ : entre-temps, une autre
      // page de cet appareil a pu apprendre que sa clé d'accès n'est plus reconnue, ou ranger un autre compte
      // (réserve du contrôleur du 24/11/2026 : l'ancien état servait encore au repli).
      const courante = await stock.lire();
      if (!courante) refuser('PasDeCoffre');
      if (courante.retire) refuser('AccesNonReconnu');
      if (!courante.garde || courante.compte !== fiche.compte || courante.cred !== fiche.cred || !courante.coffre || courante.coffre.adresse !== fiche.coffre.adresse) refuser('StockChange');
      dire('[sortie] serveur injoignable : ouverture de la copie de cet appareil');
      permis();
      const { sortie } = await demander(N.hasard(32), courante.cred, 'sortir', aidePour(courante));
      try { await lire({ coffre: courante.coffre, cred: courante.cred, sortie }); } finally { sortie.fill(0); }
      // Le geste a pris du temps : l'état de l'appareil est relu une dernière fois avant de rendre la clé.
      const finale = await stock.lire();
      if (!finale || finale.retire || finale.compte !== courante.compte || finale.cred !== courante.cred) { cle = null; refuser(finale && finale.retire ? 'AccesNonReconnu' : 'StockChange'); }
    }
    if (session) session.fermer();
    try { permis(); } catch (e) { cle = null; throw e; }
    if (typeof cle !== 'string' || !cle || adresse !== fiche.coffre.adresse) { cle = null; refuser('OuvertureRefusee', 'cle'); }
    try { viseeTenue(adresse); } catch (e) { cle = null; throw e; }
    dire('[sortie] cle du wallet sortie, a la demande du joueur | adresse ' + adresse);
    return { adresse, cle, quand: maintenant() };
  }

  // La copie rangée à cet instant est-elle marquée « clé plus reconnue » ? Relu au moment d'un repli sans le service.
  const copieRetiree = async () => { const f = await stock.lire(); return !!(f && f.retire); };
  // ---------- Ouvrir la copie de l'appareil, sans le serveur.
  async function ouvrirLocal() {
    const fiche = await stock.lire();
    if (!fiche) refuser('PasDeCoffre');
    const { sortie } = await demander(N.hasard(32), fiche.cred, 'ouvrir', aidePour(fiche));
    try { return await N.ouvrirParPasskey(fiche.coffre, fiche.cred, sortie); } finally { sortie.fill(0); }
  }

  // ---------- Entrer dans un jeu avec un coffre existant : l'ouvrir, puis signer la preuve de connexion.
  // Le serveur d'abord (il rend la dernière version du coffre) ; s'il ne répond pas, la copie de l'appareil suffit.
  // Avec `identite` (le contexte d'identité de la demande du jeu) : la preuve est en version 2, la remise est demandée
  // au service, et le résultat est { adresse, preuve, remise }. Ici, pas de repli sur la copie de l'appareil : la
  // remise demande le service. Un refus de la remise remonte sous son nom (`AdresseRequise`, `RemiseDejaFaite`…) :
  // rien n'est alors rendu, et rien ne doit partir au jeu.
  // `encoreVoulue`, avec `identite` ou sur le chemin unique : une fonction synchrone que la page tient à jour (« c'est la
  // demande vivante de ce jeu »). Le service puis le geste prennent du temps, et la demande peut mourir entre-temps.
  // La question est posée juste avant le geste, puis juste avant la preuve et la remise : si la réponse n'est pas
  // exactement `true`, refus `DemandeRetiree`, sans geste dans le premier cas, sans preuve ni remise dans le second
  // (dans un parcours ordinaire, la continuation rendue reste en main). Sur le chemin unique, on revérifie aussi avant
  // d'envoyer le geste et de ranger le compte, car l'ouverture peut changer le compte actif.
  // `attendue`, facultatif : le wallet que le jeu attend. Un autre compte sur cet appareil, et rien n'est demandé
  // (`AutreWallet`, sans geste) ; sans compte ici, la clé qui répond doit être celle de ce wallet, jugée avant que rien
  // ne soit rangé sur l'appareil (`accepter`) : sinon `AutreWallet`, et l'appareil ne change pas.
  // `exclue`, facultatif : le wallet que le jeu vient de refuser pour ce compte du jeu (le champ `refuse` de sa demande).
  // Ouvert sur cet appareil : rien n'est demandé (`WalletRefuse`, sans geste). Sinon la clé qui répond ne doit pas être
  // la sienne, jugée avant que rien ne soit rangé (`accepter`), puis une dernière fois avant la preuve (une copie
  // ouverte sans réseau compris). Il ne change pas le wallet attendu : seul le serveur du jeu juge la preuve.
  // `exigerCeCompte` et `ouverte` : le chemin unique d'un jeu qui a donné son indice (voir `connecter`). Sans repli sur
  // la copie de l'appareil : c'est le service qui dit que la clé est celle du compte de l'identité confirmée.
  async function prouver({ jeu, defi, identite, encoreVoulue, attendue, exclue, exigerCeCompte, ouverte }) {
    if (attendue !== undefined && (typeof attendue !== 'string' || !attendue)) refuser('AutreWallet');
    if (exclue !== undefined && (typeof exclue !== 'string' || !exclue)) refuser('WalletRefuse');
    const fiche = await stock.lire();
    if (attendue !== undefined && fiche && fiche.coffre && fiche.coffre.adresse !== attendue) refuser('AutreWallet');
    // Sur le chemin unique (`ouverte`), le compte ouvert ici n'est pas désigné : il ne bloque rien avant le geste. La clé
    // qui répondra, elle, est jugée comme toujours (`accepter`).
    const pourTous = exigerCeCompte === true && ouverte === true;
    if (exclue !== undefined && fiche && fiche.coffre && fiche.coffre.adresse === exclue && !pourTous) refuser('WalletRefuse');
    const voulue = () => { if (typeof encoreVoulue === 'function' && encoreVoulue() !== true) refuser('DemandeRetiree'); };
    const verifierDemande = pourTous && typeof encoreVoulue === 'function' ? voulue : null;
    const pasLuiOptions = Object.assign(exclue !== undefined ? { exclue } : {}, exigerCeCompte === true ? { exigerCeCompte: true, ouverte: ouverte === true, verifierDemande } : {});
    if (fiche && !fiche.garde && !pourTous) refuser('NonGarde');
    if (identite) {
      const contexte = contexteIdentite(identite);
      const ouverte = await connecter(Object.assign({ pourJeu: true, avantGeste: verifierDemande ? undefined : voulue, attendue }, pasLuiOptions));
      try {
        if (exclue !== undefined && ouverte.adresse === exclue) refuser('WalletRefuse');
        voulue();
        const preuve = await ouverte.prouverConnexion2(Object.assign({ service: reglages.origine, jeu, defi, maintenant: maintenant() }, contexte));
        return { adresse: ouverte.adresse, preuve, remise: await remettre(preuve, ouverte.adresse) };
      } finally { ouverte.fermer(); }
    }
    let session;
    try { session = await connecter(attendue !== undefined || exclue !== undefined || exigerCeCompte === true ? Object.assign(attendue !== undefined ? { attendue } : {}, pasLuiOptions) : undefined); }
    catch (e) {
      if (!fiche || exigerCeCompte === true || !serviceEnPanne(e)) throw e;
      // Le serveur ne reconnaît plus la clé de cet appareil (peut-être retirée) : sa copie ne sert plus à entrer dans un
      // jeu, même sans réseau. L'état courant est relu : une autre page de cet appareil a pu l'apprendre entre-temps.
      if (fiche.retire || (await copieRetiree())) refuser('AccesNonReconnu');
      dire('[jeu] serveur injoignable : ouverture de la copie de cet appareil');
      session = await ouvrirLocal();
    }
    try {
      if (exclue !== undefined && session.adresse === exclue) refuser('WalletRefuse');
      if (verifierDemande) verifierDemande();
      const preuve = await session.prouverConnexion({ service: reglages.origine, jeu, defi, maintenant: maintenant() });
      return { adresse: session.adresse, preuve };
    } finally { session.fermer(); }
  }

  // ---------- Signer une opération demandée par un jeu. `octets` : ce que le jeu a envoyé (le message, ou, pour une
  // opération nommée, la transaction partiellement signée) ; `lecture` : le texte unique du jugement que la page a
  // montré au joueur (`cle` de `lireDemande`) ; `adresse` : le wallet que le jeu attend ; `contexte` : voir
  // `lireDemande` (rien, { jeu, fiche }, ou { jeu, fiche, operation, version }). Les octets sont copiés puis rejugés
  // ici avant le geste, et le coffre ouvert les rejuge encore juste avant de signer (noyau) : si le jugement n'est
  // pas exactement celui montré, rien n'est signé (`OperationChangee`).
  // Un seul geste : la connexion (le serveur d'abord ; s'il ne répond pas, la copie de l'appareil). La session est
  // refermée aussitôt. Rien n'est envoyé au réseau d'ici : c'est le jeu qui diffuse.
  // `encoreValide`, s'il est donné : une fonction que la page tient à jour (« cette demande du jeu est-elle encore
  // celle qui vit, ni expirée, ni retirée, ni remplacée ? »). Le geste peut durer des minutes : elle est appelée
  // une fois, après l'ouverture du coffre et juste avant la signature (dans le coffre ouvert, noyau.mjs). Si elle
  // ne rend pas exactement `true` : `OperationExpiree`, rien n'est signé. La page n'a alors rien à rendre au jeu
  // que son refus « expiree ».
  async function signerOperation({ octets, lecture, adresse, contexte, encoreValide }) {
    const fiche = await stock.lire();
    if (!fiche) refuser('PasDeCoffre');
    if (!fiche.garde) refuser('NonGarde');
    if (!(octets instanceof Uint8Array) || typeof lecture !== 'string') refuser('OperationRefusee', 'demande');
    if (encoreValide !== undefined && typeof encoreValide !== 'function') refuser('OperationRefusee', 'encoreValide');
    if (typeof adresse !== 'string' || fiche.coffre.adresse !== adresse) refuser('AutreWallet');
    const copie = Uint8Array.from(octets);   // nos propres octets : ce qui sera signé ne peut plus changer d'ailleurs
    if ((await O.lireDemande(copie, { wallet: adresse, contexte })).cle !== lecture) refuser('OperationChangee');
    let session;
    try { session = await connecter(); }
    catch (e) {
      if (!serviceEnPanne(e)) throw e;
      if (fiche.retire || (await copieRetiree())) refuser('AccesNonReconnu');   // même règle que pour entrer dans un jeu
      dire('[operation] serveur injoignable : ouverture de la copie de cet appareil');
      session = await ouvrirLocal();
    }
    try {
      if (session.adresse !== adresse) refuser('AutreWallet');
      const signature = await session.signerOperation(copie, lecture, contexte, encoreValide);
      dire('[operation] signee par le coffre | wallet ' + session.adresse);
      return { adresse: session.adresse, signature };
    } finally { session.fermer(); }
  }

  // ---------- La mission des 12 mots. Un geste (la connexion) : les mots sont lus dans le coffre ouvert, et cette
  // session-là est refermée aussitôt. `valider(mots)` reçoit les mots dans l'ordre que le joueur a donné. C'est une
  // vraie restauration : le coffre fermé de l'appareil est rouvert par ces mots seuls, et c'est la clé retrouvée
  // ainsi, et aucune autre, qui signe la déclaration « secours fait » avant qu'elle parte au serveur. Si les mots
  // n'ouvrent pas, rien n'est envoyé et rien n'est dit de plus que « non ».
  // Ce que le serveur range est une déclaration du détenteur de la clé du wallet, liée à l'accès de secours en
  // place. Elle ne prouve pas qu'un papier existe.
  async function mission() {
    const avant = await stock.lire();
    if (!avant) refuser('PasDeCoffre');
    if (!avant.garde) refuser('NonGarde');
    const session = await connecter();
    let mots, langue;
    try { mots = await session.lireMots(); langue = session.langue; } finally { session.fermer(); }
    // Avec la récupération, sur un coffre qui porte un vérifieur : la déclaration désigne aussi l'identité qui pourra
    // demander la remise du coffre. Le joueur donne donc son e-mail et son code (demanderCode, validerCode) entre la
    // vérification des mots et la déclaration. L'empreinte du jeton reçu est dans ce que la clé du wallet signe.
    const exige = avecRecuperation && avant.coffre.v === 3;
    // Une déclaration déjà partie, dont la réponse s'est peut-être perdue : elle repart telle quelle avant toute autre.
    let partie = null;
    const lire = async () => {
      const fiche = await stock.lire();
      if (!fiche || fiche.compte !== avant.compte) refuser('StockChange');
      return fiche;
    };
    const ranger = async (fiche, secours) => {
      await stock.remplacer(fiche, Object.assign({}, fiche, { secours }));
      partie = null;
      dire('[mission] secours atteste par la cle du wallet, et range chez nous' + (secours.lie ? ' | identite de recuperation liee' : ''));
      return true;
    };
    return {
      mots, langue, identiteRequise: exige,
      // Les mots, dans l'ordre donné par le joueur, rouvrent-ils vraiment le coffre ? Rien ne part.
      async verifier(donnes) {
        const fiche = await lire();
        try { (await N.ouvrirParSecours(fiche.coffre, donnes)).fermer(); }
        catch (_) { refuser('MotsRefuses'); }   // un seul refus, quel que soit ce qui cloche : aucun indice
        return true;
      },
      async valider(donnes) {
        const fiche = await lire();
        let ouvert;
        try { ouvert = await N.ouvrirParSecours(fiche.coffre, donnes); }
        catch (_) { refuser('MotsRefuses'); }
        try {
          if (partie) {
            try { await api('/secours/attester', partie.demande); return await ranger(fiche, partie.secours); }
            catch (e) { if (coupure(e)) throw e; partie = null; }
          }
          if (exige && !preuveIdentite) refuser('IdentiteRequise');
          const d = await api('/secours/defi', { compte: fiche.compte });
          K.controlerDuree(d.expire, maintenant());
          const contexte = { service: reglages.origine, environnement: reglages.environnement, projet: reglages.projet,
            compte: fiche.compte, defi: d.defi, expire: d.expire, avant: { version: fiche.version, empreinte: fiche.empreinte } };
          if (exige) contexte.identite = await K.empreinte(te.encode(preuveIdentite));
          const a = await ouvert.attesterSecours(contexte);
          const secours = { message: K.b64u(a.message), signature: K.b64u(a.signature), lie: exige };
          const demande = { compte: fiche.compte, defi: d.defi, message: secours.message, signature: secours.signature };
          if (exige) demande.preuve = preuveIdentite;
          partie = { demande, secours };
          try { await api('/secours/attester', demande); }
          catch (e) {
            if (coupure(e)) throw e;
            partie = null;
            // La confirmation de l'adresse a expiré, ou cette adresse ne convient pas : la page en redemande une.
            if (e && ['IdentiteRefusee', 'IdentiteDejaLiee', 'AutreIdentite'].includes(e.name)) preuveIdentite = null;
            throw e;
          }
          if (exige) preuveIdentite = null;   // elle a servi
          return await ranger(await lire(), secours);
        } finally { ouvert.fermer(); }
      },
      fermer() { for (let i = 0; i < mots.length; i++) mots[i] = ''; },
    };
  }

  // ---------- Retrouver son coffre sans appareil : les 12 mots et un code reçu par e-mail.
  // Avant : demanderCode puis validerCode (la preuve d'identité reste en mémoire). Puis `retrouver(mots)` :
  //   1. un défi contre la preuve d'identité ; le serveur annonce le compte, le coffre, la génération et la langue ;
  //   2. les mots sont décodés ici, la clé de récupération dérivée, le message de récupération signé. Rien des mots
  //      ne part : seulement cette signature ;
  //   3. le serveur remet le coffre fermé. C'est un candidat : son autorisation signée par le wallet est relue, puis
  //      il est RÉELLEMENT rouvert avec les mots (adresse, preuve locale, vérifieur). Tout écart : rien n'est gardé.
  // Ce qui est retrouvé reste en mémoire, jamais dans le stockage : il n'y a pas encore de passkey pour le fermer
  // sur cet appareil. `garder(nom)` crée cette passkey et l'ajoute au coffre.
  // Un seul refus pour les mots (« MotsRefuses »), que le serveur ait refusé ou que les mots ne s'écrivent pas.
  let retrouve = null;
  let remise = null;   // la dernière demande de remise partie : si sa réponse s'est perdue, elle repart telle quelle
  let defiLibre = null;   // un défi reçu mais pas utilisé (les mots ne s'écrivaient pas) : il ressert, au lieu d'en redemander un
  const oublierRetrouve = () => { if (retrouve) { retrouve.mots.fill(''); retrouve = null; } };
  // La langue des 12 mots du compte à retrouver : celle de sa liste, que le service annonce avec le défi (la clé de
  // récupération ne se dérive que dans cette langue). La page l'écrit au-dessus des cases, comme à la mission
  // (relecture de Fable du 02/12/2026, défaut 10) ; un service hostile pourrait mentir, et il tient déjà la remise.
  // `preparerRetrouver` demande ce défi dès que l'adresse est confirmée, avant que les mots soient tapés : il ne prend
  // aucun essai (l'essai se prend à la remise), et il ressert à la validation des mots tant qu'il vit encore une
  // demi-minute, au lieu d'en demander un autre. Une panne ou un refus ne change rien : la langue reste inconnue, la page
  // n'affirme rien, et la validation des mots demande son défi comme avant. `langueAttendue` : la langue annoncée pour la
  // preuve d'identité en mémoire, ou rien.
  let langueConnue = null;   // { preuve, langue }
  let defiEnVol = null;      // la demande de `preparerRetrouver`, le temps de sa réponse (elle ne rejette jamais)
  const retenirLangue = (preuve, d) => { if (d && N.LANGUES.includes(d.langue)) langueConnue = { preuve, langue: d.langue }; };
  function langueAttendue() { return langueConnue && preuveIdentite && langueConnue.preuve === preuveIdentite ? langueConnue.langue : null; }
  async function preparerRetrouver() {
    if (!avecRecuperation || !preuveIdentite || retrouve) return langueAttendue();
    if (defiLibre && defiLibre.preuve === preuveIdentite && defiLibre.d.expire > maintenant() + 30) return langueAttendue();
    if (!defiEnVol) {
      const preuve = preuveIdentite;
      defiEnVol = (async () => {
        try {
          const d = await api('/secours/ouvrir/defi', { preuve });
          if (!d || typeof d.defi !== 'string' || typeof d.compte !== 'string' || typeof d.coffre !== 'string'
            || !Number.isSafeInteger(d.generation) || !N.LANGUES.includes(d.langue)) return;
          K.controlerDuree(d.expire, maintenant());
          if (preuve !== preuveIdentite) return;   // une autre adresse a été confirmée entre-temps : ce défi n'est pas le sien
          defiLibre = { preuve, d }; retenirLangue(preuve, d);
          dire('[retrouver] defi recu avant les mots : la langue des mots est connue');
        } catch (e) { dire('[retrouver] defi avant les mots : ' + ((e && e.name) || 'erreur') + ' ; la langue des mots reste inconnue'); }
        finally { defiEnVol = null; }
      })();
    }
    await defiEnVol;
    return langueAttendue();
  }
  async function retrouver(mots) {
    if (!avecRecuperation) refuser('RecuperationEteinte');
    if (await stock.lire()) refuser('DejaUnCoffre');
    if (!preuveIdentite) refuser('IdentiteRequise');
    if (!Array.isArray(mots) || mots.length !== 12) refuser('MotsRefuses');
    const donnes = mots.map((m) => String(m));
    oublierRetrouve();
    if (defiEnVol) await defiEnVol;   // le défi demandé avant les mots est en route : il servira ici
    if (!(remise && remise.preuve === preuveIdentite && remise.mots.join(' ') === donnes.join(' '))) {
      remise = null;
      let d = defiLibre && defiLibre.preuve === preuveIdentite && defiLibre.d.expire > maintenant() + 30 ? defiLibre.d : null;
      defiLibre = null;
      if (!d) {
        try { d = await api('/secours/ouvrir/defi', { preuve: preuveIdentite }); }
        catch (e) { if (e && e.name === 'IdentiteRefusee') preuveIdentite = null; throw e; }
        if (!d || typeof d.defi !== 'string' || typeof d.compte !== 'string' || typeof d.coffre !== 'string'
          || !Number.isSafeInteger(d.generation) || !N.LANGUES.includes(d.langue)) refuser('CandidatRefuse', 'defi');
        K.controlerDuree(d.expire, maintenant());
      }
      retenirLangue(preuveIdentite, d);
      let signe;
      try {
        signe = await N.signerRecuperation(donnes, d.langue, { service: reglages.origine, environnement: reglages.environnement, projet: reglages.projet,
          compte: d.compte, coffre: d.coffre, generation: d.generation, defi: d.defi, expire: d.expire });
      } catch (e) {
        // Ces mots ne s'écrivent pas dans cette langue : rien n'est parti, et le défi, intact, resservira.
        if (e && e.name === 'MotsInvalides') { defiLibre = { preuve: preuveIdentite, d }; refuser('MotsRefuses'); }
        throw e;
      }
      remise = { preuve: preuveIdentite, mots: donnes.slice(), d,
        demande: { preuve: preuveIdentite, defi: d.defi, message: K.b64u(signe.message), signature: K.b64u(signe.signature) } };
    }
    const d = remise.d;
    let rendu;
    try { rendu = await api('/secours/ouvrir', remise.demande); }
    catch (e) {
      if (coupure(e)) throw e;   // la demande est gardée : elle repartira telle quelle, sans essai de plus
      remise.mots.fill(''); remise = null;
      if (e && e.name === 'RecuperationRefusee') refuser('MotsRefuses');
      throw e;
    }
    remise.mots.fill(''); remise = null;
    preuveIdentite = null;   // le serveur l'a consommée avec la remise
    if (!rendu || typeof rendu.etat !== 'string' || typeof rendu.message !== 'string' || typeof rendu.signature !== 'string') refuser('CandidatRefuse', 'forme');
    const attendu = { service: reglages.origine, environnement: reglages.environnement, projet: reglages.projet, compte: d.compte, coffre: d.coffre };
    const lu = await K.relireEtat({ message: K.deB64u(rendu.message), signature: K.deB64u(rendu.signature, 64), etat: te.encode(rendu.etat) }, attendu);
    if (lu.gestion.compte !== d.compte || rendu.compte !== d.compte) refuser('CandidatRefuse', 'compte');
    if (rendu.version !== lu.version || rendu.empreinte !== lu.empreinte) refuser('CandidatRefuse', 'annonce');
    if (lu.etat.coffre.v !== 3) refuser('CandidatRefuse', 'format');
    // L'ouverture réelle par les mots : l'adresse, la preuve locale, et le vérifieur recalculé.
    try { (await N.ouvrirParSecours(lu.etat.coffre, donnes)).fermer(); }
    catch (_) { refuser('CandidatRefuse', 'ce coffre ne s ouvre pas avec ces mots'); }
    let secours = null;
    if (rendu.secours !== undefined) {
      if (!rendu.secours || typeof rendu.secours.message !== 'string' || typeof rendu.secours.signature !== 'string') refuser('CandidatRefuse', 'secours');
      secours = await relireSecours(rendu.secours, Object.assign({}, attendu, { coffre: lu.etat.coffre }));
    }
    retrouve = { compte: d.compte, etat: lu.etat, version: lu.version, empreinte: lu.empreinte, secours, recuperation: lireAdresses(rendu.recuperation), mots: donnes.slice() };
    dire('[retrouver] coffre remis par le serveur et rouvert par les 12 mots | adresse ' + lu.etat.coffre.adresse + ' | acces deja inscrits ' + lu.etat.passkeys.length);
    return { adresse: lu.etat.coffre.adresse, acces: lu.etat.passkeys.length };
  }

  // Garder le coffre retrouvé sur cet appareil : une nouvelle passkey, ajoutée au coffre. Deux gestes.
  //   1. créer la passkey, sur un défi du serveur. Les passkeys déjà inscrites sont exclues : si le gestionnaire de
  //      cet appareil en possède une, il refuse de créer (sinon, pour un même compte, il pourrait REMPLACER l'ancienne
  //      avant que le serveur ait rien accepté). La page propose alors de se connecter avec elle ;
  //   2. la faire répondre, sur le même défi : cela prouve au serveur qu'elle répond vraiment, et donne la sortie
  //      qui fermera l'accès : celle d'une vraie demande, comme à la prochaine connexion.
  // Puis le noyau fabrique le nouvel état et la clé du wallet l'autorise ; la fiche est rangée sur l'appareil AVANT
  // l'envoi. La passkey de l'appareil perdu n'est pas retirée ici : elle ouvre toujours ce coffre, jusqu'à ce que le
  // joueur la retire (`retirerAcces`, que la page propose aussitôt après).
  async function garder(nom) {
    if (!retrouve) refuser('RienARetrouver');
    if (await stock.lire()) refuser('DejaUnCoffre');
    const r = retrouve, etat = r.etat;
    if (etat.passkeys.length >= 8) refuser('TropDAcces');   // avant d'inviter à créer une passkey qui serait refusée
    const d = await api('/acces/defi', { compte: r.compte });
    K.controlerDuree(d.expire, maintenant());
    const defi = K.deB64u(d.defi, 32);
    let c;
    try {
      c = await appareil.creer({
        challenge: defi, rp: { name: nom, id: reglages.rpId }, user: { id: K.deB64u(r.compte, 16), name: nom, displayName: nom },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
        excludeCredentials: etat.passkeys.map((x) => ({ type: 'public-key', id: K.deB64u(x.cred) })),
        authenticatorSelection: { residentKey: 'required', requireResidentKey: true, userVerification: 'required' },
        attestation: 'none', timeout: 120000, extensions: extensionPrf,
      });
    } catch (e) { if (e && e.name === 'InvalidStateError') refuser('DejaUneCle'); throw e; }
    const cred = K.b64u(octets(c.rawId));
    dire('[garder] ' + await decrire(c));
    if (personneVerifiee(c) === false) refuser('VerificationAbsente');
    const alg = ALGORITHMES[c.response.getPublicKeyAlgorithm()];
    if (!alg) refuser('PasskeyRefusee', 'algorithme');
    const cle = await K.empreinte(octets(c.response.getPublicKey()));
    const { a, sortie } = await demander(defi, cred, 'garder, second geste', aidePourNeuve(c));
    let fait;
    try {
      K.controlerDuree(d.expire, maintenant());   // juste avant de signer : les deux gestes ont pris du temps
      fait = await N.ajouterAcces({ coffre: etat.coffre, par: { mots: r.mots }, sortiePrf: sortie, passkey: { cred: octets(c.rawId), alg, cle }, passkeys: etat.passkeys,
        contexte: { service: reglages.origine, environnement: reglages.environnement, projet: reglages.projet,
          compte: r.compte, defi: d.defi, expire: d.expire, avant: { version: r.version, empreinte: r.empreinte } } });
    } finally { sortie.fill(0); }
    const texte = new TextDecoder().decode(fait.etat);
    const envoi = { compte: r.compte, defi: d.defi, passkey: pourCreation(c), possession: pourConnexion(a), etat: texte,
      message: K.b64u(fait.message), signature: K.b64u(fait.signature) };
    const fiche = { compte: r.compte, cred, coffre: fait.coffre, etat: texte, message: envoi.message, signature: envoi.signature,
      version: fait.coffre.version, empreinte: fait.empreinte, garde: false, envoi, vers: '/acces/ajouter' };
    if (r.secours) fiche.secours = r.secours;
    if (r.recuperation) fiche.recuperation = r.recuperation;
    if (transportsDe(c)) fiche.transports = transportsDe(c);
    if (synchronisable(c) === true) fiche.synchro = true;
    // D'abord sur l'appareil, comme à la création. C'est une copie provisoire (`garde: false`) : si ce compte attend
    // déjà dans la réserve de la page (plusieurs comptes dans un navigateur), sa copie y reste, avec ce qu'elle porte,
    // jusqu'à ce que le service accepte cette clé (page.mjs, `stock`).
    await stock.inscrire(fiche);
    oublierRetrouve();
    dire('[garder] nouvel acces fabrique et range sur l\'appareil | adresse ' + fait.coffre.adresse + ' | version ' + fait.coffre.version);
    return envoyer(fiche);
  }
  // ---------- Donner sa propre clé à cet appareil. Le coffre s'ouvre ici avec la clé d'un autre appareil (un
  // téléphone, par QR code) : à chaque connexion, il faut donc l'autre appareil. Une fois cette clé ajoutée, cet
  // appareil suffit. Trois gestes, une seule fois :
  //   1. une connexion avec la clé existante : elle rend l'état courant du serveur, et la sortie qui ouvre le coffre ;
  //   2. créer la clé de cet appareil (les clés déjà inscrites sont exclues, comme dans `garder`) ;
  //   3. la faire répondre : la preuve qu'elle répond, et la sortie qui fermera son accès.
  // La fiche de l'appareil ne change pas tant que le serveur n'a pas accepté : l'ajout attend à côté d'elle
  // (`fiche.ajout`). Refusé pour de bon, il est retiré et le coffre s'ouvre comme avant, avec l'autre appareil.
  async function ajouterCetAppareil(nom) {
    const avant = await stock.lire();
    if (!avant) refuser('PasDeCoffre');
    if (!avant.garde) refuser('NonGarde');
    if (avant.ajout) return envoyerAjout(avant);
    if (avant.retrait) refuser('RetraitEnAttente');   // une écriture à la fois : celle qui attend d'abord
    const d0 = await api('/connexion/defi', {});
    const { a, sortie } = await demander(K.deB64u(d0.defi, 32), avant.cred, 'ajouter cet appareil, cle existante', aidePour(avant));
    try {
      const corps = pourConnexion(a);
      const rendu = await api('/connexion', { defi: d0.defi, passkey: corps });
      const { compte, poignee } = compteDeLaConnexion(rendu, corps.response.userHandle);
      (await accepter(rendu, { cred: corps.id, compte, poignee, sortie, fiche: avant, distante: a.authenticatorAttachment === 'cross-platform', synchro: synchronisable(a) })).fermer();
      return await ajouterAvec({ nom, compte: avant.compte, cred: corps.id, sortie });
    } finally { sortie.fill(0); }
  }
  // La suite de l'ajout, après la connexion avec la clé existante (`cred`, dont `sortie` est la sortie) : deux gestes,
  // créer la clé de cet appareil, puis la faire répondre. Appelée par `ajouterCetAppareil`, et par la main tenue d'une
  // demande de jeu (`tenirConnexion`), qui a déjà fait la connexion. La sortie reste dans ce client.
  // `encore` (la main tenue seulement) : appelé après les attentes, juste avant le geste de création et juste avant
  // d'employer la sortie gardée ; un refus arrête tout.
  async function ajouterAvec({ nom, compte, cred: credExistante, sortie, encore }) {
    const garder = () => { if (typeof encore === 'function') encore(); };
    {
      const fiche = await stock.lire();
      if (!fiche || fiche.compte !== compte || fiche.cred !== credExistante) refuser('StockChange');
      const etat = K.validerEtat(K.lireCanonique(te.encode(fiche.etat), K.TAILLE_ETAT));
      if (etat.passkeys.length >= 8) refuser('TropDAcces');
      // SOUS WINDOWS SEULEMENT (11/12/2026) : la nouvelle clé se crée sous SA POIGNÉE (voir `compteDeLaConnexion`). Le
      // service la donne avec le défi ; la page la recalcule (`K.poigneeDuDefi`) et n'accepte que celle-là, avant tout
      // geste : un identifiant d'utilisateur choisi par le service seul pourrait être celui d'une clé que ce navigateur
      // garde déjà (le gestionnaire de clés la REMPLACERAIT, comme pour `compteNeuf`), d'où aussi le refus d'une poignée
      // déjà connue ici. Un service qui ne connaît pas la poignée refuse la demande : rien n'est créé (jamais de repli
      // sur le numéro du compte, qui laisserait le gestionnaire de Google écraser l'ancienne clé).
      // Les clés exclues : sous Windows, seules celles que l'appareil SAIT synchronisables en sont retirées (la clé de
      // cette copie quand elle l'a dit) : la garder ferait refuser la création par Chrome (« déjà enregistrée » dans le
      // gestionnaire de Google), et la poignée l'empêche d'être remplacée. Celles dont on ne sait rien restent exclues.
      // Ailleurs, la demande et la création sont exactement celles d'avant.
      const avecPoignee = reglages.systeme === 'Windows';
      const d = await api('/acces/defi', avecPoignee ? { compte: fiche.compte, poignee: true } : { compte: fiche.compte });
      K.controlerDuree(d.expire, maintenant());
      const defi = K.deB64u(d.defi, 32);
      let poignee = null;
      if (avecPoignee) {
        poignee = await K.poigneeDuDefi(d.defi);
        if (d.poignee !== poignee) refuser('PoigneeRefusee', 'pas celle de ce defi');
        if ((await comptesConnus()).poignees.has(poignee)) refuser('PoigneeRefusee', 'deja connue ici');
      }
      const exclues = avecPoignee ? etat.passkeys.filter((x) => !(x.cred === fiche.cred && fiche.synchro === true)) : etat.passkeys;
      garder();   // avant le geste de création
      let c;
      try {
        c = await appareil.creer({
          challenge: defi, rp: { name: nom, id: reglages.rpId }, user: { id: poignee ? K.deB64u(poignee, 32) : K.deB64u(fiche.compte, 16), name: nom, displayName: nom },
          pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
          excludeCredentials: exclues.map((x) => ({ type: 'public-key', id: K.deB64u(x.cred) })),
          // La clé doit vivre sur CET appareil : c'est tout l'objet du geste.
          authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'required', requireResidentKey: true, userVerification: 'required' },
          attestation: 'none', timeout: 120000, extensions: extensionPrf,
        });
      } catch (e) { if (e && e.name === 'InvalidStateError') refuser('DejaUneCle'); throw e; }
      const cred = K.b64u(octets(c.rawId));
      dire('[ajouter cet appareil] ' + await decrire(c));
      if (personneVerifiee(c) === false) refuser('VerificationAbsente');
      const alg = ALGORITHMES[c.response.getPublicKeyAlgorithm()];
      if (!alg) refuser('PasskeyRefusee', 'algorithme');
      const cle = await K.empreinte(octets(c.response.getPublicKey()));
      garder();   // la création a pu durer : avant le geste suivant
      const neuve = await demander(defi, cred, 'ajouter cet appareil, nouvelle cle', aidePourNeuve(c));
      let fait;
      try {
        K.controlerDuree(d.expire, maintenant());
        garder();   // avant d'employer la sortie gardée
        fait = await N.ajouterAcces({ coffre: etat.coffre, par: { cred: fiche.cred, sortiePrf: sortie }, sortiePrf: neuve.sortie,
          passkey: { cred: octets(c.rawId), alg, cle }, passkeys: etat.passkeys,
          contexte: { service: reglages.origine, environnement: reglages.environnement, projet: reglages.projet,
            compte: fiche.compte, defi: d.defi, expire: d.expire, avant: { version: fiche.version, empreinte: fiche.empreinte } } });
      } finally { neuve.sortie.fill(0); }
      const texte = new TextDecoder().decode(fait.etat);
      // La poignée part avec l'envoi, et reste dans la demande en attente : une reprise la redéclare telle quelle.
      const ajout = { cred, transports: transportsDe(c) || undefined, synchro: synchronisable(c) === true || undefined, poignee: poignee || undefined, coffre: fait.coffre, etat: texte, message: K.b64u(fait.message), signature: K.b64u(fait.signature), version: fait.coffre.version, empreinte: fait.empreinte, expire: d.expire,
        envoi: Object.assign({ compte: fiche.compte, defi: d.defi, passkey: pourCreation(c), possession: pourConnexion(neuve.a), etat: texte, message: K.b64u(fait.message), signature: K.b64u(fait.signature) }, poignee ? { poignee } : {}) };
      const enAttente = Object.assign({}, fiche, { ajout });
      await stock.remplacer(fiche, enAttente);   // l'ajout attend à côté de la fiche, qui reste valable
      dire('[ajouter cet appareil] nouvelle cle fabriquee | version ' + fait.coffre.version);
      return await envoyerAjout(enAttente);
    }
  }
  // ---------- Une connexion TENUE un moment, pour la demande d'un jeu (« un nouvel appareil depuis le jeu », demande du
  // titulaire du 25/11/2026 ; relecture du contrôleur du même jour). Un geste : la connexion. Puis la main reste
  // ouverte, bornée dans le temps (DUREE_MAIN) et dans ses usages, pour que le joueur choisisse :
  //   - `adresse` : le wallet du compte ouvert ; il est égal à `adresseAttendue` (sinon `AutreWallet`, avant que rien
  //     ne soit rangé sur l'appareil) ;
  //   - `attache` : ce que la réponse de CE geste dit de la clé qui a répondu, jamais la fiche : « ici » (le
  //     navigateur annonce explicitement la plateforme de cet appareil), « ailleurs » (`cross-platform` : un
  //     téléphone, une clé de sécurité), « inconnu » (il n'annonce rien, ou une valeur qu'on ne connaît pas). Seul
  //     « ici » permet de dire « cet appareil entre déjà seul » et de refuser l'ajout pour cette raison. `distante`
  //     vaut « ailleurs » ;
  //   - `prouver({ jeu, defi, identite, encoreVoulue })` : la preuve de connexion de cette demande, par la session déjà
  //     ouverte, sans geste de plus. Une seule fois ;
  //   - `ajouter(nom)` : ajouter la clé de cet appareil. Deux gestes de plus (créer la clé, la faire répondre) : la
  //     sortie de la clé qui vient de répondre est gardée ICI, et jamais rendue à la page ni au jeu. Un ajout déjà
  //     rangé et resté en attente (une réponse perdue) repart tel quel, sans fabriquer une autre clé ;
  //   - `fermer()` : la session se referme et la sortie s'efface. Après DUREE_MAIN, la main se referme seule, et
  //     chaque usage rend `MainFermee`. LE MINUTEUR NE SUFFIT PAS (il peut dormir, un appareil en veille par
  //     exemple) : l'échéance est relue à chaque usage, et après chaque attente qui précède un nouveau geste ou
  //     l'emploi de la sortie gardée ; dépassée, la main se ferme, la sortie s'efface, et l'usage est refusé.
  // `avantGeste` et `pourJeu` : comme pour `connecter`.
  const DUREE_MAIN = 240000;
  // `autreAppareil` : comme pour `connecter`, la demande ne désigne pas la clé de cette copie (elle n'est plus reconnue).
  async function tenirConnexion({ adresseAttendue, avantGeste, pourJeu, autreAppareil } = {}) {
    if (typeof adresseAttendue !== 'string' || !adresseAttendue) refuser('AutreWallet');
    const avant = await stock.lire();
    if (avant && avant.coffre && avant.coffre.adresse !== adresseAttendue) refuser('AutreWallet');   // un autre compte est ici : aucun geste
    if (avant && !avant.garde) refuser('NonGarde');
    let garde = null;
    const session = await connecter({ pourJeu: pourJeu === true, avantGeste, attendue: adresseAttendue, autreAppareil: autreAppareil === true, garder: (g) => { garde = g; } });
    if (!garde || session.adresse !== adresseAttendue) { if (garde) garde.sortie.fill(0); session.fermer(); refuser('AutreWallet'); }
    let ouverte = true, prouvee = false, minuteur = null;
    const echeance = maintenant() + DUREE_MAIN / 1000;   // l'échéance absolue, relue à chaque usage (pas seulement le minuteur)
    const fermer = () => { if (!ouverte) return; ouverte = false; if (minuteur) clearTimeout(minuteur); garde.sortie.fill(0); session.fermer(); };
    minuteur = setTimeout(fermer, DUREE_MAIN);
    const tenue = () => {
      if (ouverte && maintenant() >= echeance) { fermer(); dire('[jeu] connexion tenue : echeance depassee, refermee'); }
      if (!ouverte) refuser('MainFermee');
    };
    // `gestionnaire` (sous Windows seulement) : la clé qui a répondu se dit de cet appareil (« ici ») ET synchronisable.
    // C'est celle d'un gestionnaire de mots de passe (celui de Google répond « platform ») : ce PC n'a pas encore sa
    // clé à lui, et l'ajout reste permis (sous la poignée). Ailleurs, toujours faux : rien ne change.
    const gestionnaire = reglages.systeme === 'Windows' && garde.attache === 'ici' && garde.synchro === true;
    dire('[jeu] connexion tenue pour la demande | adresse ' + session.adresse + ' | cle ' + ({ ici: 'de cet appareil', ailleurs: 'distante', inconnu: 'de provenance inconnue' })[garde.attache] + (gestionnaire ? ' (gestionnaire synchronise)' : ''));
    return {
      adresse: session.adresse,
      distante: garde.attache === 'ailleurs',
      attache: garde.attache,
      gestionnaire,
      async prouver({ jeu, defi, identite, encoreVoulue }) {
        tenue();
        if (prouvee) refuser('MainFermee', 'deja prouvee');
        prouvee = true;
        if (identite) {
          const contexte = contexteIdentite(identite);
          if (typeof encoreVoulue === 'function' && encoreVoulue() !== true) refuser('DemandeRetiree');
          const preuve = await session.prouverConnexion2(Object.assign({ service: reglages.origine, jeu, defi, maintenant: maintenant() }, contexte));
          return { adresse: session.adresse, preuve, remise: await remettre(preuve, session.adresse) };
        }
        const preuve = await session.prouverConnexion({ service: reglages.origine, jeu, defi, maintenant: maintenant() });
        return { adresse: session.adresse, preuve };
      },
      async ajouter(nom) {
        tenue();
        const fiche = await stock.lire();
        if (!fiche || fiche.coffre.adresse !== session.adresse) refuser('StockChange');
        if (fiche.ajout) return envoyerAjout(fiche);   // un ajout déjà rangé : il repart tel quel
        if (fiche.retrait) refuser('RetraitEnAttente');
        // « Déjà ici » (`DejaUneCle`) seulement quand c'est établi : le navigateur annonce la plateforme de cet appareil
        // (« ici »), ou la création trouve une clé de ce compte sur cet appareil (plus bas). Un rangement réécrit
        // entre-temps (un autre onglet, une autre clé distante) n'établit aucune clé locale : c'est un refus distinct,
        // `StockChange` (relecture du contrôleur du 26/11/2026).
        if (garde.attache === 'ici' && !gestionnaire) refuser('DejaUneCle');
        if (fiche.cred !== garde.cred) refuser('StockChange');
        // « inconnu » : l'ajout est permis. Si la clé qui a répondu était en fait sur cet appareil, la création la
        // trouve parmi les clés exclues et refuse (`DejaUneCle`) : rien n'est créé en double.
        tenue();
        return ajouterAvec({ nom, compte: fiche.compte, cred: garde.cred, sortie: garde.sortie, encore: tenue });
      },
      fermer,
    };
  }
  async function envoyerAjout(fiche) {
    const ajout = fiche.ajout;
    let accuse;
    try { accuse = await api('/acces/ajouter', ajout.envoi); }
    catch (e) {
      dire('[ajouter cet appareil] pas encore garde chez nous : ' + (e && e.name));
      const attendre = coupure(e) || ['Complet', 'AdmissionRefusee'].includes(e && e.name);
      if (!attendre) {
        // Un refus après un envoi au résultat inconnu ne prouve rien : l'ajout a pu aboutir la première fois. Il reste
        // en attente ; la prochaine connexion, qui lit l'état signé par la clé du wallet, tranchera. Sauf si le serveur
        // dit lui-même ce qui s'est passé (`AccesRetire` : ajouté, puis retiré depuis un autre appareil).
        if (ajout.incertain && !(e && e.name === 'AccesRetire')) return { adresse: fiche.coffre.adresse, garde: false, raison: e && e.name, inconnu: true };
        const sans = Object.assign({}, fiche); delete sans.ajout;
        await stock.remplacer(fiche, sans);
        dire('[ajouter cet appareil] ajout refuse pour de bon : rien ne change, le coffre s\'ouvre comme avant');
        return { adresse: fiche.coffre.adresse, garde: false, raison: e && e.name, annule: true };
      }
      if (coupure(e) && !ajout.incertain) await stock.remplacer(fiche, Object.assign({}, fiche, { ajout: Object.assign({}, ajout, { incertain: true }) }));
      return { adresse: fiche.coffre.adresse, garde: false, raison: e && e.name };
    }
    if (accuse.empreinte !== ajout.empreinte || accuse.adresse !== fiche.coffre.adresse || accuse.coffre !== fiche.coffre.id || accuse.version !== ajout.version) refuser('AccuseRefuse');
    const nouvelle = { compte: fiche.compte, cred: ajout.cred, coffre: ajout.coffre, etat: ajout.etat, message: ajout.message, signature: ajout.signature,
      version: ajout.version, empreinte: ajout.empreinte, garde: true };
    if (fiche.secours) nouvelle.secours = fiche.secours;
    if (fiche.recuperation) nouvelle.recuperation = fiche.recuperation;
    if (ajout.transports) nouvelle.transports = ajout.transports;
    if (ajout.synchro === true) nouvelle.synchro = true;
    if (typeof ajout.poignee === 'string') nouvelle.poignee = ajout.poignee;
    await stock.remplacer(fiche, nouvelle);
    dire('[ajouter cet appareil] garde chez nous : oui | cet appareil a maintenant sa propre cle' + (typeof ajout.poignee === 'string' ? ' (sous sa poignee)' : ''));
    return { adresse: fiche.coffre.adresse, garde: true };
  }

  // ---------- Mes clés d'accès : les clés d'accès de ce compte, et en retirer une (un appareil perdu, vendu, ou dont on
  // ne veut plus). Ce que la page affiche : pour chaque clé de l'état que cet appareil connaît, son numéro court (les
  // six caractères du relevé), la date de son inscription si le serveur l'a dite, et si c'est celle de cet appareil
  // (`ici` : la clé avec laquelle il ouvre ce compte). `attente` : la clé d'un retrait dont la réponse s'est perdue.
  // `adresse` : le wallet de la fiche que CETTE lecture vient de lire, celui à qui la liste appartient. La page ne la
  // montre que s'il est celui du compte qu'elle affiche : entre sa propre lecture et celle-ci, un autre onglet a pu
  // mettre un autre compte sur cet appareil.
  // La liste est celle de la dernière connexion de cet appareil : elle se met à jour à chaque connexion.
  async function appareils() {
    const fiche = await stock.lire();
    if (!fiche) refuser('PasDeCoffre');
    const etat = K.validerEtat(K.lireCanonique(te.encode(fiche.etat), K.TAILLE_ETAT));
    const liste = [];
    for (const k of etat.passkeys) {
      const date = (fiche.acces || []).find((x) => x.cred === k.cred);
      // `synchro` : cette clé est synchronisable (elle peut vivre sur plusieurs appareils). L'appareil ne le sait que
      // de la clé qui vient de lui répondre ; pour les autres, il ne dit rien.
      liste.push({ cred: k.cred, numero: await N.numeroDePasskey(k.cred), cree: date ? date.cree : null, ici: k.cred === fiche.cred,
        synchro: k.cred === fiche.cred && fiche.synchro === true ? true : null });
    }
    return { liste, attente: fiche.retrait ? fiche.retrait.cred : null, adresse: fiche.coffre.adresse };
  }
  // Retirer une clé d'accès. Un geste : la connexion avec la clé de CET appareil. Elle rend l'état courant du serveur
  // (la liste a pu changer ailleurs) et ouvre le coffre ; puis la clé du wallet signe le passage à l'état suivant :
  // l'ancien, moins cet accès. Deux refus avant toute signature, tenus aussi par le noyau et par le serveur :
  // `AccesEnCours` (on ne retire pas la clé qu'on a en main : il en reste donc toujours une) et `AccesAbsent` (elle
  // n'y est plus : la copie de l'appareil vient d'être mise à jour, la page redessine sa liste). Le serveur, lui,
  // refuse en plus le retrait du dernier accès (`DernierAcces`), qu'une page honnête ne peut pas demander.
  // La fiche de l'appareil ne change pas tant que le serveur n'a pas accepté : le retrait attend à côté d'elle
  // (`fiche.retrait`), avec la demande exacte. Si la réponse se perd, c'est elle qui repart, telle quelle
  // (`terminerRetrait`) : jamais un second retrait fabriqué à sa place, jamais « fait » ni « refusé » sans réponse.
  // `options.encoreVoulu`, s'il est donné : une fonction synchrone que la page tient à jour (« l'écran où le joueur a
  // confirmé ce retrait est toujours là »). Le geste prend du temps : la question est reposée après lui, juste avant
  // que la clé du wallet signe. Si la réponse n'est pas exactement `true` : `RetraitAbandonne`, rien n'est signé,
  // rien n'est rangé, rien ne part.
  async function retirerAcces(retire, options) {
    const voulu = () => { if (options && typeof options.encoreVoulu === 'function' && options.encoreVoulu() !== true) refuser('RetraitAbandonne'); };
    const avant = await stock.lire();
    if (!avant) refuser('PasDeCoffre');
    if (!avant.garde) refuser('NonGarde');
    if (avant.ajout) refuser('AjoutEnAttente');
    if (avant.retrait) {
      if (avant.retrait.cred !== retire) refuser('RetraitEnAttente');
      return envoyerRetrait(avant);
    }
    if (typeof retire !== 'string' || !retire) refuser('AccesAbsent');
    if (retire === avant.cred) refuser('AccesEnCours');
    const session = await connecter();
    try {
      const fiche = await stock.lire();
      if (!fiche || fiche.compte !== avant.compte || !fiche.garde || fiche.retrait || fiche.ajout) refuser('StockChange');
      const etat = K.validerEtat(K.lireCanonique(te.encode(fiche.etat), K.TAILLE_ETAT));
      if (retire === fiche.cred) refuser('AccesEnCours');
      if (!etat.passkeys.some((x) => x.cred === retire)) refuser('AccesAbsent');
      voulu();
      const d = await api('/acces/retirer/defi', { compte: fiche.compte });
      K.controlerDuree(d.expire, maintenant());
      voulu();   // le défi a pris du temps aussi
      // Le noyau repose la même question après chacune de ses attentes, et une dernière fois juste avant de signer
      // (défaut reproduit par Neo le 17/11 : l'écran quitté pendant la réouverture du coffre suivant laissait signer
      // et envoyer le retrait). On ne lui passe que la fonction : il ne sait rien de l'écran.
      const enCours = () => !(options && typeof options.encoreVoulu === 'function') || options.encoreVoulu() === true;
      const fait = await session.retirerAcces({ retire, passkeys: etat.passkeys, encoreVoulu: enCours,
        contexte: { service: reglages.origine, environnement: reglages.environnement, projet: reglages.projet,
          compte: fiche.compte, defi: d.defi, expire: d.expire, avant: { version: fiche.version, empreinte: fiche.empreinte } } });
      voulu();   // signé, mais rien n'est encore rangé ni envoyé : l'écran est-il toujours là ?
      const texte = new TextDecoder().decode(fait.etat), message = K.b64u(fait.message), signature = K.b64u(fait.signature);
      const retrait = { cred: retire, coffre: fait.coffre, etat: texte, message, signature, version: fait.coffre.version, empreinte: fait.empreinte, expire: d.expire,
        envoi: { compte: fiche.compte, defi: d.defi, etat: texte, message, signature } };
      const enAttente = Object.assign({}, fiche, { retrait });
      await stock.remplacer(fiche, enAttente);   // le retrait attend à côté de la fiche, qui reste valable
      dire('[appareils] retrait signe par le coffre | passkey ' + await N.numeroDePasskey(retire) + ' | version ' + fait.coffre.version);
      // La dernière question avant l'envoi. Abandonné ici : la demande signée et rangée est retirée, rien ne part
      // (un retrait neuf, jamais envoyé : il n'y a aucun résultat inconnu à garder).
      if (!enCours()) {
        await stock.remplacer(enAttente, fiche);
        dire('[appareils] retrait abandonne avant l\'envoi : rien n\'est parti');
        refuser('RetraitAbandonne');
      }
      return await envoyerRetrait(enAttente);
    } finally { session.fermer(); }
  }
  // Rend { fait: true }, ou { fait: false, raison } avec : `annule` (refusé pour de bon, rien n'a changé, plus rien
  // n'attend), `inconnu` (refusé après un envoi au résultat inconnu : la prochaine connexion dira ce qui est vrai),
  // ou ni l'un ni l'autre (il attend toujours : la même demande repartira).
  async function envoyerRetrait(fiche) {
    const retrait = fiche.retrait;
    let accuse;
    try { accuse = await api('/acces/retirer', retrait.envoi); }
    catch (e) {
      dire('[appareils] retrait pas encore enregistre : ' + (e && e.name));
      const attendre = coupure(e) || ['Complet', 'AdmissionRefusee'].includes(e && e.name);
      if (!attendre) {
        // Un refus après un envoi au résultat inconnu ne prouve rien : le retrait a pu aboutir la première fois (son
        // reçu a pu disparaître). Il reste en attente ; la prochaine connexion, qui lit l'état signé, tranchera.
        if (retrait.incertain) return { fait: false, cred: retrait.cred, raison: e && e.name, inconnu: true };
        const sans = Object.assign({}, fiche); delete sans.retrait;
        await stock.remplacer(fiche, sans);
        dire('[appareils] retrait refuse pour de bon : rien ne change');
        return { fait: false, cred: retrait.cred, raison: e && e.name, annule: true };
      }
      if (coupure(e) && !retrait.incertain) await stock.remplacer(fiche, Object.assign({}, fiche, { retrait: Object.assign({}, retrait, { incertain: true }) }));
      return { fait: false, cred: retrait.cred, raison: e && e.name };
    }
    // Un accusé qui ne dit pas ce qui a été signé ne conclut rien : le retrait reste en attente, et son résultat est
    // tenu pour inconnu (le serveur a répondu oui : il a peut-être écrit). Un refus ultérieur ne vaudra donc pas « non ».
    if (!accuse || accuse.empreinte !== retrait.empreinte || accuse.adresse !== fiche.coffre.adresse || accuse.coffre !== fiche.coffre.id || accuse.version !== retrait.version) {
      if (!retrait.incertain) await stock.remplacer(fiche, Object.assign({}, fiche, { retrait: Object.assign({}, retrait, { incertain: true }) }));
      refuser('AccuseRefuse');
    }
    const nouvelle = Object.assign({}, fiche, { coffre: retrait.coffre, etat: retrait.etat, message: retrait.message, signature: retrait.signature,
      version: retrait.version, empreinte: retrait.empreinte });
    delete nouvelle.retrait;
    if (nouvelle.acces) { nouvelle.acces = nouvelle.acces.filter((x) => x.cred !== retrait.cred); if (!nouvelle.acces.length) delete nouvelle.acces; }
    await stock.remplacer(fiche, nouvelle);
    dire('[appareils] retrait enregistre : cette cle ne peut plus se connecter | version ' + retrait.version);
    return { fait: true, cred: retrait.cred };
  }
  // Renvoyer tel quel le retrait dont la réponse s'était perdue. Aucun geste : la demande est déjà signée.
  async function terminerRetrait() {
    const fiche = await stock.lire();
    if (!fiche || !fiche.retrait) refuser('RienEnAttente');
    return envoyerRetrait(fiche);
  }

  // ---------- Régler ses adresses de secours, coffre ouvert. Un geste (la connexion : le coffre ouvert, et l'état
  // courant des adresses), puis la clé du wallet signe le réglage : inscrire à un rang l'adresse dont le code vient
  // d'être validé (demanderCode, validerCode), ou retirer la seconde. L'ancienne adresse n'est jamais demandée.
  // `rang` : 1 (l'adresse principale, qui se remplace mais ne se retire pas) ou 2 (la seconde).
  // Un réglage dont la réponse s'est peut-être perdue : { demande, preuve, rang, retirer, attendue, adresse, compte }.
  // Tant qu'il n'est pas tranché, lui seul peut repartir, tel quel. Une AUTRE intention ne reçoit jamais son résultat à
  // sa place : sinon la page annoncerait « cette adresse est enregistrée » pour une adresse qui n'est jamais partie.
  // Il appartient au compte qui l'a lancé (`adresse`, son wallet ; `compte`) : plusieurs comptes peuvent vivre dans un
  // même navigateur (relecture du contrôleur du 29/11/2026). Il ne repart que quand CE compte est le compte ouvert, et
  // sa réponse ne s'écrit jamais dans la copie d'un autre : un autre compte ouvert entre l'envoi et la réponse, et il
  // reste à confirmer, pour le sien. Il survit à un changement de compte (il attend, à côté des autres, et revient
  // avec son compte), mais en mémoire seulement, comme avant : la preuve de l'adresse qu'il porte ne va jamais sur
  // l'appareil, et un rechargement de la page l'oublie (la connexion suivante montre alors l'état réel des adresses).
  const reglagesPartis = new Map();   // le wallet du compte -> son réglage en attente
  const walletDe = (f) => (f && f.coffre && typeof f.coffre.adresse === 'string' ? f.coffre.adresse : null);
  // Le compte pour lequel l'écran « Mes adresses de secours » agit : `pour` = { compte, adresse } (son numéro chez nous
  // et son wallet), le couple que l'écran montrait à son ouverture (relecture du contrôleur du 29/11/2026). Plusieurs
  // comptes vivent dans un même navigateur : une autre fenêtre peut ouvrir un autre compte pendant que cet écran montre
  // celui-ci. Chaque lecture du rangement faite pour ce réglage est comparée à ce couple : une autre fiche (ou aucune),
  // et rien n'est repris, préparé, demandé ni signé : `StockChange`. `pour` est facultatif pour un appel direct (le
  // compte ouvert, comme avant) ; la page le donne toujours. Mal formé : `StockChange`.
  const pourLu = (options) => {
    const p = options ? options.pour : undefined;
    if (p === undefined) return null;
    if (!p || typeof p.compte !== 'string' || !p.compte || typeof p.adresse !== 'string' || !p.adresse) refuser('StockChange');
    return p;
  };
  const tenirPour = (fiche, pour) => { if (pour && (!fiche || fiche.compte !== pour.compte || walletDe(fiche) !== pour.adresse)) refuser('StockChange'); return fiche; };
  // `adresse` : le wallet du compte que la page montre (`compte`, son numéro, s'il est donné, doit aussi être celui du
  // réglage). Rend le réglage qui attend pour lui, ou null (sans wallet : null).
  const reglageEnAttente = (adresse, compte) => {
    const op = typeof adresse === 'string' ? reglagesPartis.get(adresse) : undefined;
    return op && (compte === undefined || op.compte === compte) ? { rang: op.rang, retirer: op.retirer } : null;
  };
  const oublierReglage = (op) => { if (reglagesPartis.get(op.adresse) === op) reglagesPartis.delete(op.adresse); };
  async function retenirAdresses(etat, op) {
    const adresses = lireAdresses(etat);
    if (!adresses) refuser('CandidatRefuse', 'adresses');
    const fiche = await stock.lire();
    // La copie ouverte n'est plus celle du compte de ce réglage : rien n'y est écrit (`confirmerReglage` le garde alors
    // en attente, pour son compte).
    if (!fiche || fiche.compte !== op.compte || walletDe(fiche) !== op.adresse) refuser('StockChange');
    if (JSON.stringify(fiche.recuperation) !== JSON.stringify(adresses)) await stock.remplacer(fiche, Object.assign({}, fiche, { recuperation: adresses }));
    return adresses;
  }
  // Ce que le serveur répond à un réglage, relu contre ce qui a été signé. `fait` est la génération produite par
  // CETTE opération ; le reste est l'état courant. Si les adresses ont encore été réglées depuis (`depasse`), l'état
  // courant n'est plus celui de cette opération : la page le dit, sans promettre que cette adresse sert encore.
  // Rend l'état courant ({ generation, adresses }), avec ce qui vient d'être conclu : { rang, retire, depasse }.
  async function conclureReglage(r, op) {
    const adresses = lireAdresses(r);
    if (!adresses || r.fait !== op.attendue || adresses.generation < op.attendue) refuser('CandidatRefuse', 'reglage');
    const depasse = adresses.generation !== op.attendue;
    if (!depasse && adresses.adresses.some((a) => a.rang === op.rang) === op.retirer) refuser('CandidatRefuse', 'reglage');
    await retenirAdresses(r, op);
    dire('[adresses] ' + (op.retirer ? 'seconde adresse retiree' : 'adresse inscrite au rang ' + op.rang) + (depasse ? ' | adresses reglees de nouveau depuis' : ''));
    return Object.assign({}, adresses, { rang: op.rang, retire: op.retirer, depasse });
  }
  // Le serveur a répondu oui. Le réglage ne cesse d'attendre qu'une fois sa réponse validée ET la copie de l'appareil
  // enregistrée : une réponse incohérente, ou un stockage qui refuse, ne prouvent pas qu'il n'a pas été écrit (le
  // serveur l'a peut-être bien fait). Il reste alors en attente, « à confirmer » : la même demande repartira, et son
  // reçu répondra. La page ne conclut jamais « non enregistré » là-dessus.
  async function confirmerReglage(r, op) {
    let resultat;
    try { resultat = await conclureReglage(r, op); }
    catch (e) { return refuser('ReglageAConfirmer', e && e.name); }
    oublierReglage(op);
    if (op.preuve && op.preuve === preuveIdentite) preuveIdentite = null;   // elle a servi
    return resultat;
  }
  // Renvoyer tel quel le réglage dont la réponse s'était perdue. Aucun geste : la demande est déjà signée. Seulement
  // celui du compte ouvert : un réglage d'un autre compte de ce navigateur attend que le sien revienne.
  // `options.pour` : le compte que l'écran montre (voir `pourLu`). Un autre compte ouvert : `StockChange`, et son
  // réglage à lui (s'il en a un) ne part pas à la place.
  async function reprendreReglage(options) {
    const pour = pourLu(options);
    const fiche = tenirPour(await stock.lire(), pour);
    const op = reglagesPartis.get(walletDe(fiche));
    if (!op || op.compte !== fiche.compte) refuser('RienEnAttente');
    let r;
    try { r = await api('/adresse/regler', op.demande); }
    catch (e) {
      if (coupure(e)) throw e;
      // Le serveur refuse cette demande pour de bon : elle ne sera jamais acceptée, et elle n'attend plus. Cela ne
      // prouve pas à soi seul que rien n'avait été écrit (un reçu trop ancien a pu disparaître) : la page dit que le
      // serveur ne confirme pas, et la connexion suivante montre l'état réel des adresses.
      oublierReglage(op);
      if (op.preuve && op.preuve === preuveIdentite && e && ['IdentiteRefusee', 'IdentiteDejaLiee', 'AdresseDejaInscrite'].includes(e.name)) preuveIdentite = null;
      throw e;
    }
    return confirmerReglage(r, op);
  }
  // `options.pour` : le compte que l'écran montre (voir `pourLu`). Lu au départ, juste avant le geste, et après lui :
  // un autre compte ouvert, et rien n'est préparé ni demandé ni signé pour lui (`StockChange`).
  async function reglerAdresse(rang, options) {
    const retirer = !!(options && options.retirer);
    const pour = pourLu(options);
    if (!avecRecuperation) refuser('RecuperationEteinte');
    // Le réglage qui attend pour CE compte (celui qui est ouvert) ; celui d'un autre compte ne le gêne pas.
    const avant = tenirPour(await stock.lire(), pour);
    const enCours = reglagesPartis.get(walletDe(avant));
    if (enCours) {
      if (enCours.rang !== rang || enCours.retirer !== retirer || (!retirer && enCours.preuve !== preuveIdentite)) refuser('ReglageEnAttente');
      // La même intention : la demande repart telle quelle. Si le serveur ne l'a jamais reçue et que son défi a
      // expiré, ou si les adresses ont changé entre-temps, rien n'avait été écrit : elle est refaite, avec un geste.
      try { return await reprendreReglage(pour ? { pour } : undefined); }
      catch (e) { if (!e || (e.name !== 'DefiRefuse' && e.name !== 'GenerationRefusee')) throw e; }
    }
    if (!retirer && !preuveIdentite) refuser('IdentiteRequise');
    const session = await connecter(pour ? { pour } : undefined);
    try {
      const fiche = tenirPour(await stock.lire(), pour);
      if (!fiche || !fiche.recuperation) refuser('RecuperationAbsente');
      // Le compte ouvert pour ce réglage est celui du départ, et c'est son wallet qui signera : sinon il s'arrête là.
      if ((avant && walletDe(fiche) !== walletDe(avant)) || walletDe(fiche) !== session.adresse) refuser('StockChange');
      const d = await api('/adresse/defi', { compte: fiche.compte });
      K.controlerDuree(d.expire, maintenant());
      const champs = { service: reglages.origine, environnement: reglages.environnement, projet: reglages.projet, compte: fiche.compte,
        defi: d.defi, expire: d.expire, rang, generation: fiche.recuperation.generation };
      if (!retirer) champs.identite = await K.empreinte(te.encode(preuveIdentite));
      const a = await session.reglerAdresse(champs);
      const demande = { compte: fiche.compte, defi: d.defi, message: K.b64u(a.message), signature: K.b64u(a.signature) };
      if (!retirer) demande.preuve = preuveIdentite;
      const op = { demande, preuve: retirer ? null : preuveIdentite, rang, retirer, attendue: fiche.recuperation.generation + 1, adresse: walletDe(fiche), compte: fiche.compte };
      reglagesPartis.set(op.adresse, op);
      let r;
      try { r = await api('/adresse/regler', demande); }
      catch (e) {
        if (coupure(e)) throw e;
        oublierReglage(op);
        if (e && ['IdentiteRefusee', 'IdentiteDejaLiee', 'AdresseDejaInscrite'].includes(e.name)) preuveIdentite = null;
        throw e;
      }
      return await confirmerReglage(r, op);
    } finally { session.fermer(); }
  }

  // Abandonner une récupération en cours : ce qui était en mémoire est effacé. Rien n'était sur l'appareil.
  function abandonner() { oublierRetrouve(); defiLibre = null; langueConnue = null; if (remise) { remise.mots.fill(''); remise = null; } }

  return { creer, renvoyer, connecter, ouvrirLocal, accepter, prouver, signerOperation, demanderCode, validerCode, delaiCode, mission, preparerRetrouver, langueAttendue, retrouver, garder, abandonner, ajouterCetAppareil, tenirConnexion, reglerAdresse, reglageEnAttente, reprendreReglage,
    appareils, retirerAcces, terminerRetrait, sortirCle,
    partirParPorte, revenirDePorte, oublierPorte, identiteEnMain, oublierIdentite };
}

// Un stockage en mémoire, pour les essais. La page a le sien, sur IndexedDB, avec les mêmes règles :
// inscrire refuse d'écraser, remplacer et effacer n'agissent que sur la fiche que l'appelant connaît.
export function stockEnMemoire() {
  let fiche;
  const meme = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  return {
    async lire() { return fiche === undefined ? undefined : JSON.parse(JSON.stringify(fiche)); },
    async inscrire(f) { if (fiche !== undefined) refuser('DejaUnCoffre'); fiche = JSON.parse(JSON.stringify(f)); },
    async remplacer(ancienne, f) { if (!meme(fiche, ancienne)) refuser('StockChange'); fiche = JSON.parse(JSON.stringify(f)); },
    async effacer(ancienne) { if (!meme(fiche, ancienne)) refuser('StockChange'); fiche = undefined; },
  };
}

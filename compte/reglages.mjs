// Ce que la page sait d'elle-même. Rien ici ne vient du serveur. Fichier écrit par assembler.mjs.
export const REGLAGES = {
  version: 'en ligne 11',
  api: "https://coffre-serveur-test.aminvest73.workers.dev",
  rpId: "aminvest73-hash.github.io",
  environnement: 'essai',
  projet: 'essai',
  langue: 'fr',
  jeux: {"https://www.monstermine.io":"MonsterMine"},
  identite: 'email',
  recuperation: 'email',
  portes: ["google"],
  adresseIdentite: "https://coffre-serveur-test.aminvest73.workers.dev",
  // Les fiches d'opérations des jeux : tenues ici, jamais reçues du jeu (operation.mjs).
  operations: {"https://www.monstermine.io":{"v":1,"version":2,"reseau":"mainnet","programmes":["3vuCurogVkzAy6gQv9HRL8qW4MZn5UAyoWpunGtHBJ7D","CoREENxT6tW1HoK8ypY1SxRMZTcVPm7R94rH4PZNhX7d"],"signataires":{"admin":"As1qopTAVVZJmiE4xjqtXeQqsJPiRv9GKet4VK6D82j2","payeur":"BC6YGzjhnE3yGkhTsGav8jpGhjpFUDoKDiGm1CzvdVdW"},"operations":{"cadeau-vagazor":{"version":1,"texte":"Recevoir ton cadeau : Vagazor","frais":"payeur","wallet":"ecriture","signataires":["admin","payeur"],"neufs":[1,1],"instructions":[{"genre":"avance","de":"payeur","max":"21000000"},{"genre":"programme","programme":"3vuCurogVkzAy6gQv9HRL8qW4MZn5UAyoWpunGtHBJ7D","debut":"fb8c370681922f03","donnees":[40,40],"comptes":[7,7],"joueur":[0],"studio":{"1":"admin"},"neufs":[3],"fixes":{"2":"3SdKWrtV4dMW2TArMetkZ9mJrrvVvFPb9Nve6oXS9Mnj","5":"CoREENxT6tW1HoK8ypY1SxRMZTcVPm7R94rH4PZNhX7d","6":"11111111111111111111111111111111"},"arguments":[{"place":8,"octets":"1c00000068747470733a2f2f6d656469612e6d6f6e737465726d696e652e696f"}]}]},"achat-cosmic":{"version":1,"texte":"Acheter : Vagazor (Cosmic)","frais":"joueur","wallet":"ecriture","signataires":["admin","payeur"],"neufs":[1,1],"instructions":[{"genre":"envoi","vers":"EYE7NyiW7WWGy45VR7Xx3MnFoTYXp2G462t33Sf6dhc6","max":"2000000"},{"genre":"programme","programme":"CoREENxT6tW1HoK8ypY1SxRMZTcVPm7R94rH4PZNhX7d","debut":"14","donnees":[165,177],"comptes":[8,8],"joueur":[4],"studio":{"2":"admin","3":"payeur"},"neufs":[0],"fixes":{"1":"3SdKWrtV4dMW2TArMetkZ9mJrrvVvFPb9Nve6oXS9Mnj","5":"CoREENxT6tW1HoK8ypY1SxRMZTcVPm7R94rH4PZNhX7d","6":"11111111111111111111111111111111","7":"CoREENxT6tW1HoK8ypY1SxRMZTcVPm7R94rH4PZNhX7d"},"forme":[{"octets":"1400"},{"chaine":["Vagazor (Cosmic)"]},{"chaine":["https://media.monstermine.io/nfts/vagazor-cosmic/",{"compte":0},".json"]},{"octets":"010100000000f40101000000976c857a6d217f396b5988f5ddca20f34d39899518bedbaa5b6f0e3468316585640001020100000000"}]}]}}}},
};

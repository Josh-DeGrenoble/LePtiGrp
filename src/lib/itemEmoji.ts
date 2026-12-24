/**
 * Emoji automatique au début d'un élément de pense-bête, trouvé sur le téléphone à l'affichage (rien n'est enregistré).
 * Ajouter un mot : au singulier ou au pluriel, avec ou sans accents, sans les petits mots (« pomme terre » = « pommes de terre »).
 * Emojis de 2020 au plus (Unicode 13) : les plus récents s'affichent en carré sur les vieux Android.
 */
const DICT = `
🍎 pomme
🍏 pomme verte, granny
🍐 poire
🍊 orange, clémentine, mandarine, pamplemousse
🍋 citron, citron vert, lime
🍌 banane
🍉 pastèque
🍇 raisin
🍓 fraise
🫐 myrtille, mûre, cassis, fruit rouge
🍈 melon
🍒 cerise, framboise, groseille
🍑 pêche, abricot, nectarine, brugnon, prune
🥭 mangue, papaye
🍍 ananas
🥥 coco, noix coco, lait coco
🥝 kiwi
🍇 fruit
🧺 pique nique, panier, corbeille, linge
🍅 tomate
🍆 aubergine
🥑 avocat, guacamole
🥦 brocoli, chou fleur, légume
🥬 salade, laitue, chou, épinard, roquette, mâche, endive, blette, poireau, haricot vert, céleri, fenouil, asperge, artichaut, chou bruxelles, petit pois
🥒 concombre, courgette, cornichon
🌶️ piment, tabasco, harissa, sriracha
🫑 poivron
🌽 maïs
🥕 carotte, navet, radis, betterave, panais
🧄 ail
🧅 oignon, échalote
🥔 patate, pomme terre, purée
🍠 patate douce
🎃 potiron, potimarron, citrouille, courge, butternut, halloween
🍄 champignon, cèpe, girolle, truffe
🌿 persil, basilic, menthe, coriandre, thym, romarin, ciboulette, aneth, herbe, laurier, origan, herbe provence
🫒 olive, huile olive, huile, huile tournesol, tapenade
🥜 cacahuète, noix, noisette, amande, pistache, cajou, noix cajou, beurre cacahuète, fruit sec
🌰 châtaigne, marron
🍞 pain, pain mie, brioche, toast, biscotte, pain burger, pain hot dog
🥖 baguette, pain campagne
🥐 croissant, viennoiserie, pain chocolat, chocolatine, pâte feuilletée, pain raisin
🥨 bretzel, tuc, curly, apéro, gâteau apéro, biscuit apéro, biscuit apéritif, gâteau apéritif
🥯 bagel
🥞 crêpe, pancake, pâte crêpe, galette
🧇 gaufre
🧀 fromage, raclette, comté, gruyère, emmental, camembert, mozzarella, parmesan, chèvre, roquefort, reblochon, feta, mascarpone, cheddar, burrata, fondue
🍖 viande, côtelette, côte porc, travers porc, ribs, agneau, gigot, barbecue
🍗 poulet, dinde, volaille, cuisse poulet, nugget, chapon, canard, pintade
🥩 steak, boeuf, entrecôte, bavette, rôti, veau, magret, côte boeuf, tartare
🥓 bacon, lardon, jambon, charcuterie, saucisson, chorizo, coppa, rosette, salami, pâté campagne, rillette, foie gras, porc
🌭 saucisse, merguez, chipolata, hot dog, knacki
🍔 burger, hamburger, steak haché
🍟 frite, chips
🍕 pizza, pâte pizza
🥪 sandwich, croque monsieur, panini
🌮 taco
🌯 wrap, burrito, fajita, kebab, tortilla
🥙 falafel, pita, houmous
🥚 oeuf
🍳 poêle, omelette, petit déjeuner, petit déj
🥘 paella, couscous, plat, tajine, tartiflette
🍲 soupe, bouillon, velouté, potage, marmite
🥣 céréale, muesli, avoine, flocon avoine, granola, semoule, bol
🥗 salade composée, taboulé, quinoa, crudité, lentille, pois chiche, boulgour
🍿 pop corn, popcorn
🧈 beurre, margarine
🧂 sel, poivre, épice, curry, cumin, paprika, cannelle, curcuma
🥫 conserve, thon boîte, haricot rouge, haricot blanc, haricot, sauce, sauce tomate, ketchup, mayo, mayonnaise, moutarde, coulis tomate, concentré tomate, tomate pelée, pesto, cassoulet
🍱 bento, tupperware, boîte repas
🍚 riz
🍝 pâte, spaghetti, tagliatelle, lasagne, macaroni, coquillette, penne, ravioli, gnocchi, bolognaise
🍜 nouille, ramen, vermicelle
🍣 sushi, saumon, maki
🥟 nem, ravioli chinois, samoussa, gyoza
🍤 crevette, gambas
🦞 homard, langouste
🦀 crabe, surimi
🦪 huître, moule, coquille saint jacques, fruit mer
🦑 calamar, poulpe, encornet
🐟 poisson, thon, sardine, maquereau, cabillaud, truite, colin, anchois
🍦 glace, crème glacée, sorbet, chantilly
🧊 glaçon, glacière, pain glace, bac glaçon
🍩 donut, beignet, churro
🍪 cookie, biscuit, gâteau sec, sablé, petit beurre, spéculoos
🎂 anniversaire, gâteau anniversaire, bougie anniversaire
🍰 gâteau, cake, cheesecake, dessert, pâtisserie
🧁 muffin, cupcake, madeleine
🥧 tarte, quiche, pâte brisée, pâte sablée, galette rois, bûche
🍫 chocolat, nutella, pâte tartiner, cacao, tablette chocolat, chocolat poudre
🍬 bonbon, chewing gum, réglisse
🍡 chamallow, marshmallow, guimauve
🍭 sucette
🍮 flan, crème dessert, mousse chocolat, caramel, compote
🍯 miel, confiture, sirop érable, gelée
🍶 saké, vinaigre, sauce soja, vinaigrette
🥛 lait, crème, crème fraîche, yaourt, yoghourt, fromage blanc, petit suisse, skyr
🍼 biberon, lait bébé, lait poudre
☕ café, capsule café, dosette, expresso, filtre café
🍵 thé, tisane, infusion, matcha
🧃 jus, sirop, jus orange, jus pomme, multifruit, smoothie, ice tea
🥤 soda, coca, cola, coca cola, pepsi, fanta, orangina, sprite, schweppes, limonade, oasis, paille, red bull, boisson, soft
🧋 bubble tea
💧 eau, eau gazeuse, eau pétillante, gourde, perrier, badoit
🍺 bière, blonde, ipa, pression
🍻 fût bière, pack bière
🍷 vin, vin rouge, vin blanc, rosé, bordeaux, sangria, vin chaud
🥂 mousseux, crémant, prosecco, cidre
🍾 champagne
🍸 vodka, gin, martini, cocktail, tequila
🍹 rhum, punch, mojito, spritz, aperol, planteur, ti punch
🥃 whisky, whiskey, pastis, ricard, cognac, calvados, armagnac, digestif, liqueur, jägermeister, alcool, get 27
🌾 farine, levure, maïzena, blé
🍬 sucre, sucre glace, sucre vanillé
🛢️ huile moteur
🍴 couvert, fourchette, couteau, cuillère, couvert plastique
🍽️ assiette, vaisselle, assiette carton, resto, restaurant, repas, dîner, déjeuner
🔪 couteau cuisine, planche découper
🥢 baguette chinoise
🥡 plat emporter
🥄 petite cuillère, cuillère bois
🥛 verre
🥤 gobelet, verre plastique, gobelet plastique, ecocup
🍷 verre vin
🍾 tire bouchon, limonadier
🍺 ouvre bouteille, décapsuleur
🧻 papier toilette, pq, sopalin, essuie tout, mouchoir, papier cuisine, serviette papier, kleenex
🧼 savon, gel douche, gel hydroalcoolique
🧴 shampoing, shampooing, après shampoing, crème solaire, lotion, lessive, adoucissant, liquide vaisselle, produit vaisselle, déodorant, déo, démaquillant, lait corps, javel, eau javel, white spirit, crème hydratante, après soleil, produit ménager
🧽 éponge, pastille lave vaisselle, tablette lave vaisselle
🧹 balai, ménage, aspirateur, nettoyer, nettoyage, serpillière, pelle balayette
🗑️ sac poubelle, poubelle, déchet, déchetterie, recyclage
🪥 brosse dent, dentifrice, brosse dent électrique, fil dentaire
🪒 rasoir, mousse raser, lame rasoir
💇 coiffeur, brosse cheveu, peigne, sèche cheveu, lisseur
💄 maquillage, rouge lèvre, mascara, trousse toilette, vernis
🌸 parfum
🩸 tampon, serviette hygiénique, protège slip
🩹 pansement, trousse secours, désinfectant
💊 médicament, doliprane, paracétamol, ibuprofène, aspirine, pharmacie, vitamine, pilule, spasfon, smecta, ordonnance
😷 masque
🌡️ thermomètre
👶 couche, bébé, lingette, lingette bébé, petit pot, couche bébé
🧸 doudou, peluche, jouet
🐱 chat, croquette chat, litière, pâtée chat, pâtée
🐶 chien, croquette, croquette chien, laisse
🕯️ bougie
💡 ampoule, lampe
🔋 pile, batterie, batterie externe, powerbank
🔌 chargeur, câble, rallonge, multiprise, prise, adaptateur, chargeur téléphone, électricité
🔦 lampe torche, lampe poche, frontale, lampe frontale
🧯 extincteur
🔥 briquet, allumette, charbon, allume feu, feu
🪵 bois, bûche bois, bûche cheminée
📦 papier alu, alu, aluminium, papier cuisson, film alimentaire, cellophane, carton, colis, sac congélation, emballage
🛍️ sac course, shopping, courses, sac cabas
👕 tee shirt, t shirt, tshirt, vêtement, habit, polo, haut
👔 chemise, cravate, costume
👖 pantalon, jean, jogging
🩳 short, bermuda
👗 robe, jupe
🧥 manteau, veste, blouson, k way, doudoune, pull, sweat, polaire, imperméable
🧦 chaussette
🩲 slip, caleçon, culotte, sous vêtement, boxer
👙 maillot bain, maillot, bikini
👟 basket, chaussure, tennis
🥾 chaussure randonnée, chaussure marche, randonnée, rando
👢 botte, après ski
🩴 tong, claquette, sandale
🧢 casquette
👒 chapeau, chapeau paille
🧣 écharpe, bonnet
🧤 gant, moufle
🕶️ lunette soleil
👓 lunette, lentille contact
🌂 parapluie
😴 pyjama, oreiller, taie oreiller, bouchon oreille
🛏️ drap, couette, matelas, matelas gonflable, lit, housse couette, duvet, sac couchage, couverture, plaid
🛁 serviette, serviette bain, serviette toilette, peignoir
🏖️ serviette plage, plage, parasol
🏊 piscine, bouée, lunette piscine, bonnet bain
🤿 masque tuba, tuba, palme, plongée
⛺ tente, camping, sardine tente, tapis sol
🎒 sac dos, sac, cartable
🧳 valise, bagage
🛂 passeport, carte identité, papier identité, visa
💳 carte bancaire, carte bleue, cb, banque
💶 argent, espèce, monnaie, loyer, payer, impôt, facture, liquide, cash
🎫 billet, ticket, place concert, billet train, billet avion, entrée
🔑 clé, clef, clé voiture
📱 téléphone, portable, smartphone
💻 ordinateur, ordi, pc
🎧 casque, écouteur
📷 appareil photo, photo
🔊 enceinte, sono, musique, playlist, baffle
🎤 micro, karaoké
🎸 guitare
🎮 jeu vidéo, manette, console, switch
🎲 jeu, jeu société
🃏 carte jouer, jeu carte, uno, tarot
📚 livre, bouquin, bibliothèque
📓 cahier, carnet, agenda
✏️ crayon, trousse, gomme
🖊️ stylo, feutre
📄 papier, document, dossier, feuille, contrat, photocopie
✂️ ciseau
📎 scotch, agrafe, trombone, colle, ruban adhésif, gaffer
✉️ lettre, enveloppe, timbre, courrier, invitation, poste
🗺️ carte routière, plan, itinéraire
🧭 boussole
🎁 cadeau, papier cadeau
🎈 ballon baudruche, ballon gonflable, décoration, déco
🎉 fête, cotillon, confetti, serpentin, soirée
🎆 feu artifice, pétard
🎄 sapin, noël, boule noël, guirlande, sapin noël, déco noël
🎅 père noël
⚽ ballon, foot, ballon foot
🏀 ballon basket
🏐 ballon volley, volley
🎾 raquette, balle tennis, padel
🏸 badminton
🏓 ping pong
🎯 fléchette, pétanque, boule pétanque, mölkky
🎿 ski, bâton ski, forfait ski, combinaison ski
⛷️ masque ski
🏂 snowboard
🛷 luge
⛸️ patin
🎣 pêche ligne, canne pêche
🚲 vélo, antivol
🚗 voiture, covoiturage, garage, contrôle technique
⛽ essence, plein essence, gazole, diesel, carburant
🚆 train, sncf
✈️ avion, vol
🏨 hôtel, réservation
🏠 maison, airbnb, gîte, location, appartement
🔧 outil, bricolage, clé molette, plombier
🔨 marteau, clou
🔩 vis, boulon
🪛 tournevis
🎨 peinture, pinceau, rouleau peinture
💐 fleur, bouquet
🪴 plante, terreau, arroser plante
🌱 graine, jardin, engrais
🪑 chaise, table, transat, tabouret
🦟 anti moustique, moustique, antimoustique, citronnelle
🚬 cigarette, clope, tabac, filtre, feuille rouler
🩺 médecin, docteur
🦷 dentiste
📞 appeler, rappeler, téléphoner
📧 mail, email
📅 rendez vous, rdv, réserver
💍 bague, bijou, alliance
⌚ montre
⏰ réveil
📺 télé, tv, film, série
`

/** Abréviations et mots familiers. Une abréviation d'au moins 6 lettres (« restau ») marche déjà toute seule : voir byStart */
const SLANG = `
🍄 champi
🥓 charcut, sauciflard, sauc, sauciss sec
🥨 apéritif, apéro dînatoire
🍳 p'tit dej, p'tit déjeuner, ptit dej, ptit déjeuner
🧀 frometon, fromton, from, mozza, parm, calendos
🥑 guac, avoc
🥔 pdt, patoche
🍫 choco
🍰 gato
🎂 anniv, annif
🍖 barbeuc, bbq
🍗 blanc poulet
🥩 steack, rosbif
🍔 steack haché, burg
🥪 casse croûte, casse dalle, sandwiche
🍝 spag, carbo, bolo, pastoche
🍅 tomat
🧅 ognon
🍊 clem
🥜 cahuète, cacahouète, cacah
🥕 carot
🥒 corni
🍽️ bouffe, dej, gueuleton
🍺 binouze, binche, mousse, kro, heineken, 1664, leffe
🍷 pinard, picrate, jaja, vinasse, pif
🍾 champ'
🥃 sky, gnôle, tise
☕ kawa, caoua, nespresso, déca
💧 flotte
🧃 capri sun
🥤 coca zéro
🧴 shamp, shampoo
🪥 dentif
🧹 aspi
🧻 essuietout, p q
💊 médoc, doli
🩺 toubib
🍼 bib
👕 fringue, sape
🩲 calbut, calbute, calecif
👖 futal
👟 godasse, grolle
🚗 bagnole
💶 thune, sou, fric
🐶 clebs, toutou
🐱 minou
📱 tel
📺 téloche
🔊 zik
`

const SMALL = new Set(['de', 'du', 'des', 'd', 'la', 'le', 'l', 'les', 'a', 'au', 'aux', 'en', 'et', 'un', 'une', 'pour'])
/** Mots comparables : sans accents ni petits mots, au singulier (« Pommes de terre » → pomme, terre) */
const words = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/œ/g, 'oe')
  .replace(/(\d)([a-z])/g, '$1 $2').split(/[^a-z0-9]+/).filter((w) => w && !SMALL.has(w)).map((w) => (w.length > 3 ? w.replace(/[sx]$/, '') : w))

/** Toutes les lignes « emoji mot, mot » du dictionnaire (exporté pour les tests) */
export const entries = (DICT.trim() + SLANG.trimEnd()).split('\n').map((l) => {
  const cut = l.indexOf(' ')
  return { emoji: l.slice(0, cut), keys: l.slice(cut + 1).split(',').map((k) => words(k).join(' ')) }
})
const byKey = new Map(entries.flatMap(({ emoji, keys }) => keys.map((k) => [k, emoji] as const)))
const LONGEST = Math.max(...[...byKey.keys()].map((k) => k.split(' ').length))

/** Mot coupé (« mayonn' », « restau ») : début d'un mot connu, seulement si tous les mots possibles ont le même emoji */
function byStart(w: string): string | null {
  if (w.length < 6) return null  // plus court, trop de vrais mots : barbe(cue), pince(au)
  const found = new Set([...byKey].filter(([k]) => k.startsWith(w) && !k.includes(' ')).map(([, e]) => e))
  return found.size === 1 ? [...found][0] : null
}

const OWN = /^(?:\p{RI}{2}|[0-9#*]\uFE0F?\u20E3|\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?)*)/u

/** Emoji du premier mot connu (« pizza au fromage » → pizza), l'expression la plus longue d'abord (« pomme de terre ») */
export function autoEmoji(content: string): string | null {
  if (OWN.test(content.trim())) return null  // déjà un emoji, écrit à la main : on n'en ajoute pas
  const w = words(content)
  for (let i = 0; i < w.length; i++) {
    for (let n = Math.min(LONGEST, w.length - i); n > 0; n--) {
      const e = byKey.get(w.slice(i, i + n).join(' '))
      if (e) return e
    }
  }
  for (const x of w) { const e = byStart(x); if (e) return e }
  return null
}

/** Élément affiché : l'emoji (écrit au début par la personne, sinon automatique) et le texte à côté */
export function withEmoji(content: string): { emoji: string | null; text: string } {
  const t = content.trim(), own = OWN.exec(t)?.[0]
  const rest = own ? t.slice(own.length).trim() : ''
  return own && rest ? { emoji: own, text: rest } : { emoji: autoEmoji(t), text: content }
}

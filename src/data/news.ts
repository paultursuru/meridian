// The entries of /nouveautes/, newest first. The PR that ships a feature
// visitors will notice adds its entry at the top.

export interface NewsLink {
  href: string;
  label: string;
}

export interface NewsEntry {
  id: string; // the entry's anchor: shared in links, so it never changes
  date: string; // YYYY-MM-DD
  title: string;
  text: string;
  links: NewsLink[];
}

const APP: NewsLink = { href: '/', label: 'Ouvrir MeridianWay' };
const HOW: NewsLink = { href: '/comment-ca-marche/', label: 'Comment ça marche ?' };

export const news: NewsEntry[] = [
  {
    id: 'rendez-vous',
    date: '2026-12-24',
    title: 'Se retrouver à mi-chemin',
    text: 'Indiquez deux points de départ : MeridianWay propose un lieu de rendez-vous vers le milieu, au soleil ou à l\'ombre. Les deux temps de marche restent proches et sont affichés. La fonction se trouve dans le menu, en haut à droite.',
    links: [APP],
  },
  {
    id: 'faire-un-tour',
    date: '2026-12-24',
    title: 'Faire un tour',
    text: 'Choisissez 10, 20 ou 30 minutes dans le menu. MeridianWay cherche des boucles qui partent de votre position et y reviennent, puis affiche la plus ensoleillée et la plus ombragée.',
    links: [APP],
  },
  {
    id: 'etape',
    date: '2026-12-24',
    title: 'Ajouter une étape',
    text: 'Un trajet peut passer par un lieu de votre choix. Touchez « + Étape » dans le formulaire, ou touchez la carte quand un trajet est affiché.',
    links: [APP],
  },
  {
    id: 'quand-partir',
    date: '2026-12-24',
    title: 'Choisir l\'heure de départ',
    text: 'Le curseur horaire montre en couleurs la part de soleil du trajet à chaque heure de la journée. Si un autre départ est plus favorable, l\'application indique l\'heure et les minutes de soleil gagnées ou évitées.',
    links: [APP],
  },
  {
    id: 'ski',
    date: '2026-12-08',
    title: 'Le soleil dans les stations vaudoises',
    text: 'Une page donne les heures de soleil en hiver, du bas au haut des pistes, à Leysin, aux Mosses, à Villars-Gryon, aux Diablerets et à Glacier 3000.',
    links: [{ href: '/ski/', label: 'Ski au soleil' }],
  },
  {
    id: 'geneve',
    date: '2026-11-15',
    title: 'Genève en hiver',
    text: 'Une page indique où trouver le soleil au centre de Genève en hiver.',
    links: [{ href: '/geneve/', label: 'Genève en hiver' }],
  },
  {
    id: 'lausanne',
    date: '2026-10-29',
    title: 'Lausanne en hiver',
    text: 'Une page indique où trouver le soleil au centre de Lausanne en hiver. Une autre, « Comment ça marche ? », explique le calcul des ombres et ses limites.',
    links: [{ href: '/lausanne/', label: 'Lausanne en hiver' }, HOW],
  },
  {
    id: 'romanche',
    date: '2026-08-30',
    title: 'L\'application en romanche',
    text: 'MeridianWay est disponible en romanche, en plus du français, de l\'allemand, de l\'italien et de l\'anglais.',
    links: [{ href: '/rm/', label: 'Ouvrir MeridianWay en romanche' }],
  },
  {
    id: 'carte',
    date: '2026-08-12',
    title: 'Placer les points sur la carte',
    text: 'Touchez la carte pour y placer le départ ou l\'arrivée, sans taper d\'adresse. Sur ordinateur, les deux trajets s\'affichent maintenant côte à côte.',
    links: [APP],
  },
  {
    id: 'batiments-suisses',
    date: '2026-07-27',
    title: 'La hauteur mesurée des bâtiments suisses',
    text: 'En Suisse, les ombres sont calculées avec le modèle 3D de swisstopo, l\'Office fédéral de topographie, qui donne la hauteur mesurée des bâtiments. Ailleurs, les données viennent d\'OpenStreetMap et les hauteurs manquantes sont estimées.',
    links: [HOW],
  },
  {
    id: 'curseur-horaire',
    date: '2026-07-26',
    title: 'Le curseur horaire',
    text: 'Déplacez le curseur entre le lever et le coucher du soleil : les parts de soleil et d\'ombre des deux trajets sont recalculées, sans relancer la recherche.',
    links: [APP],
  },
  {
    id: 'soleil-en-mouvement',
    date: '2026-07-09',
    title: 'Le soleil bouge pendant la marche',
    text: 'La position du soleil est calculée pour chaque portion du trajet, à l\'heure où vous y arriverez. L\'ombre des forêts est aussi prise en compte.',
    links: [{ ...HOW, href: '/comment-ca-marche/#soleil' }],
  },
  {
    id: 'partager',
    date: '2026-07-05',
    title: 'Partager un trajet',
    text: 'Chaque recherche a un lien qui garde le départ, l\'arrivée et l\'heure. MeridianWay consulte aussi la météo : l\'application signale un ciel couvert et montre d\'abord le trajet à l\'ombre dès 24 °C.',
    links: [APP],
  },
  {
    id: 'arbres',
    date: '2026-05-31',
    title: 'L\'ombre des arbres',
    text: 'Les arbres s\'ajoutent aux bâtiments dans le calcul des ombres. Un arbre qui perd ses feuilles fait moins d\'ombre en hiver qu\'en été.',
    links: [HOW],
  },
  {
    id: 'lancement',
    date: '2026-05-24',
    title: 'La mise en ligne',
    text: 'MeridianWay calcule deux trajets à pied entre deux adresses, le plus ensoleillé et le plus ombragé, selon l\'heure et les bâtiments.',
    links: [APP],
  },
];

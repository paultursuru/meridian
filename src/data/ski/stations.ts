// Content of the ski page. Sun figures are possible direct sun behind the
// terrain alone (swissALTI3D horizon, no weather, no trees), computed on
// OpenStreetMap pistes and lifts: change a number only from a new run.
//
// `winter` is the sun per day in minutes, averaged over every day from
// 1 December to 28 February. `light` is the first and last direct sun on
// 21 December, in local winter time; there may be a gap.

export type SkiLang = 'fr' | 'en';
export type Text = Record<SkiLang, string>;

// From sunrise to sunset over a flat horizon, averaged the same way.
export const DAY_LENGTH = 550;

export interface SunPoint {
  name: Text;
  altitude: number;
  winter: number;
  light: [string, string] | null;
}

export interface Station {
  id: string;
  name: string;
  points: SunPoint[];
  // Median over every mapped piste of the area.
  pisteWinter: number;
  paragraphs: Text[];
  // Left out of the page until checked against the timetable.
  train?: Text;
  // Where to check today's snow: the page holds no snow data of its own.
  snow: { text: Text; label: Text; url: Text };
  site: string;
}

export const computedOn = '2026-12-07';
// Last change to the page's content, sun figures or not.
export const updatedOn = '2026-12-23';

export const stations: Station[] = [
  {
    id: 'leysin',
    name: 'Leysin',
    points: [
      { name: { fr: 'Village', en: 'Village' }, altitude: 1279, winter: 475, light: ['09:25', '16:40'] },
      { name: { fr: 'Départ de la télécabine', en: 'Gondola base station' }, altitude: 1329, winter: 460, light: ['09:15', '16:20'] },
      { name: { fr: 'Berneuse', en: 'Berneuse' }, altitude: 2038, winter: 540, light: ['08:25', '16:45'] },
      { name: { fr: 'Chaux-de-Mont', en: 'Chaux-de-Mont' }, altitude: 2195, winter: 490, light: ['08:40', '16:40'] },
      { name: { fr: 'Tour d\'Aï', en: 'Tour d\'Aï' }, altitude: 2329, winter: 545, light: ['08:25', '16:45'] },
    ],
    pisteWinter: 420,
    paragraphs: [
      {
        fr: 'Le 21 décembre, la Berneuse et la Tour d\'Aï profitent presque de toute la journée : les sommets ont l\'horizon largement dégagé. Au village, le soleil apparaît vers 9 h 25, environ une heure après les pistes d\'altitude, car le relief à l\'est et au sud-est retarde sa venue.',
        en: 'On 21 December, Berneuse and the Tour d\'Aï get almost the whole length of the day: the terrain around them takes almost nothing away. The village has an open sky to the south and south-west. Higher ground to the east and south-east holds back the morning sun, which arrives around 09:25, an hour after the summits.',
      },
      {
        fr: 'Le domaine n\'est toutefois pas uniforme : le 21 décembre, 10 % des points de piste reçoivent environ 3 h 50 de soleil ou moins.',
        en: 'Not every piste does as well: one piste point in ten gets about 3 h 50 of sun or less on 21 December.',
      },
    ],
    snow: {
      text: {
        fr: 'Les points calculés ici vont de 1\'279 à 2\'329 m. Avant de choisir votre secteur, regardez ce qui est ouvert sur la page de Télé Leysin-Col des Mosses-La Lécherette.',
        en: 'The places computed here range from 1,279 to 2,329 m. Before picking a sector, check what is open on the Télé Leysin-Col des Mosses-La Lécherette page.',
      },
      label: { fr: 'Leysin : remontées et pistes en direct', en: 'Leysin: live lifts and pistes (in French)' },
      url: { fr: 'https://www.tlml.ch/live-info/', en: 'https://www.tlml.ch/live-info/' },
    },
    site: 'https://www.leysin.ch/',
  },
  {
    id: 'les-mosses',
    name: 'Les Mosses',
    points: [
      { name: { fr: 'Village', en: 'Village' }, altitude: 1443, winter: 330, light: ['11:30', '16:10'] },
      { name: { fr: 'Bas du domaine', en: 'Bottom of the ski area' }, altitude: 1445, winter: 335, light: ['11:05', '15:45'] },
      { name: { fr: 'Point intermédiaire', en: 'Mid-slope' }, altitude: 1660, winter: 405, light: ['09:40', '15:45'] },
      { name: { fr: 'Haut du domaine', en: 'Top of the ski area' }, altitude: 1872, winter: 425, light: ['09:00', '15:25'] },
    ],
    pisteWinter: 385,
    paragraphs: [
      {
        fr: 'Aux Mosses, c\'est surtout le début de la journée qui fait la différence. Vers le Pic Chaussy, le relief au sud-est monte à une vingtaine de degrés : le 21 décembre, le soleil n\'atteint le bas du domaine qu\'à 11 h 05 et le village à 11 h 30, tandis que le haut est éclairé dès 9 h.',
        en: 'At Les Mosses, the difference lies in when the sun arrives more than when it leaves. The terrain to the south-east, towards the Pic Chaussy, rises about twenty degrees above the horizon: on 21 December, the bottom of the ski area only gets the sun at 11:05 and the village at 11:30, while the top has it from 09:00.',
      },
      {
        fr: 'Le 15 février, l\'écart entre le bas et le haut du domaine n\'est plus que d\'environ une heure.',
        en: 'By 15 February, the gap between the bottom and the top of the area is down to about an hour.',
      },
    ],
    snow: {
      text: {
        fr: 'La société de remontées est la même qu\'à Leysin : sur sa page en direct, cherchez le secteur des Mosses. Les points calculés ici vont de 1\'443 à 1\'872 m.',
        en: 'The lift company is the same as in Leysin: on its live page, look for the Les Mosses sector. The places computed here range from 1,443 to 1,872 m.',
      },
      label: { fr: 'Les Mosses : remontées et pistes en direct', en: 'Les Mosses: live lifts and pistes (in French)' },
      url: { fr: 'https://www.tlml.ch/live-info/', en: 'https://www.tlml.ch/live-info/' },
    },
    site: 'https://www.alpesvaudoises.ch/fr/Z83/col-des-mosses/destination-col-des-mosses',
  },
  {
    id: 'villars-gryon',
    name: 'Villars-Gryon',
    points: [
      { name: { fr: 'Villars, départ de la télécabine', en: 'Villars, gondola base station' }, altitude: 1270, winter: 445, light: ['09:20', '16:15'] },
      { name: { fr: 'Bas des pistes', en: 'Lowest piste point' }, altitude: 1207, winter: 450, light: ['09:45', '16:30'] },
      { name: { fr: 'Milieu du domaine', en: 'Mid-slope' }, altitude: 1746, winter: 455, light: ['09:55', '16:45'] },
      { name: { fr: 'Haut (Chamossaire)', en: 'Top (Chamossaire)' }, altitude: 2101, winter: 525, light: ['08:40', '16:45'] },
    ],
    pisteWinter: 425,
    paragraphs: [
      {
        fr: 'La plupart des pistes sont bien exposées, mais, avec Glacier 3000, c\'est le domaine où l\'écart entre les pistes est le plus marqué. Le 21 décembre, 10 % des points de piste reçoivent environ 1 h 35 de soleil ou moins, tandis que 10 % en reçoivent 7 h 35 ou plus : ici, le choix de la piste compte presque autant que celui de la station.',
        en: 'Most pistes are well exposed, but apart from Glacier 3000 this is the area where they differ the most. On 21 December, one piste point in ten gets about 1 h 35 of sun or less, and one in ten about 7 h 35 or more: which piste you pick matters as much as which resort.',
      },
      {
        fr: 'Au départ de la télécabine de Villars, le relief au sud-est repousse l\'arrivée du soleil vers 9 h 20. Gryon appartient au même domaine, mais l\'ensoleillement de son village n\'a pas été calculé ici.',
        en: 'At the Villars gondola base, higher ground to the south-east holds the sun back until about 09:20. Gryon belongs to the same ski area; the sun in Gryon village itself has not been computed.',
      },
    ],
    snow: {
      text: {
        fr: 'La société TVGD publie en direct l\'enneigement, les remontées et les pistes ouvertes. Les points calculés ici vont de 1\'207 à 2\'101 m.',
        en: 'TVGD, the lift company, publishes snow depth, open lifts and open pistes live. The places computed here range from 1,207 to 2,101 m.',
      },
      label: { fr: 'Villars-Gryon : neige et pistes en direct', en: 'Villars-Gryon: live snow and pistes' },
      url: { fr: 'https://www.tvgd.ch/live/', en: 'https://www.tvgd.ch/en-US/live/' },
    },
    site: 'https://www.alpesvaudoises.ch/fr/Z12/villars/destination-villars',
  },
  {
    id: 'les-diablerets',
    name: 'Les Diablerets',
    points: [
      { name: { fr: 'Village', en: 'Village' }, altitude: 1164, winter: 275, light: ['11:05', '14:30'] },
      { name: { fr: 'Bas des pistes', en: 'Lowest piste point' }, altitude: 1127, winter: 125, light: null },
      { name: { fr: 'Milieu du domaine', en: 'Mid-slope' }, altitude: 1535, winter: 270, light: ['10:45', '14:10'] },
      { name: { fr: 'Haut (Meilleret)', en: 'Top (Meilleret)' }, altitude: 1947, winter: 460, light: ['09:50', '16:35'] },
    ],
    pisteWinter: 265,
    paragraphs: [
      {
        fr: 'Aux Diablerets, mieux vaut prendre de l\'altitude en décembre. Le sommet du Meilleret reçoit près de 7 h de soleil le 21, contre environ la moitié à mi-hauteur ; au point le plus bas des pistes, il n\'y en a pas du tout.',
        en: 'On the slopes, you have to go up to find the sun in December. The top, at Meilleret, gets close to 7 h on the 21st. Mid-slope has about half of that, and the lowest piste point gets none at all.',
      },
      {
        fr: 'Le village reste lui aussi à l\'ombre pendant une bonne partie de la journée. Le 21 décembre, le relief au sud monte à environ 17°, alors que le soleil de midi ne dépasse pas 20° : la lumière arrive vers 11 h 05 et disparaît vers 14 h 30, soit 3 h 20 au total. Le 15 février, le village en reçoit déjà presque deux fois plus.',
        en: 'The village itself is in shade for much of the day. On 21 December, the terrain to the south rises to about 17° while the midday sun does not climb above 20°: light arrives around 11:05 and leaves around 14:30, for 3 h 20 of sun. By 15 February, the village already has nearly twice as much.',
      },
    ],
    snow: {
      text: {
        fr: 'Entre le point le plus bas des pistes (1\'127 m) et le Meilleret (1\'947 m), les conditions peuvent différer. La page en direct de TVGD couvre Les Diablerets et Villars-Gryon.',
        en: 'Conditions can differ between the lowest piste point (1,127 m) and Meilleret (1,947 m). The TVGD live page covers both Les Diablerets and Villars-Gryon.',
      },
      label: { fr: 'Les Diablerets : neige et pistes en direct', en: 'Les Diablerets: live snow and pistes' },
      url: { fr: 'https://www.tvgd.ch/live/', en: 'https://www.tvgd.ch/en-US/live/' },
    },
    site: 'https://www.alpesvaudoises.ch/fr/Z76/les-diablerets/destination-diablerets',
  },
  {
    id: 'glacier-3000',
    name: 'Glacier 3000',
    points: [
      { name: { fr: 'Bas, côté Col du Pillon', en: 'Bottom, Col du Pillon side' }, altitude: 1545, winter: 130, light: null },
      { name: { fr: 'Milieu (combe d\'Audon)', en: 'Mid-slope (Combe d\'Audon)' }, altitude: 2500, winter: 0, light: null },
      { name: { fr: 'Haut (Scex Rouge)', en: 'Top (Scex Rouge)' }, altitude: 2931, winter: 550, light: ['08:20', '16:45'] },
    ],
    pisteWinter: 135,
    paragraphs: [
      {
        fr: 'À Glacier 3000, l\'orientation compte davantage que l\'altitude. Au Scex Rouge, le soleil est présent du lever au coucher. À 2\'500 m, dans la combe tournée vers le nord, la pente au sud monte à une quarantaine de degrés : aucun soleil direct n\'y passe de décembre à février.',
        en: 'At Glacier 3000, exposure decides, not altitude. At the top, on the Scex Rouge, the sun shines from sunrise to sunset. At 2,500 m, in the north-facing combe, the terrain rises about forty degrees to the south: no direct sun from December to February.',
      },
      {
        fr: 'En décembre, selon la piste, on passe donc de zéro à plus de 8 h de soleil.',
        en: 'Depending on the piste, expect anything from 0 to more than 8 hours of sun in December.',
      },
    ],
    snow: {
      text: {
        fr: 'Les points calculés ici vont de 1\'545 à 2\'931 m. Glacier 3000 publie en direct les installations et les pistes ouvertes, secteur par secteur.',
        en: 'The places computed here range from 1,545 to 2,931 m. Glacier 3000 publishes open lifts and pistes live, sector by sector.',
      },
      label: { fr: 'Glacier 3000 : ouvertures en direct', en: 'Glacier 3000: live openings' },
      url: { fr: 'https://www.glacier3000.ch/fr/ouvertures/', en: 'https://www.glacier3000.ch/en/openings/' },
    },
    site: 'https://www.glacier3000.ch/',
  },
];

export interface Faq {
  q: Text;
  a: Text;
}

export const faq: Faq[] = [
  {
    q: { fr: 'Quelle station vaudoise a le plus de soleil en décembre ?', en: 'Which ski resort in Vaud gets the most sun in December?' },
    a: {
      fr: 'Le meilleur endroit compte davantage que le nom de la station. Le 21 décembre, le Scex Rouge à Glacier 3000 ainsi que la Berneuse et la Tour d\'Aï à Leysin dépassent 8 h de soleil possible, presque toute la durée du jour. En regardant toutes les pistes, Leysin et Villars-Gryon restent proches, avec une médiane légèrement supérieure à 6 h.',
      en: 'It depends on the spot more than on the resort. On 21 December, the Scex Rouge at Glacier 3000 and Berneuse and the Tour d\'Aï at Leysin have more than 8 h of possible sun, almost the whole length of the day. Across all pistes that day, Villars-Gryon and Leysin are close, with a median of a little over 6 h.',
    },
  },
  {
    q: { fr: 'Pourquoi Les Diablerets est à l\'ombre l\'après-midi en hiver ?', en: 'Why is Les Diablerets in the shade on winter afternoons?' },
    a: {
      fr: 'Le village est entouré de relief et le soleil de décembre reste bas. Le matin, il n\'apparaît que vers 11 h 05 ; l\'après-midi, il passe derrière les pentes au sud-ouest dès 14 h 30.',
      en: 'Because of the terrain around the village. The December sun stays low: after 14:30 it drops behind the slopes to the south-west. In the morning too, it only arrives around 11:05.',
    },
  },
  {
    q: { fr: 'Soleil possible ou soleil réel ?', en: 'Possible sun or actual sun?' },
    a: {
      fr: 'Le soleil possible correspond au temps pendant lequel le relief laisse passer la lumière, par ciel dégagé. Les nuages, le brouillard, les arbres et les bâtiments ne sont pas comptés. Le soleil réellement reçu sera donc égal ou inférieur à ces chiffres.',
      en: 'Possible sun: how long the terrain lets the sun through under a clear sky. Clouds and fog are not counted, nor are trees and buildings. The sun you actually get is equal to these figures or less.',
    },
  },
  {
    q: { fr: 'Ces stations sont-elles dans le Magic Pass ?', en: 'Are these resorts on the Magic Pass?' },
    a: {
      fr: 'Oui, au 7 décembre 2026, les cinq domaines présentés ici en font partie : Leysin, Les Mosses, Villars-Gryon, Les Diablerets et Glacier 3000. Vérifiez les conditions d\'accès directement sur le site du Magic Pass.',
      en: 'Yes, all five areas on this page are: Leysin, Les Mosses, Villars-Gryon, Les Diablerets and Glacier 3000, as of 7 December 2026. Check the terms on the Magic Pass website.',
    },
  },
];

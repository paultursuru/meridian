// Content of the Geneva page. Every figure comes from a run of the app's
// shade engine over the centre's streets, with each roof measured against the
// street's own altitude (swissBUILDINGS3D + swissALTI3D): change a number only
// from a new run.
//
// One block per season. `season` picks the one on the page: switch it to 'ete'
// in spring, once the summer block is written from summer figures.

import type { CityPage } from './types';

export const geneve: CityPage = {
  slug: 'geneve',
  name: 'Genève',
  lang: 'fr',
  computedOn: '2026-11-15',
  season: 'hiver',
  seasons: {
    hiver: {
      title: 'Itinéraires au soleil à Genève',
      metaTitle: 'Itinéraires au soleil à Genève en hiver : MeridianWay',
      metaDescription: 'Le 21 décembre, les parcs Mon-Repos et Perle du Lac reçoivent 6 h de soleil, le parc La Grange 5 h et la promenade de la Treille plus de 4 h 30. Repérez les lieux les plus lumineux de Genève grâce à une analyse du relief et des bâtiments.',
      lede: [
        { text: 'Le 21 décembre, ' },
        { text: 'une rue du centre de Genève reçoit en moyenne plus d\'une heure et demie de soleil direct', strong: true },
        { text: '. Les bâtiments et le relief changent tout : MeridianWay compare les itinéraires à pied et propose celui qui reste le plus longtemps au soleil.' },
      ],
      defaultMode: 'sun',
      glance: {
        heading: 'Le soleil à Genève le 21 décembre',
        shade: {
          title: 'Côté ombre',
          items: [
            { label: 'Rues du centre sans soleil direct', value: 'une sur trois (34 %)', bar: 34 },
            { label: 'Moments où l\'ombre domine', value: 'avant 9 h et après 16 h' },
            { label: 'Quartiers les plus souvent à l\'ombre', value: 'les Rues Basses (pratiquement pas de soleil direct), les Eaux-Vives, les Pâquis' },
            { label: 'Le Salève retarde le soleil du matin', value: 'jusque vers 8 h 45' },
          ],
        },
        sun: {
          title: 'Côté soleil',
          items: [
            { label: 'Durée moyenne du soleil dans une rue', value: 'plus de 1 h 30, plus de 2 h 30 à la mi-février' },
            { label: 'Rues au soleil à l\'heure la plus favorable', value: '28 % vers 13 h 45 (66 % le 21 juin)', bar: 28 },
            { label: 'Créneau le plus favorable', value: 'de 10 h 45 à 14 h 45' },
            { label: 'Quartiers les plus lumineux', value: 'Cornavin, Saint-Gervais' },
          ],
        },
      },
      routes: {
        heading: 'Un itinéraire au soleil à Genève',
        items: [
          {
            from: { label: 'Gare Cornavin', lat: 46.20985, lng: 6.14153 },
            to: { label: 'Place du Bourg-de-Four', lat: 46.20032, lng: 6.14914 },
            when: { monthDay: '12-21', time: '12:30', label: 'le 21 décembre à 12 h 30' },
            summary: 'À durée de marche équivalente, l\'itinéraire le plus lumineux reçoit deux fois plus de soleil que celui qui reste le plus à l\'ombre.',
            sunny: { label: 'Chemin au soleil', minutes: 20, km: '1,5' },
            other: { label: 'Chemin le plus à l\'ombre', minutes: 20, km: '1,5' },
          },
        ],
      },
      spots: {
        heading: '7 endroits où profiter du soleil à Genève en hiver',
        intro: 'Durée de soleil possible le 21 décembre, entre 9 h et 16 h. En dehors de cette plage, le soleil est trop bas pour être compté.',
        items: [
          { name: 'Quai du Mont-Blanc', where: 'rive droite, au bord du lac', hours: 'près de 7 h' },
          { name: 'Île Rousseau', where: 'sur le Rhône, au pont des Bergues', hours: '6 h' },
          { name: 'Parcs Mon-Repos et Perle du Lac', where: 'rive droite, au bord du lac', hours: '6 h' },
          { name: 'Parc des Eaux-Vives', where: 'rive gauche, au bord du lac', hours: '6 h' },
          { name: 'Parc La Grange', where: 'rive gauche, à côté du parc des Eaux-Vives', hours: '5 h' },
          { name: 'Plaine de Plainpalais', where: 'au sud-ouest de la Vieille-Ville', hours: '5 h' },
          { name: 'Bains des Pâquis', where: 'la jetée, aux Pâquis', hours: '5 h' },
        ],
      },
      faq: [
        {
          q: 'Où trouver le soleil à Genève en hiver ?',
          a: 'Le bord du lac est un bon point de départ : le quai du Mont-Blanc reçoit près de 7 h de soleil le 21 décembre, l\'île Rousseau et les parcs Mon-Repos et Perle du Lac environ 6 h. La plaine de Plainpalais en reçoit 5 h.',
        },
        {
          q: 'À quelle heure les rues de Genève sont-elles le plus au soleil en hiver ?',
          a: 'Le créneau le plus favorable va de 10 h 45 à 14 h 45. Le 21 décembre, plus d\'une rue du centre sur cinq est alors au soleil, contre une sur sept au mieux avant 9 h et après 16 h.',
        },
        {
          q: 'Combien de soleil reçoit une rue du centre de Genève en hiver ?',
          a: 'En moyenne, une rue reçoit plus d\'une heure et demie de soleil le 21 décembre et plus de 2 h 30 à la mi-février. Le jour le plus court, une rue sur trois n\'en reçoit pas du tout ; dans les Rues Basses, le soleil direct est presque absent.',
        },
        {
          q: 'Comment trouver un itinéraire au soleil à Genève ?',
          a: 'MeridianWay compare plusieurs chemins à pied selon la position du soleil et l\'ombre des bâtiments, à partir des données swisstopo. Entre la gare Cornavin et la place du Bourg-de-Four, à 12 h 30 en décembre, l\'itinéraire le plus lumineux reçoit deux fois plus de soleil que le plus ombragé, pour le même temps de marche.',
        },
        {
          q: 'Quel parc de Genève est le plus au soleil en hiver ?',
          a: 'Les parcs Mon-Repos et Perle du Lac, sur la rive droite, ainsi que le parc des Eaux-Vives, sur la rive gauche, reçoivent environ 6 h de soleil le 21 décembre. Le parc La Grange, tout proche, en reçoit environ 5 h.',
        },
        {
          q: 'Le parc des Bastions et la promenade de la Treille sont-ils au soleil en hiver ?',
          a: 'Le parc des Bastions ne reçoit qu\'environ 3 h 30 de soleil le 21 décembre. Juste au-dessus, la promenade de la Treille en reçoit plus de 4 h 30. Même au bord du lac, le Jardin anglais reste sous les 3 h : les immeubles du quai Général-Guisan lui coupent le soleil.',
        },
        // Noël au Quai: remove this entry and the method's last but one sentence after 24 December 2026.
        {
          q: 'Le marché de Noël de Genève, Noël au Quai, est-il au soleil ?',
          a: 'Oui, par ciel dégagé. Noël au Quai se tient du 19 novembre au 24 décembre 2026 sur le quai du Mont-Blanc. Le 21 décembre, la promenade y reçoit environ 7 h de soleil, de 9 h à 15 h 45. Comme il s\'agit du jour le plus court, c\'est le scénario le moins favorable pendant le marché. Estimation de MeridianWay, indépendante de l\'organisation de Noël au Quai : les nuages et les chalets ne sont pas pris en compte.',
          link: { label: 'Programme et horaires de Noël au Quai', href: 'https://www.geneve.com/fr/evenements/noel-au-quai-7799477' },
        },
      ],
      method: 'Chiffres calculés les 29 octobre et 15 novembre 2026 par MeridianWay sur 142 km de rues du centre de Genève, de Cornavin à Plainpalais et des Pâquis aux Eaux-Vives. Le calcul est effectué toutes les 15 minutes le 21 décembre. La hauteur des bâtiments est estimée au-dessus de la rue grâce à swissBUILDINGS3D et swissALTI3D de swisstopo ; les crêtes sont prises en compte jusqu\'à 40 km, côté français, à partir de Copernicus. Les arbres viennent d\'OpenStreetMap et sont considérés sans leurs feuilles en hiver. Le soleil est compté à partir de 5° au-dessus de l\'horizon. Comme swisstopo représente parfois tout un îlot par sa partie la plus haute, les résultats penchent plutôt du côté de l\'ombre. La promenade du quai du Mont-Blanc, où se tient Noël au Quai, a été calculée le 15 novembre avec les mêmes réglages. Chiffres arrondis.',
    },
  },
};

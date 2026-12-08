// Content of the Lausanne page. Every figure comes from a run of the app's
// shade engine over the centre's streets, with each roof measured against the
// street's own altitude (swissBUILDINGS3D + swissALTI3D): change a number only
// from a new run.
//
// One block per season. `season` picks the one on the page: switch it to 'ete'
// in spring, once the summer block is written from summer figures.

import type { CityPage } from './types';

export const lausanne: CityPage = {
  slug: 'lausanne',
  name: 'Lausanne',
  lang: 'fr',
  computedOn: '2026-10-30',
  season: 'hiver',
  seasons: {
    hiver: {
      title: 'Itinéraires au soleil à Lausanne',
      metaTitle: 'Itinéraires au soleil à Lausanne en hiver : MeridianWay',
      metaDescription: 'Le 21 décembre, une rue du centre de Lausanne reçoit en moyenne 1 h 30 de soleil direct. Découvrez les heures, quartiers et endroits les plus lumineux, ainsi que les places de Bô Noël les mieux exposées, d\'après le relief et les bâtiments.',
      lede: [
        { text: 'Le 21 décembre, ' },
        { text: 'une rue du centre de Lausanne reçoit en moyenne 1 h 30 de soleil direct', strong: true },
        { text: '. Les bâtiments et le relief font la différence : MeridianWay compare les itinéraires à pied et propose celui qui reste le plus longtemps au soleil.' },
      ],
      defaultMode: 'sun',
      glance: {
        heading: 'Le soleil à Lausanne le 21 décembre',
        shade: {
          title: 'Côté ombre',
          items: [
            { label: 'Rues du centre sans soleil direct', value: 'plus d\'une sur trois (37 %)', bar: 37 },
            { label: 'Rues à l\'ombre à 12 h 30', value: '73 %', bar: 73 },
            { label: 'Moments où l\'ombre domine', value: 'avant 10 h et après 15 h 30' },
            { label: 'Quartiers les plus souvent à l\'ombre', value: 'Saint-François, Chauderon' },
          ],
        },
        sun: {
          title: 'Côté soleil',
          items: [
            { label: 'Durée moyenne du soleil dans une rue', value: '1 h 30, plus de 2 h 30 à la mi-février' },
            { label: 'Rues au soleil à l\'heure la plus favorable', value: '31 % vers 13 h 30 (68 % le 21 juin)', bar: 31 },
            { label: 'Créneau le plus favorable', value: 'de 12 h 15 à 14 h 45' },
            { label: 'Quartiers les plus lumineux', value: 'la Gare, Ouchy' },
          ],
        },
      },
      routes: {
        heading: 'Un itinéraire au soleil à Lausanne',
        items: [
          {
            from: { label: 'Gare de Lausanne', lat: 46.51699, lng: 6.62917 },
            to: { label: 'Place de la Riponne', lat: 46.52419, lng: 6.63319 },
            when: { monthDay: '12-21', time: '12:30', label: 'le 21 décembre à 12 h 30' },
            summary: 'Pour gagner 4 minutes de soleil, il faut ajouter 5 minutes de marche : l\'itinéraire le plus lumineux en reçoit près de trois fois plus que le plus court.',
            sunny: { label: 'Chemin au soleil', minutes: 20, km: '1,4' },
            other: { label: 'Chemin le plus court', minutes: 15, km: '1,0' },
          },
        ],
      },
      spots: {
        heading: '6 endroits où trouver le soleil à Lausanne en hiver',
        intro: 'Voici le temps de soleil possible le 21 décembre, entre 9 h et 16 h. En dehors de cette plage, le soleil est trop bas pour être compté.',
        items: [
          { name: 'Quai de Belgique', where: 'Ouchy, au bord du lac', hours: '7 h, toute la journée' },
          { name: 'Place de la Navigation', where: 'Ouchy, face au lac', hours: '7 h' },
          { name: 'Promenade Derrière-Bourg', where: 'en plein centre, près de Saint-François', hours: '6 h' },
          { name: 'Parc de Milan', where: 'près de Montriond', hours: '6 h' },
          { name: 'Parc de Mon-Repos', where: 'à l\'est du centre', hours: '4 h 30' },
          { name: 'Esplanade de Montbenon', where: 'à l\'ouest du centre', hours: '4 h 30' },
        ],
      },
      // Last edition of Bô Noël: remove this block and its FAQ entry once it is over.
      markets: {
        anchor: 'bo-noel',
        heading: 'Quelles places de Bô Noël voient le soleil ?',
        intro: 'Bô Noël se tient à Lausanne du 20 novembre au 31 décembre 2026. Les durées ci-dessous correspondent au soleil possible par ciel dégagé, en moyenne sur chaque place.',
        items: [
          { name: 'Esplanade de la Cathédrale', where: 'Village des Enfants', hours: '2 h' },
          { name: 'Place de la Riponne', where: 'Place des Lumières, avec la grande roue', hours: 'de 1 h 30 à 2 h' },
          { name: 'Place des Pionnières', where: 'Marché des Papilles', hours: 'presque rien en décembre', shade: true },
          { name: 'Place Saint-François', where: 'Grand Marché', hours: 'presque rien', shade: true },
          { name: 'Place Pépinet', where: 'Marché des Artisans', hours: 'presque rien', shade: true },
        ],
        tip: 'Le soleil arrive vers midi sur l\'esplanade de la Cathédrale et à la Riponne ; de 13 h à 14 h 30, environ la moitié de ces places est éclairée. Le Grand Marché de Saint-François reste presque entièrement à l\'ombre, tandis que la promenade Derrière-Bourg, à quelques minutes, reçoit environ 6 h de soleil.',
        note: 'Ces estimations sont celles de MeridianWay et ne sont pas liées à l\'organisation de Bô Noël. Les nuages et les chalets ne sont pas pris en compte. Les sites des Portes de Saint-François, de Bel-Air et du Flon n\'ont pas été calculés.',
        link: { label: 'Programme et horaires de Bô Noël', href: 'https://bo-noel.ch/' },
      },
      faq: [
        {
          q: 'Où trouver le soleil à Lausanne en hiver ?',
          a: 'Pour une balade au bord du lac, dirigez-vous vers Ouchy : le quai de Belgique et la place de la Navigation sont au soleil de 9 h à 16 h le 21 décembre. Au centre, la promenade Derrière-Bourg en reçoit environ 6 h.',
        },
        {
          q: 'À quelle heure les rues de Lausanne sont-elles le plus au soleil en hiver ?',
          a: 'Le créneau le plus favorable se situe entre 12 h 15 et 14 h 45. Le 21 décembre, au moins une rue du centre sur quatre est alors au soleil, contre moins d\'une sur six avant 10 h et après 15 h 30.',
        },
        {
          q: 'Combien de soleil reçoit une rue du centre de Lausanne en hiver ?',
          a: 'En moyenne, elle reçoit 1 h 30 de soleil le 21 décembre et plus de 2 h 30 à la mi-février. Le jour le plus court, plus d\'une rue sur trois n\'en reçoit pas du tout.',
        },
        {
          q: 'Comment trouver un itinéraire au soleil à Lausanne ?',
          a: 'MeridianWay compare plusieurs chemins à pied selon la position du soleil et l\'ombre des bâtiments, à partir des données swisstopo. Entre la gare et la Riponne, à 12 h 30 en décembre, l\'itinéraire le plus lumineux reçoit près de trois fois plus de soleil que le plus court, pour 5 minutes de marche supplémentaires.',
        },
        {
          q: 'Quel marché de Bô Noël est le plus au soleil ?',
          a: 'L\'esplanade de la Cathédrale et la place de la Riponne reçoivent environ 2 h de soleil par ciel dégagé, surtout entre 13 h et 15 h. Le Grand Marché de Saint-François reste presque toute la journée à l\'ombre ; à quelques minutes, la promenade Derrière-Bourg reçoit environ 6 h de soleil.',
        },
      ],
      method: 'Chiffres calculés les 28 et 30 octobre 2026 par MeridianWay sur 102 km de rues, trottoirs et chemins du centre de Lausanne, de la gare à la Riponne et de Chauderon à la Cité. La hauteur de chaque bâtiment est estimée au-dessus de la rue grâce à swissBUILDINGS3D et swissALTI3D de swisstopo ; les arbres viennent d\'OpenStreetMap et sont considérés sans leurs feuilles en hiver. Le soleil est compté à partir de 5° au-dessus de l\'horizon. Les places de Bô Noël ont été évaluées les 20 novembre, 1er et 21 décembre, en tenant compte aussi des crêtes autour de la ville. Chiffres arrondis.',
    },
  },
};

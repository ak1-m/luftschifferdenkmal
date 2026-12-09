// Inhalte des Infomodus. Jede Aussage ist über die Quellen darunter belegt; was nicht belegt ist, steht als offen im Text.
// part = Name des anklickbaren A400M-Teils
export const INFO = [
  {
    id: 'denkmal',
    part: 'bug',
    title: 'Was hier steht',
    text: 'Die Bronzefigur ist ein Luftschiffer mit Lederkappe, Brille, langem Mantel und Fernglas. Er hält die Leinen seines Fallschirms und ist gerade gelandet. Auf dem Granitsockel steht: „Den deutschen Luftschiffern 1914–1918“. Das Original steht im Vorgarten der St.-Johannes-Basilika in Berlin-Neukölln (ca. 3,8 m hoch, Baujahr 1930/1931).',
    sources: [
      ['Bildhauerei in Berlin', 'https://bildhauerei-in-berlin.de/bildwerk/luftschifferdenkmal-6648/'],
      ['Wikipedia: Victor Seifert', 'https://de.wikipedia.org/wiki/Victor_Seifert'],
    ],
  },
  {
    id: 'luftschiffer',
    part: 'rumpf-vorn',
    title: 'Wer die Luftschiffer waren',
    text: 'So hießen die Besatzungen der Zeppeline, aber auch die Soldaten in Fesselballons. Diese Ballons hingen an einem Seil über der Front. Mit dem Fallschirm durften sie erst abspringen, wenn der Ballon brannte. Die gelandete Bronzefigur mit den Fallschirmleinen in den Händen hält genau diesen Moment nach dem Absprung fest.',
    sources: [
      ['Wikipedia: Feldluftschiffer', 'https://de.wikipedia.org/wiki/Feldluftschiffer'],
      ['Bildhauerei in Berlin', 'https://bildhauerei-in-berlin.de/bildwerk/luftschifferdenkmal-6648/'],
    ],
  },
  {
    id: 'opfer',
    part: 'rumpf-mitte',
    title: 'Wen das Denkmal nicht nennt',
    text: 'Deutsche Luftschiffe warfen im Ersten Weltkrieg Bomben auf Städte. Schon am 6. August 1914 starben in Lüttich neun Zivilisten. In Großbritannien töteten Luftschiffe etwa 557 Menschen und verletzten 1.358. Die Inschrift erwähnt nur die deutschen Luftschiffer.',
    sources: [
      ['Wikipedia: German bombing of Britain', 'https://en.wikipedia.org/wiki/German_bombing_of_Britain,_1914%E2%80%931918'],
    ],
  },
  {
    id: 'bildhauer',
    part: 'fluegel',
    title: 'Wer es gebaut hat',
    text: 'Victor Seifert (1870–1953) kam aus Döbling bei Wien und arbeitete in Berlin. Nach dem Ersten Weltkrieg war er einer der meistbeschäftigten Bildhauer für Kriegerdenkmäler. 1939 und 1941 zeigte er Statuen auf der Großen Deutschen Kunstausstellung, die das NS-Regime als sein wichtigstes Kulturereignis bewarb.',
    sources: [
      ['Wikipedia: Victor Seifert', 'https://de.wikipedia.org/wiki/Victor_Seifert'],
    ],
  },
  {
    id: 'auftrag',
    part: 'triebwerk',
    title: 'Wer es haben wollte',
    text: 'Wer das Denkmal bezahlt hat, ist in keiner geprüften Quelle eindeutig belegt. Der ursprüngliche Standort gibt einen Hinweis: Die Kirche daneben entstand als katholische Garnisonkirche für das Militär. Kriegerdenkmäler wurden damals meist von Gemeinden, Kirchengemeinden oder Kriegervereinen gestiftet.',
    sources: [
      ['Denkmaldatenbank Berlin', 'https://denkmaldatenbank.berlin.de/daobj.php?obj_dok_nr=09090512'],
      ['Wikipedia: Kriegerdenkmal', 'https://de.wikipedia.org/wiki/Kriegerdenkmal'],
    ],
  },
  {
    id: 'streit',
    part: 'leitwerk-oben',
    title: 'Wer dagegen war',
    text: 'Über Kriegerdenkmäler wurde in der Weimarer Republik heftig gestritten. Gruppen der Arbeiterbewegung setzten der Heldenverehrung den Satz „Nie wieder Krieg“ entgegen. Im Dezember 1930 wurde der Antikriegsfilm „Im Westen nichts Neues“ nach Krawallen der Nationalsozialisten verboten.',
    sources: [
      ['bpb: Nachkriegsgesellschaft', 'https://www.bpb.de/themen/erster-weltkrieg-weimar/weimarer-republik/275866/kriegsfolgen-und-kriegserinnerung-eine-nachkriegsgesellschaft'],
      ['Wikipedia: Im Westen nichts Neues', 'https://de.wikipedia.org/wiki/Im_Westen_nichts_Neues_(1930)'],
    ],
  },
  {
    id: 'zwischen',
    part: 'rumpf-hinten',
    title: 'Zwischen den Kriegen & heute',
    text: 'Der Versailler Vertrag verbot Deutschland 1919 eine Luftwaffe; 1935 machte das NS-Regime die Wiederaufrüstung öffentlich. Durch den Sprung ins Heute – den Airbus A400M der Bundeswehr über dem Berliner Mierendorffplatz – wird aus dem historischen Denkmal eine Frage an die Gegenwart.',
    sources: [
      ['US-Außenministerium: Vertragstext, Art. 198–202', 'https://history.state.gov/historicaldocuments/frus1919Parisv13/ch14subch3'],
      ['Wikipedia: Mierendorffplatz', 'https://de.wikipedia.org/wiki/Mierendorffplatz'],
    ],
  },
  {
    id: 'a400m',
    part: 'heckrampe',
    title: 'Absprung aus dem A400M (1:1)',
    text: 'Heute springen Fallschirmjäger nicht mehr aus Fesselballons, sondern über die offene Heckrampe aus Transportmaschinen wie dem Airbus A400M „Atlas“ der Bundeswehr. Das Flugzeug ist im echten Maßstab 1:1 zur 3,8 m-Figur gesetzt (45,1 m lang, 42,4 m Spannweite, 5,33 m Propeller-Ø) — frei schwebend ohne Seil, da der Soldat mit dem Fallschirm abspringt.',
    sources: [
      ['Bundeswehr: A400M', 'https://www.bundeswehr.de/de/ausruestung-technik-bundeswehr/luftsysteme-bundeswehr/a400m'],
    ],
  },
];

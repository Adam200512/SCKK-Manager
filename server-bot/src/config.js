// Az SCKK Discord szerver azonosítói. A rangok és részlegek az app
// electron/auth.cjs fájljában is szerepelnek: ha itt változnak, ott is írd át.
const GUILD_ID = '1576221906284056777';

const CHANNELS = {
  panel: '1586004127203463349',   // Felvétel / Kirúgás gombok
  closing: '1586004742088294430', // heti zárások
  warnings: '1587574985625436261', // jármű figyelmeztetések
};

const JOIN_ROLE = '1576228673957273640';   // belépéskor automatikusan jár
const MEMBER_ROLE = '1576228625177383072'; // minden felvett tag megkapja

const DIVISION_ROLES = {
  TAXI: '1583195145497485383',
  'VONTATÁS': '1583195072231637012',
};
const INDEPENDENT_ROLE = '1583195391904579775'; // RÉSZLEG FÜGGETLEN

// Alacsonyabbtól a magasabb felé
const RANKS = [
  { name: 'Tanuló Sofőr', role: '1576228511495233597', hireable: true },
  { name: 'Sofőr', role: '1576228508680855822', hireable: true },
  { name: 'Szakképzett Sofőr', role: '1576228434647064596', hireable: true },
  { name: 'Operatív vezető', role: '1576228344591163562', leader: true },
  { name: 'Igazgató', role: '1576227999664046190', leader: true },
];
const DIRECTOR_ROLE = '1576227999664046190';

module.exports = {
  GUILD_ID, CHANNELS, JOIN_ROLE, MEMBER_ROLE, DIVISION_ROLES, INDEPENDENT_ROLE, RANKS, DIRECTOR_ROLE,
};

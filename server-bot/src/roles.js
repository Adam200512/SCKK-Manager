// Tiszta számítások a szerepekből, Discord-hívás nélkül. A roleIds mindig tömb.
const {
  JOIN_ROLE, MEMBER_ROLE, DIVISION_ROLES, INDEPENDENT_ROLE, RANKS, DIRECTOR_ROLE,
} = require('./config');

const LEADER_ROLES = RANKS.filter((r) => r.leader).map((r) => r.role);
const COMPANY_ROLES = [
  MEMBER_ROLE, INDEPENDENT_ROLE, ...Object.values(DIVISION_ROLES), ...RANKS.map((r) => r.role),
];

const isEmployee = (roleIds) => roleIds.includes(MEMBER_ROLE);
const isLeader = (roleIds) => LEADER_ROLES.some((role) => roleIds.includes(role));
const isDirector = (roleIds) => roleIds.includes(DIRECTOR_ROLE);

function rankOf(roleIds) {
  return RANKS.findLast((r) => roleIds.includes(r.role))?.name ?? RANKS[0].name;
}

function divisionsOf(roleIds) {
  const all = roleIds.includes(DIRECTOR_ROLE) || roleIds.includes(INDEPENDENT_ROLE);
  return Object.keys(DIVISION_ROLES).filter((name) => all || roleIds.includes(DIVISION_ROLES[name]));
}

// A céghez nem tartozó szerepek (pl. booster) mindkét műveletnél megmaradnak
function rolesAfterHire(roleIds, division, rankName) {
  const rank = RANKS.find((r) => r.hireable && r.name === rankName);
  if (!rank) throw new Error(`Ismeretlen rang: ${rankName}`);
  if (!DIVISION_ROLES[division]) throw new Error(`Ismeretlen részleg: ${division}`);
  const kept = roleIds.filter((id) => id !== JOIN_ROLE && !COMPANY_ROLES.includes(id));
  return [...kept, MEMBER_ROLE, DIVISION_ROLES[division], rank.role];
}

function rolesAfterFire(roleIds) {
  const kept = roleIds.filter((id) => id !== JOIN_ROLE && !COMPANY_ROLES.includes(id));
  return [...kept, JOIN_ROLE];
}

module.exports = { LEADER_ROLES, isEmployee, isLeader, isDirector, rankOf, divisionsOf, rolesAfterHire, rolesAfterFire };

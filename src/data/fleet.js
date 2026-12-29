// A mezők nevei a szerveren: server-api/fleet.php
export const TUNINGS = [
  ['tuning_engine', 'Motor'],
  ['tuning_gearbox', 'Váltó'],
  ['tuning_tires', 'Gumi'],
  ['tuning_brakes', 'Fék'],
  ['tuning_turbo', 'Turbo'],
  ['tuning_ecu', 'ECU'],
  ['tuning_suspension', 'Felfüggesztés'],
  ['tuning_backfire', 'Backfire'],
  ['tuning_weight', 'Súlycsökkentés'],
];
export const RADARS = { nincs: 'Nincs', 'normál': 'Normál', 'prémium': 'Prémium' };
export const PAINTJOBS = { nincs: 'Nincs', van: 'Van', 'támogatással': 'Van (támogatással)' };

export const EMPTY_VEHICLE = {
  model: '', vin: '', license_plate: '', owner: '', registration_until: '',
  airride: 0, radar: 'nincs', paintjob: 'nincs',
  ...Object.fromEntries(TUNINGS.map(([key]) => [key, ''])),
};

export function formatTime(seconds) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return [h, m, s].map((v) => String(v).padStart(2, '0')).join(':');
}

// Az adott naphoz tartozó hét hétfője, eltolva ennyi héttel
export function mondayOf(date, weekOffset = 0) {
  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate() - ((date.getDay() + 6) % 7) + weekOffset * 7,
  );
}

// ÉÉÉÉ-HH-NN a helyi idő szerint (a toISOString UTC-ben számol)
export function toDateInput(date) {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

const MONEY = new Intl.NumberFormat('hu-HU', { maximumFractionDigits: 2, useGrouping: 'always' });

export const formatMoney = (value) => `${value < 0 ? '-' : ''}$${MONEY.format(Math.abs(value))}`;

// ÉÉÉÉ-HH-NN → helyi dátum (a new Date('ÉÉÉÉ-HH-NN') UTC-ben értelmezné)
export function parseDay(value) {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day);
}

export const formatDay = (value) => (value ? parseDay(value).toLocaleDateString('hu-HU') : '–');

// Unix időbélyeg másodpercben
export const formatStamp = (seconds) =>
  new Date(seconds * 1000).toLocaleString('hu-HU', { dateStyle: 'medium', timeStyle: 'short' });

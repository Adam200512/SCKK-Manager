import { mondayOf, toDateInput } from './format.js';

const day = (date, options) => date.toLocaleDateString('hu-HU', options);

// A kiválasztott nap hete, hónapja vagy éve: { from, to, title }
export function periodOf(kind, anchor) {
  const year = anchor.getFullYear();
  const month = anchor.getMonth();
  if (kind === 'week') {
    const monday = mondayOf(anchor);
    const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
    return { from: monday, to: sunday, title: `${day(monday)} – ${day(sunday)}` };
  }
  if (kind === 'month') {
    return { from: new Date(year, month, 1), to: new Date(year, month + 1, 0), title: day(anchor, { year: 'numeric', month: 'long' }) };
  }
  return { from: new Date(year, 0, 1), to: new Date(year, 11, 31), title: `${year}.` };
}

// Az előző vagy következő időszak egy napja
export function shiftPeriod(kind, anchor, step) {
  if (kind === 'week') return mondayOf(anchor, step);
  if (kind === 'month') return new Date(anchor.getFullYear(), anchor.getMonth() + step, 1);
  return new Date(anchor.getFullYear() + step, 0, 1);
}

// Naponkénti (évnél havonkénti) összegek a grafikonhoz. A még el nem jött napok egyenlege null.
export function cashBuckets(kind, { from, to }, entries, opening) {
  const buckets = [];
  const byKey = new Map();
  const keyOf = (value) => (kind === 'year' ? value.slice(0, 7) : value);
  for (let date = from; date <= to;) {
    const bucket = {
      key: keyOf(toDateInput(date)),
      label: kind === 'year' ? day(date, { month: 'short' })
        : kind === 'week' ? day(date, { weekday: 'short' }) : String(date.getDate()),
      title: kind === 'year' ? day(date, { year: 'numeric', month: 'long' }) : day(date, { month: 'long', day: 'numeric', weekday: 'long' }),
      income: 0,
      expense: 0,
    };
    buckets.push(bucket);
    byKey.set(bucket.key, bucket);
    date = kind === 'year'
      ? new Date(date.getFullYear(), date.getMonth() + 1, 1)
      : new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1);
  }
  let last = keyOf(toDateInput(new Date()));
  for (const entry of entries) {
    const key = keyOf(entry.entry_date);
    byKey.get(key)[entry.kind] += entry.amount;
    if (key > last) last = key;
  }
  let balance = opening;
  return buckets.map((bucket) => {
    balance += bucket.income - bucket.expense;
    return { ...bucket, balance: bucket.key <= last ? balance : null };
  });
}

// Kerek osztások a tengelyhez, a nullát mindig tartalmazza
export function axisTicks(min, max, count = 4) {
  const low = Math.min(0, min);
  const high = Math.max(0, max);
  if (low === high) return [0, 1];
  const raw = (high - low) / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].find((m) => m * power >= raw) * power;
  const ticks = [];
  for (let i = Math.floor(low / step); i <= Math.ceil(high / step); i++) ticks.push(i * step);
  return ticks;
}


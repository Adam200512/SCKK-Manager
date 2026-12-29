import { useState } from 'react';
import { axisTicks } from '../lib/cash.js';
import { formatMoney } from '../lib/format.js';

// Színtévesztőknek is megkülönböztethető pár a sötét háttéren (nem az állapotszínek)
const COLOR = { income: '#338ced', expense: '#e76624' };
const COMPACT = new Intl.NumberFormat('hu-HU', { notation: 'compact', maximumFractionDigits: 1 });
const tickLabel = (value) => `${value < 0 ? '-' : ''}$${COMPACT.format(Math.abs(value))}`;

function Legend() {
  return (
    <div className="flex gap-5 text-xs text-soft">
      {[['income', 'Bevétel'], ['expense', 'Kiadás']].map(([key, label]) => (
        <span key={key} className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: COLOR[key] }} />{label}
        </span>
      ))}
    </div>
  );
}

// Tengely, rácsvonalak és oszloponként egy érzékeny sáv; a tartalmat a children(y) rajzolja, y: érték → % felülről
function Plot({ buckets, ticks, height, hover, setHover, labelEvery, children }) {
  const low = ticks[0];
  const high = ticks[ticks.length - 1];
  const y = (value) => ((high - value) / (high - low)) * 100;
  return (
    <div className="figures grid grid-cols-[56px_minmax(0,1fr)] text-xs text-muted">
      <div className="relative" style={{ height }}>
        {ticks.map((tick) => (
          <span key={tick} className="absolute right-2 -translate-y-1/2 whitespace-nowrap" style={{ top: `${y(tick)}%` }}>{tickLabel(tick)}</span>
        ))}
      </div>
      <div className="relative" style={{ height }} onPointerLeave={() => setHover(null)}>
        {ticks.map((tick) => (
          <span key={tick} className={`absolute inset-x-0 h-px ${tick === 0 ? 'bg-edge' : 'bg-line'}`} style={{ top: `${y(tick)}%` }} />
        ))}
        {children(y)}
        <div className="absolute inset-0 flex">
          {buckets.map((bucket, i) => (
            <button
              key={bucket.key}
              type="button"
              aria-label={`${bucket.title}: bevétel ${formatMoney(bucket.income)}, kiadás ${formatMoney(bucket.expense)}`}
              className={`h-full flex-1 cursor-default ${hover === i ? 'bg-white/5' : ''}`}
              onPointerEnter={() => setHover(i)}
              onFocus={() => setHover(i)}
              onBlur={() => setHover(null)}
            />
          ))}
        </div>
      </div>
      <span />
      <div className="flex pt-1.5">
        {buckets.map((bucket, i) => (
          <span key={bucket.key} className="flex flex-1 justify-center whitespace-nowrap">{i % labelEvery === 0 && bucket.label}</span>
        ))}
      </div>
    </div>
  );
}

function Columns({ buckets, y }) {
  const zero = y(0);
  return (
    <div className="absolute inset-0 flex">
      {buckets.map((bucket) => (
        <div key={bucket.key} className="flex min-w-0 flex-1 justify-center"><div className="flex h-full w-[84%] justify-center gap-0.5">
          {['income', 'expense'].map((kind) => (
            <span key={kind} className="relative h-full max-w-6 flex-1">
              {bucket[kind] > 0 && (
                <span
                  className="absolute inset-x-0 rounded-t-[4px]"
                  style={{ top: `${y(bucket[kind])}%`, height: `max(2px, ${zero - y(bucket[kind])}%)`, background: COLOR[kind] }}
                />
              )}
            </span>
          ))}
        </div></div>
      ))}
    </div>
  );
}

function BalanceLine({ buckets, y, hover }) {
  const x = (i) => ((i + 0.5) / buckets.length) * 100;
  const points = buckets.flatMap((b, i) => (b.balance === null ? [] : [[x(i), y(b.balance), i]]));
  const marked = points.find(([, , i]) => i === hover) ?? points.at(-1);
  return (
    <>
      <svg className="absolute inset-0 h-full w-full overflow-visible text-fg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <polyline points={points.map(([px, py]) => `${px},${py}`).join(' ')} fill="none" stroke="currentColor"
          strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      </svg>
      {marked && (
        <span className="absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-ground bg-fg"
          style={{ left: `${marked[0]}%`, top: `${marked[1]}%` }} />
      )}
    </>
  );
}

function Readout({ bucket }) {
  const rows = [['Bevétel', bucket.income, COLOR.income], ['Kiadás', bucket.expense, COLOR.expense]];
  if (bucket.balance !== null) rows.push(['Egyenleg', bucket.balance, '#f3f3f1']);
  return (
    <p className="figures flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-muted">
      <span>{bucket.title}</span>
      {rows.map(([label, value, color]) => (
        <span key={label} className="flex items-center gap-1.5">
          <span className="h-0.5 w-3" style={{ background: color }} />
          <span className="font-semibold text-fg">{formatMoney(value)}</span> {label}
        </span>
      ))}
    </p>
  );
}

// Két grafikon közös időtengellyel: bevétel és kiadás, alatta a kassza egyenlege
export default function CashChart({ buckets }) {
  const [hover, setHover] = useState(null);
  const shared = { buckets, hover, setHover, labelEvery: buckets.length > 12 ? 3 : 1 };
  const balances = buckets.map((b) => b.balance).filter((b) => b !== null);
  return (
    <section className="mb-10 space-y-6">
      <div>
        <div className="mb-4 flex min-h-[18px] flex-wrap items-center justify-between gap-x-6 gap-y-1">
          <Legend />
          {hover !== null && buckets[hover] && <Readout bucket={buckets[hover]} />}
        </div>
        <Plot {...shared} height={200} ticks={axisTicks(0, Math.max(...buckets.flatMap((b) => [b.income, b.expense])))}>
          {(y) => <Columns buckets={buckets} y={y} />}
        </Plot>
      </div>
      {balances.length > 0 && (
        <div>
          <h2 className="mb-4 text-xs text-soft">Kassza egyenlege</h2>
          <Plot {...shared} height={110} ticks={axisTicks(Math.min(...balances), Math.max(...balances), 2)}>
            {(y) => <BalanceLine buckets={buckets} y={y} hover={hover} />}
          </Plot>
        </div>
      )}
    </section>
  );
}

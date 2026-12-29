import { useId } from 'react';
import { AlertCircle, CheckCircle2, ExternalLink, Info, Loader2, User } from 'lucide-react';

export function Page({ title, subtitle, actions, children }) {
  return (
    <div className="max-w-[1400px]">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3 border-b border-line pb-[clamp(12px,2.5vh,20px)]">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-semibold">{title}</h1>
          {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </header>
      {children}
    </div>
  );
}

export function Spinner({ size = 16, className = '' }) {
  return <Loader2 size={size} className={`animate-spin ${className}`} />;
}

export function Loading() {
  return (
    <div className="flex justify-center py-16 text-muted">
      <Spinner size={22} />
    </div>
  );
}

export function Empty({ children, action }) {
  return (
    <div className="border-y border-line py-10 text-center text-sm text-muted">
      <p>{children}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

const NOTICE = {
  info: { Icon: Info, color: 'text-muted' },
  ok: { Icon: CheckCircle2, color: 'text-ok' },
  warn: { Icon: AlertCircle, color: 'text-warn' },
  bad: { Icon: AlertCircle, color: 'text-bad' },
};

export function Notice({ tone = 'info', className = '', children }) {
  const { Icon, color } = NOTICE[tone];
  return (
    <div
      role={tone === 'bad' ? 'alert' : undefined}
      className={`flex items-start gap-2.5 rounded bg-raised px-3.5 py-2.5 text-sm text-fg ${className}`}
    >
      <Icon size={16} className={`mt-0.5 shrink-0 ${color}`} />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

const STATUS_COLORS = {
  ok: 'bg-ok',
  warn: 'bg-warn',
  bad: 'bg-bad',
  off: 'bg-edge',
};

export function Status({ tone = 'off', children }) {
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap text-sm text-soft">
      <span className={`h-2 w-2 shrink-0 ${STATUS_COLORS[tone]}`} />
      {children}
    </span>
  );
}

// options: [{ value, label, count? }]
export function Segmented({ value, onChange, options, label }) {
  return (
    <div role="group" aria-label={label} className="inline-flex h-9 rounded border border-edge p-[3px]">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
          className={`flex items-center gap-2 whitespace-nowrap rounded-sm px-3 text-xs font-semibold transition-colors ${
            value === option.value ? 'bg-fg text-ink' : 'text-muted hover:text-fg'
          }`}
        >
          {option.label}
          {option.count !== undefined && <span className="figures font-medium opacity-70">{option.count}</span>}
        </button>
      ))}
    </div>
  );
}

const AVATAR_SIZES = { sm: 'h-8 w-8', lg: 'h-20 w-20' };

export function Avatar({ src, size = 'sm' }) {
  const box = `${AVATAR_SIZES[size]} shrink-0 rounded`;
  if (src) return <img src={src} alt="" className={`${box} object-cover`} />;
  return (
    <span className={`${box} flex items-center justify-center bg-raised text-muted`}>
      <User size={size === 'lg' ? 32 : 16} />
    </span>
  );
}

const RANKS = ['Tanuló Sofőr', 'Sofőr', 'Szakképzett Sofőr', 'Operatív vezető', 'Igazgató'];

// A rang szintje öt sávval, hogy a listában egy pillantással összevethető legyen
export function Rank({ rank }) {
  const level = RANKS.indexOf(rank) + 1;
  return (
    <span className="inline-flex items-center gap-2.5 whitespace-nowrap text-sm text-soft">
      <span className="flex gap-0.5" aria-hidden="true">
        {RANKS.map((name, i) => (
          <span key={name} className={`h-3 w-1 ${i < level ? 'bg-brand' : 'bg-edge'}`} />
        ))}
      </span>
      {rank}
    </span>
  );
}

export function Dialog({ title, children, actions, wide = false }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/70 p-4">
      <div role="dialog" aria-modal="true" aria-label={title} className={`m-auto w-full ${wide ? 'max-w-3xl' : 'max-w-md'} rounded bg-panel p-7`}>
        <h2 className="font-display text-2xl font-semibold">{title}</h2>
        {children}
        <div className="mt-7 flex justify-end gap-2">{actions}</div>
      </div>
    </div>
  );
}

// Címke és beviteli mező; a gyerek kapja meg az id-t: {(id) => <input id={id} … />}
export function Field({ label, className = '', children }) {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className="label">{label}</label>
      {children(id)}
    </div>
  );
}

export function RowButton({ icon: Icon, label, danger = false, ...props }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`rounded p-1.5 align-middle text-muted transition-colors hover:bg-raised ${danger ? 'hover:text-bad' : 'hover:text-fg'}`}
      {...props}
    >
      <Icon size={15} />
    </button>
  );
}

export function InvoiceLink({ href }) {
  if (!href) return <span className="text-muted">–</span>;
  return (
    <a href={href} target="_blank" rel="noreferrer" className="link inline-flex items-center gap-1.5 whitespace-nowrap">
      Megtekintés <ExternalLink size={13} className="text-muted" />
    </a>
  );
}

// Két kiemelt szám egymás mellett: fuvarok száma és bevétel
export function TripTotals({ count, total }) {
  return (
    <dl className="figures mb-8 flex gap-14">
      <div>
        <dt className="text-sm text-muted">Összesített bevétel</dt>
        <dd className="mt-1 font-display text-3xl font-semibold">${total.toFixed(2)}</dd>
      </div>
      <div>
        <dt className="text-sm text-muted">Fuvarok száma</dt>
        <dd className="mt-1 font-display text-3xl font-semibold">{count}</dd>
      </div>
    </dl>
  );
}

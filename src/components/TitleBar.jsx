import { Minus, Square, X, Car } from 'lucide-react';
import TowTruckIcon from './TowTruckIcon.jsx';
import logoUrl from '../logo.png';
import { useAuth } from '../context/AuthContext.jsx';

const DIVISION_ICONS = { TAXI: Car, 'VONTATÁS': TowTruckIcon };

function Divisions({ divisions }) {
  if (!divisions || divisions.length === 0) {
    return <span className="text-xs text-muted">Nincs részleg</span>;
  }
  return (
    <div className="flex items-center gap-4" title="Részleg">
      {divisions.map((division) => {
        const Icon = DIVISION_ICONS[division] || Car;
        return (
          <span key={division} className="inline-flex items-center gap-1.5 text-xs font-semibold text-fg">
            <Icon size={14} className="text-muted" /> {division}
          </span>
        );
      })}
    </div>
  );
}

const windowButton = 'flex h-full w-11 items-center justify-center text-muted transition-colors hover:text-white';

export default function TitleBar() {
  const { user, divisions } = useAuth();

  return (
    <div className="titlebar-drag flex h-10 shrink-0 items-center justify-between border-b border-line bg-ink pl-4">
      <div className="flex items-center gap-2.5">
        <img src={logoUrl} alt="" draggable={false} className="h-6 w-6 object-contain" />
        <span className="whitespace-nowrap text-sm font-semibold">SCKK Manager</span>
        {user && <span className="text-xs text-muted max-[640px]:hidden">{user.discord_username}</span>}
      </div>
      <div className="flex h-full items-center">
        {user && <Divisions divisions={divisions} />}
        <div className="titlebar-no-drag ml-4 flex h-full">
          <button aria-label="Kis méret" onClick={() => window.electron?.minimize()} className={`${windowButton} hover:bg-raised`}>
            <Minus size={14} />
          </button>
          <button aria-label="Teljes méret" onClick={() => window.electron?.maximize()} className={`${windowButton} hover:bg-raised`}>
            <Square size={12} />
          </button>
          <button aria-label="Bezárás" onClick={() => window.electron?.close()} className={`${windowButton} hover:bg-brand`}>
            <X size={15} />
          </button>
        </div>
      </div>
    </div>
  );
}

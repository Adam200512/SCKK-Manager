import { Fragment } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard, Clock, Car, BookOpen, Users, Settings,
  CreditCard, Paintbrush, LogOut, FileText, User, RefreshCw, Map, ClipboardCheck,
  GraduationCap, ReceiptText, Wallet, CarFront
} from 'lucide-react';
import TowTruckIcon from './TowTruckIcon.jsx';
import { Avatar } from './ui.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useLiveMap } from '../context/LiveMapContext.jsx';

export default function Sidebar() {
  const { user, logout, isAdmin, hasDivision, hasPermission } = useAuth();
  const { onDuty } = useLiveMap();
  const navigate = useNavigate();

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const navItem = (to, Icon, label, badge = null) => (
    <NavLink
      to={to}
      end={to === '/'}
      title={label}
      className={({ isActive }) =>
        `flex h-[34px] items-center gap-3 border-l-[3px] pl-[17px] pr-3 text-sm transition-colors ${
          isActive
            ? 'border-brand bg-panel font-semibold text-fg'
            : 'border-transparent font-medium text-muted hover:text-fg'
        }`
      }
    >
      <Icon size={16} className="shrink-0" />
      <span className="truncate max-[860px]:hidden">{label}</span>
      {badge}
    </NavLink>
  );

  const group = (label) => <div className="mb-1 mt-4 px-5 text-xs text-muted first:mt-0 max-[860px]:px-0"><span className="max-[860px]:hidden">{label}</span></div>;

  // Külön kiosztható menük: az is látja őket, aki nem vezető, de megkapta a jogot
  const granted = [
    ['can_edit_vehicles', '/admin/fleet', CarFront, 'Flotta'],
    ['can_manage_exams', '/admin/exams', GraduationCap, 'Vizsga Könyvelés'],
    ['can_manage_invoices', '/admin/invoice-books', ReceiptText, 'Számlatömbök'],
    ['can_manage_cash', '/admin/cash', Wallet, 'Kassza'],
  ].filter(([permission]) => hasPermission(permission));

  return (
    <aside className="flex w-14 shrink-0 min-[861px]:w-56 flex-col border-r border-line bg-ink">
      <nav className="flex-1 overflow-y-auto py-4">
        {group('Főmenü')}
        {navItem('/', LayoutDashboard, 'Dashboard')}
        {navItem('/map', Map, 'Élő térkép', onDuty && <span title="Szolgálatban" className="ml-auto h-2 w-2 shrink-0 bg-ok" />)}
        {navItem('/trips', Car, 'Fuvar Könyvelés')}
        {navItem('/triplog', BookOpen, 'Fuvarnapló')}
        {navItem('/paintjob', Paintbrush, 'Paintjob Támogatás')}
        {navItem('/profile', User, 'Profilom')}
        {navItem('/updates', RefreshCw, 'Frissítések')}

        {hasDivision('TAXI') && (
          <>
            {group('Taxi')}
            {navItem('/taxi', Clock, 'Taxi Óra')}
          </>
        )}

        {hasDivision('VONTATÁS') && (
          <>
            {group('Vontatás')}
            {navItem('/tow', TowTruckIcon, 'Vontatási kalkulátor')}
          </>
        )}

        {(isAdmin() || granted.length > 0) && group('Admin')}
        {granted.map(([, to, Icon, label]) => <Fragment key={to}>{navItem(to, Icon, label)}</Fragment>)}
        {isAdmin() && (
          <>
            {navItem('/admin/users', Users, 'Felhasználók')}
            {navItem('/admin/tariffs', Settings, 'Taxi Tarifák')}
            {navItem('/admin/tow-prices', TowTruckIcon, 'Vontatási Árak')}
            {navItem('/admin/payments', CreditCard, 'Heti Befizetések')}
            {navItem('/admin/weekly-closing', ClipboardCheck, 'Heti Zárás')}
            {navItem('/admin/paintjob', Paintbrush, 'Paintjob Admin')}
            {navItem('/admin/triplog', FileText, 'Összes Fuvar')}
          </>
        )}
      </nav>

      <div className="border-t border-line py-3">
        <div className="flex items-center gap-3 px-5 pb-2 max-[860px]:px-3">
          <Avatar src={user?.discord_avatar} />
          <div className="min-w-0 max-[860px]:hidden">
            <p className="truncate text-sm font-semibold">{user?.ic_name || user?.discord_username}</p>
            <p className="truncate text-xs text-muted">{user?.rank}</p>
          </div>
        </div>
        <button
          onClick={handleLogout}
          title="Kijelentkezés"
          className="flex h-[34px] w-full items-center gap-3 px-5 text-sm font-medium text-muted transition-colors hover:text-fg"
        >
          <LogOut size={16} className="shrink-0" />
          <span className="max-[860px]:hidden">Kijelentkezés</span>
        </button>
      </div>
    </aside>
  );
}

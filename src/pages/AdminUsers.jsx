import { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { ChevronDown } from 'lucide-react';
import { Avatar, Empty, Loading, Notice, Page, Rank, Spinner, Status } from '../components/ui.jsx';

const RANKS = ['Tanuló Sofőr', 'Sofőr', 'Szakképzett Sofőr', 'Operatív vezető', 'Igazgató'];

const PERMISSIONS = [
  { key: 'can_manage_users', label: 'Felhasználók kezelése' },
  { key: 'can_manage_tariffs', label: 'Tarifák kezelése' },
  { key: 'can_view_all_trips', label: 'Összes fuvar megtekintése' },
  { key: 'can_manage_weekly_payments', label: 'Heti befizetések kezelése' },
  { key: 'can_manage_paintjob', label: 'Paintjob kérelmek kezelése' },
  { key: 'can_edit_vehicles', label: 'Járművek szerkesztése' },
];

function UserRow({ u, currentUser, canEditVehicles }) {
  const [expanded, setExpanded] = useState(false);
  const [form, setForm] = useState({
    ic_name: u.ic_name || '',
    rank: u.rank || 'Tanuló Sofőr',
    is_active: u.is_active !== undefined ? !!u.is_active : true,
  });
  const [perms, setPerms] = useState({
    can_manage_users: !!u.can_manage_users,
    can_manage_tariffs: !!u.can_manage_tariffs,
    can_view_all_trips: !!u.can_view_all_trips,
    can_manage_weekly_payments: !!u.can_manage_weekly_payments,
    can_manage_paintjob: !!u.can_manage_paintjob,
    can_edit_vehicles: !!u.can_edit_vehicles,
  });
  const [vehicleForm, setVehicleForm] = useState({
    vehicleName: u.vehicle_name || '',
    vehicleType: u.vehicle_type || 'céges',
    licensePlate: u.license_plate || '',
  });
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState('');

  const isDirector = currentUser?.rank === 'Igazgató';
  const isAdminUser = u.rank === 'Igazgató' || u.rank === 'Operatív vezető';

  const handleSave = async () => {
    setSaving(true);
    setSaveError('');
    try {
      await window.electron.updateUser(u.id, form);
      if (isDirector && !isAdminUser) {
        await window.electron.updatePermissions(u.id, perms);
      }
      const vehicleChanged = vehicleForm.vehicleName !== (u.vehicle_name || '') ||
        vehicleForm.vehicleType !== (u.vehicle_type || 'céges') ||
        vehicleForm.licensePlate !== (u.license_plate || '');
      if (canEditVehicles && vehicleChanged) {
        const result = await window.electron.upsertVehicle(
          u.id,
          vehicleForm.vehicleName,
          vehicleForm.vehicleType,
          vehicleForm.licensePlate
        );
        if (!result?.success) throw new Error(result?.error || 'A jármű mentése nem sikerült.');
      }
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch (error) {
      setSaveError(error.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="border-b border-line">
      <button
        type="button"
        aria-expanded={expanded}
        className="grid w-full grid-cols-[minmax(0,1fr)_200px_90px_20px] items-center gap-4 py-2.5 text-left transition-colors hover:bg-panel"
        onClick={() => setExpanded((v) => !v)}
      >
        <span className="flex min-w-0 items-center gap-3">
          <Avatar src={u.discord_avatar} />
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold">{u.discord_username}</span>
            {u.ic_name && <span className="block truncate text-xs text-muted">IC: {u.ic_name}</span>}
          </span>
        </span>
        <Rank rank={u.rank} />
        <Status tone={u.is_active ? 'ok' : 'off'}>{u.is_active ? 'Aktív' : 'Inaktív'}</Status>
        <ChevronDown size={16} className={`text-muted ${expanded ? 'rotate-180' : ''}`} />
      </button>

      {expanded && (
        <div className="panel mb-4 mt-1 space-y-6">
          <div className="grid grid-cols-2 gap-x-5 gap-y-4">
            <div>
              <label htmlFor={`ic-${u.id}`} className="label">IC Név</label>
              <input
                id={`ic-${u.id}`}
                type="text"
                className="input"
                value={form.ic_name}
                onChange={(e) => setForm((f) => ({ ...f, ic_name: e.target.value }))}
              />
            </div>
            <div>
              <label htmlFor={`rank-${u.id}`} className="label">Rang</label>
              <select
                id={`rank-${u.id}`}
                className="select"
                value={form.rank}
                onChange={(e) => setForm((f) => ({ ...f, rank: e.target.value }))}
                disabled={!isDirector}
              >
                {RANKS.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            </div>
            <label className="flex w-fit cursor-pointer items-center gap-2.5 text-sm">
              <input
                type="checkbox"
                className="check"
                checked={form.is_active}
                onChange={(e) => setForm((f) => ({ ...f, is_active: e.target.checked }))}
              />
              Aktív felhasználó
            </label>
          </div>

          {canEditVehicles ? (
            <div>
              <h3 className="mb-3 text-sm font-semibold">Járműadatok (admin)</h3>
              <div className="grid grid-cols-3 gap-5">
                <div>
                  <label htmlFor={`vehicle-${u.id}`} className="label">Jármű neve</label>
                  <input
                    id={`vehicle-${u.id}`}
                    className="input"
                    value={vehicleForm.vehicleName}
                    onChange={(e) => setVehicleForm((v) => ({ ...v, vehicleName: e.target.value }))}
                  />
                </div>
                <div>
                  <label htmlFor={`type-${u.id}`} className="label">Típus</label>
                  <select
                    id={`type-${u.id}`}
                    className="select"
                    value={vehicleForm.vehicleType}
                    onChange={(e) => setVehicleForm((v) => ({ ...v, vehicleType: e.target.value }))}
                  >
                    <option value="saját">Saját</option>
                    <option value="céges">Céges</option>
                  </select>
                </div>
                <div>
                  <label htmlFor={`plate-${u.id}`} className="label">Rendszám</label>
                  <input
                    id={`plate-${u.id}`}
                    className="input"
                    value={vehicleForm.licensePlate}
                    onChange={(e) => setVehicleForm((v) => ({ ...v, licensePlate: e.target.value }))}
                  />
                </div>
              </div>
            </div>
          ) : u.vehicle_name ? (
            <div className="text-sm">
              <p className="label">Jármű</p>
              <p>{u.vehicle_name} · {u.vehicle_type} · {u.license_plate}</p>
            </div>
          ) : null}

          {/* Permissions — only Igazgató can set, only for non-admin users */}
          {isDirector && !isAdminUser && (
            <div>
              <h3 className="mb-3 text-sm font-semibold">Admin jogosultságok</h3>
              <div className="grid grid-cols-2 gap-x-5 gap-y-2.5">
                {PERMISSIONS.map((p) => (
                  <label key={p.key} className="flex cursor-pointer items-center gap-2.5 text-sm text-soft">
                    <input
                      type="checkbox"
                      className="check"
                      checked={perms[p.key]}
                      onChange={(e) => setPerms((prev) => ({ ...prev, [p.key]: e.target.checked }))}
                    />
                    {p.label}
                  </label>
                ))}
              </div>
            </div>
          )}

          {isAdminUser && (
            <Notice>Ez a felhasználó rang alapján teljes admin jogokkal rendelkezik.</Notice>
          )}

          {saveError && <Notice tone="bad">{saveError}</Notice>}
          <div className="flex justify-end">
            <button onClick={handleSave} disabled={saving} className="btn btn-primary">
              {saving && <Spinner />}
              {saved ? 'Mentve' : 'Mentés'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function AdminUsers() {
  const { user: currentUser, isAdmin } = useAuth();
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  useEffect(() => {
    window.electron.listUsers().then((u) => {
      setUsers(u || []);
      setLoading(false);
    });
  }, []);

  const seenDiscordIds = new Set();
  const uniqueUsers = users.filter((u) => {
    const identity = u.discord_id || `user-${u.id}`;
    if (seenDiscordIds.has(identity)) return false;
    seenDiscordIds.add(identity);
    return true;
  });
  const filtered = uniqueUsers.filter((u) =>
    u.discord_username?.toLowerCase().includes(search.toLowerCase()) ||
    u.ic_name?.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <Page
      title="Felhasználók"
      subtitle={`${uniqueUsers.length} regisztrált sofőr`}
      actions={
        <input
          type="text"
          aria-label="Keresés"
          placeholder="Keresés..."
          className="input w-56"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      }
    >
      {loading ? (
        <Loading />
      ) : filtered.length === 0 ? (
        <Empty>Nincs találat.</Empty>
      ) : (
        <div className="-mt-6">
          {filtered.map((u) => (
            <UserRow key={u.id} u={u} currentUser={currentUser} canEditVehicles={isAdmin()} />
          ))}
        </div>
      )}
    </Page>
  );
}

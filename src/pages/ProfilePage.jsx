import { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { Avatar, Notice, Page, Rank, Spinner } from '../components/ui.jsx';

export default function ProfilePage() {
  const { user, hasPermission, refreshUser } = useAuth();
  const [vehicle, setVehicle] = useState(null);
  const [form, setForm] = useState({ vehicleName: '', vehicleType: 'céges', licensePlate: '' });
  const [loadedVehicleUserId, setLoadedVehicleUserId] = useState(null);
  const [vehicleError, setVehicleError] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const canEditVehicle = hasPermission('can_edit_vehicles');
  const userId = user?.id;

  useEffect(() => {
    if (!userId) return;
    let active = true;
    window.electron.getVehicle(userId)
      .then((result) => {
        if (!active) return;
        setVehicle(result);
        setVehicleError('');
        if (result) {
          setForm({
            vehicleName: result.vehicle_name || '',
            vehicleType: result.vehicle_type || 'céges',
            licensePlate: result.license_plate || '',
          });
        }
      })
      .catch((error) => { if (active) setVehicleError(error.message); })
      .finally(() => { if (active) setLoadedVehicleUserId(userId); });
    return () => { active = false; };
  }, [userId]);

  const loadingVehicle = loadedVehicleUserId !== userId;

  const handleSaveVehicle = async (event) => {
    event.preventDefault();
    setSaving(true);
    setVehicleError('');
    try {
      const result = await window.electron.upsertVehicle(
        user.id,
        form.vehicleName,
        form.vehicleType,
        form.licensePlate
      );
      if (!result?.success) throw new Error(result?.error || 'A jármű mentése nem sikerült.');
      setVehicle({
        vehicle_name: form.vehicleName,
        vehicle_type: form.vehicleType,
        license_plate: form.licensePlate,
      });
      await refreshUser();
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    } catch (error) {
      setVehicleError(error.message);
    } finally {
      setSaving(false);
    }
  };

  const paintjobHint = (
    <Notice>Saját járművel rendelkezőként Paintjob Támogatásra jelentkezhetsz a menüből.</Notice>
  );

  return (
    <Page title="Profilom">
      <div className="mb-10 flex items-center gap-5">
        <Avatar src={user?.discord_avatar} size="lg" />
        <div>
          <p className="font-display text-xl font-semibold">{user?.discord_username}</p>
          {user?.ic_name && <p className="mb-2 text-sm text-muted">IC: {user.ic_name}</p>}
          <Rank rank={user?.rank} />
        </div>
      </div>

      <section className="max-w-xl">
        <h2 className="heading mb-4">Jármű adatok</h2>
        {loadingVehicle ? (
          <p className="text-sm text-muted">Járműadatok betöltése…</p>
        ) : vehicleError ? (
          <Notice tone="bad">{vehicleError}</Notice>
        ) : canEditVehicle ? (
          <form onSubmit={handleSaveVehicle} className="space-y-4">
            <div>
              <label htmlFor="vehicle-name" className="label">Jármű neve</label>
              <input
                id="vehicle-name"
                className="input"
                placeholder="pl. Sultan RS"
                value={form.vehicleName}
                onChange={(event) => setForm((current) => ({ ...current, vehicleName: event.target.value }))}
              />
            </div>
            <div className="grid grid-cols-2 gap-5">
              <div>
                <label htmlFor="vehicle-type" className="label">Jármű típusa</label>
                <select
                  id="vehicle-type"
                  className="select"
                  value={form.vehicleType}
                  onChange={(event) => setForm((current) => ({ ...current, vehicleType: event.target.value }))}
                >
                  <option value="saját">Saját</option>
                  <option value="céges">Céges</option>
                </select>
              </div>
              <div>
                <label htmlFor="vehicle-plate" className="label">Rendszám</label>
                <input
                  id="vehicle-plate"
                  className="input"
                  placeholder="pl. SCKK-001"
                  value={form.licensePlate}
                  onChange={(event) => setForm((current) => ({ ...current, licensePlate: event.target.value }))}
                />
              </div>
            </div>
            {form.vehicleType === 'saját' && paintjobHint}
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving && <Spinner />}
              {saved ? 'Mentve' : 'Mentés'}
            </button>
          </form>
        ) : vehicle ? (
          <>
            <dl className="mb-4 border-t border-edge text-sm">
              {[
                ['Jármű neve', vehicle.vehicle_name],
                ['Jármű típusa', vehicle.vehicle_type],
                ['Rendszám', vehicle.license_plate],
              ].map(([label, value]) => (
                <div key={label} className="flex justify-between border-b border-line py-2.5">
                  <dt className="text-muted">{label}</dt>
                  <dd className="font-semibold">{value || 'Nincs megadva'}</dd>
                </div>
              ))}
            </dl>
            {vehicle.vehicle_type === 'saját' && paintjobHint}
          </>
        ) : (
          <p className="text-sm text-muted">Nincs megadva járműadat. A módosítást admin végezheti.</p>
        )}
      </section>
    </Page>
  );
}

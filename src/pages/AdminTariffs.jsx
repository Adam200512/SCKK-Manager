import { useState, useEffect } from 'react';
import { Plus, Trash2, Edit2 } from 'lucide-react';
import { Empty, Loading, Page, Spinner, Status } from '../components/ui.jsx';

function TariffForm({ initial, onSave, onCancel }) {
  const [form, setForm] = useState(initial || {
    name: '', time_from: '00:00', time_to: '23:59',
    price_per_minute: '', base_fare: '0', is_active: true,
  });
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    await onSave(form);
    setSaving(false);
  };

  return (
    <form onSubmit={handleSubmit} className="panel">
      <div className="grid grid-cols-2 gap-x-5 gap-y-4">
        <div className="col-span-2">
          <label htmlFor="tariff-name" className="label">Tarifa neve *</label>
          <input id="tariff-name" type="text" className="input" placeholder="pl. Éjszakai tarifa"
            value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} required />
        </div>
        <div>
          <label htmlFor="tariff-from" className="label">Kezdési idő *</label>
          <input id="tariff-from" type="time" className="input" value={form.time_from}
            onChange={(e) => setForm((f) => ({ ...f, time_from: e.target.value }))} required />
        </div>
        <div>
          <label htmlFor="tariff-to" className="label">Befejezési idő *</label>
          <input id="tariff-to" type="time" className="input" value={form.time_to}
            onChange={(e) => setForm((f) => ({ ...f, time_to: e.target.value }))} required />
        </div>
        <div>
          <label htmlFor="tariff-minute" className="label">Perc díj ($) *</label>
          <input id="tariff-minute" type="number" step="0.01" min="0" className="input" placeholder="pl. 2.50"
            value={form.price_per_minute} onChange={(e) => setForm((f) => ({ ...f, price_per_minute: e.target.value }))} required />
        </div>
        <div>
          <label htmlFor="tariff-base" className="label">Alap felszállási díj ($)</label>
          <input id="tariff-base" type="number" step="0.01" min="0" className="input" placeholder="pl. 5.00"
            value={form.base_fare} onChange={(e) => setForm((f) => ({ ...f, base_fare: e.target.value }))} />
        </div>
      </div>
      <div className="mt-5 flex items-center justify-between">
        <label className="flex cursor-pointer items-center gap-2.5 text-sm">
          <input type="checkbox" className="check" checked={form.is_active}
            onChange={(e) => setForm((f) => ({ ...f, is_active: e.target.checked }))} />
          Aktív tarifa
        </label>
        <div className="flex gap-2">
          {onCancel && <button type="button" onClick={onCancel} className="btn btn-quiet">Mégse</button>}
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving && <Spinner />} Mentés
          </button>
        </div>
      </div>
    </form>
  );
}

export default function AdminTariffs() {
  const [tariffs, setTariffs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showNew, setShowNew] = useState(false);
  const [editing, setEditing] = useState(null);

  const load = async () => {
    setLoading(true);
    const data = await window.electron.listTariffs();
    setTariffs(data || []);
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  const handleSave = async (form) => {
    await window.electron.saveTariff(form);
    setShowNew(false);
    setEditing(null);
    load();
  };

  const handleDelete = async (id) => {
    if (!confirm('Törlöd ezt a tarifát?')) return;
    await window.electron.deleteTariff(id);
    load();
  };

  return (
    <Page
      title="Taxi Tarifák"
      subtitle="Időszakhoz kötött percdíjak beállítása"
      actions={
        <button onClick={() => setShowNew((v) => !v)} className="btn btn-primary">
          <Plus size={16} /> Új tarifa
        </button>
      }
    >
      {showNew && (
        <div className="mb-8">
          <TariffForm onSave={handleSave} onCancel={() => setShowNew(false)} />
        </div>
      )}

      {loading ? (
        <Loading />
      ) : tariffs.length === 0 ? (
        <Empty>Nincs tarifa megadva.</Empty>
      ) : (
        <table className="ledger border-t border-edge">
          <tbody>
            {tariffs.map((t) => (
              editing === t.id ? (
                <tr key={t.id}>
                  <td colSpan={5}>
                    <TariffForm
                      initial={{ ...t, time_from: t.time_from?.slice(0, 5), time_to: t.time_to?.slice(0, 5) }}
                      onSave={handleSave}
                      onCancel={() => setEditing(null)}
                    />
                  </td>
                </tr>
              ) : (
                <tr key={t.id}>
                  <td>
                    <p className="font-semibold text-fg">{t.name}</p>
                    <p className="text-xs text-muted">{t.time_from?.slice(0, 5)} – {t.time_to?.slice(0, 5)}</p>
                  </td>
                  <td className="w-32"><Status tone={t.is_active ? 'ok' : 'off'}>{t.is_active ? 'Aktív' : 'Inaktív'}</Status></td>
                  <td className="w-32 text-right">Alap: ${t.base_fare}</td>
                  <td className="num w-32">${t.price_per_minute}/perc</td>
                  <td className="w-28">
                    <div className="flex justify-end gap-1">
                      <button aria-label="Szerkesztés" onClick={() => setEditing(t.id)} className="btn btn-quiet btn-icon">
                        <Edit2 size={15} />
                      </button>
                      <button aria-label="Törlés" onClick={() => handleDelete(t.id)} className="btn btn-quiet btn-icon enabled:hover:text-bad">
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </td>
                </tr>
              )
            ))}
          </tbody>
        </table>
      )}
    </Page>
  );
}

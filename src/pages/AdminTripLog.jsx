import { useState, useEffect } from 'react';
import { Trash2 } from 'lucide-react';
import { Empty, InvoiceLink, Loading, Page, Segmented, TripTotals } from '../components/ui.jsx';

export default function AdminTripLog() {
  const [trips, setTrips] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');

  const load = async () => {
    setLoading(true);
    const data = await window.electron.listAllTrips();
    setTrips(data || []);
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  const handleDelete = async (id) => {
    if (!confirm('Törlöd ezt a fuvart?')) return;
    await window.electron.deleteTrip(id);
    load();
  };

  const now = new Date();
  const filtered = trips.filter((t) => {
    const d = new Date(t.trip_date);
    const matchSearch =
      !search ||
      t.discord_username?.toLowerCase().includes(search.toLowerCase()) ||
      t.ic_name?.toLowerCase().includes(search.toLowerCase());
    if (!matchSearch) return false;
    if (filter === 'week') {
      const start = new Date(now);
      start.setDate(now.getDate() - now.getDay() + 1);
      start.setHours(0, 0, 0, 0);
      return d >= start;
    }
    if (filter === 'month') {
      return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
    }
    return true;
  });

  const total = filtered.reduce((s, t) => s + Number(t.amount), 0);

  return (
    <Page
      title="Admin Fuvarnapló"
      subtitle="Összes sofőr összes fuvarjának áttekintése"
      actions={
        <>
          <input
            type="text"
            aria-label="Sofőr keresése"
            placeholder="Sofőr keresése..."
            className="input w-44"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <Segmented
            label="Időszak"
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all', label: 'Összes' },
              { value: 'week', label: 'Ez a hét' },
              { value: 'month', label: 'Ez a hónap' },
            ]}
          />
        </>
      }
    >
      <TripTotals count={filtered.length} total={total} />

      {loading ? (
        <Loading />
      ) : filtered.length === 0 ? (
        <Empty>Nincs fuvar.</Empty>
      ) : (
        <table className="ledger">
          <thead>
            <tr>
              <th className="w-44">Sofőr</th>
              <th className="w-28">Dátum</th>
              <th>Megjegyzés</th>
              <th className="w-32">Számla</th>
              <th className="num w-28">Összeg</th>
              <th className="w-12"></th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((trip) => (
              <tr key={trip.id}>
                <td>
                  <p className="text-fg">{trip.discord_username}</p>
                  {trip.ic_name && <p className="text-xs text-muted">{trip.ic_name}</p>}
                </td>
                <td>{new Date(trip.trip_date).toLocaleDateString('hu-HU')}</td>
                <td className="max-w-0 truncate text-muted" title={trip.notes || undefined}>{trip.notes || '–'}</td>
                <td><InvoiceLink href={trip.invoice_image_url} /></td>
                <td className="num">${Number(trip.amount).toFixed(2)}</td>
                <td className="text-right">
                  <button
                    aria-label="Törlés"
                    onClick={() => handleDelete(trip.id)}
                    className="rounded p-1.5 align-middle text-muted transition-colors hover:bg-raised hover:text-bad"
                  >
                    <Trash2 size={15} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Page>
  );
}

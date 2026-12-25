import { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { Empty, InvoiceLink, Loading, Page, Segmented, TripTotals } from '../components/ui.jsx';

export default function TripLogPage() {
  const { user } = useAuth();
  const [trips, setTrips] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('all');

  useEffect(() => {
    async function load() {
      setLoading(true);
      const data = await window.electron.listMyTrips(user.id);
      setTrips(data || []);
      setLoading(false);
    }
    load();
  }, []);

  const now = new Date();
  const filtered = trips.filter((t) => {
    const d = new Date(t.trip_date);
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
      title="Fuvarnapló"
      subtitle="Saját fuvarjaid áttekintése"
      actions={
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
      }
    >
      <TripTotals count={filtered.length} total={total} />

      {loading ? (
        <Loading />
      ) : filtered.length === 0 ? (
        <Empty>Nincs fuvar ebben az időszakban.</Empty>
      ) : (
        <table className="ledger">
          <thead>
            <tr>
              <th className="w-12">#</th>
              <th className="w-32">Dátum</th>
              <th>Megjegyzés</th>
              <th className="w-36">Számla</th>
              <th className="num w-32">Összeg</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((trip, i) => (
              <tr key={trip.id}>
                <td className="text-muted">{filtered.length - i}</td>
                <td>{new Date(trip.trip_date).toLocaleDateString('hu-HU')}</td>
                <td className="max-w-0 truncate text-muted" title={trip.notes || undefined}>{trip.notes || '–'}</td>
                <td><InvoiceLink href={trip.invoice_image_url} /></td>
                <td className="num">${Number(trip.amount).toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={4} className="text-muted">Összesen</td>
              <td className="num">${total.toFixed(2)}</td>
            </tr>
          </tfoot>
        </table>
      )}
    </Page>
  );
}

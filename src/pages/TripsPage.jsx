import { useState, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { Plus, Trash2 } from 'lucide-react';
import { Empty, InvoiceLink, Loading, Notice, Page, Spinner } from '../components/ui.jsx';

export default function TripsPage() {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [trips, setTrips] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState({
    tripDate: new Date().toISOString().slice(0, 10),
    amount: '',
    invoiceUrl: '',
    notes: '',
  });

  const load = async () => {
    setLoading(true);
    const data = await window.electron.listMyTrips(user.id);
    setTrips(data || []);
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  // Taxióra lezárása után érkező fuvar: előtöltött űrlap megnyitása
  useEffect(() => {
    const prefill = location.state?.prefillTrip;
    if (!prefill) return;
    setForm({
      tripDate: new Date().toISOString().slice(0, 10),
      amount: prefill.amount ?? '',
      invoiceUrl: '',
      notes: prefill.notes ?? '',
    });
    setError('');
    setShowForm(true);
    // Az állapot törlése, hogy frissítéskor ne nyíljon meg újra
    navigate(location.pathname, { replace: true, state: null });
  }, [location.state, location.pathname, navigate]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.amount || isNaN(parseFloat(form.amount))) {
      setError('Érvényes összeget adj meg.');
      return;
    }
    if (parseFloat(form.amount) <= 0) {
      setError('Az összeg pozitív szám kell legyen.');
      return;
    }
    if (!/^https?:\/\/\S+$/i.test(form.invoiceUrl.trim())) {
      setError('A számlakép linkje kötelező (pl. https://i.imgur.com/...).');
      return;
    }
    setSubmitting(true);
    setError('');
    const result = await window.electron.addTrip(
      user.id,
      form.tripDate,
      parseFloat(form.amount),
      form.invoiceUrl.trim(),
      form.notes || null
    );
    setSubmitting(false);
    if (result.success) {
      setForm({ tripDate: new Date().toISOString().slice(0, 10), amount: '', invoiceUrl: '', notes: '' });
      setShowForm(false);
      load();
    } else {
      setError('Hiba a mentésnél.');
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Törlöd ezt a fuvart?')) return;
    await window.electron.deleteTrip(id);
    load();
  };

  return (
    <Page
      title="Fuvar Könyvelés"
      subtitle="Rögzítsd a fuvarjaidat számla képpel"
      actions={
        <button onClick={() => setShowForm((v) => !v)} className="btn btn-primary">
          <Plus size={16} /> Új fuvar
        </button>
      }
    >
      {showForm && (
        <form onSubmit={handleSubmit} className="panel mb-8">
          <h2 className="heading mb-4">Fuvar rögzítése</h2>
          <div className="grid grid-cols-2 gap-x-5 gap-y-4">
            <div>
              <label htmlFor="trip-date" className="label">Dátum *</label>
              <input
                id="trip-date"
                type="date"
                className="input"
                value={form.tripDate}
                onChange={(e) => setForm((f) => ({ ...f, tripDate: e.target.value }))}
                required
              />
            </div>
            <div>
              <label htmlFor="trip-amount" className="label">Összeg ($) *</label>
              <input
                id="trip-amount"
                type="number"
                step="0.01"
                min="0"
                placeholder="pl. 150.00"
                className="input"
                value={form.amount}
                onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))}
                required
              />
            </div>
            <div>
              <label htmlFor="trip-invoice" className="label">Számla kép (Imgur link) *</label>
              <input
                id="trip-invoice"
                type="url"
                placeholder="https://i.imgur.com/..."
                className="input"
                value={form.invoiceUrl}
                onChange={(e) => setForm((f) => ({ ...f, invoiceUrl: e.target.value }))}
                required
              />
              <p className="mt-1.5 text-xs text-muted">
                Töltsd fel a képet az <a href="https://imgur.com" className="link" target="_blank" rel="noreferrer">imgur.com</a>-ra, majd másold be a linket.
              </p>
            </div>
            <div>
              <label htmlFor="trip-notes" className="label">Megjegyzés</label>
              <textarea
                id="trip-notes"
                className="input"
                rows={2}
                placeholder="Pl. éjszakai fuvar, belváros..."
                value={form.notes}
                onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
              />
            </div>
          </div>
          {error && <Notice tone="bad" className="mt-4">{error}</Notice>}
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" onClick={() => setShowForm(false)} className="btn btn-quiet">Mégse</button>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting && <Spinner />}
              Mentés
            </button>
          </div>
        </form>
      )}

      <h2 className="heading mb-3">Saját fuvarjaim</h2>
      {loading ? (
        <Loading />
      ) : trips.length === 0 ? (
        <Empty>Még nincs könyvelt fuvar.</Empty>
      ) : (
        <table className="ledger">
          <thead>
            <tr>
              <th className="w-32">Dátum</th>
              <th>Megjegyzés</th>
              <th className="w-36">Számla</th>
              <th className="num w-28">Összeg</th>
              <th className="w-12"></th>
            </tr>
          </thead>
          <tbody>
            {trips.map((trip) => (
              <tr key={trip.id}>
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

import { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { Plus } from 'lucide-react';
import { toDateInput } from '../lib/format.js';
import { Empty, Loading, Page, Segmented, Spinner, Status } from '../components/ui.jsx';

// Az aktuális hét hétfője és vasárnapja
function emptyForm() {
  const monday = new Date();
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  return { userId: '', weekStart: toDateInput(monday), weekEnd: toDateInput(sunday), amount: '', notes: '' };
}

export default function AdminPayments() {
  const { user } = useAuth();
  const [payments, setPayments] = useState([]);
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showNew, setShowNew] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [submitting, setSubmitting] = useState(false);
  const [filter, setFilter] = useState('unpaid');

  const load = async () => {
    setLoading(true);
    const [p, u] = await Promise.all([
      window.electron.listAllPayments(),
      window.electron.listUsers(),
    ]);
    setPayments(p || []);
    setUsers(u || []);
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  const handleMarkPaid = async (paymentId) => {
    await window.electron.markPaymentPaid(paymentId, user.id);
    load();
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    await window.electron.createPayment(form.userId, form.weekStart, form.weekEnd, parseFloat(form.amount), form.notes);
    setSubmitting(false);
    setShowNew(false);
    setForm(emptyForm());
    load();
  };

  const filtered = payments.filter((p) => {
    if (filter === 'unpaid') return !p.is_paid;
    if (filter === 'paid') return p.is_paid;
    return true;
  });

  return (
    <Page
      title="Heti Befizetések"
      subtitle="Sofőrök heti leadandójának nyilvántartása"
      actions={
        <>
          <Segmented
            label="Státusz"
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all', label: 'Összes' },
              { value: 'unpaid', label: 'Nem fizette' },
              { value: 'paid', label: 'Befizette' },
            ]}
          />
          <button onClick={() => setShowNew((v) => !v)} className="btn btn-primary">
            <Plus size={16} /> Új tétel
          </button>
        </>
      }
    >
      {showNew && (
        <form onSubmit={handleCreate} className="panel mb-8">
          <h2 className="heading mb-4">Befizetési tétel rögzítése</h2>
          <div className="grid grid-cols-2 gap-x-5 gap-y-4">
            <div>
              <label htmlFor="payment-user" className="label">Sofőr *</label>
              <select id="payment-user" className="select" value={form.userId} onChange={(e) => setForm((f) => ({ ...f, userId: e.target.value }))} required>
                <option value="">– Válassz sofőrt –</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>{u.discord_username}{u.ic_name ? ` (${u.ic_name})` : ''}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="payment-amount" className="label">Összeg ($) *</label>
              <input id="payment-amount" type="number" step="0.01" min="0" className="input" placeholder="pl. 500.00"
                value={form.amount} onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))} required />
            </div>
            <div>
              <label htmlFor="payment-start" className="label">Hét kezdete *</label>
              <input id="payment-start" type="date" className="input" value={form.weekStart}
                onChange={(e) => setForm((f) => ({ ...f, weekStart: e.target.value }))} required />
            </div>
            <div>
              <label htmlFor="payment-end" className="label">Hét vége *</label>
              <input id="payment-end" type="date" className="input" value={form.weekEnd}
                onChange={(e) => setForm((f) => ({ ...f, weekEnd: e.target.value }))} required />
            </div>
            <div className="col-span-2">
              <label htmlFor="payment-notes" className="label">Megjegyzés</label>
              <input id="payment-notes" type="text" className="input" placeholder="Opcionális megjegyzés"
                value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} />
            </div>
          </div>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" onClick={() => setShowNew(false)} className="btn btn-quiet">Mégse</button>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting && <Spinner />} Mentés
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <Loading />
      ) : filtered.length === 0 ? (
        <Empty>Nincs találat.</Empty>
      ) : (
        <table className="ledger">
          <thead>
            <tr>
              <th>Sofőr</th>
              <th>Időszak</th>
              <th className="w-32">Státusz</th>
              <th className="num w-28">Összeg</th>
              <th className="w-28"></th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((p) => (
              <tr key={p.id}>
                <td>
                  <p className="font-semibold text-fg">{p.discord_username}</p>
                  {p.ic_name && <p className="text-xs text-muted">{p.ic_name}</p>}
                </td>
                <td className="text-muted">
                  {new Date(p.week_start).toLocaleDateString('hu-HU')} – {new Date(p.week_end).toLocaleDateString('hu-HU')}
                </td>
                <td><Status tone={p.is_paid ? 'ok' : 'bad'}>{p.is_paid ? 'Befizetve' : 'Nem fizette'}</Status></td>
                <td className="num">${Number(p.amount).toFixed(2)}</td>
                <td className="text-right">
                  {!p.is_paid && (
                    <button onClick={() => handleMarkPaid(p.id)} className="btn btn-outline btn-sm">
                      Befizette
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Page>
  );
}

import { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { Empty, Loading, Page, Segmented, Status } from '../components/ui.jsx';

const STATUS_MAP = {
  pending: { label: 'Függőben', tone: 'warn' },
  approved: { label: 'Jóváhagyva', tone: 'ok' },
  rejected: { label: 'Elutasítva', tone: 'bad' },
};

export default function AdminPaintjob() {
  const { user } = useAuth();
  const [applications, setApplications] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('pending');

  const load = async () => {
    setLoading(true);
    const data = await window.electron.listAllPaintjobs();
    setApplications(data || []);
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  const handleStatus = async (id, status) => {
    await window.electron.updatePaintjobStatus(id, status, user.id);
    load();
  };

  const filtered = applications.filter((a) => filter === 'all' || a.status === filter);

  const counts = {
    all: applications.length,
    pending: applications.filter((a) => a.status === 'pending').length,
    approved: applications.filter((a) => a.status === 'approved').length,
    rejected: applications.filter((a) => a.status === 'rejected').length,
  };

  return (
    <Page title="Paintjob Kérelmek" subtitle="Havi Paintjob Kártya támogatási kérelmek kezelése">
      <div className="mb-6">
        <Segmented
          label="Státusz"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'pending', label: 'Függőben', count: counts.pending },
            { value: 'approved', label: 'Jóváhagyva', count: counts.approved },
            { value: 'rejected', label: 'Elutasítva', count: counts.rejected },
            { value: 'all', label: 'Összes', count: counts.all },
          ]}
        />
      </div>

      {loading ? (
        <Loading />
      ) : filtered.length === 0 ? (
        <Empty>Nincs kérelem ebben a kategóriában.</Empty>
      ) : (
        <table className="ledger border-t border-edge">
          <tbody>
            {filtered.map((a) => {
              const s = STATUS_MAP[a.status] || STATUS_MAP.pending;
              return (
                <tr key={a.id}>
                  <td>
                    <p className="font-semibold text-fg">{a.discord_username}</p>
                    {a.ic_name && <p className="text-xs text-muted">IC: {a.ic_name}</p>}
                  </td>
                  <td>
                    <p>{a.vehicle_name || '–'} {a.license_plate ? `· ${a.license_plate}` : ''}</p>
                    <p className="text-xs text-muted">{a.month_year}</p>
                  </td>
                  <td className="w-32"><Status tone={s.tone}>{s.label}</Status></td>
                  <td className="w-52">
                    <div className="flex justify-end gap-1.5">
                      {a.status === 'pending' ? (
                        <>
                          <button onClick={() => handleStatus(a.id, 'approved')} className="btn btn-light btn-sm">
                            Jóváhagy
                          </button>
                          <button onClick={() => handleStatus(a.id, 'rejected')} className="btn btn-outline btn-sm">
                            Elutasít
                          </button>
                        </>
                      ) : (
                        <button onClick={() => handleStatus(a.id, 'pending')} className="btn btn-quiet btn-sm">
                          Visszaállít
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </Page>
  );
}

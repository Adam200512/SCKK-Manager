import { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { Empty, Loading, Notice, Page, Spinner, Status } from '../components/ui.jsx';

const STATUS_MAP = {
  pending: { label: 'Függőben', tone: 'warn' },
  approved: { label: 'Jóváhagyva', tone: 'ok' },
  rejected: { label: 'Elutasítva', tone: 'bad' },
};

export default function PaintjobPage() {
  const { user } = useAuth();
  const [vehicle, setVehicle] = useState(null);
  const [applications, setApplications] = useState([]);
  const [loading, setLoading] = useState(true);
  const [applying, setApplying] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const currentMonth = new Date().toISOString().slice(0, 7);

  useEffect(() => {
    if (!user) return;
    async function load() {
      setLoading(true);
      const [v, apps] = await Promise.all([
        window.electron.getVehicle(user.id),
        window.electron.listMyPaintjobs(user.id),
      ]);
      setVehicle(v);
      setApplications(apps || []);
      setLoading(false);
    }
    load();
  }, [user]);

  const alreadyApplied = applications.some((a) => a.month_year === currentMonth);

  const handleApply = async () => {
    setApplying(true);
    setError('');
    setMessage('');
    const result = await window.electron.applyPaintjob(user.id, currentMonth);
    setApplying(false);
    if (result.success) {
      setMessage('Sikeres jelentkezés! Az adminok elbírálják a kérelmedet.');
      const apps = await window.electron.listMyPaintjobs(user.id);
      setApplications(apps || []);
    } else {
      setError(result.error || 'Hiba a jelentkezésnél.');
    }
  };

  if (loading) return <Loading />;

  if (!vehicle || vehicle.vehicle_type !== 'saját') {
    return (
      <Page title="Paintjob Támogatás">
        <h2 className="heading">Nem jogosult</h2>
        <p className="mt-2 max-w-xl text-soft">
          A Paintjob Támogatásra csak saját járművel rendelkező sofőrök jelentkezhetnek.
          Állítsd be a jármű típusát <strong className="font-semibold text-fg">„Saját"</strong>-ra a Profil oldalon.
        </p>
      </Page>
    );
  }

  return (
    <Page title="Paintjob Támogatás" subtitle="Havi jelentkezés autó matricázási kártya támogatásra">
      {/* Aktuális hónap */}
      <section className="panel mb-9">
        <h2 className="heading">
          {new Date().toLocaleDateString('hu-HU', { year: 'numeric', month: 'long' })}
        </h2>
        <p className="text-sm text-muted">{vehicle.vehicle_name} · {vehicle.license_plate}</p>

        {message && <Notice tone="ok" className="mt-4">{message}</Notice>}
        {error && <Notice tone="bad" className="mt-4">{error}</Notice>}

        {alreadyApplied ? (
          <Notice tone="warn" className="mt-4">
            Erre a hónapra már beadtad a kérelmet. Várd meg az admin döntését.
          </Notice>
        ) : (
          <>
            <p className="mb-5 mt-4 max-w-xl text-soft">
              Kattints a gombra a havi Paintjob Kártya támogatási kérelem beadásához. Az adminok havi szinten bírálják el a kérelmeket.
            </p>
            <button onClick={handleApply} disabled={applying} className="btn btn-primary">
              {applying && <Spinner />}
              Jelentkezés erre a hónapra
            </button>
          </>
        )}
      </section>

      {/* Korábbi kérelmek */}
      <h2 className="heading mb-3">Korábbi kérelmek</h2>
      {applications.length === 0 ? (
        <Empty>Még nem adtál be kérelmet.</Empty>
      ) : (
        <table className="ledger border-t border-edge">
          <tbody>
            {applications.map((app) => {
              const s = STATUS_MAP[app.status] || STATUS_MAP.pending;
              return (
                <tr key={app.id}>
                  <td className="w-32 font-semibold text-fg">{app.month_year}</td>
                  <td className="text-muted">Beadva: {new Date(app.created_at).toLocaleDateString('hu-HU')}</td>
                  <td className="w-32"><Status tone={s.tone}>{s.label}</Status></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </Page>
  );
}

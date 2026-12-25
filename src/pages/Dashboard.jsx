import { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { Link } from 'react-router-dom';
import { Empty, Notice, Page } from '../components/ui.jsx';

function Period({ label, countLabel, sub, stats, loading, main = false }) {
  return (
    <section className="figures panel flex justify-between gap-6">
      <div className="flex flex-col">
        <h2 className="text-sm font-semibold">{label}</h2>
        <p className="mb-6 text-xs text-muted">{sub}</p>
        <p className={`mt-auto font-display font-semibold ${main ? 'text-4xl' : 'text-3xl'} ${loading ? 'text-edge' : ''}`}>
          ${Number(stats.total).toFixed(0)}
        </p>
      </div>
      <div className="self-end text-right">
        <p className={`font-display text-xl font-semibold ${loading ? 'text-edge' : ''}`}>{stats.count}</p>
        <p className="text-xs text-muted">{countLabel}</p>
      </div>
    </section>
  );
}

export default function Dashboard() {
  const { user } = useAuth();
  const [weekly, setWeekly] = useState({ count: 0, total: 0 });
  const [monthly, setMonthly] = useState({ count: 0, total: 0 });
  const [payment, setPayment] = useState(null);
  const [recentTrips, setRecentTrips] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user) return;
    async function load() {
      setLoading(true);
      const [w, m, p, trips] = await Promise.all([
        window.electron.weeklyStats(user.id),
        window.electron.monthlyStats(user.id),
        window.electron.getCurrentWeekPayment(user.id),
        window.electron.listMyTrips(user.id),
      ]);
      setWeekly(w || { count: 0, total: 0 });
      setMonthly(m || { count: 0, total: 0 });
      setPayment(p);
      setRecentTrips((trips || []).slice(0, 5));
      setLoading(false);
    }
    load();
  }, [user]);

  const greeting = () => {
    const h = new Date().getHours();
    if (h < 6) return 'Jó éjt';
    if (h < 12) return 'Jó reggelt';
    if (h < 18) return 'Jó napot';
    return 'Jó estét';
  };

  const name = user?.ic_name || user?.discord_username || '';

  const today = new Date().toLocaleDateString('hu-HU', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });

  return (
    <Page title={`${greeting()}, ${name}!`} subtitle={today}>
      {/* Heti és havi összesítő */}
      <div className="grid grid-cols-1 gap-4 min-[700px]:grid-cols-[3fr_2fr]">
        <Period main label="Heti bevétel" countLabel="Heti fuvarok" sub="ezen a héten" stats={weekly} loading={loading} />
        <Period label="Havi bevétel" countLabel="Havi fuvarok" sub="ebben a hónapban" stats={monthly} loading={loading} />
      </div>

      {/* Heti befizetés állapota */}
      <Notice className="mb-9 mt-4" tone={!payment ? 'info' : payment.is_paid ? 'ok' : 'warn'}>
        {!payment
          ? 'Erre a hétre még nincs rögzített befizetési tétel.'
          : payment.is_paid
            ? 'Heti befizetésed rendben van'
            : `Heti befizetésed még nem teljesített – $${Number(payment.amount).toFixed(2)}`}
      </Notice>

      {/* Legutóbbi fuvarok */}
      <div className="mb-3 flex items-baseline justify-between">
        <h2 className="heading">Legutóbbi fuvarok</h2>
        <Link to="/trips" className="link text-sm">Összes megtekintése</Link>
      </div>
      {recentTrips.length === 0 ? (
        <Empty action={<Link to="/trips" className="btn btn-primary">Fuvar könyvelése</Link>}>
          Még nincs könyvelt fuvar.
        </Empty>
      ) : (
        <table className="ledger border-t border-edge">
          <tbody>
            {recentTrips.map((trip) => (
              <tr key={trip.id}>
                <td className="w-36">{new Date(trip.trip_date).toLocaleDateString('hu-HU')}</td>
                <td className="max-w-0 truncate text-muted">{trip.notes}</td>
                <td className="num w-32">${Number(trip.amount).toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Page>
  );
}

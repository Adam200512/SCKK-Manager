import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Send } from 'lucide-react';
import { mondayOf, toDateInput } from '../lib/format.js';
import { Empty, Loading, Notice, Page, Spinner, Status, TripTotals } from '../components/ui.jsx';

const PAYMENT_STATUS = {
  paid: { tone: 'ok', label: 'Befizetve' },
  partial: { tone: 'warn', label: 'Részben fizette' },
  unpaid: { tone: 'bad', label: 'Nem fizette' },
  none: { tone: 'off', label: 'Nincs kiírva' },
};

const money = (value) => `$${value.toFixed(2)}`;
const sum = (members, field) => members.reduce((total, m) => total + m[field], 0);

async function fetchClosing(weekStart) {
  try {
    const result = await window.electron.getWeeklyClosing(weekStart);
    if (result?.success) return { members: result.members };
    if (result?.error?.startsWith('Unknown action')) {
      return { error: 'A szerver még nem ismeri a heti zárást. Fel kell tölteni rá az új api.php fájlt.' };
    }
    return { error: result?.error || 'A heti zárás lekérése nem sikerült.' };
  } catch {
    return { error: 'A szerver nem érhető el. Próbáld újra később.' };
  }
}

// Eredmény a felületnek: { tone, text }
async function postClosing(weekStart) {
  try {
    const result = await window.electron.postWeeklyClosing(weekStart);
    if (result?.success) {
      return result.posted
        ? { tone: 'ok', text: 'A heti zárás kikerült a Discordra.' }
        : { tone: 'warn', text: 'A kérés rögzítve, de a bot még nem válaszolt. Amint fut, kiírja.' };
    }
    if (result?.error?.startsWith('Unknown action')) {
      return { tone: 'bad', text: 'A szerver még nem ismeri a kiírást. Fel kell tölteni rá az új API-t.' };
    }
    return { tone: 'bad', text: result?.error || 'A kiírás nem sikerült.' };
  } catch {
    return { tone: 'bad', text: 'A szerver nem érhető el. Próbáld újra később.' };
  }
}

export default function AdminWeeklyClosing() {
  const [monday, setMonday] = useState(() => mondayOf(new Date()));
  const [closing, setClosing] = useState(null); // { weekStart, members } vagy { weekStart, error }

  const [posting, setPosting] = useState(false);
  const [post, setPost] = useState(null); // { weekStart, tone, text }

  const weekStart = toDateInput(monday);
  const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
  const isCurrentWeek = weekStart === toDateInput(mondayOf(new Date()));

  useEffect(() => {
    let stale = false; // gyors hétváltásnál a régi válasz ne írja felül az újat
    fetchClosing(weekStart).then((result) => {
      if (!stale) setClosing({ weekStart, ...result });
    });
    return () => { stale = true; };
  }, [weekStart]);

  const pickDay = (value) => {
    const [year, month, day] = value.split('-').map(Number);
    if (year >= 2000) setMonday(mondayOf(new Date(year, month - 1, day)));
  };

  const sendToDiscord = async () => {
    setPosting(true);
    setPost(null);
    const result = await postClosing(weekStart);
    setPost({ weekStart, ...result });
    setPosting(false);
  };

  const loading = closing?.weekStart !== weekStart;
  const members = closing?.members ?? [];

  return (
    <Page
      title="Heti Zárás"
      subtitle={`${monday.toLocaleDateString('hu-HU')} – ${sunday.toLocaleDateString('hu-HU')}${isCurrentWeek ? ' (folyamatban lévő hét)' : ''}`}
      actions={
        <>
          <button
            type="button"
            aria-label="Előző hét"
            title="Előző hét"
            onClick={() => setMonday(mondayOf(monday, -1))}
            className="btn btn-outline"
          >
            <ChevronLeft size={16} />
          </button>
          <input
            type="date"
            aria-label="Hét kiválasztása egy napjával"
            title="Válaszd ki a hét bármelyik napját"
            className="input w-40"
            value={weekStart}
            max={toDateInput(new Date())}
            onChange={(e) => pickDay(e.target.value)}
          />
          <button
            type="button"
            aria-label="Következő hét"
            title="Következő hét"
            disabled={isCurrentWeek}
            onClick={() => setMonday(mondayOf(monday, 1))}
            className="btn btn-outline"
          >
            <ChevronRight size={16} />
          </button>
          <button
            type="button"
            title="Kiírás a heti zárások szobájába. Ha ez a hét már kint van, a bot azt frissíti."
            disabled={posting || loading || Boolean(closing?.error)}
            onClick={sendToDiscord}
            className="btn btn-primary"
          >
            {posting ? <Spinner /> : <Send size={16} />}
            {posting ? 'Kiírás…' : 'Kiírás Discordra'}
          </button>
        </>
      }
    >
      {post?.weekStart === weekStart && <Notice tone={post.tone} className="mb-4">{post.text}</Notice>}
      {loading ? (
        <Loading />
      ) : closing.error ? (
        <Notice tone="bad">{closing.error}</Notice>
      ) : members.length === 0 ? (
        <Empty>Nincs megjeleníthető tag.</Empty>
      ) : (
        <>
          <TripTotals count={sum(members, 'trip_count')} total={sum(members, 'revenue')} />
          <table className="ledger">
            <thead>
              <tr>
                <th>Tag</th>
                <th className="num w-24">Fuvarok</th>
                <th className="num w-32">Bevétel</th>
                <th className="num w-32">Leadandó</th>
                <th className="num w-32">Befizetve</th>
                <th className="w-40 pl-6">Állapot</th>
              </tr>
            </thead>
            <tbody>
              {members.map((m) => {
                const status = PAYMENT_STATUS[m.payment_status];
                const hasPayment = m.payment_status !== 'none';
                return (
                  <tr key={m.user_id}>
                    <td>
                      <p className="font-semibold text-fg">{m.discord_username}</p>
                      {m.ic_name && <p className="text-xs text-muted">{m.ic_name}</p>}
                    </td>
                    <td className="num">{m.trip_count}</td>
                    <td className="num">{money(m.revenue)}</td>
                    <td className="num">{hasPayment ? money(m.due) : '–'}</td>
                    <td className="num">{hasPayment ? money(m.paid) : '–'}</td>
                    <td className="pl-6"><Status tone={status.tone}>{status.label}</Status></td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr>
                <td className="font-semibold">Összesen</td>
                <td className="num">{sum(members, 'trip_count')}</td>
                <td className="num">{money(sum(members, 'revenue'))}</td>
                <td className="num">{money(sum(members, 'due'))}</td>
                <td className="num">{money(sum(members, 'paid'))}</td>
                <td></td>
              </tr>
            </tfoot>
          </table>
        </>
      )}
    </Page>
  );
}

import { useCallback, useState } from 'react';
import { Archive, ArchiveRestore, ChevronDown, Trash2 } from 'lucide-react';
import { formatDay, formatMoney, formatStamp, toDateInput } from '../lib/format.js';
import { callServer, useServer } from '../lib/server.js';
import { Empty, Field, Loading, Notice, Page, RowButton, Segmented, Spinner } from '../components/ui.jsx';

const loadBooks = () => window.electron.listInvoiceBooks();

function AssignForm({ member, onDone }) {
  const [number, setNumber] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    const result = await callServer(() => window.electron.addInvoiceBook(member.id, number));
    setSaving(false);
    onDone(result);
  };

  return (
    <form onSubmit={handleSubmit} className="flex items-center justify-end gap-2">
      <input
        required
        maxLength={50}
        aria-label={`${member.name} számlatömbjének száma`}
        placeholder="Tömb száma"
        className="input w-40"
        value={number}
        onChange={(e) => setNumber(e.target.value)}
      />
      <button type="submit" disabled={saving} className="btn btn-outline">{saving && <Spinner />} Kiadás</button>
    </form>
  );
}

function EntryForm({ book, onSaved }) {
  const [form, setForm] = useState({ entry_date: toDateInput(new Date()), revenue: '', invoice_count: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.value }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    const result = await callServer(() => window.electron.addInvoiceEntry({
      book_id: book.id,
      entry_date: form.entry_date,
      revenue: Number(form.revenue),
      invoice_count: Number(form.invoice_count),
    }));
    setSaving(false);
    if (!result.success) { setError(result.error); return; }
    setForm((f) => ({ ...f, revenue: '', invoice_count: '' }));
    onSaved();
  };

  return (
    <form onSubmit={handleSubmit}>
      <p className="mb-3 text-sm text-muted">
        {book.last_entry_date
          ? `A legutóbbi leadás (${formatDay(book.last_entry_date)}) után beírt számlák:`
          : 'Ebből a tömbből még nem volt leadás. Az eddig beírt számlák:'}
      </p>
      <div className="flex flex-wrap items-end gap-4">
        <Field label="Leadás napja *" className="w-40">
          {(id) => <input id={id} type="date" required className="input" value={form.entry_date} onChange={set('entry_date')} />}
        </Field>
        <Field label="Bevétel ($) *" className="w-40">
          {(id) => <input id={id} type="number" required min="0" step="0.01" className="input" value={form.revenue} onChange={set('revenue')} />}
        </Field>
        <Field label="Számlák száma *" className="w-32">
          {(id) => <input id={id} type="number" required min="0" step="1" className="input" value={form.invoice_count} onChange={set('invoice_count')} />}
        </Field>
        <button type="submit" disabled={saving} className="btn btn-primary">{saving && <Spinner />} Leadás rögzítése</button>
      </div>
      {error && <Notice tone="bad" className="mt-3">{error}</Notice>}
    </form>
  );
}

function BookDetails({ book, onChanged, onNotice }) {
  const load = useCallback(() => window.electron.listInvoiceEntries(book.id), [book.id]);
  const { result, reload } = useServer(load);
  const archived = book.archived_at !== null;
  const refresh = () => { reload(); onChanged(); };

  const removeEntry = async (entry) => {
    if (!window.confirm(`Törlöd a(z) ${formatDay(entry.entry_date)} napi leadást?`)) return;
    const deleted = await callServer(() => window.electron.deleteInvoiceEntry(entry.id));
    if (!deleted.success) onNotice(deleted.error);
    refresh();
  };

  const toggleArchive = async () => {
    if (!archived && !window.confirm(`Archiválod a(z) ${book.book_number} számú tömböt? Utána új tömb adható a tagnak.`)) return;
    const done = await callServer(() => window.electron.archiveInvoiceBook(book.id, !archived));
    onNotice(done.success ? '' : done.error);
    onChanged();
  };

  return (
    <div className="panel mb-4 mt-1 space-y-5">
      {!archived && <EntryForm book={book} onSaved={refresh} />}
      {!result ? <Loading /> : !result.success ? <Notice tone="bad">{result.error}</Notice> : result.entries.length === 0 ? (
        <p className="text-sm text-muted">Nincs rögzített leadás.</p>
      ) : (
        <table className="ledger">
          <thead><tr><th>Leadás napja</th><th className="num">Bevétel</th><th className="num">Számlák</th><th className="pl-6">Rögzítette</th><th></th></tr></thead>
          <tbody>
            {result.entries.map((entry) => (
              <tr key={entry.id}>
                <td>{formatDay(entry.entry_date)}</td>
                <td className="num">{formatMoney(Number(entry.revenue))}</td>
                <td className="num">{entry.invoice_count}</td>
                <td className="pl-6">{entry.created_by_name}</td>
                <td className="text-right">{!archived && <RowButton icon={Trash2} label="Leadás törlése" danger onClick={() => removeEntry(entry)} />}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="flex items-center justify-between text-sm text-muted">
        <span>Kiadva: {formatStamp(book.issued_at)}{archived && ` · Archiválva: ${formatStamp(book.archived_at)}`}</span>
        <button type="button" onClick={toggleArchive} className="btn btn-outline">
          {archived ? <ArchiveRestore size={16} /> : <Archive size={16} />} {archived ? 'Visszaállítás' : 'Archiválás'}
        </button>
      </div>
    </div>
  );
}

function BookRow({ book, open, onToggle, ...details }) {
  return (
    <div className="border-b border-line">
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="figures grid w-full grid-cols-[minmax(0,1fr)_minmax(0,140px)_120px_90px_110px_20px] items-center gap-4 py-3 text-left text-sm transition-colors hover:bg-panel"
      >
        <span className="truncate font-semibold">{book.member_name}</span>
        <span className="truncate text-soft">{book.book_number}</span>
        <span className="text-right font-semibold">{formatMoney(book.revenue)}</span>
        <span className="text-right text-soft">{book.invoice_count} db</span>
        <span className="text-right text-soft">{formatDay(book.last_entry_date)}</span>
        <ChevronDown size={16} className={`text-muted ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && <BookDetails book={book} {...details} />}
    </div>
  );
}

export default function AdminInvoiceBooks() {
  const { result, reload } = useServer(loadBooks);
  const [view, setView] = useState('active');
  const [openId, setOpenId] = useState(null);
  const [error, setError] = useState('');

  const books = result?.books ?? [];
  const active = books.filter((b) => b.archived_at === null);
  const archived = books.filter((b) => b.archived_at !== null);
  const holders = new Set(active.map((b) => b.user_id));
  const without = (result?.members ?? []).filter((m) => !holders.has(m.id));
  const shown = view === 'active' ? active : archived;

  return (
    <Page
      title="Számlatömbök"
      subtitle="Kiadott tömbök és heti leadások tagonként"
      actions={
        <Segmented
          label="Tömbök szűrése"
          value={view}
          onChange={(next) => { setView(next); setOpenId(null); }}
          options={[
            { value: 'active', label: 'Aktív', count: active.length },
            { value: 'archived', label: 'Archivált', count: archived.length },
          ]}
        />
      }
    >
      {error && <Notice tone="bad" className="mb-4">{error}</Notice>}
      {!result ? <Loading /> : !result.success ? <Notice tone="bad">{result.error}</Notice> : (
        <>
          {shown.length === 0 ? (
            <Empty>{view === 'active' ? 'Nincs kiadott számlatömb.' : 'Nincs archivált számlatömb.'}</Empty>
          ) : (
            <>
              <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,140px)_120px_90px_110px_20px] gap-4 border-b border-edge pb-2 text-xs font-medium text-muted">
                <span>Tag</span><span>Tömb száma</span><span className="text-right">Bevétel</span>
                <span className="text-right">Számlák</span><span className="text-right">Utolsó leadás</span><span />
              </div>
              {shown.map((book) => (
                <BookRow
                  key={book.id}
                  book={book}
                  open={openId === book.id}
                  onToggle={() => setOpenId((id) => (id === book.id ? null : book.id))}
                  onChanged={reload}
                  onNotice={setError}
                />
              ))}
            </>
          )}
          {view === 'active' && without.length > 0 && (
            <section className="mt-10">
              <h2 className="heading mb-3">Számlatömb nélküli tagok</h2>
              {without.map((member) => (
                <div key={member.id} className="flex items-center justify-between gap-4 border-b border-line py-2 text-sm">
                  <span className="min-w-0 truncate"><span className="font-semibold">{member.name}</span> <span className="text-muted">{member.rank}</span></span>
                  <AssignForm member={member} onDone={(done) => { setError(done.success ? '' : done.error); reload(); }} />
                </div>
              ))}
            </section>
          )}
        </>
      )}
    </Page>
  );
}

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Edit2, Image, Plus, Trash2 } from 'lucide-react';
import CashChart from '../components/CashChart.jsx';
import { cashBuckets, periodOf, shiftPeriod } from '../lib/cash.js';
import { formatDay, formatMoney, toDateInput } from '../lib/format.js';
import { toUploadImage } from '../lib/image.js';
import { callServer, useServer } from '../lib/server.js';
import { Dialog, Empty, Field, Loading, Notice, Page, RowButton, Segmented, Spinner } from '../components/ui.jsx';

const PERIODS = [{ value: 'week', label: 'Hét' }, { value: 'month', label: 'Hónap' }, { value: 'year', label: 'Év' }];
const sum = (entries, kind) => entries.reduce((total, e) => (e.kind === kind ? total + e.amount : total), 0);

function EntryForm({ entry, onSaved, onCancel }) {
  const [form, setForm] = useState({
    kind: entry?.kind ?? 'income',
    name: entry?.name ?? '',
    amount: entry?.amount ?? '',
    entry_date: entry?.entry_date ?? toDateInput(new Date()),
    notes: entry?.notes ?? '',
  });
  // undefined: nem változott, null: törölve, szöveg: új kép (base64)
  const [image, setImage] = useState(undefined);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (field, value) => setForm((f) => ({ ...f, [field]: value }));
  const keepsOld = image === undefined && Boolean(entry?.has_image);

  const pickImage = useCallback(async (file) => {
    if (!file) return;
    try {
      setImage(await toUploadImage(file));
      setError('');
    } catch {
      setError('Ez a kép nem olvasható be.');
    }
  }, []);

  // Képernyőkép Ctrl+V-vel is beilleszthető
  useEffect(() => {
    const onPaste = (e) => {
      const file = [...e.clipboardData.files].find((f) => f.type.startsWith('image/'));
      if (file) { e.preventDefault(); pickImage(file); }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [pickImage]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    const result = await callServer(() => window.electron.saveCash({
      ...form, id: entry?.id, amount: Number(form.amount), ...(image !== undefined && { image }),
    }));
    setSaving(false);
    if (result.success) onSaved();
    else setError(result.error);
  };

  return (
    <form onSubmit={handleSubmit} className="panel mb-8">
      <h2 className="heading mb-4">{entry ? 'Tétel szerkesztése' : 'Új tétel'}</h2>
      <Segmented label="Tétel fajtája" value={form.kind} onChange={(kind) => set('kind', kind)}
        options={[{ value: 'income', label: 'Bevétel' }, { value: 'expense', label: 'Kiadás' }]} />
      <div className="mt-4 grid grid-cols-3 gap-x-5 gap-y-4">
        <Field label="Név *">
          {(id) => <input id={id} required maxLength={100} className="input" value={form.name} onChange={(e) => set('name', e.target.value)} />}
        </Field>
        <Field label="Összeg ($) *">
          {(id) => <input id={id} type="number" required min="0.01" step="0.01" className="input" value={form.amount} onChange={(e) => set('amount', e.target.value)} />}
        </Field>
        <Field label="Dátum *">
          {(id) => <input id={id} type="date" required className="input" value={form.entry_date} onChange={(e) => set('entry_date', e.target.value)} />}
        </Field>
        <Field label="Megjegyzés" className="col-span-2">
          {(id) => <textarea id={id} rows={3} maxLength={1000} className="input" value={form.notes} onChange={(e) => set('notes', e.target.value)} />}
        </Field>
        <div>
          <p className="label">Kép</p>
          {image && <img src={`data:image/jpeg;base64,${image}`} alt="A kiválasztott kép" className="mb-2 max-h-24 rounded" />}
          {keepsOld && <p className="mb-2 text-sm text-soft">Van feltöltött kép.</p>}
          <div className="flex flex-wrap gap-2">
            <label className="btn btn-outline btn-sm cursor-pointer focus-within:outline focus-within:outline-2">
              {image || keepsOld ? 'Csere' : 'Kiválasztás'}
              <input type="file" accept="image/*" className="sr-only" onChange={(e) => { pickImage(e.target.files[0]); e.target.value = ''; }} />
            </label>
            {(image || keepsOld) && <button type="button" onClick={() => setImage(entry?.has_image ? null : undefined)} className="btn btn-quiet btn-sm">Kép törlése</button>}
          </div>
          <p className="mt-1.5 text-xs text-muted">Képernyőkép Ctrl+V-vel is beilleszthető.</p>
        </div>
      </div>
      {error && <Notice tone="bad" className="mt-4">{error}</Notice>}
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="btn btn-quiet">Mégse</button>
        <button type="submit" disabled={saving} className="btn btn-primary">{saving && <Spinner />} Mentés</button>
      </div>
    </form>
  );
}

function ImageDialog({ entry, onClose }) {
  const load = useCallback(() => window.electron.getCashImage(entry.id), [entry.id]);
  const { result } = useServer(load);
  return (
    <Dialog wide title={entry.name} actions={<button type="button" autoFocus onClick={onClose} className="btn btn-outline">Bezárás</button>}>
      <div className="mt-4">
        {!result ? <Loading /> : result.success
          ? <img src={result.image} alt={`${entry.name} képe`} className="mx-auto max-h-[65vh] rounded" />
          : <Notice tone="bad">{result.error}</Notice>}
      </div>
    </Dialog>
  );
}

function Totals({ entries, opening }) {
  const income = sum(entries, 'income');
  const expense = sum(entries, 'expense');
  const items = [['Bevétel', income], ['Kiadás', expense], ['Időszak eredménye', income - expense], ['Egyenleg az időszak végén', opening + income - expense]];
  return (
    <dl className="figures mb-8 flex flex-wrap gap-x-12 gap-y-4">
      {items.map(([label, value]) => (
        <div key={label}>
          <dt className="text-sm text-muted">{label}</dt>
          <dd className="mt-1 font-display text-2xl font-semibold">{formatMoney(value)}</dd>
        </div>
      ))}
    </dl>
  );
}

export default function AdminCash() {
  const [kind, setKind] = useState('month');
  const [anchor, setAnchor] = useState(() => new Date());
  const [form, setForm] = useState(null); // { entry } vagy null
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState('');

  const period = useMemo(() => periodOf(kind, anchor), [kind, anchor]);
  const from = toDateInput(period.from);
  const to = toDateInput(period.to);
  const load = useCallback(() => window.electron.listCash(from, to), [from, to]);
  const { result, reload } = useServer(load);

  const handleDelete = async (entry) => {
    if (!window.confirm(`Törlöd ezt a tételt: ${entry.name} (${formatMoney(entry.amount)})?`)) return;
    const deleted = await callServer(() => window.electron.deleteCash(entry.id));
    setError(deleted.success ? '' : deleted.error);
    reload();
  };

  return (
    <Page
      title="Kassza"
      subtitle={period.title}
      actions={
        <>
          <Segmented label="Időszak" value={kind} onChange={setKind} options={PERIODS} />
          <button type="button" aria-label="Előző időszak" title="Előző időszak" onClick={() => setAnchor(shiftPeriod(kind, anchor, -1))} className="btn btn-outline"><ChevronLeft size={16} /></button>
          <button type="button" onClick={() => setAnchor(new Date())} className="btn btn-outline">Ma</button>
          <button type="button" aria-label="Következő időszak" title="Következő időszak" onClick={() => setAnchor(shiftPeriod(kind, anchor, 1))} className="btn btn-outline"><ChevronRight size={16} /></button>
          <button type="button" onClick={() => setForm({ entry: null })} className="btn btn-primary"><Plus size={16} /> Új tétel</button>
        </>
      }
    >
      {form && (
        <EntryForm key={form.entry?.id ?? 'new'} entry={form.entry} onCancel={() => setForm(null)} onSaved={() => { setForm(null); reload(); }} />
      )}
      {error && <Notice tone="bad" className="mb-4">{error}</Notice>}
      {!result ? <Loading /> : !result.success ? <Notice tone="bad">{result.error}</Notice> : (
        <>
          <Totals entries={result.entries} opening={result.opening} />
          {result.entries.length === 0 ? <Empty>Ebben az időszakban nincs tétel.</Empty> : (
            <>
              <CashChart buckets={cashBuckets(kind, period, result.entries, result.opening)} />
              <table className="ledger">
                <thead><tr><th>Dátum</th><th>Tétel</th><th className="num">Bevétel</th><th className="num">Kiadás</th><th className="pl-6">Rögzítette</th><th></th></tr></thead>
                <tbody>
                  {result.entries.map((entry) => (
                    <tr key={entry.id}>
                      <td className="whitespace-nowrap">{formatDay(entry.entry_date)}</td>
                      <td>
                        <p className="font-semibold text-fg">{entry.name}</p>
                        {entry.notes && <p className="whitespace-pre-wrap text-xs text-muted">{entry.notes}</p>}
                      </td>
                      <td className="num">{entry.kind === 'income' && formatMoney(entry.amount)}</td>
                      <td className="num">{entry.kind === 'expense' && formatMoney(entry.amount)}</td>
                      <td className="pl-6">{entry.created_by_name}</td>
                      <td className="whitespace-nowrap text-right">
                        {Boolean(entry.has_image) && <RowButton icon={Image} label="Kép megnyitása" onClick={() => setPreview(entry)} />}
                        <RowButton icon={Edit2} label="Szerkesztés" onClick={() => setForm({ entry })} />
                        <RowButton icon={Trash2} label="Törlés" danger onClick={() => handleDelete(entry)} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </>
      )}
      {preview && <ImageDialog entry={preview} onClose={() => setPreview(null)} />}
    </Page>
  );
}

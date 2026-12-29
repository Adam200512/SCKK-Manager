import { useState } from 'react';
import { AlertTriangle, ChevronDown, Edit2, Plus, Trash2 } from 'lucide-react';
import { EMPTY_VEHICLE, PAINTJOBS, RADARS, TUNINGS } from '../data/fleet.js';
import { formatDay, formatStamp, parseDay } from '../lib/format.js';
import { callServer, useServer } from '../lib/server.js';
import { Dialog, Empty, Field, Loading, Notice, Page, RowButton, Segmented, Spinner, Status } from '../components/ui.jsx';

const loadFleet = () => window.electron.listFleet();
const DAY_MS = 24 * 60 * 60 * 1000;
const EXPIRES_SOON_DAYS = 7;
const GRID = 'grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_150px_minmax(60px,110px)_20px] items-center gap-4';

function Registration({ until }) {
  if (!until) return <Status>Nincs megadva</Status>;
  const now = new Date();
  const days = Math.round((parseDay(until) - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / DAY_MS);
  if (days < 0) return <Status tone="bad">Lejárt: {formatDay(until)}</Status>;
  return <Status tone={days <= EXPIRES_SOON_DAYS ? 'warn' : 'ok'}>{formatDay(until)}</Status>;
}

// Figyelmeztetésenként egy vonal; rámutatva vagy fókuszálva látszik az indok, az időpont és a kiállító
function WarningMarks({ warnings }) {
  if (warnings.length === 0) return <span className="text-sm text-muted">–</span>;
  return (
    <span className="flex flex-wrap gap-y-1">
      {warnings.map((w) => (
        <span
          key={w.id}
          tabIndex={0}
          role="img"
          aria-label={`Figyelmeztetés: ${w.reason}, ${formatStamp(w.issued_at)}, adta: ${w.issuer_name}`}
          className="group relative px-1 py-0.5"
        >
          <span className="block h-4 w-1 bg-warn" />
          <span className="pointer-events-none absolute right-0 top-full z-20 hidden w-64 rounded border border-edge bg-raised p-3 text-left text-xs group-hover:block group-focus:block">
            <span className="block whitespace-pre-wrap break-words text-sm font-semibold text-fg">{w.reason}</span>
            <span className="mt-1.5 block text-soft">{formatStamp(w.issued_at)}</span>
            <span className="block text-soft">Adta: {w.issuer_name}</span>
          </span>
        </span>
      ))}
    </span>
  );
}

function VehicleForm({ initial, suggestions, onSaved, onCancel }) {
  const [form, setForm] = useState(() => Object.fromEntries(Object.entries(initial).map(([k, v]) => [k, v ?? ''])));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (field, value) => setForm((f) => ({ ...f, [field]: value }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    const result = await callServer(() => window.electron.saveFleetVehicle({ ...form, airride: Number(form.airride) }));
    setSaving(false);
    if (result.success) onSaved(form);
    else setError(result.error);
  };

  const text = (field, label, props) => (
    <Field key={field} label={label}>
      {(id) => <input id={id} className="input" value={form[field]} onChange={(e) => set(field, e.target.value)} {...props} />}
    </Field>
  );
  const select = (field, label, options) => (
    <Field label={label}>
      {(id) => (
        <select id={id} className="select" value={form[field]} onChange={(e) => set(field, e.target.value)}>
          {Object.entries(options).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
        </select>
      )}
    </Field>
  );

  return (
    <form onSubmit={handleSubmit} className="panel mb-8 space-y-6">
      <h2 className="heading">{form.id ? 'Jármű szerkesztése' : 'Új jármű'}</h2>
      <div className="grid grid-cols-3 gap-x-5 gap-y-4">
        {select('ownership', 'Céges vagy saját', { 'céges': 'Céges', 'saját': 'Saját' })}
        {select('division', 'Részleg', { TAXI: 'TAXI', 'VONTATÁS': 'VONTATÁS' })}
        {text('model', 'Kocsi típusa *', { required: true, maxLength: 100 })}
        {text('license_plate', 'Rendszám *', { required: true, maxLength: 20 })}
        {text('vin', 'Alvázszám (ID)', { maxLength: 50 })}
        {text('owner', 'Tulajdonos', { maxLength: 100 })}
        {text('registration_until', 'Forgalmi érvényessége', { type: 'date' })}
      </div>
      <div>
        <h3 className="mb-3 text-sm font-semibold">Tuning és felszereltség</h3>
        <datalist id="tuning-levels">{suggestions.map((value) => <option key={value} value={value} />)}</datalist>
        <div className="grid grid-cols-3 gap-x-5 gap-y-4">
          {TUNINGS.map(([field, label]) => text(field, `${label} tuning`, { maxLength: 50, list: 'tuning-levels' }))}
          {select('airride', 'Airride', { 0: 'Nincs', 1: 'Van' })}
          {select('radar', 'Traffipax radar', RADARS)}
          {select('paintjob', 'Paintjob', PAINTJOBS)}
        </div>
      </div>
      {error && <Notice tone="bad">{error}</Notice>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="btn btn-quiet">Mégse</button>
        <button type="submit" disabled={saving} className="btn btn-primary">{saving && <Spinner />} Mentés</button>
      </div>
    </form>
  );
}

function WarningDialog({ vehicle, onSaved, onClose }) {
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    const result = await callServer(() => window.electron.addFleetWarning(vehicle.id, reason));
    setSaving(false);
    if (result.success) onSaved(result.id);
    else setError(result.error);
  };

  return (
    <Dialog
      title="Figyelmeztetés"
      actions={
        <>
          <button type="button" onClick={onClose} className="btn btn-quiet">Mégse</button>
          <button type="submit" form="warning-form" disabled={saving} className="btn btn-primary">{saving && <Spinner />} Mentés és kiírás</button>
        </>
      }
    >
      <form id="warning-form" onSubmit={handleSubmit} className="mt-4">
        <p className="mb-4 text-sm text-muted">{vehicle.model} · {vehicle.license_plate}. Mentéskor a bot kiírja a Discordra.</p>
        <Field label="Indok *">
          {(id) => <textarea id={id} autoFocus required rows={4} maxLength={500} className="input" value={reason} onChange={(e) => setReason(e.target.value)} />}
        </Field>
        {error && <Notice tone="bad" className="mt-3">{error}</Notice>}
      </form>
    </Dialog>
  );
}

function VehicleDetails({ vehicle, onEdit, onDelete, onWarn, onDeleteWarning }) {
  const details = [
    ['Alvázszám (ID)', vehicle.vin],
    ...TUNINGS.map(([field, label]) => [`${label} tuning`, vehicle[field]]),
    ['Airride', vehicle.airride ? 'Van' : 'Nincs'],
    ['Traffipax radar', RADARS[vehicle.radar]],
    ['Paintjob', PAINTJOBS[vehicle.paintjob]],
  ];
  return (
    <div className="panel mb-4 mt-1 space-y-5">
      <dl className="grid grid-cols-4 gap-x-5 gap-y-3 text-sm">
        {details.map(([label, value]) => (
          <div key={label} className="min-w-0"><dt className="text-xs text-muted">{label}</dt><dd className="break-words">{value || '–'}</dd></div>
        ))}
      </dl>
      {vehicle.warnings.length > 0 && (
        <div>
          <h3 className="mb-1 text-sm font-semibold">Figyelmeztetések ({vehicle.warnings.length})</h3>
          {vehicle.warnings.map((w) => (
            <div key={w.id} className="flex items-start justify-between gap-4 border-b border-line py-2 text-sm">
              <div className="min-w-0">
                <p className="break-words">{w.reason}</p>
                <p className="text-xs text-muted">
                  {formatStamp(w.issued_at)} · {w.issuer_name}{w.post_status === 'failed' && ' · A Discordra nem sikerült kiírni'}
                </p>
              </div>
              <RowButton icon={Trash2} label="Figyelmeztetés törlése" danger onClick={() => onDeleteWarning(w)} />
            </div>
          ))}
        </div>
      )}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onDelete} className="btn btn-quiet"><Trash2 size={16} /> Törlés</button>
        <button type="button" onClick={onEdit} className="btn btn-outline"><Edit2 size={16} /> Szerkesztés</button>
        <button type="button" onClick={onWarn} className="btn btn-outline"><AlertTriangle size={16} /> Figyelmeztetés</button>
      </div>
    </div>
  );
}

export default function FleetPage() {
  const { result, reload } = useServer(loadFleet);
  const [ownership, setOwnership] = useState('céges');
  const [division, setDivision] = useState('TAXI');
  const [openId, setOpenId] = useState(null);
  const [form, setForm] = useState(null); // a szerkesztett jármű
  const [warned, setWarned] = useState(null); // akinek épp figyelmeztetést írunk
  const [notice, setNotice] = useState(null); // { tone, text }

  const vehicles = result?.vehicles ?? [];
  const count = (own, div) => vehicles.filter((v) => v.ownership === own && v.division === div).length;
  const shown = vehicles.filter((v) => v.ownership === ownership && v.division === division);
  // A már használt fokozatneveket ajánljuk fel, így nem kell újra begépelni őket
  const suggestions = [...new Set(['Nincs', ...vehicles.flatMap((v) => TUNINGS.map(([field]) => v[field]).filter(Boolean))])];

  const remove = async (question, request) => {
    if (!window.confirm(question)) return;
    const deleted = await callServer(request);
    setNotice(deleted.success ? null : { tone: 'bad', text: deleted.error });
    reload();
  };

  const handleWarned = async (id) => {
    setWarned(null);
    setNotice({ tone: 'info', text: 'A figyelmeztetés mentve, kiírás a Discordra…' });
    reload();
    const post = await callServer(() => window.electron.waitFleetWarningPost(id));
    if (!post.success) setNotice({ tone: 'bad', text: `A figyelmeztetés mentve, de nem került ki a Discordra. ${post.error}` });
    else if (post.posted) setNotice({ tone: 'ok', text: 'A figyelmeztetés mentve, és kikerült a Discordra.' });
    else setNotice({ tone: 'warn', text: 'A figyelmeztetés mentve, de a bot még nem válaszolt. Amint fut, kiírja.' });
    reload();
  };

  return (
    <Page
      title="Flotta"
      subtitle={`${vehicles.length} nyilvántartott jármű`}
      actions={<button type="button" onClick={() => setForm({ ...EMPTY_VEHICLE, ownership, division })} className="btn btn-primary"><Plus size={16} /> Új jármű</button>}
    >
      <div className="mb-5 flex flex-wrap gap-3">
        <Segmented label="Tulajdon" value={ownership} onChange={setOwnership}
          options={[{ value: 'céges', label: 'Céges kocsik' }, { value: 'saját', label: 'Saját kocsik' }]} />
        <Segmented label="Részleg" value={division} onChange={setDivision}
          options={['TAXI', 'VONTATÁS'].map((value) => ({ value, label: value, count: count(ownership, value) }))} />
      </div>
      {form && (
        <VehicleForm
          key={form.id ?? 'new'}
          initial={form}
          suggestions={suggestions}
          onCancel={() => setForm(null)}
          onSaved={(saved) => { setForm(null); setOwnership(saved.ownership); setDivision(saved.division); reload(); }}
        />
      )}
      {notice && <Notice tone={notice.tone} className="mb-4">{notice.text}</Notice>}
      {!result ? <Loading /> : !result.success ? <Notice tone="bad">{result.error}</Notice> : shown.length === 0 ? (
        <Empty>Ebben a listában nincs jármű.</Empty>
      ) : (
        <>
          <div className={`${GRID} border-b border-edge pb-2 text-xs font-medium text-muted`}>
            <span>Típus</span><span>Rendszám</span><span>Tulajdonos</span><span>Forgalmi</span><span>Figyelmeztetés</span><span />
          </div>
          {shown.map((vehicle) => {
            const open = openId === vehicle.id;
            return (
              <div key={vehicle.id} className="border-b border-line">
                <div
                  className={`${GRID} cursor-pointer py-3 text-sm transition-colors hover:bg-panel`}
                  onClick={() => setOpenId(open ? null : vehicle.id)}
                >
                  <span className="truncate font-semibold">{vehicle.model}</span>
                  <span className="truncate text-soft">{vehicle.license_plate}</span>
                  <span className="truncate text-soft">{vehicle.owner || '–'}</span>
                  <Registration until={vehicle.registration_until} />
                  <WarningMarks warnings={vehicle.warnings} />
                  <button type="button" aria-expanded={open} aria-label={`${vehicle.model} részletei`} className="text-muted">
                    <ChevronDown size={16} className={open ? 'rotate-180' : ''} />
                  </button>
                </div>
                {open && (
                  <VehicleDetails
                    vehicle={vehicle}
                    onEdit={() => { setForm(vehicle); document.querySelector('main')?.scrollTo(0, 0); }}
                    onWarn={() => setWarned(vehicle)}
                    onDelete={() => remove(`Törlöd ezt a járművet a figyelmeztetéseivel együtt: ${vehicle.model} (${vehicle.license_plate})?`,
                      () => window.electron.deleteFleetVehicle(vehicle.id))}
                    onDeleteWarning={(w) => remove('Törlöd ezt a figyelmeztetést? A Discord-üzenet megmarad.', () => window.electron.deleteFleetWarning(w.id))}
                  />
                )}
              </div>
            );
          })}
        </>
      )}
      {warned && <WarningDialog vehicle={warned} onClose={() => setWarned(null)} onSaved={handleWarned} />}
    </Page>
  );
}

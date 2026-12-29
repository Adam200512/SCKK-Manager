import { useState } from 'react';
import { FileDown, Plus, Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { EXAM_TYPES, examPassed } from '../data/exams.js';
import { toDateInput } from '../lib/format.js';
import { callServer, useServer } from '../lib/server.js';
import MemberPicker from '../components/MemberPicker.jsx';
import { Empty, Field, Loading, Notice, Page, RowButton, Spinner, Status } from '../components/ui.jsx';

const loadExams = () => window.electron.listExams();

function emptyForm() {
  const now = new Date();
  const time = [now.getHours(), now.getMinutes()].map((v) => String(v).padStart(2, '0')).join(':');
  return {
    examinee_name: '', exam_date: `${toDateInput(now)}T${time}`, exam_type: 'sofor',
    theory_passed: '', theory_score: '', practical_passed: '', practical_score: '',
  };
}

function ResultFields({ label, part, form, set }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_110px] gap-3">
      <Field label={`${label} *`}>
        {(id) => (
          <select id={id} required className="select" value={form[`${part}_passed`]} onChange={(e) => set(`${part}_passed`, e.target.value)}>
            <option value="">Válassz…</option>
            <option value="yes">Sikeres</option>
            <option value="no">Sikertelen</option>
          </select>
        )}
      </Field>
      <Field label="Százalék">
        {(id) => (
          <input id={id} type="number" min="0" max="100" step="1" className="input" placeholder="–"
            value={form[`${part}_score`]} onChange={(e) => set(`${part}_score`, e.target.value)} />
        )}
      </Field>
    </div>
  );
}

function ExamForm({ examiner, members, onSaved, onCancel }) {
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (field, value) => setForm((f) => ({ ...f, [field]: value }));
  const { practical } = EXAM_TYPES[form.exam_type];

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    const part = (name) => ({
      [`${name}_passed`]: form[`${name}_passed`] === 'yes',
      [`${name}_score`]: form[`${name}_score`] === '' ? null : Number(form[`${name}_score`]),
    });
    const result = await callServer(() => window.electron.saveExam({
      examinee_name: form.examinee_name,
      exam_date: form.exam_date,
      exam_type: form.exam_type,
      ...part('theory'),
      ...(practical && part('practical')),
    }));
    setSaving(false);
    if (result.success) onSaved(result.exam);
    else setError(result.error);
  };

  return (
    <form onSubmit={handleSubmit} className="panel mb-8">
      <h2 className="heading mb-4">Vizsga könyvelése</h2>
      <div className="grid grid-cols-2 gap-x-5 gap-y-4">
        <Field label="Vizsgázó neve *">
          {(id) => <MemberPicker id={id} members={members} value={form.examinee_name} onChange={(name) => set('examinee_name', name)} />}
        </Field>
        <Field label="Vizsga időpontja *">
          {(id) => <input id={id} type="datetime-local" required className="input" value={form.exam_date} onChange={(e) => set('exam_date', e.target.value)} />}
        </Field>
        <Field label="Vizsga típusa *">
          {(id) => (
            <select id={id} className="select" value={form.exam_type} onChange={(e) => set('exam_type', e.target.value)}>
              {Object.entries(EXAM_TYPES).map(([key, { label }]) => <option key={key} value={key}>{label}</option>)}
            </select>
          )}
        </Field>
        <Field label="Vizsgáztató">
          {(id) => <input id={id} disabled className="input" value={examiner} />}
        </Field>
        <ResultFields label="Elméleti vizsga" part="theory" form={form} set={set} />
        {practical
          ? <ResultFields label="Gyakorlati vizsga" part="practical" form={form} set={set} />
          : <p className="self-end pb-2 text-sm text-muted">Flottakezelőnél nincs gyakorlati vizsga.</p>}
      </div>
      {error && <Notice tone="bad" className="mt-4">{error}</Notice>}
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="btn btn-quiet">Mégse</button>
        <button type="submit" disabled={saving} className="btn btn-primary">{saving && <Spinner />} Mentés és PDF</button>
      </div>
    </form>
  );
}

function PartResult({ passed, score }) {
  if (passed === null) return <span className="text-muted">Nincs</span>;
  return <Status tone={passed ? 'ok' : 'bad'}>{passed ? 'Sikeres' : 'Sikertelen'}{score !== null && ` (${score}%)`}</Status>;
}

export default function AdminExams() {
  const { user } = useAuth();
  const { result, reload } = useServer(loadExams);
  const [showForm, setShowForm] = useState(false);
  const [notice, setNotice] = useState(null); // { tone, text }

  const savePdf = async (exam) => {
    const pdf = await callServer(() => window.electron.saveExamPdf(exam));
    if (!pdf.success) setNotice({ tone: 'bad', text: pdf.error });
    else if (pdf.saved) setNotice({ tone: 'ok', text: `${exam.examinee_name} vizsgaeredménye elmentve PDF-ben.` });
  };

  const handleSaved = (exam) => {
    setShowForm(false);
    setNotice({ tone: 'ok', text: 'A vizsga könyvelve. A PDF később is kiállítható a listából.' });
    reload();
    savePdf(exam);
  };

  const handleDelete = async (exam) => {
    if (!window.confirm(`Törlöd ${exam.examinee_name} vizsgáját?`)) return;
    const deleted = await callServer(() => window.electron.deleteExam(exam.id));
    setNotice(deleted.success ? null : { tone: 'bad', text: deleted.error });
    reload();
  };

  return (
    <Page
      title="Vizsga Könyvelés"
      subtitle="Vizsgák rögzítése és vizsgaeredmény kiállítása PDF-ben"
      actions={<button onClick={() => setShowForm((v) => !v)} className="btn btn-primary"><Plus size={16} /> Új vizsga</button>}
    >
      {showForm && (
        <ExamForm members={result?.members ?? []} examiner={user.ic_name || user.discord_username} onSaved={handleSaved} onCancel={() => setShowForm(false)} />
      )}
      {notice && <Notice tone={notice.tone} className="mb-4">{notice.text}</Notice>}
      {!result ? <Loading /> : !result.success ? <Notice tone="bad">{result.error}</Notice> : result.exams.length === 0 ? (
        <Empty>Még nincs könyvelt vizsga.</Empty>
      ) : (
        <table className="ledger">
          <thead>
            <tr><th>Vizsgázó</th><th>Időpont</th><th>Elmélet</th><th>Gyakorlat</th><th>Eredmény</th><th>Vizsgáztató</th><th></th></tr>
          </thead>
          <tbody>
            {result.exams.map((exam) => (
              <tr key={exam.id}>
                <td>
                  <p className="font-semibold text-fg">{exam.examinee_name}</p>
                  <p className="text-xs text-muted">{EXAM_TYPES[exam.exam_type].label}</p>
                </td>
                <td className="whitespace-nowrap">{new Date(exam.exam_date.replace(' ', 'T')).toLocaleString('hu-HU', { dateStyle: 'medium', timeStyle: 'short' })}</td>
                <td><PartResult passed={exam.theory_passed} score={exam.theory_score} /></td>
                <td><PartResult passed={exam.practical_passed} score={exam.practical_score} /></td>
                <td><Status tone={examPassed(exam) ? 'ok' : 'bad'}>{examPassed(exam) ? 'Megfelelt' : 'Nem felelt meg'}</Status></td>
                <td>{exam.examiner_name}</td>
                <td className="whitespace-nowrap text-right">
                  <RowButton icon={FileDown} label="Vizsgaeredmény PDF" onClick={() => savePdf(exam)} />
                  {(user.rank === 'Igazgató' || exam.examiner_id === user.id) && (
                    <RowButton icon={Trash2} label="Törlés" danger onClick={() => handleDelete(exam)} />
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

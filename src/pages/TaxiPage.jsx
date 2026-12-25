import { useEffect, useState } from 'react';
import { Play, Pause, RotateCcw, Eye, EyeOff } from 'lucide-react';
import { Notice, Page, Status } from '../components/ui.jsx';
import { useTaxiMeter } from '../context/TaxiMeterContext.jsx';
import { formatTime } from '../lib/format.js';

const DEFAULT_TAXI_HOTKEYS = {
  start: 'Control+Alt+F6',
  stop: 'Control+Alt+F7',
  reset: 'Control+Alt+F8',
};

const HOTKEY_LABELS = {
  start: 'Start / folytatás',
  stop: 'Stop / szünet',
  reset: 'Reset / fuvar lezárása',
};

export default function TaxiPage() {
  const {
    tariffs, tariff, setTariff,
    status, elapsed, fare, error,
    start, pause, resume, reset,
    overlayVisible, toggleOverlay,
  } = useTaxiMeter();
  const [hotkeys, setHotkeys] = useState(DEFAULT_TAXI_HOTKEYS);
  const [recordingAction, setRecordingAction] = useState(null);
  const [hotkeyError, setHotkeyError] = useState('');

  useEffect(() => {
    let active = true;
    window.electron.getTaxiHotkeys().then((result) => {
      if (!active) return;
      if (result.hotkeys) setHotkeys(result.hotkeys);
      setHotkeyError(result.error || '');
    }).catch((error) => {
      if (active) setHotkeyError(`A billentyűkötések betöltése nem sikerült: ${error.message}`);
    });
    return () => { active = false; };
  }, []);

  const startRecordingHotkey = (action) => {
    setHotkeyError('');
    setRecordingAction(action);
  };

  const captureHotkey = async (event) => {
    event.preventDefault();
    const key = event.key;
    if (['Control', 'Alt', 'Shift', 'Meta'].includes(key)) return;

    const modifiers = [];
    if (event.ctrlKey) modifiers.push('Control');
    if (event.altKey) modifiers.push('Alt');
    if (event.shiftKey) modifiers.push('Shift');
    if (modifiers.length === 0) {
      setHotkeyError('A játék közbeni használathoz legalább egy módosító billentyű kell (Ctrl, Alt vagy Shift).');
      return;
    }

    const normalizedKey = key === ' ' ? 'Space' : key.length === 1 ? key.toUpperCase() : key;
    if (!/^([A-Z0-9]|F([1-9]|1[0-2])|Space)$/.test(normalizedKey)) {
      setHotkeyError('Csak betű, szám, F1–F12 vagy Space billentyű használható.');
      return;
    }

    const accelerator = [...modifiers, normalizedKey].join('+');
    const nextHotkeys = { ...hotkeys, [recordingAction]: accelerator };
    if (new Set(Object.values(nextHotkeys).map((value) => value.toLowerCase())).size !== 3) {
      setHotkeyError('Ez a billentyűkombináció már másik művelethez van rendelve.');
      return;
    }

    const result = await window.electron.setTaxiHotkeys(nextHotkeys);
    if (!result.success) {
      setHotkeyError(result.error);
      return;
    }
    setHotkeys(result.hotkeys);
    setRecordingAction(null);
  };

  const isRunning = status === 'running';
  const isPaused = status === 'paused';
  const hasSession = isRunning || isPaused;
  const fareText = `$${fare.toFixed(2)}`;

  return (
    <Page
      title="Taxi Óra"
      subtitle="MTA:SA játék közbeni időmérő"
      actions={
        <button onClick={toggleOverlay} aria-pressed={overlayVisible} className={`btn ${overlayVisible ? 'btn-light' : 'btn-outline'}`}>
          {overlayVisible ? <Eye size={16} /> : <EyeOff size={16} />}
          Overlay {overlayVisible ? 'ON' : 'OFF'}
        </button>
      }
    >
      <div className="grid grid-cols-1 items-start gap-8 min-[820px]:grid-cols-[minmax(0,1fr)_minmax(240px,320px)]">
        {/* Óra */}
        <div className="min-w-0 min-[820px]:sticky min-[820px]:top-0">
          <div className="rounded bg-ink p-[clamp(16px,3vh,32px)]">
            <div className="flex h-5 items-center justify-between gap-4">
              {!hasSession && <Status>Leállítva</Status>}
              {isRunning && <Status tone="ok">Mérés fut</Status>}
              {isPaused && <Status tone="warn">Szüneteltetve</Status>}
              {tariff && <span className="truncate text-sm text-muted">{tariff.name}</span>}
            </div>

            <div className={`meter figures font-display ${hasSession ? 'text-fg' : 'text-muted'}`}>
              <div className="meter-fare" style={{ '--chars': fareText.length }}>{fareText}</div>
              <div className="meter-time">{formatTime(elapsed)}</div>
            </div>

            <div className="flex flex-wrap gap-2">
              {!hasSession && (
                <button onClick={start} disabled={!tariff} className="btn btn-primary btn-lg flex-1">
                  <Play size={18} /> Start
                </button>
              )}
              {isRunning && (
                <button onClick={pause} className="btn btn-light btn-lg flex-1">
                  <Pause size={18} /> Szünet
                </button>
              )}
              {isPaused && (
                <button onClick={resume} className="btn btn-light btn-lg flex-1">
                  <Play size={18} /> Folytatás
                </button>
              )}
              {hasSession && (
                <button onClick={reset} className="btn btn-outline btn-lg flex-1">
                  <RotateCcw size={18} /> Reset
                </button>
              )}
            </div>
          </div>
          {error && <Notice tone="bad" className="mt-3">{error}</Notice>}
        </div>

        <div className="space-y-8">
          {/* Tarifa */}
          <section>
            <label htmlFor="taxi-tariff" className="label">Aktív tarifa</label>
            <select
              id="taxi-tariff"
              className="select"
              value={tariff?.id || ''}
              onChange={(e) => setTariff(tariffs.find((t) => String(t.id) === e.target.value) || null)}
              disabled={hasSession}
            >
              {tariffs.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} — ${t.price_per_minute}/perc (Base: ${t.base_fare}) [{t.time_from?.slice(0,5)}–{t.time_to?.slice(0,5)}]
                </option>
              ))}
            </select>
            {tariff && (
              <>
                <p className="mt-1.5 text-xs text-muted">
                  Aktív időszak: {tariff.time_from?.slice(0, 5)} – {tariff.time_to?.slice(0, 5)}
                </p>
                <h2 className="heading mb-1 mt-7">Tarifa részletek</h2>
                <dl className="figures text-sm">
                  {[
                    ['Alap díj', `$${tariff.base_fare}`],
                    ['Perc díj', `$${tariff.price_per_minute}`],
                    ['Óradíj', `$${(tariff.price_per_minute * 60).toFixed(0)}`],
                  ].map(([label, value]) => (
                    <div key={label} className="flex justify-between border-b border-line py-2 last:border-0">
                      <dt className="text-muted">{label}</dt>
                      <dd className="font-semibold">{value}</dd>
                    </div>
                  ))}
                </dl>
              </>
            )}
          </section>

          {/* Billentyűkötések */}
          <section>
            <h2 className="heading mb-2">Billentyűkötések</h2>
            <div className="space-y-3">
              {Object.entries(HOTKEY_LABELS).map(([action, label]) => (
                <div key={action}>
                  <span className="mb-1 block text-xs text-muted">{label}</span>
                  <button
                    type="button"
                    aria-label={`${label}: ${hotkeys[action]}`}
                    onClick={() => startRecordingHotkey(action)}
                    onKeyDown={recordingAction === action ? captureHotkey : undefined}
                    onBlur={() => {
                      if (recordingAction === action) setRecordingAction(null);
                    }}
                    className={`h-9 w-full rounded border bg-ink px-3 text-left text-sm font-medium transition-colors ${
                      recordingAction === action ? 'border-fg text-muted' : 'border-edge hover:border-muted'
                    }`}
                  >
                    {recordingAction === action ? 'Nyomd le a kombinációt…' : hotkeys[action].replace(/\+/g, ' + ')}
                  </button>
                </div>
              ))}
            </div>
            {hotkeyError && <Notice tone="bad" className="mt-3">{hotkeyError}</Notice>}
            <p className="mt-3 text-xs text-muted">
              Alapértelmezés: Ctrl+Alt+F6 indítás/folytatás, Ctrl+Alt+F7 szünet, Ctrl+Alt+F8 fuvar lezárása. A gyorsbillentyűk globálisan működnek.
            </p>
          </section>
        </div>
      </div>
    </Page>
  );
}

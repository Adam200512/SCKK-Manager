import { useEffect, useState } from 'react';
import { Download, RefreshCw, RotateCw } from 'lucide-react';
import { Notice, Page } from '../components/ui.jsx';

const INITIAL_STATUS = {
  state: 'idle',
  currentVersion: '—',
  updateVersion: null,
  percent: 0,
  message: '',
  configured: false,
  supported: false,
};

export default function UpdatesPage() {
  const [status, setStatus] = useState(INITIAL_STATUS);
  const [busy, setBusy] = useState(false);
  const electron = window.electron;

  useEffect(() => {
    if (!electron?.getUpdateStatus) return undefined;
    let active = true;
    const handleUpdate = (nextStatus) => {
      if (active) setStatus((current) => ({ ...current, ...nextStatus }));
    };

    electron.getUpdateStatus().then(handleUpdate).catch((error) => {
      handleUpdate({ state: 'error', message: error.message });
    });
    electron.onUpdateEvent(handleUpdate);
    return () => {
      active = false;
      electron.offUpdateEvent(handleUpdate);
    };
  }, [electron]);

  const runAction = async (action) => {
    setBusy(true);
    try {
      const result = await action();
      if (!result?.success) {
        setStatus((current) => ({ ...current, state: 'error', message: result?.error || 'A művelet nem sikerült.' }));
      }
    } catch (error) {
      setStatus((current) => ({ ...current, state: 'error', message: error.message }));
    } finally {
      setBusy(false);
    }
  };

  const checking = status.state === 'checking';
  const downloading = status.state === 'downloading';
  const downloaded = status.state === 'downloaded';
  const available = status.state === 'available';
  const tone = status.state === 'up-to-date' || downloaded
    ? 'ok'
    : status.state === 'error' ? 'bad' : 'info';

  return (
    <Page title="Frissítések" subtitle="Az alkalmazás verziójának ellenőrzése és frissítése.">
      <section className="max-w-xl">
        <h2 className="text-sm text-muted">SCKK Manager</h2>
        <p className="mt-1 text-lg">
          Telepített verzió: <span className="figures font-semibold">{status.currentVersion}</span>
        </p>

        <div className="mt-5 space-y-3">
          {status.message && <Notice tone={tone}>{status.message}</Notice>}
          {!status.configured && status.supported && (
            <Notice tone="warn">
              A frissítési szerver nincs beállítva. Állítsd be az UPDATE_SERVER_URL értékét a kiadási .env fájlban.
            </Notice>
          )}
          {!status.supported && (
            <Notice>Az automatikus frissítés a telepített Windows alkalmazásban érhető el.</Notice>
          )}
        </div>

        {downloading && (
          <div className="mt-6">
            <div className="figures mb-2 flex justify-between text-sm">
              <span className="text-muted">Letöltés folyamatban</span>
              <span className="font-semibold">{status.percent}%</span>
            </div>
            <div className="h-1.5 overflow-hidden bg-raised">
              <div
                className="h-full bg-brand transition-all"
                style={{ width: `${Math.max(0, Math.min(100, status.percent))}%` }}
              />
            </div>
          </div>
        )}

        <div className="mt-6">
          {downloaded ? (
            <button className="btn btn-primary" onClick={() => runAction(() => electron.installUpdate())} disabled={busy}>
              <RotateCw size={16} /> Újraindítás és telepítés
            </button>
          ) : available ? (
            <button className="btn btn-primary" onClick={() => runAction(() => electron.downloadUpdate())} disabled={busy}>
              <Download size={16} /> Frissítés letöltése
            </button>
          ) : (
            <button
              className="btn btn-primary"
              onClick={() => runAction(() => electron.checkForUpdates())}
              disabled={busy || checking || downloading || !status.supported || !status.configured}
            >
              <RefreshCw size={16} className={checking ? 'animate-spin' : ''} />
              {checking ? 'Ellenőrzés...' : 'Frissítések keresése'}
            </button>
          )}
        </div>
      </section>
    </Page>
  );
}

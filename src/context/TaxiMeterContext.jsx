import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useAuth } from './AuthContext.jsx';

// A taxióra az oldalak fölött él, így lapváltáskor is tovább mér, frissíti az
// overlayt és fogadja a gyorsbillentyűket. Az eltelt időt mindig a rendszerórából
// számolja, nem az időzítő ütéseit számlálja.

const TaxiMeterContext = createContext(null);
const STORAGE_KEY = 'sckk_taxi_meter';

function readSaved() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
  } catch {
    return null;
  }
}

// meter: { sessionId, status, baseMs, since } – since csak futás közben számít
function secondsOf(meter) {
  if (!meter) return 0;
  const running = meter.status === 'running' ? Date.now() - meter.since : 0;
  return Math.max(0, Math.floor((meter.baseMs + running) / 1000));
}

function fareOf(tariff, seconds) {
  return Number(tariff?.base_fare || 0) + (seconds / 60) * Number(tariff?.price_per_minute || 0);
}

function restore(active) {
  const saved = readSaved();
  // A szerver nem tárolja a szünetek hosszát, ezért a helyi mentés a pontosabb
  if (saved && String(saved.sessionId) === String(active.id)) return saved;
  const startedMs = new Date(active.started_at).getTime();
  const baseMs = Math.max(0, Date.now() - startedMs - Number(active.paused_seconds || 0) * 1000);
  return { sessionId: active.id, status: active.status, baseMs, since: Date.now() };
}

export function TaxiMeterProvider({ children }) {
  const { user, hasDivision } = useAuth();
  const userId = user.id;
  const enabled = hasDivision('TAXI');

  const [tariffs, setTariffs] = useState([]);
  const [tariff, setTariff] = useState(null);
  const [meter, setMeter] = useState(null);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState('');
  const [ridePrompt, setRidePrompt] = useState(null); // { amount, seconds, tariffName }
  const [overlayVisible, setOverlayVisible] = useState(false);
  const startingRef = useRef(false);
  const queueRef = useRef(Promise.resolve());
  const actionsRef = useRef({});

  const updateMeter = useCallback((next) => {
    if (next) localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    else localStorage.removeItem(STORAGE_KEY);
    setMeter(next);
    setElapsed(secondsOf(next));
  }, []);

  // Tarifák és a félbemaradt mérés betöltése
  useEffect(() => {
    if (!enabled) return undefined;
    let alive = true;
    async function init() {
      const [list, active, activeTariff] = await Promise.all([
        window.electron.listTariffs(),
        window.electron.taxiGetActive(userId),
        window.electron.getActiveTariff(),
      ]);
      if (!alive) return;
      const all = Array.isArray(list) ? list : [];
      setTariffs(all);
      if (active?.id) {
        setTariff(all.find((t) => t.id === active.tariff_id) || {
          id: active.tariff_id,
          name: active.tariff_name || '',
          price_per_minute: active.price_per_minute,
          base_fare: active.base_fare,
        });
        updateMeter(restore(active));
      } else {
        setTariff(activeTariff || all[0] || null);
      }
    }
    init().catch((err) => {
      if (alive) setError(`A taxióra betöltése nem sikerült: ${err.message}`);
    });
    return () => { alive = false; };
  }, [enabled, userId, updateMeter]);

  // Sűrűbben ellenőriz, mint 1 mp, de csak másodpercváltáskor rajzol újra
  useEffect(() => {
    if (meter?.status !== 'running') return undefined;
    const timer = setInterval(() => setElapsed(secondsOf(meter)), 200);
    return () => clearInterval(timer);
  }, [meter]);

  const status = meter?.status || 'stopped';
  const fare = meter ? fareOf(tariff, elapsed) : 0;
  const tariffName = tariff?.name || '';

  useEffect(() => {
    if (enabled) window.electron.sendOverlayData({ elapsed, fare, status, tariff: tariffName });
  }, [enabled, elapsed, fare, status, tariffName]);

  // A kijelző azonnal reagál, a szerverhívások a háttérben, sorrendben mennek ki,
  // így lassú hálózatnál sem vész el gombnyomás vagy gyorsbillentyű.
  const enqueue = (request) => {
    queueRef.current = queueRef.current.then(request).catch((err) => setError(err.message));
    return queueRef.current;
  };

  const start = async () => {
    if (!tariff || meter || startingRef.current) return;
    startingRef.current = true;
    setError('');
    await enqueue(async () => {
      const result = await window.electron.taxiStart(userId, tariff.id);
      // A szerver session_id-t ad vissza (snake_case)
      const sessionId = result?.session_id ?? result?.sessionId;
      if (result?.success && sessionId) {
        updateMeter({ sessionId, status: 'running', baseMs: 0, since: Date.now() });
      } else {
        setError(result?.error || 'A taxióra indítása nem sikerült.');
      }
    });
    startingRef.current = false;
  };

  const pause = () => {
    if (meter?.status !== 'running') return;
    updateMeter({ ...meter, status: 'paused', baseMs: meter.baseMs + (Date.now() - meter.since) });
    enqueue(() => window.electron.taxiPause(meter.sessionId));
  };

  const resume = () => {
    if (meter?.status !== 'paused') return;
    updateMeter({ ...meter, status: 'running', since: Date.now() });
    enqueue(() => window.electron.taxiResume(meter.sessionId));
  };

  const reset = () => {
    if (!meter) return;
    const seconds = secondsOf(meter);
    const amount = Math.round(fareOf(tariff, seconds) * 100) / 100;
    setError('');
    updateMeter(null);
    if (seconds > 0) setRidePrompt({ amount, seconds, tariffName });
    enqueue(async () => {
      const result = await window.electron.taxiStop(meter.sessionId, seconds, amount);
      if (!result?.success) {
        setError(result?.error || 'A taxióra lezárása nem lett elmentve a szerverre.');
      }
    });
  };

  const toggleOverlay = async () => {
    if (overlayVisible) await window.electron.hideOverlay();
    else {
      await window.electron.showOverlay();
      window.electron.sendOverlayData({ elapsed, fare, status, tariff: tariffName });
    }
    setOverlayVisible(!overlayVisible);
  };

  useEffect(() => {
    actionsRef.current = {
      start: status === 'paused' ? resume : status === 'stopped' ? start : null,
      stop: status === 'running' ? pause : null,
      reset: meter ? reset : null,
    };
  });

  useEffect(() => {
    if (!enabled) return undefined;
    const onHotkey = ({ action }) => actionsRef.current[action]?.();
    window.electron.onTaxiHotkey(onHotkey);
    return () => window.electron.offTaxiHotkey(onHotkey);
  }, [enabled]);

  return (
    <TaxiMeterContext.Provider value={{
      tariffs, tariff, setTariff,
      status, elapsed, fare, error,
      start, pause, resume, reset,
      ridePrompt, closeRidePrompt: () => setRidePrompt(null),
      overlayVisible, toggleOverlay,
    }}>
      {children}
    </TaxiMeterContext.Provider>
  );
}

export function useTaxiMeter() {
  return useContext(TaxiMeterContext);
}

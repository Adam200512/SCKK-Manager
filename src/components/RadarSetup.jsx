import { useEffect, useRef, useState } from 'react';
import { Camera } from 'lucide-react';
import { Notice, Spinner } from './ui.jsx';
import { useLiveMap } from '../context/LiveMapContext.jsx';
import { defaultRegion, pickSource, takeSnapshot } from '../livemap/capture.js';

const DELAY_SECONDS = 5; // ennyi ideje van a tagnak visszaváltani a játékba

export function RadarState({ radar }) {
  switch (radar?.state) {
    case 'tracking':
    case 'holding': return <Notice tone="ok">Megvan a helyzeted, a térkép automatikusan követi.</Notice>;
    case 'searching': return <Notice><Spinner size={13} className="mr-2 inline" />Keresem a helyzeted a radar alapján. Ez általában néhány másodperc.</Notice>;
    case 'lost': return <Notice tone="warn">A radar most nem ismerhető fel. Az utoljára ismert helyzet marad, közben tovább próbálkozom.</Notice>;
    case 'no-window': return <Notice tone="warn">Nem találom a játék ablakát. Indítsd el a SeeMTA-t.</Notice>;
    case 'error': return <Notice tone="bad">A helymeghatározás hibába ütközött: {radar.message}</Notice>;
    default: return <Notice><Spinner size={13} className="mr-2 inline" />Indul a helymeghatározás...</Notice>;
  }
}

export default function RadarSetup({ onClose }) {
  const { settings, saveSettings, radar, setTesting } = useLiveMap();
  const [sources, setSources] = useState([]);
  const [sourceName, setSourceName] = useState(settings?.sourceName || '');
  const [countdown, setCountdown] = useState(0);
  const [snapshot, setSnapshot] = useState(null); // { url, width, height }
  const [draft, setDraft] = useState(null);       // { x, y, w, h } 0..1
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  const [dragStart, setDragStart] = useState(null);
  const imageRef = useRef(null);

  useEffect(() => {
    let alive = true;
    window.electron.liveMapSources().then((list) => {
      if (!alive) return;
      setSources(list);
      setSourceName((current) => pickSource(list, current)?.name || '');
    }).catch((err) => alive && setError(`Az ablakok listája nem érhető el: ${err.message}`));
    return () => {
      alive = false;
      setTesting(false);
    };
  }, [setTesting]);

  useEffect(() => {
    if (!countdown) return undefined;
    const timer = setTimeout(async () => {
      if (countdown > 1) {
        setCountdown(countdown - 1);
        return;
      }
      try {
        const list = await window.electron.liveMapSources();
        const source = list.find((s) => s.name === sourceName);
        if (!source) throw new Error('A kiválasztott ablak már nincs nyitva.');
        const canvas = await takeSnapshot(source);
        setSnapshot({ url: canvas.toDataURL('image/jpeg', 0.9), width: canvas.width, height: canvas.height });
        setDraft(defaultRegion(canvas.width, canvas.height));
        setSaved(false);
      } catch (err) {
        setError(`Nem sikerült képet készíteni: ${err.message}`);
      }
      setCountdown(0);
    }, 1000);
    return () => clearTimeout(timer);
  }, [countdown, sourceName]);

  const pointOf = (event) => {
    const rect = imageRef.current.getBoundingClientRect();
    return {
      x: Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)),
      y: Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height)),
    };
  };
  const onDown = (event) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragStart(pointOf(event));
    setSaved(false);
    setDraft(null);
  };
  const onMove = (event) => {
    if (!dragStart) return;
    const p = pointOf(event);
    setDraft({
      x: Math.min(dragStart.x, p.x), y: Math.min(dragStart.y, p.y),
      w: Math.abs(p.x - dragStart.x), h: Math.abs(p.y - dragStart.y),
    });
  };

  const largeEnough = draft && snapshot && Math.min(draft.w * snapshot.width, draft.h * snapshot.height) >= 60;

  const save = () => {
    saveSettings({ sourceName, region: draft });
    setSaved(true);
    setTesting(true);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/70 p-4">
      <div role="dialog" aria-modal="true" aria-label="Helymeghatározás beállítása" className="m-auto w-full max-w-3xl rounded bg-panel p-7">
        <h2 className="font-display text-2xl font-semibold">Helymeghatározás beállítása</h2>
        <p className="mt-2 text-sm text-muted">
          Az app a játék radarjáról olvassa le, merre jársz. A szokásos helyén magától
          megtalálja; itt akkor kell megmutatnod, ha a radart áthelyezted vagy átméretezted.
          A kép a gépeden marad, csak a térképpont megy a szerverre.
        </p>

        <div className="mt-5 flex flex-wrap items-end gap-3">
          <div className="min-w-0 flex-1">
            <label htmlFor="radar-source" className="label">Játék ablaka</label>
            <select id="radar-source" className="select" value={sourceName} onChange={(e) => setSourceName(e.target.value)}>
              <option value="" disabled>Válaszd ki a játék ablakát</option>
              {sources.map((s) => (
                <option key={s.id} value={s.name}>{s.isScreen ? `Teljes képernyő: ${s.name}` : s.name}</option>
              ))}
            </select>
          </div>
          <button
            type="button"
            disabled={!sourceName || countdown > 0}
            onClick={() => { setError(''); setCountdown(DELAY_SECONDS); }}
            className={`btn ${snapshot ? 'btn-outline' : 'btn-primary'}`}
          >
            <Camera size={15} /> {countdown ? `Válts a játékra: ${countdown}` : snapshot ? 'Új kép' : 'Kép készítése'}
          </button>
        </div>

        {snapshot && (
          <>
            <p className="mb-2 mt-5 text-sm">A keret a radar szokásos helyét mutatja. Ha nem pontosan a radaron van, húzz egy újat, a saját nyilad legyen a közepén.</p>
            <div
              ref={imageRef}
              onPointerDown={onDown}
              onPointerMove={onMove}
              onPointerUp={() => setDragStart(null)}
              className="relative mx-auto w-fit cursor-crosshair touch-none overflow-hidden rounded bg-black"
            >
              <img src={snapshot.url} alt="A játék képe" draggable={false} className="block max-h-[46vh] max-w-full" />
              {draft && (
                <div
                  className="pointer-events-none absolute border-2 border-brand"
                  style={{ left: `${draft.x * 100}%`, top: `${draft.y * 100}%`, width: `${draft.w * 100}%`, height: `${draft.h * 100}%` }}
                />
              )}
            </div>
          </>
        )}

        <div className="mt-4 space-y-2">
          {error && <Notice tone="bad">{error}</Notice>}
          {draft && !largeEnough && !dragStart && <Notice tone="warn">Ez a keret túl kicsi, legalább 60 képpont kell.</Notice>}
          {saved && <RadarState radar={radar} />}
        </div>

        <div className="mt-7 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn btn-quiet">{saved ? 'Kész' : 'Mégse'}</button>
          {!saved && (
            <button type="button" onClick={save} disabled={!largeEnough} className="btn btn-primary">Mentés és próba</button>
          )}
        </div>
      </div>
    </div>
  );
}

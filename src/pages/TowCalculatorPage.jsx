import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import mapUrl from '../assets/tow-map.webp';
import { ZONES, DEPOTS, GRID, getZoneGrid, zoneIdAt, zoneById } from '../data/towZones.js';
import { RotateCcw } from 'lucide-react';
import { Notice, Page, Spinner } from '../components/ui.jsx';

function formatPrice(value) {
  return `$${Number(value).toFixed(2)}`;
}

// A zónák színezett rétege a térkép fölött (rácsból rajzolva)
function ZoneOverlay({ hoverId, selectedId }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const grid = getZoneGrid();
    const image = ctx.createImageData(GRID, GRID);
    const colors = {};
    for (const zone of ZONES) colors[zone.id] = zone.color;

    for (let i = 0; i < grid.length; i += 1) {
      const id = grid[i];
      if (!id) continue;
      const [r, g, b] = colors[id];
      let alpha = 40;
      if (id === hoverId) alpha = 90;
      if (id === selectedId) alpha = 140;
      const o = i * 4;
      image.data[o] = r;
      image.data[o + 1] = g;
      image.data[o + 2] = b;
      image.data[o + 3] = alpha;
    }
    ctx.putImageData(image, 0, 0);
  }, [hoverId, selectedId]);

  return (
    <canvas
      ref={canvasRef}
      width={GRID}
      height={GRID}
      className="pointer-events-none absolute inset-0 h-full w-full"
    />
  );
}

export default function TowCalculatorPage() {
  const navigate = useNavigate();
  const [prices, setPrices] = useState({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [zoneId, setZoneId] = useState(null);
  const [hoverId, setHoverId] = useState(null);
  const [depotKey, setDepotKey] = useState(null);
  const mapRef = useRef(null);

  useEffect(() => {
    let active = true;
    window.electron.listTowPrices()
      .then((rows) => {
        if (!active) return;
        if (!Array.isArray(rows)) {
          setLoadError(rows?.error || 'Az árak betöltése nem sikerült.');
          return;
        }
        const map = {};
        for (const row of rows) map[`${row.zone_key}|${row.depot_key}`] = Number(row.price);
        setPrices(map);
      })
      .catch((error) => active && setLoadError(`Az árak betöltése nem sikerült: ${error.message}`))
      .finally(() => active && setLoading(false));
    return () => { active = false; };
  }, []);

  const zone = zoneById(zoneId);
  const depot = DEPOTS.find((d) => d.key === depotKey) || null;
  const price = zone && depot ? prices[`${zone.key}|${depot.key}`] : undefined;
  const hasPrice = typeof price === 'number' && !Number.isNaN(price);

  const relativePoint = (event) => {
    const rect = mapRef.current.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left) / rect.width,
      y: (event.clientY - rect.top) / rect.height,
    };
  };

  const handleMapClick = (event) => {
    const { x, y } = relativePoint(event);
    const id = zoneIdAt(x, y);
    if (!id) return;
    setZoneId(id);
    setDepotKey(null); // második lépés: telep választása
  };

  const handleMapMove = (event) => {
    const { x, y } = relativePoint(event);
    const id = zoneIdAt(x, y) || null;
    if (id !== hoverId) setHoverId(id);
  };

  const reset = () => {
    setZoneId(null);
    setDepotKey(null);
  };

  // A könyvelés a Fuvar Könyvelés űrlapján történik (számlakép kötelező), előtöltve
  const handleBook = () => {
    if (!zone || !depot || !hasPrice) return;
    navigate('/trips', {
      state: {
        prefillTrip: {
          amount: price.toFixed(2),
          notes: `Vontatás: ${zone.name} → ${depot.name}`,
        },
      },
    });
  };

  const hoverZone = useMemo(() => zoneById(hoverId), [hoverId]);
  const step = !zone ? 1 : !depot ? 2 : 3;

  return (
    <Page
      title="Vontatási kalkulátor"
      subtitle="1. Kattints a térképen az induló zónára · 2. Válaszd ki a cél telepet · 3. Könyveld a fuvart"
      actions={zone && (
        <button type="button" onClick={reset} className="btn btn-outline">
          <RotateCcw size={15} /> Újrakezdés
        </button>
      )}
    >
      <div className="grid grid-cols-1 min-[820px]:grid-cols-[minmax(0,max(420px,calc(100vh-200px)))_minmax(280px,1fr)] items-start gap-8">
        {/* Térkép */}
        <div
          ref={mapRef}
          role="button"
          tabIndex={0}
          aria-label="Térkép: kattints az induló zónára"
          onClick={handleMapClick}
          onMouseMove={handleMapMove}
          onMouseLeave={() => setHoverId(null)}
          className="relative aspect-square w-full cursor-crosshair select-none overflow-hidden rounded bg-black"
        >
          <img src={mapUrl} alt="" draggable={false} className="absolute inset-0 h-full w-full" />
          <ZoneOverlay hoverId={hoverId} selectedId={zoneId} />
          {hoverZone && (
            <div className="pointer-events-none absolute right-3 top-3 rounded-sm bg-fg px-2.5 py-1 text-xs font-semibold text-ink">
              {hoverZone.detail}
            </div>
          )}
        </div>

        {/* Zóna, telep, ár */}
        <div>
          <section className="border-b border-line pb-5">
            <h2 className={`text-sm ${step === 1 ? 'font-semibold text-fg' : 'text-muted'}`}>Induló zóna</h2>
            {zone ? (
              <div className="mt-2 flex gap-3">
                <span className="mt-2 h-3 w-3 shrink-0" style={{ background: `rgb(${zone.color.join(',')})` }} />
                <div>
                  <p className="font-display text-xl font-semibold">{zone.name}</p>
                  <p className="text-xs text-muted">{zone.detail}</p>
                </div>
              </div>
            ) : (
              <p className="mt-2 text-sm text-muted">Kattints a térképre.</p>
            )}
          </section>

          <section className="border-b border-line py-5">
            <h2 className={`mb-2 text-sm ${step === 2 ? 'font-semibold text-fg' : 'text-muted'}`}>Cél telep</h2>
            <div className="space-y-1.5">
              {DEPOTS.map((d) => {
                const p = zone ? prices[`${zone.key}|${d.key}`] : undefined;
                const selected = depotKey === d.key;
                return (
                  <button
                    key={d.key}
                    type="button"
                    disabled={!zone}
                    aria-pressed={selected}
                    onClick={() => setDepotKey(d.key)}
                    className={`figures flex h-10 w-full items-center justify-between rounded border px-3.5 text-sm transition-colors disabled:cursor-not-allowed disabled:border-line disabled:text-muted ${
                      selected ? 'border-fg bg-fg text-ink' : 'border-edge enabled:hover:bg-raised'
                    }`}
                  >
                    <span className="font-semibold">{d.name}</span>
                    {zone && (
                      <span className={selected ? '' : 'text-muted'}>
                        {typeof p === 'number' ? formatPrice(p) : 'nincs ár'}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </section>

          <section className="pt-5">
            <h2 className={`text-sm ${step === 3 ? 'font-semibold text-fg' : 'text-muted'}`}>Fizetendő</h2>
            <div className="mb-4 mt-2 min-h-[72px]">
              {loading ? (
                <Spinner size={22} className="text-muted" />
              ) : zone && depot && !hasPrice ? (
                <p className="text-sm text-warn">Ehhez a zónához és telephez nincs beállítva ár. Szólj egy adminnak.</p>
              ) : (
                <p className={`figures font-display text-3xl font-semibold ${hasPrice ? '' : 'text-edge'}`}>
                  {hasPrice ? formatPrice(price) : '$0.00'}
                </p>
              )}
              {zone && depot && (
                <p className="mt-1 text-xs text-muted">{zone.name} → {depot.name}</p>
              )}
            </div>

            <button type="button" onClick={handleBook} disabled={!hasPrice} className="btn btn-primary btn-lg w-full">
              Könyvelés
            </button>
            <p className="mt-2.5 text-xs text-muted">A következő lépésben csatold a számlaképet.</p>
            {loadError && <Notice tone="bad" className="mt-3">{loadError}</Notice>}
          </section>
        </div>
      </div>
    </Page>
  );
}

import { useEffect, useState } from 'react';
import { ZONES, DEPOTS } from '../data/towZones.js';
import { Loading, Notice, Page, Spinner } from '../components/ui.jsx';

const cellKey = (zoneKey, depotKey) => `${zoneKey}|${depotKey}`;

export default function AdminTowPrices() {
  const [values, setValues] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let active = true;
    window.electron.listTowPrices()
      .then((rows) => {
        if (!active) return;
        if (!Array.isArray(rows)) {
          setError(rows?.error || 'Az árak betöltése nem sikerült.');
          return;
        }
        const next = {};
        for (const row of rows) next[cellKey(row.zone_key, row.depot_key)] = String(Number(row.price));
        setValues(next);
      })
      .catch((err) => active && setError(`Az árak betöltése nem sikerült: ${err.message}`))
      .finally(() => active && setLoading(false));
    return () => { active = false; };
  }, []);

  const setCell = (zoneKey, depotKey, value) => {
    setSaved(false);
    setValues((v) => ({ ...v, [cellKey(zoneKey, depotKey)]: value }));
  };

  const handleSave = async () => {
    setError('');
    setSaved(false);
    const prices = [];
    for (const zone of ZONES) {
      for (const depot of DEPOTS) {
        const raw = (values[cellKey(zone.key, depot.key)] ?? '').toString().trim().replace(',', '.');
        if (raw !== '' && (Number.isNaN(Number(raw)) || Number(raw) < 0)) {
          setError(`Hibás ár: ${zone.name} → ${depot.name}. Pozitív számot adj meg, vagy hagyd üresen.`);
          return;
        }
        prices.push({ zone_key: zone.key, depot_key: depot.key, price: raw === '' ? null : Number(raw) });
      }
    }
    setSaving(true);
    try {
      const result = await window.electron.saveTowPrices(prices);
      if (result?.success) setSaved(true);
      else setError(result?.error || 'A mentés nem sikerült.');
    } catch (err) {
      setError(`A mentés nem sikerült: ${err.message}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Page
      title="Vontatási árak"
      subtitle="Add meg telepenként, mennyibe kerül a vontatás az egyes zónákból. Az üresen hagyott mezőhöz nem lehet könyvelni."
      actions={
        <button type="button" onClick={handleSave} disabled={saving || loading} className="btn btn-primary">
          {saving && <Spinner />}
          Mentés
        </button>
      }
    >
      {loading ? (
        <Loading />
      ) : (
        <table className="ledger">
          <thead>
            <tr>
              <th>Induló zóna</th>
              {DEPOTS.map((depot) => (
                <th key={depot.key} className="num w-[17%]">{depot.name}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ZONES.map((zone) => (
              <tr key={zone.key}>
                <td>
                  <div className="flex gap-3">
                    <span className="mt-1 h-3 w-3 shrink-0" style={{ background: `rgb(${zone.color.join(',')})` }} />
                    <div>
                      <p className="font-semibold text-fg">{zone.name}</p>
                      <p className="text-xs text-muted">{zone.detail}</p>
                    </div>
                  </div>
                </td>
                {DEPOTS.map((depot) => (
                  <td key={depot.key}>
                    <div className="relative">
                      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted">$</span>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        aria-label={`${zone.name} → ${depot.name} ár`}
                        className="input no-spin pl-7 text-right font-semibold"
                        value={values[cellKey(zone.key, depot.key)] ?? ''}
                        onChange={(e) => setCell(zone.key, depot.key, e.target.value)}
                      />
                    </div>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {error && <Notice tone="bad" className="mt-5">{error}</Notice>}
      {saved && <Notice tone="ok" className="mt-5">Az árak elmentve.</Notice>}
    </Page>
  );
}

import { useEffect, useState } from 'react';
import { MapPin, Power, Settings2 } from 'lucide-react';
import MemberMap, { MemberIcon, MemberStatus } from '../components/MemberMap.jsx';
import RadarSetup, { RadarState } from '../components/RadarSetup.jsx';
import { Notice, Page, Segmented } from '../components/ui.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useLiveMap } from '../context/LiveMapContext.jsx';

export default function LiveMapPage() {
  const { user } = useAuth();
  const {
    members, error,
    onDuty, switching, toggleDuty,
    dutyDivisions, division, chooseDivision,
    setManualPosition, radar, setViewing,
  } = useLiveMap();
  const [selectedId, setSelectedId] = useState(null);
  const [focus, setFocus] = useState(null);
  const [picking, setPicking] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);

  useEffect(() => {
    setViewing(true);
    return () => setViewing(false);
  }, [setViewing]);

  const show = (member) => {
    if (member.x === null) return;
    setSelectedId(member.user_id);
    setFocus({ x: member.x, y: member.y });
  };

  return (
    <Page
      title="Élő térkép"
      subtitle={onDuty ? 'Szolgálatban vagy, a többiek látnak a térképen' : 'Nem vagy szolgálatban, a többiek nem látnak'}
      actions={
        <>
          {dutyDivisions.length > 1 && (
            <Segmented
              label="Szolgálat típusa"
              value={division}
              onChange={chooseDivision}
              options={dutyDivisions.map((d) => ({ value: d, label: d === 'TAXI' ? 'Taxi' : 'Vontatás' }))}
            />
          )}
          <button type="button" onClick={toggleDuty} disabled={switching} aria-pressed={onDuty} className={`btn ${onDuty ? 'btn-light' : 'btn-primary'}`}>
            <Power size={15} /> {onDuty ? 'Szolgálat leadása' : 'Szolgálatba lépek'}
          </button>
        </>
      }
    >
      {error && <Notice tone="bad" className="mb-4">{error}</Notice>}
      <div className="grid grid-cols-1 gap-6 min-[820px]:h-[calc(100vh-210px)] min-[820px]:min-h-[380px] min-[820px]:grid-cols-[minmax(0,1fr)_270px]">
        <div className="h-[60vh] min-[820px]:h-full">
          <MemberMap
            members={members}
            selectedId={selectedId}
            onSelect={setSelectedId}
            focus={focus}
            picking={picking}
            onPick={(x, y) => { setManualPosition(x, y); setPicking(false); }}
          />
        </div>

        <div className="flex min-h-0 flex-col">
          <h2 className="heading mb-2">Szolgálatban <span className="figures text-muted">{members.length}</span></h2>
          <ul className="min-h-0 flex-1 overflow-y-auto border-t border-line">
            {members.length === 0 && <li className="py-4 text-sm text-muted">Most senki sincs szolgálatban.</li>}
            {members.map((member) => (
              <li key={member.user_id} className="border-b border-line">
                <button
                  type="button"
                  onClick={() => show(member)}
                  disabled={member.x === null}
                  className={`flex w-full items-center gap-3 px-2 py-2.5 text-left enabled:hover:bg-raised ${member.user_id === selectedId ? 'bg-raised' : ''}`}
                >
                  <MemberIcon division={member.division} size={18} className="shrink-0 text-muted" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">
                      {member.name}{member.user_id === Number(user.id) && ' (te)'}
                    </span>
                    {member.x === null && <span className="block text-xs text-muted">Helyzete még ismeretlen</span>}
                  </span>
                  <MemberStatus status={member.status} />
                </button>
              </li>
            ))}
          </ul>

          <section className="mt-4 space-y-3 border-t border-line pt-4">
            {onDuty && <RadarState radar={radar} />}
            {picking && <Notice>Kattints a térképen arra a pontra, ahol vagy.</Notice>}
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setSetupOpen(true)} className="btn btn-outline btn-sm">
                <Settings2 size={14} /> Radar beállítása
              </button>
              {onDuty && (
                <button type="button" onClick={() => setPicking(!picking)} aria-pressed={picking} className={`btn btn-sm ${picking ? 'btn-light' : 'btn-outline'}`}>
                  <MapPin size={14} /> Kézi helyzet
                </button>
              )}
            </div>
          </section>
        </div>
      </div>
      {setupOpen && <RadarSetup onClose={() => setSetupOpen(false)} />}
    </Page>
  );
}

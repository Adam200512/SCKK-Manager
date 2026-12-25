import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from './AuthContext.jsx';
import { startRadarCapture } from '../livemap/capture.js';

// A szolgálat és a helymeghatározás az oldalak fölött él, így lapváltáskor és
// a játék mögött is tovább küldi a helyzetet.

const LiveMapContext = createContext(null);
const SETTINGS_KEY = 'sckk_livemap_settings';
const DIVISION_KEY = 'sckk_livemap_division';
const SYNC_MS = 4000;

function readSettings() {
  try {
    return JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null');
  } catch {
    return null;
  }
}

function explain(result) {
  const error = result?.error || 'A szerver nem adott érvényes választ.';
  return error.startsWith('Unknown action')
    ? 'A szerveren még a régi API fut. Az élő térképhez fel kell tölteni az új api.php fájlt.'
    : error;
}

export function LiveMapProvider({ children }) {
  const { user, divisions } = useAuth();
  const [members, setMembers] = useState([]);
  const [error, setError] = useState('');
  const [onDuty, setOnDuty] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [preferred, setPreferred] = useState(() => localStorage.getItem(DIVISION_KEY));
  const [position, setPosition] = useState(null); // { x, y, source }
  const [settings, setSettings] = useState(readSettings);
  const [radar, setRadar] = useState(null);       // a helymeghatározás állapota
  const [viewing, setViewing] = useState(false);  // nyitva van-e a térkép oldal
  const [testing, setTesting] = useState(false);  // beállítás közbeni próba, szolgálaton kívül is
  const captureRef = useRef(null);
  const unsentRef = useRef(null); // a szervernek még el nem küldött helyzet

  // Részleg nélküli tag is szolgálatba léphet, taxi ikonnal
  const dutyDivisions = divisions.length ? divisions : ['TAXI'];
  const division = dutyDivisions.includes(preferred) ? preferred : dutyDivisions[0];

  const chooseDivision = (next) => {
    localStorage.setItem(DIVISION_KEY, next);
    setPreferred(next);
  };

  const report = useCallback((x, y, source) => {
    unsentRef.current = { x, y, source };
    setPosition({ x, y, source });
  }, []);

  const handleResult = useCallback((result) => {
    if (!result?.success || !Array.isArray(result.members)) {
      setError(explain(result));
      return false;
    }
    setMembers(result.members);
    setError('');
    return true;
  }, []);

  // Radarfigyelés: csak szolgálatban vagy a beállítás próbája alatt fut
  const region = settings?.region;
  const sourceName = settings?.sourceName;
  const zoomRef = useRef(settings?.zoom || null);
  const capturing = onDuty || testing;
  useEffect(() => {
    if (!capturing) return undefined;
    const capture = startRadarCapture({ region, sourceName, zoom: zoomRef.current }, (state) => {
      setRadar(state);
      if (state.state !== 'tracking') return;
      report(state.x, state.y, 'radar');
      // A megtanult nagyítással a következő indulás már másodpercek alatt megtalálja a helyet
      if (!zoomRef.current || Math.abs(state.scale / zoomRef.current - 1) > 0.05) {
        zoomRef.current = state.scale;
        localStorage.setItem(SETTINGS_KEY, JSON.stringify({ region, sourceName, zoom: state.scale }));
      }
    });
    captureRef.current = capture;
    return () => {
      capture.stop();
      captureRef.current = null;
      setRadar(null);
    };
  }, [capturing, region, sourceName, report]);

  const saveSettings = (next) => {
    zoomRef.current = null;
    setSettings(next);
    if (next) localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
    else localStorage.removeItem(SETTINGS_KEY);
  };

  const setManualPosition = (x, y) => {
    report(x, y, 'manual');
    captureRef.current?.seed(x, y);
  };

  // Szolgálatban életjelet és helyzetet küld, egyébként csak nyitott térképnél kérdez
  useEffect(() => {
    if (!onDuty && !viewing) return undefined;
    let stopped = false;
    let timer = null;
    const sync = async () => {
      const sending = onDuty ? unsentRef.current : null;
      try {
        const result = onDuty
          ? await window.electron.liveMapUpdate(division, sending)
          : await window.electron.liveMapList();
        if (stopped) return;
        if (handleResult(result)) {
          if (unsentRef.current === sending) unsentRef.current = null;
          if (onDuty && !result.on_duty) {
            setOnDuty(false);
            setError('A szolgálatod egy másik gépen véget ért.');
          }
        }
      } catch (err) {
        if (!stopped) setError(`A térkép frissítése nem sikerült: ${err.message}`);
      }
      if (!stopped) timer = setTimeout(sync, SYNC_MS);
    };
    sync();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [onDuty, viewing, division, handleResult]);

  const toggleDuty = async () => {
    setSwitching(true);
    try {
      const result = await window.electron.liveMapDuty(!onDuty, division);
      if (handleResult(result)) {
        unsentRef.current = null;
        setPosition(null);
        setOnDuty(!onDuty);
      }
    } catch (err) {
      setError(`A szolgálat átállítása nem sikerült: ${err.message}`);
    } finally {
      setSwitching(false);
    }
  };

  // A saját jelölő a helyben ismert, legfrissebb helyzetet mutatja
  const shownMembers = useMemo(() => members.map((member) => (
    onDuty && position && member.user_id === Number(user.id)
      ? { ...member, x: position.x, y: position.y, source: position.source }
      : member
  )), [members, onDuty, position, user.id]);

  return (
    <LiveMapContext.Provider value={{
      members: shownMembers, error,
      onDuty, switching, toggleDuty,
      dutyDivisions, division, chooseDivision,
      position, setManualPosition,
      settings, saveSettings, radar,
      setViewing, setTesting,
    }}>
      {children}
    </LiveMapContext.Provider>
  );
}

export function useLiveMap() {
  return useContext(LiveMapContext);
}

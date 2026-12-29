import { useCallback, useEffect, useState } from 'react';

// Szerverhívás a felületnek: mindig { success, … } vagy { success: false, error }
export async function callServer(request) {
  try {
    const result = await request();
    return result?.success ? result : { success: false, error: result?.error || 'A művelet nem sikerült.' };
  } catch {
    return { success: false, error: 'A szerver nem érhető el. Próbáld újra később.' };
  }
}

// Betölti az adatot, és a reload() hívására frissíti. result: null, amíg az első válasz meg nem jön.
// Ha a request változik (pl. másik időszak), a régi kérés késve érkező válaszát eldobja.
export function useServer(request) {
  const [state, setState] = useState({ request: null, result: null });
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let stale = false;
    callServer(request).then((result) => { if (!stale) setState({ request, result }); });
    return () => { stale = true; };
  }, [request, version]);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { result: state.request === request ? state.result : null, reload };
}

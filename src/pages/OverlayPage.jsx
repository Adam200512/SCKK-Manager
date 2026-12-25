import { useEffect, useRef, useState } from 'react';

function formatElapsed(seconds) {
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(remainingSeconds).padStart(2, '0')}`;
}

export default function OverlayPage() {
  const [data, setData] = useState({ elapsed: 0, fare: 0, tariff: '', status: 'stopped' });
  const [overlayError, setOverlayError] = useState('');
  const dragRef = useRef(null);

  useEffect(() => {
    const previousBodyBackground = document.body.style.background;
    const previousRootBackground = document.documentElement.style.background;
    document.body.style.background = 'transparent';
    document.documentElement.style.background = 'transparent';

    const handler = (nextData) => setData((current) => ({ ...current, ...nextData }));
    window.electron?.onOverlayData(handler);
    return () => {
      window.electron?.offOverlayData(handler);
      document.body.style.background = previousBodyBackground;
      document.documentElement.style.background = previousRootBackground;
    };
  }, []);

  const startResize = async (event) => {
    event.preventDefault();
    event.stopPropagation();
    // Az elemet az await előtt kell megfogni, utána az event.currentTarget már null
    event.currentTarget.setPointerCapture(event.pointerId);
    const drag = { pointerId: event.pointerId, x: event.screenX, y: event.screenY, size: null, next: null, busy: false };
    dragRef.current = drag;
    try {
      const { width, height } = await window.electron.getOverlayBounds();
      drag.size = { width, height };
      setOverlayError('');
    } catch (error) {
      setOverlayError(error.message);
    }
  };

  // Egyszerre egy átméretezés fut, közben mindig csak a legfrissebb méret vár sorra
  const flushResize = async (drag) => {
    if (drag.busy) return;
    drag.busy = true;
    try {
      while (drag.next) {
        const { width, height } = drag.next;
        drag.next = null;
        const result = await window.electron.resizeOverlay(width, height);
        if (!result.success) setOverlayError('Az overlay átméretezése nem sikerült.');
      }
    } catch (error) {
      setOverlayError(error.message);
    } finally {
      drag.busy = false;
    }
  };

  const resize = (event) => {
    const drag = dragRef.current;
    if (!drag?.size || drag.pointerId !== event.pointerId) return;
    drag.next = {
      width: drag.size.width + event.screenX - drag.x,
      height: drag.size.height + event.screenY - drag.y,
    };
    flushResize(drag);
  };

  const endResize = () => { dragRef.current = null; };

  const statusColor = {
    running: '#7cc295',
    paused: '#e6b04c',
    stopped: '#9ba1a4',
  }[data.status] || '#9ba1a4';

  const statusLabel = {
    running: 'FUT',
    paused: 'SZÜNET',
    stopped: 'ÁLL',
  }[data.status] || 'ÁLL';

  const ellipsis = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };
  const smallText = 'clamp(11px, min(3.8vw, 7vh), 30px)';
  const gutter = 'clamp(10px, 3.4vw, 28px)';
  const fareText = `$${Number(data.fare || 0).toFixed(2)}`;

  return (
    <div
      style={{
        width: '100vw',
        height: '100vh',
        boxSizing: 'border-box',
        padding: '8px',
        background: 'transparent',
        WebkitAppRegion: 'drag',
        fontFamily: 'Barlow, "Segoe UI", sans-serif',
        fontVariantNumeric: 'tabular-nums',
        lineHeight: 1.2,
        userSelect: 'none',
      }}
    >
      <div
        style={{
          position: 'relative',
          boxSizing: 'border-box',
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          border: '1px solid #54595c',
          borderRadius: '4px',
          background: '#151617',
          color: '#f3f3f1',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: gutter,
            padding: `0.4em ${gutter}`,
            background: '#d8131b',
            color: '#fff',
            fontSize: smallText,
            fontWeight: 600,
          }}
        >
          <span style={{ whiteSpace: 'nowrap' }}>SCKK TAXI</span>
          <span style={{ ...ellipsis, minWidth: 0, fontWeight: 500 }}>
            <span style={{ opacity: 0.85 }}>TARIFA</span> {data.tariff || '—'}
          </span>
        </div>

        <div
          style={{
            flex: '1 1 auto',
            minHeight: 0,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            padding: `0 ${gutter}`,
            overflow: 'hidden',
          }}
        >
          <div style={{ color: '#9ba1a4', fontSize: 'clamp(10px, min(3vw, 5.5vh), 22px)', fontWeight: 500 }}>
            FIZETENDŐ
          </div>
          <div
            style={{
              whiteSpace: 'nowrap',
              fontFamily: '"Barlow Condensed", Barlow, sans-serif',
              // A teljes szélességet kitölti, de az összeg hosszától függetlenül sosem lóg ki
              fontSize: `min(calc((100vw - 18px - 2 * ${gutter}) / ${fareText.length * 0.48}), 44vh)`,
              fontWeight: 600,
              lineHeight: 0.95,
            }}
          >
            {fareText}
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'baseline',
            justifyContent: 'space-between',
            gap: gutter,
            margin: `0 ${gutter}`,
            padding: '0.45em 16px 0.5em 0',
            borderTop: '1px solid #36393b',
            fontSize: smallText,
            whiteSpace: 'nowrap',
          }}
        >
          <span>
            <span style={{ color: '#9ba1a4' }}>ELTELT P:MP</span>{' '}
            <span style={{ fontWeight: 600 }}>{formatElapsed(data.elapsed || 0)}</span>
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'baseline', gap: '0.45em', color: statusColor, fontWeight: 600 }}>
            <span style={{ width: '0.5em', height: '0.5em', background: statusColor }} />
            {statusLabel}
          </span>
        </div>

        {overlayError && (
          <div role="alert" style={{ position: 'absolute', left: 14, right: 30, bottom: 2, background: '#151617', color: '#ff8078', fontSize: '12px' }}>
            {overlayError}
          </div>
        )}

        <div
          title="Húzd a méretezéshez"
          onPointerDown={startResize}
          onPointerMove={resize}
          onPointerUp={endResize}
          onPointerCancel={endResize}
          style={{
            position: 'absolute',
            right: 0,
            bottom: 0,
            width: '28px',
            height: '28px',
            cursor: 'nwse-resize',
            WebkitAppRegion: 'no-drag',
            touchAction: 'none',
            background: 'linear-gradient(135deg, transparent 68%, #7d8387 68%)',
          }}
        />
      </div>
    </div>
  );
}

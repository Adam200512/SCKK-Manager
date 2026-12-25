import { useEffect, useRef, useState } from 'react';
import { CarTaxiFront, Minus, Plus, X } from 'lucide-react';
import mapUrl from '../assets/live-map.webp';
import TowTruckIcon from './TowTruckIcon.jsx';
import { Rank, Status } from './ui.jsx';

const MAX_ZOOM = 10;
const CLICK_TOLERANCE = 4; // képpont; ennél nagyobb elmozdulás már húzás

export function MemberIcon({ division, ...props }) {
  const Icon = division === 'VONTATÁS' ? TowTruckIcon : CarTaxiFront;
  return <Icon {...props} />;
}

export function MemberStatus({ status }) {
  return status === 'fuvarban' ? <Status tone="warn">Fuvarban</Status> : <Status tone="ok">Szabad</Status>;
}

function formatAge(seconds) {
  if (seconds === null || seconds === undefined) return 'nincs adat';
  if (seconds < 15) return 'most';
  if (seconds < 60) return `${seconds} mp-e`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} perce`;
  return `${Math.floor(seconds / 3600)} órája`;
}

function MemberCard({ member, onClose, style }) {
  return (
    <div
      role="dialog"
      aria-label={member.name}
      style={style}
      onPointerDown={(event) => event.stopPropagation()}
      className="absolute z-20 w-64 cursor-default rounded border border-edge bg-panel p-4 text-left"
    >
      <button type="button" aria-label="Bezárás" onClick={onClose} className="absolute right-2 top-2 p-1 text-muted hover:text-fg">
        <X size={14} />
      </button>
      <p className="truncate pr-6 font-display text-xl font-semibold">{member.name}</p>
      <div className="mt-1"><Rank rank={member.rank} /></div>
      <dl className="mt-3 space-y-1.5 border-t border-line pt-3 text-sm">
        <div className="flex justify-between gap-3">
          <dt className="text-muted">Állapot</dt>
          <dd><MemberStatus status={member.status} /></dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-muted">Jármű</dt>
          <dd className="min-w-0 text-right">
            {member.vehicle_name || 'nincs megadva'}
            {member.license_plate && <span className="block text-xs text-muted">{member.license_plate}</span>}
          </dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-muted">Helyzet</dt>
          <dd>{formatAge(member.position_age)}{member.source === 'manual' && ' (kézi)'}</dd>
        </div>
      </dl>
    </div>
  );
}

// members: x, y (0..1) a térképen. picking: a következő kattintás egy pontot jelöl ki.
export default function MemberMap({ members, selectedId, onSelect, focus, picking, onPick }) {
  const boxRef = useRef(null);
  const dragRef = useRef(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  // zoom: 1 = a teljes térkép látszik; cx, cy: a középpont a térképen
  const [view, setView] = useState({ zoom: 1, cx: 0.5, cy: 0.5 });
  const [seenFocus, setSeenFocus] = useState(focus);

  if (focus !== seenFocus) {
    setSeenFocus(focus);
    if (focus) setView((v) => ({ zoom: Math.max(v.zoom, 4), cx: focus.x, cy: focus.y }));
  }

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      setSize({ w: entry.contentRect.width, h: entry.contentRect.height });
    });
    observer.observe(boxRef.current);
    return () => observer.disconnect();
  }, []);

  const span = Math.min(size.w, size.h) * view.zoom; // a térkép oldala képpontban
  const limit = (value, box) => {
    const half = span ? box / 2 / span : 0.5;
    return half >= 0.5 ? 0.5 : Math.min(1 - half, Math.max(half, value));
  };
  const cx = limit(view.cx, size.w);
  const cy = limit(view.cy, size.h);
  const left = size.w / 2 - cx * span;
  const top = size.h / 2 - cy * span;

  const zoomAt = (factor, px, py) => {
    const zoom = Math.min(MAX_ZOOM, Math.max(1, view.zoom * factor));
    const nextSpan = (span / view.zoom) * zoom;
    // A mutató alatti térképpont a helyén marad
    setView({
      zoom,
      cx: (px - left) / span - (px - size.w / 2) / nextSpan,
      cy: (py - top) / span - (py - size.h / 2) / nextSpan,
    });
  };

  // A React görgetésfigyelője passzív, abból nem lehetne megállítani az oldal görgetését
  const wheelRef = useRef(null);
  useEffect(() => {
    wheelRef.current = (event) => {
      event.preventDefault();
      const rect = boxRef.current.getBoundingClientRect();
      zoomAt(event.deltaY < 0 ? 1.25 : 0.8, event.clientX - rect.left, event.clientY - rect.top);
    };
  });
  useEffect(() => {
    const box = boxRef.current;
    const onWheel = (event) => wheelRef.current(event);
    box.addEventListener('wheel', onWheel, { passive: false });
    return () => box.removeEventListener('wheel', onWheel);
  }, []);

  const onPointerDown = (event) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { x: event.clientX, y: event.clientY, cx, cy, moved: false };
  };
  const onPointerMove = (event) => {
    const drag = dragRef.current;
    if (!drag) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (Math.hypot(dx, dy) > CLICK_TOLERANCE) drag.moved = true;
    if (drag.moved) setView({ zoom: view.zoom, cx: drag.cx - dx / span, cy: drag.cy - dy / span });
  };
  const onPointerUp = (event) => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (!drag || drag.moved) return;
    if (!picking) {
      onSelect(null);
      return;
    }
    const rect = boxRef.current.getBoundingClientRect();
    const x = (event.clientX - rect.left - left) / span;
    const y = (event.clientY - rect.top - top) / span;
    if (x >= 0 && x <= 1 && y >= 0 && y <= 1) onPick(x, y);
  };

  const placed = members.filter((member) => member.x !== null && member.y !== null);
  const selected = placed.find((member) => member.user_id === selectedId);
  const at = (member) => ({ x: left + member.x * span, y: top + member.y * span });

  let cardStyle = null;
  if (selected) {
    const p = at(selected);
    cardStyle = {
      left: Math.max(8, Math.min(size.w - 264, p.x + 24 + 256 > size.w ? p.x - 280 : p.x + 24)),
      top: Math.max(8, Math.min(size.h - 220, p.y - 40)),
    };
  }

  return (
    <div
      ref={boxRef}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => { dragRef.current = null; }}
      className={`relative h-full w-full touch-none overflow-hidden rounded bg-ink ${picking ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'}`}
    >
      <img
        src={mapUrl}
        alt="San Andreas térképe"
        draggable={false}
        className="pointer-events-none absolute max-w-none opacity-70"
        style={{ left, top, width: span, height: span }}
      />

      {placed.map((member) => {
        const p = at(member);
        const active = member.user_id === selectedId;
        return (
          <button
            key={member.user_id}
            type="button"
            aria-label={`${member.name}, ${member.status}`}
            title={member.name}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={() => onSelect(active ? null : member.user_id)}
            style={{ left: p.x, top: p.y }}
            className={`absolute flex h-8 w-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 ${
              active ? 'z-10 border-ink outline outline-2 outline-fg' : 'border-ink'
            } ${member.division === 'VONTATÁS' ? 'bg-fg text-ink' : 'bg-brand text-white'} ${picking ? 'pointer-events-none' : ''}`}
          >
            <MemberIcon division={member.division} size={17} />
            <span className={`absolute -right-1 -top-1 h-3 w-3 rounded-full border-2 border-ink ${member.status === 'fuvarban' ? 'bg-warn' : 'bg-ok'}`} />
          </button>
        );
      })}

      {selected && <MemberCard member={selected} style={cardStyle} onClose={() => onSelect(null)} />}

      <div className="absolute bottom-3 right-3 flex flex-col gap-1" onPointerDown={(event) => event.stopPropagation()}>
        <button type="button" aria-label="Nagyítás" onClick={() => zoomAt(1.5, size.w / 2, size.h / 2)} className="btn btn-icon border border-edge bg-panel hover:bg-raised">
          <Plus size={16} />
        </button>
        <button type="button" aria-label="Kicsinyítés" onClick={() => zoomAt(1 / 1.5, size.w / 2, size.h / 2)} className="btn btn-icon border border-edge bg-panel hover:bg-raised">
          <Minus size={16} />
        </button>
      </div>
    </div>
  );
}

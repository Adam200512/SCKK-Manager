import { useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';

// Ékezet és kis-nagybetű nélkül hasonlít, így az „orult” is megtalálja az „Őrült” nevet
const plain = (text) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

// Kereshető lenyíló lista a tagokból. Olyan név is beírható, aki még nincs a tagok között.
export default function MemberPicker({ id, members, value, onChange }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(''); // csak gépelés közben szűr, megnyitáskor a teljes lista látszik
  const [active, setActive] = useState(0);
  const inputRef = useRef(null);
  const matches = members.filter((m) => plain(m.name).includes(plain(query.trim())));

  const show = () => { setQuery(''); setActive(0); setOpen(true); };
  const pick = (member) => { onChange(member.name); setOpen(false); };
  const move = (index) => {
    setActive(index);
    document.getElementById(`${id}-${index}`)?.scrollIntoView({ block: 'nearest' });
  };

  const handleKey = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) show();
      else if (matches.length) move((active + (e.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length);
    } else if (e.key === 'Enter' && open && matches[active]) {
      e.preventDefault();
      pick(matches[active]);
    } else if (e.key === 'Escape') setOpen(false);
  };

  return (
    <div className="relative">
      <input
        ref={inputRef}
        id={id}
        role="combobox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-activedescendant={open && matches[active] ? `${id}-${active}` : undefined}
        aria-autocomplete="list"
        autoComplete="off"
        required
        maxLength={100}
        placeholder="Válassz vagy keress a tagok között…"
        className="input pr-9"
        value={value}
        onChange={(e) => { onChange(e.target.value); setQuery(e.target.value); setActive(0); setOpen(true); }}
        onClick={() => { if (!open) show(); }}
        onKeyDown={handleKey}
        onBlur={() => setOpen(false)}
      />
      <ChevronDown size={16} className="pointer-events-none absolute right-3 top-2.5 text-muted" />
      {open && (
        <ul id={`${id}-list`} role="listbox" onMouseDown={(e) => e.preventDefault()}
          className="absolute inset-x-0 top-full z-20 mt-1 max-h-60 overflow-y-auto rounded border border-edge bg-raised py-1 text-sm">
          {matches.map((m, i) => (
            <li
              key={m.id}
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseEnter={() => setActive(i)}
              onClick={() => { pick(m); inputRef.current?.focus(); }}
              className={`flex cursor-pointer justify-between gap-3 px-3 py-1.5 ${i === active ? 'bg-panel' : ''}`}
            >
              <span className="truncate">{m.name}</span>
              <span className="shrink-0 text-muted">{m.rank}</span>
            </li>
          ))}
          {matches.length === 0 && <li className="px-3 py-1.5 text-muted">Nincs ilyen tag. A beírt név így is menthető.</li>}
        </ul>
      )}
    </div>
  );
}

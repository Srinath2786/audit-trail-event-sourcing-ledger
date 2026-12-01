import { useState } from 'react';
import { ChevronDown, ChevronRight, Thermometer, TriangleAlert } from 'lucide-react';
import { EVENT_LABEL, fmtDateTime } from '../lib/format.js';

export default function Timeline({ events }) {
  const [openId, setOpenId] = useState(null);
  return (
    <ol className="relative ml-2 border-l border-ink-600">
      {events.map((e) => {
        const spike = e.eventType === 'TEMPERATURE_SPIKE';
        const open = openId === e.eventId;
        return (
          <li key={e.eventId} className="mb-5 ml-5 last:mb-0">
            <span className={`absolute -left-[5px] mt-1.5 h-2.5 w-2.5 rounded-full ${spike ? 'bg-red-500' : 'bg-accent'}`} />
            <button className="flex w-full items-start justify-between gap-3 text-left" onClick={() => setOpenId(open ? null : e.eventId)} aria-expanded={open}>
              <div>
                <p className={`flex items-center gap-1.5 text-sm font-medium ${spike ? 'text-red-300' : 'text-white'}`}>
                  {spike && <TriangleAlert className="h-4 w-4" />}
                  {e.eventType === 'TEMPERATURE_RECORDED' && <Thermometer className="h-4 w-4 text-slate-400" />}
                  {EVENT_LABEL[e.eventType] || e.eventType}
                </p>
                <p className="mt-0.5 text-xs text-slate-400">{fmtDateTime(e.timestamp)} · by {e.actor?.name || 'unknown'}</p>
                <Summary event={e} />
              </div>
              <span className="flex shrink-0 items-center gap-1 font-mono text-xs text-slate-500">
                v{e.version} {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
              </span>
            </button>
            {open && (
              <div className="mt-2 space-y-2 rounded-md border border-ink-700 bg-ink-950 p-3 font-mono text-xs text-slate-300">
                <pre className="overflow-x-auto whitespace-pre-wrap">{JSON.stringify(e.payload, null, 2)}</pre>
                <p className="break-all text-slate-500">hash {e.hash.slice(0, 20)}… ← prev {e.prevHash.slice(0, 12)}…</p>
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}

function Summary({ event: { eventType, payload: p } }) {
  const text = {
    CONTAINER_CREATED: `${p.containerId}: ${p.origin} → ${p.destination}`,
    LOADED_ON_SHIP: p.vessel,
    LOCATION_UPDATED: p.location,
    TEMPERATURE_RECORDED: `${p.temperature} °C`,
    TEMPERATURE_SPIKE: `${p.temperature} °C (${p.breach === 'HIGH' ? 'above' : 'below'} ${p.breach === 'HIGH' ? p.maxTemp : p.minTemp} °C limit)`,
    ARRIVED_AT_PORT: p.port,
    DELIVERY_COMPLETED: `Received by ${p.receivedBy}`,
    NOTE_ADDED: p.note,
  }[eventType];
  return text ? <p className="mt-1 text-sm text-slate-300">{text}</p> : null;
}

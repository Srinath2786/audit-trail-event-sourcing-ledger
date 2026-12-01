import { useEffect, useState } from 'react';
import { Clock } from 'lucide-react';
import { get, errorMessage } from '../lib/api.js';
import { EVENT_LABEL, fmtDateTime } from '../lib/format.js';
import { StatusBadge } from './ui.jsx';

const rows = (s) => [
  ['Status', <StatusBadge key="s" status={s.status} />],
  ['Location', s.currentLocation],
  ['Vessel', s.vessel || '—'],
  ['Last temperature', s.lastTemperature == null ? '—' : `${s.lastTemperature} °C`],
  ['Temperature spikes', s.spikeCount],
  ['Version', `v${s.version}`],
];

export default function TimeTravel({ id, history }) {
  const [idx, setIdx] = useState(history.length - 1);
  const [serverResult, setServerResult] = useState(null);
  const [error, setError] = useState(null);
  const step = history[idx];

  // Ask the server to reconstruct the state at this moment, to prove the slider matches a real replay.
  useEffect(() => {
    let cancelled = false;
    const t = setTimeout(async () => {
      try {
        const r = await get(`/shipments/${id}/state`, { at: step.timestamp });
        if (!cancelled) { setServerResult(r); setError(null); }
      } catch (e) { if (!cancelled) setError(errorMessage(e)); }
    }, 250);
    return () => { cancelled = true; clearTimeout(t); };
  }, [id, step.timestamp]);

  const matches = serverResult?.state && serverResult.state.version === step.state.version;

  return (
    <div className="space-y-4">
      <div className="card p-5">
        <div className="mb-3 flex items-center justify-between gap-3">
          <p className="flex items-center gap-2 text-sm font-medium text-white"><Clock className="h-4 w-4 text-accent-soft" /> {fmtDateTime(step.timestamp)}</p>
          <p className="text-sm text-slate-400">{EVENT_LABEL[step.eventType]} · event {idx + 1} of {history.length}</p>
        </div>
        <input type="range" min={0} max={history.length - 1} value={idx} onChange={(e) => setIdx(Number(e.target.value))}
          className="w-full accent-blue-500" aria-label="Rewind through shipment history" />
        <div className="mt-1 flex justify-between text-xs text-slate-500">
          <span>{fmtDateTime(history[0].timestamp)}</span><span>Now</span>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="card divide-y divide-ink-800">
          {rows(step.state).map(([k, v]) => (
            <div key={k} className="flex items-center justify-between px-4 py-3 text-sm"><span className="text-slate-400">{k}</span><span className="text-right text-white">{v}</span></div>
          ))}
        </div>
        <div className="card p-4">
          <p className="mb-3 text-sm font-medium text-white">How the status changed</p>
          <ol className="space-y-1.5">
            {history.map((h, i) => (
              <li key={h.version}>
                <button onClick={() => setIdx(i)} className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-sm transition-colors ${i === idx ? 'bg-ink-700 text-white' : i > idx ? 'text-slate-600 hover:bg-ink-800' : 'text-slate-300 hover:bg-ink-800'}`}>
                  <span>{EVENT_LABEL[h.eventType]}</span><span className="font-mono text-xs">v{h.version}</span>
                </button>
              </li>
            ))}
          </ol>
        </div>
      </div>

      <p className={`text-sm ${error ? 'text-red-300' : matches ? 'text-emerald-300' : 'text-slate-500'}`} role="status">
        {error || (matches
          ? `Server replay at this timestamp returned the same state (${serverResult.eventsApplied} of ${serverResult.totalEvents} events applied).`
          : 'Checking against a server-side replay…')}
      </p>
    </div>
  );
}

import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ShieldCheck, ShieldAlert } from 'lucide-react';
import { get, errorMessage } from '../lib/api.js';
import { useFetch } from '../lib/useFetch.js';
import { useAuth } from '../lib/auth.jsx';
import { fmtDateTime } from '../lib/format.js';
import { Empty, ErrorBox, Loading, StatusBadge } from '../components/ui.jsx';
import Timeline from '../components/Timeline.jsx';
import TimeTravel from '../components/TimeTravel.jsx';
import TemperatureChart from '../components/TemperatureChart.jsx';
import CommandForm from '../components/CommandForm.jsx';

export default function ShipmentDetail() {
  const { id } = useParams();
  const { canWrite } = useAuth();
  const [tab, setTab] = useState('timeline');
  const [integrity, setIntegrity] = useState(null);

  const { data, loading, error, reload } = useFetch(async () => {
    const [shipment, events, history, temps] = await Promise.all([
      get(`/shipments/${id}`), get(`/shipments/${id}/events`), get(`/shipments/${id}/history`), get(`/shipments/${id}/temperatures`),
    ]);
    return { shipment, events, history, temps };
  }, [id]);

  const verify = async () => {
    try { setIntegrity(await get(`/shipments/${id}/verify`)); } catch (e) { setIntegrity({ error: errorMessage(e) }); }
  };

  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;
  const { shipment: s, events, history, temps } = data;

  const tabs = [['timeline', 'Timeline'], ['temperature', 'Temperature'], ['travel', 'Time travel'], ...(canWrite ? [['actions', 'Record event']] : [])];
  const facts = [
    ['Route', `${s.origin} → ${s.destination}`],
    ['Current location', s.currentLocation],
    ['Vessel', s.vessel || '—'],
    ['Safe range', `${s.minTemp} to ${s.maxTemp} °C`],
    ['Events recorded', events.length],
    ['Created', fmtDateTime(s.createdAt)],
  ];

  return (
    <>
      <Link to="/shipments" className="mb-4 inline-flex items-center gap-1.5 text-sm text-slate-400 hover:text-white"><ArrowLeft className="h-4 w-4" /> Shipments</Link>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex flex-wrap items-center gap-3 font-mono text-xl font-semibold text-white">{s.containerId} <StatusBadge status={s.status} /></h1>
          {s.description && <p className="mt-1 text-sm text-slate-400">{s.description}</p>}
        </div>
        <div className="flex items-center gap-3">
          <span className="font-mono text-xs text-slate-500">version {s.version}</span>
          <button className="btn-ghost" onClick={verify}>Verify history</button>
        </div>
      </div>

      {integrity && (
        <p role="status" className={`mb-4 flex items-start gap-2 rounded-md border px-3 py-2 text-sm ${integrity.error ? 'border-red-900 text-red-300' : integrity.valid ? 'border-emerald-900 text-emerald-300' : 'border-red-900 bg-red-950/40 text-red-300'}`}>
          {integrity.valid ? <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" /> : <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />}
          {integrity.error || (integrity.valid
            ? `All ${integrity.eventsChecked} events match their hashes. No sign of tampering.`
            : `History was altered at version ${integrity.brokenAtVersion}: ${integrity.reason}.`)}
        </p>
      )}

      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-3">
        {facts.map(([k, v]) => <div key={k} className="card px-4 py-3"><p className="text-xs text-slate-400">{k}</p><p className="mt-1 truncate text-sm font-medium text-white">{v}</p></div>)}
      </div>

      <div className="mb-4 flex gap-1 overflow-x-auto border-b border-ink-700" role="tablist">
        {tabs.map(([k, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
            className={`whitespace-nowrap border-b-2 px-4 py-2.5 text-sm transition-colors ${tab === k ? 'border-accent text-white' : 'border-transparent text-slate-400 hover:text-slate-200'}`}>{label}</button>
        ))}
      </div>

      {tab === 'timeline' && <div className="card p-5"><Timeline events={events} /></div>}
      {tab === 'temperature' && (temps.stats
        ? <TemperatureChart data={temps} />
        : <Empty title="No temperature readings yet" hint="Record a temperature from the “Record event” tab to see the chart." />)}
      {tab === 'travel' && <TimeTravel key={history.length} id={id} history={history} />}
      {tab === 'actions' && canWrite && <CommandForm shipment={s} onDone={reload} />}
    </>
  );
}

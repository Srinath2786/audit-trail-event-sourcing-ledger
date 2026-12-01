import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Plus, Search, TriangleAlert, X } from 'lucide-react';
import { get, post, errorMessage, uuid } from '../lib/api.js';
import { useFetch } from '../lib/useFetch.js';
import { useAuth } from '../lib/auth.jsx';
import { STATUS_LABEL, fmtDateTime } from '../lib/format.js';
import { Empty, ErrorBox, Field, FormError, Loading, PageHeader, StatusBadge } from '../components/ui.jsx';

export default function Shipments() {
  const { canWrite } = useAuth();
  const [filters, setFilters] = useState({ q: '', status: '', page: 1 });
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const params = { q: filters.q || undefined, status: filters.status || undefined, page: filters.page, limit: 10 };
  const { data, loading, error, reload } = useFetch(() => get('/shipments', params), [filters.q, filters.status, filters.page]);

  const search = (e) => { e.preventDefault(); setFilters({ ...filters, q: query.trim(), page: 1 }); };

  return (
    <>
      <PageHeader title="Shipments" subtitle="Current state of every container, built from its events">
        {canWrite && <button className="btn-primary" onClick={() => setCreating(true)}><Plus className="h-4 w-4" /> New shipment</button>}
      </PageHeader>

      <form onSubmit={search} className="mb-4 flex flex-wrap gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
          <input className="input pl-9" placeholder="Search container, route or location" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search shipments" />
        </div>
        <select className="input w-auto" value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value, page: 1 })} aria-label="Filter by status">
          <option value="">All statuses</option>
          {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <button className="btn-ghost">Search</button>
      </form>

      {loading ? <Loading /> : error ? <ErrorBox message={error} onRetry={reload} /> : !data.items.length ? (
        <Empty title={filters.q || filters.status ? 'No shipments match your filters' : 'No shipments yet'}
          hint={filters.q || filters.status ? 'Try a different search or clear the status filter.' : canWrite ? 'Create the first shipment to start its event history.' : 'An operator needs to create a shipment first.'} />
      ) : (
        <>
          <div className="card overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="border-b border-ink-700 text-xs text-slate-400">
                <tr>{['Container', 'Route', 'Location', 'Status', 'Updated'].map((h) => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}</tr>
              </thead>
              <tbody>
                {data.items.map((s) => (
                  <tr key={s.aggregateId} className="border-b border-ink-800 last:border-0 hover:bg-ink-800/60">
                    <td className="px-4 py-3">
                      <Link to={`/shipments/${s.aggregateId}`} className="font-mono text-accent-soft hover:underline">{s.containerId}</Link>
                      {s.spikeCount > 0 && <TriangleAlert className="ml-2 inline h-4 w-4 text-red-400" aria-label="Temperature alert" />}
                    </td>
                    <td className="px-4 py-3 text-slate-300">{s.origin} → {s.destination}</td>
                    <td className="px-4 py-3 text-slate-300">{s.currentLocation}</td>
                    <td className="px-4 py-3"><StatusBadge status={s.status} /></td>
                    <td className="px-4 py-3 text-slate-400">{fmtDateTime(s.updatedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex items-center justify-between text-sm text-slate-400">
            <span>{data.total} shipment{data.total === 1 ? '' : 's'}</span>
            <div className="flex items-center gap-2">
              <button className="btn-ghost" disabled={data.page <= 1} onClick={() => setFilters({ ...filters, page: data.page - 1 })}>Previous</button>
              <span>Page {data.page} of {data.pages}</span>
              <button className="btn-ghost" disabled={data.page >= data.pages} onClick={() => setFilters({ ...filters, page: data.page + 1 })}>Next</button>
            </div>
          </div>
        </>
      )}
      {creating && <CreateDialog onClose={() => setCreating(false)} />}
    </>
  );
}

function CreateDialog({ onClose }) {
  const navigate = useNavigate();
  const [f, setF] = useState({ origin: '', destination: '', description: '', minTemp: '2', maxTemp: '8' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      const body = { origin: f.origin, destination: f.destination, minTemp: Number(f.minTemp), maxTemp: Number(f.maxTemp) };
      if (f.description.trim()) body.description = f.description;
      const res = await post('/shipments', body, { 'Idempotency-Key': uuid() });
      navigate(`/shipments/${res.event.aggregateId}`);
    } catch (err) { setError(errorMessage(err)); setBusy(false); }
  };

  return (
    <div className="fixed inset-0 z-20 flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" aria-label="New shipment">
      <form onSubmit={submit} className="card w-full max-w-md space-y-4 p-5">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold text-white">New shipment</h2>
          <button type="button" className="text-slate-400 hover:text-white" onClick={onClose} aria-label="Close"><X className="h-4 w-4" /></button>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Origin"><input className="input" required minLength={2} value={f.origin} onChange={set('origin')} /></Field>
          <Field label="Destination"><input className="input" required minLength={2} value={f.destination} onChange={set('destination')} /></Field>
        </div>
        <Field label="Contents (optional)"><input className="input" maxLength={300} value={f.description} onChange={set('description')} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Min safe temp (°C)"><input className="input" type="number" step="any" required value={f.minTemp} onChange={set('minTemp')} /></Field>
          <Field label="Max safe temp (°C)"><input className="input" type="number" step="any" required value={f.maxTemp} onChange={set('maxTemp')} /></Field>
        </div>
        <FormError message={error} />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={busy}>{busy ? 'Creating…' : 'Create shipment'}</button>
        </div>
      </form>
    </div>
  );
}

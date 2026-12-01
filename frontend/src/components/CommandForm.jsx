import { useState } from 'react';
import { post, errorMessage, uuid } from '../lib/api.js';
import { Field, FormError } from './ui.jsx';

const COMMANDS = {
  LOAD_ON_SHIP: { label: 'Load on ship', fields: [['vessel', 'Vessel name', 'text']] },
  UPDATE_LOCATION: { label: 'Update location', fields: [['location', 'Current location', 'text']] },
  RECORD_TEMPERATURE: { label: 'Record temperature', fields: [['temperature', 'Temperature (°C)', 'number'], ['sensorId', 'Sensor ID (optional)', 'text']] },
  ARRIVE_AT_PORT: { label: 'Arrive at port', fields: [['port', 'Port', 'text']] },
  COMPLETE_DELIVERY: { label: 'Complete delivery', fields: [['receivedBy', 'Received by', 'text']] },
  ADD_NOTE: { label: 'Add note', fields: [['note', 'Note', 'text']] },
};

export default function CommandForm({ shipment, onDone }) {
  const [type, setType] = useState('LOAD_ON_SHIP');
  const [values, setValues] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [conflict, setConflict] = useState(false);
  const def = COMMANDS[type];

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setError(null); setConflict(false);
    const payload = {};
    def.fields.forEach(([k, , kind]) => {
      const v = values[k];
      if (v === undefined || v === '') return;
      payload[k] = kind === 'number' ? Number(v) : v;
    });
    try {
      await post(`/shipments/${shipment.aggregateId}/commands`, { type, expectedVersion: shipment.version, payload }, { 'Idempotency-Key': uuid() });
      setValues({});
      await onDone();
    } catch (err) {
      setError(errorMessage(err));
      if (err.response?.status === 409) { setConflict(true); await onDone(); }
    } finally { setBusy(false); }
  };

  return (
    <form onSubmit={submit} className="card max-w-xl space-y-4 p-5">
      <p className="text-sm text-slate-400">Each action appends a new event at version {shipment.version + 1}. Past events are never edited.</p>
      <Field label="Action">
        <select className="input" value={type} onChange={(e) => { setType(e.target.value); setValues({}); setError(null); }}>
          {Object.entries(COMMANDS).map(([k, c]) => <option key={k} value={k}>{c.label}</option>)}
        </select>
      </Field>
      {def.fields.map(([k, label, kind]) => (
        <Field key={k} label={label}>
          <input className="input" type={kind} step={kind === 'number' ? 'any' : undefined} value={values[k] ?? ''}
            required={!label.includes('optional')} onChange={(e) => setValues({ ...values, [k]: e.target.value })} />
        </Field>
      ))}
      <FormError message={error} />
      {conflict && <p className="text-sm text-amber-300">Someone else updated this shipment first. The page now shows the latest version, so review it and submit again.</p>}
      <button className="btn-primary" disabled={busy}>{busy ? 'Saving…' : def.label}</button>
    </form>
  );
}

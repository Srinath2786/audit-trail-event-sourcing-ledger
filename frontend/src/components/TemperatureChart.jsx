import { CartesianGrid, Line, LineChart, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { fmtDateTime } from '../lib/format.js';

export default function TemperatureChart({ data }) {
  const { thresholds, readings, stats } = data;
  const rows = readings.map((r) => ({ ...r, label: new Date(r.timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) }));
  const temps = readings.map((r) => r.temperature).concat([thresholds.min, thresholds.max]);
  const pad = 2;
  const domain = [Math.floor(Math.min(...temps) - pad), Math.ceil(Math.max(...temps) + pad)];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[['Readings', stats.count], ['Lowest', `${stats.min} °C`], ['Highest', `${stats.max} °C`], ['Spikes', stats.spikes]].map(([k, v]) => (
          <div key={k} className="card px-4 py-3"><p className="text-xs text-slate-400">{k}</p><p className="mt-1 text-lg font-semibold text-white">{v}</p></div>
        ))}
      </div>
      <div className="card p-4">
        <p className="mb-3 text-sm text-slate-400">Safe range {thresholds.min} to {thresholds.max} °C</p>
        <div className="h-72">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={rows} margin={{ top: 8, right: 16, bottom: 0, left: -8 }}>
              <CartesianGrid stroke="#182741" vertical={false} />
              <ReferenceArea y1={thresholds.min} y2={thresholds.max} fill="#22c55e" fillOpacity={0.07} />
              <ReferenceLine y={thresholds.max} stroke="#ef4444" strokeDasharray="4 4" />
              <ReferenceLine y={thresholds.min} stroke="#ef4444" strokeDasharray="4 4" />
              <XAxis dataKey="label" stroke="#64748b" fontSize={12} tickLine={false} />
              <YAxis stroke="#64748b" fontSize={12} tickLine={false} domain={domain} unit="°" />
              <Tooltip
                contentStyle={{ background: '#0b1424', border: '1px solid #24365a', borderRadius: 8 }}
                labelFormatter={(_, p) => (p?.[0] ? fmtDateTime(p[0].payload.timestamp) : '')}
                formatter={(v) => [`${v} °C`, 'Temperature']}
              />
              <Line type="monotone" dataKey="temperature" stroke="#3b82f6" strokeWidth={2} isAnimationActive={false}
                dot={({ cx, cy, payload, index }) => (
                  <circle key={index} cx={cx} cy={cy} r={payload.spike ? 5 : 3.5} fill={payload.spike ? '#ef4444' : '#3b82f6'} stroke="#0b1424" strokeWidth={1.5} />
                )} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>
      <div className="card overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-ink-700 text-xs text-slate-400"><tr><th className="px-4 py-2.5 font-medium">Time</th><th className="px-4 py-2.5 font-medium">Event</th><th className="px-4 py-2.5 font-medium">Sensor</th><th className="px-4 py-2.5 font-medium">Reading</th></tr></thead>
          <tbody>
            {readings.map((r) => (
              <tr key={r.version} className="border-b border-ink-800 last:border-0">
                <td className="px-4 py-2.5 text-slate-300">{fmtDateTime(r.timestamp)}</td>
                <td className="px-4 py-2.5 font-mono text-xs text-slate-400">v{r.version}</td>
                <td className="px-4 py-2.5 text-slate-400">{r.sensorId || '—'}</td>
                <td className={`px-4 py-2.5 font-medium ${r.spike ? 'text-red-300' : 'text-white'}`}>{r.temperature} °C{r.spike && ` · ${r.breach === 'HIGH' ? 'too warm' : 'too cold'}`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

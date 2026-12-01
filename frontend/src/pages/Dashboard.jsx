import { Link } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { get } from '../lib/api.js';
import { useFetch } from '../lib/useFetch.js';
import { EVENT_LABEL, STATUS_COLOR, STATUS_LABEL, fmtDateTime, fmtShortDay } from '../lib/format.js';
import { Empty, ErrorBox, Loading, PageHeader } from '../components/ui.jsx';

const tip = { contentStyle: { background: '#0b1424', border: '1px solid #24365a', borderRadius: 8 }, cursor: { fill: '#182741' } };

export default function Dashboard() {
  const { data, loading, error, reload } = useFetch(() => get('/analytics/summary'), []);
  if (loading) return <Loading />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;

  const sc = data.statusCounts;
  const stats = [
    ['Total shipments', data.totalShipments],
    ['In transit', sc.IN_TRANSIT],
    ['At port', sc.AT_PORT],
    ['Delivered', sc.DELIVERED],
    ['Shipments with temperature alerts', data.temperatureAlerts.shipmentsAffected],
  ];
  const pie = Object.entries(sc).filter(([, n]) => n > 0).map(([k, n]) => ({ name: STATUS_LABEL[k], key: k, value: n }));
  const days = data.eventsPerDay.map((d) => ({ ...d, label: fmtShortDay(d.date) }));

  if (!data.totalShipments) {
    return (
      <>
        <PageHeader title="Overview" />
        <Empty title="No shipments yet" hint="Create a shipment to start recording events. Charts will fill in as events arrive.">
          <Link to="/shipments" className="btn-primary mt-2">Go to shipments</Link>
        </Empty>
      </>
    );
  }

  return (
    <>
      <PageHeader title="Overview" subtitle="Live figures from the event store and read model" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {stats.map(([k, v], i) => (
          <div key={k} className={`card px-4 py-3 ${i === 4 && v > 0 ? 'border-red-900' : ''}`}>
            <p className="text-xs text-slate-400">{k}</p>
            <p className={`mt-1 text-2xl font-semibold ${i === 4 && v > 0 ? 'text-red-300' : 'text-white'}`}>{v}</p>
          </div>
        ))}
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-5">
        <div className="card p-4 lg:col-span-3">
          <p className="mb-3 text-sm font-medium text-white">Events per day, last 14 days</p>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={days} margin={{ left: -20, right: 8 }}>
                <CartesianGrid stroke="#182741" vertical={false} />
                <XAxis dataKey="label" stroke="#64748b" fontSize={11} tickLine={false} interval="preserveStartEnd" />
                <YAxis stroke="#64748b" fontSize={11} tickLine={false} allowDecimals={false} />
                <Tooltip {...tip} formatter={(v) => [v, 'Events']} />
                <Bar dataKey="count" fill="#3b82f6" radius={[3, 3, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div className="card p-4 lg:col-span-2">
          <p className="mb-3 text-sm font-medium text-white">Shipments by status</p>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={pie} dataKey="value" nameKey="name" innerRadius={55} outerRadius={85} paddingAngle={2} stroke="none" isAnimationActive={false}>
                  {pie.map((p) => <Cell key={p.key} fill={STATUS_COLOR[p.key]} />)}
                </Pie>
                <Tooltip {...tip} />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <ul className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs text-slate-300">
            {pie.map((p) => <li key={p.key} className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: STATUS_COLOR[p.key] }} />{p.name} · {p.value}</li>)}
          </ul>
        </div>
      </div>

      <div className="card mt-4 p-4">
        <p className="mb-3 text-sm font-medium text-white">Latest events across all shipments</p>
        <ul className="divide-y divide-ink-800">
          {data.recentEvents.map((e) => (
            <li key={e.eventId}>
              <Link to={`/shipments/${e.aggregateId}`} className="flex items-center justify-between gap-3 py-2.5 text-sm hover:text-white">
                <span className={e.eventType === 'TEMPERATURE_SPIKE' ? 'text-red-300' : 'text-slate-200'}>{EVENT_LABEL[e.eventType]}</span>
                <span className="text-xs text-slate-500">{e.actor.name} · {fmtDateTime(e.timestamp)}</span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}

import { useState } from 'react';
import { get, patch, errorMessage } from '../lib/api.js';
import { useFetch } from '../lib/useFetch.js';
import { useAuth } from '../lib/auth.jsx';
import { fmtDate } from '../lib/format.js';
import { ErrorBox, FormError, Loading, PageHeader } from '../components/ui.jsx';

export default function Users() {
  const { user: me } = useAuth();
  const { data, loading, error, reload } = useFetch(() => get('/users'), []);
  const [err, setErr] = useState(null);

  const setRole = async (id, role) => {
    setErr(null);
    try { await patch(`/users/${id}/role`, { role }); await reload(); } catch (e) { setErr(errorMessage(e)); }
  };

  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;

  return (
    <>
      <PageHeader title="Users" subtitle="Viewers can read, operators can record events, admins manage users" />
      <FormError message={err} />
      <div className="card mt-3 overflow-x-auto">
        <table className="w-full min-w-[520px] text-left text-sm">
          <thead className="border-b border-ink-700 text-xs text-slate-400"><tr>{['Name', 'Email', 'Joined', 'Role'].map((h) => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}</tr></thead>
          <tbody>
            {data.map((u) => (
              <tr key={u.id} className="border-b border-ink-800 last:border-0">
                <td className="px-4 py-3 text-white">{u.name}{u.id === me.id && <span className="ml-2 text-xs text-slate-500">you</span>}</td>
                <td className="px-4 py-3 text-slate-300">{u.email}</td>
                <td className="px-4 py-3 text-slate-400">{fmtDate(u.createdAt)}</td>
                <td className="px-4 py-3">
                  <select className="input w-auto py-1" value={u.role} disabled={u.id === me.id} onChange={(e) => setRole(u.id, e.target.value)} aria-label={`Role for ${u.name}`}>
                    {['VIEWER', 'OPERATOR', 'ADMIN'].map((r) => <option key={r}>{r}</option>)}
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

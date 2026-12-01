import { useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { LayoutDashboard, LogOut, Menu, Package, ScrollText, Users, X } from 'lucide-react';
import { useAuth } from '../lib/auth.jsx';
import { API_URL } from '../lib/api.js';

const linkCls = ({ isActive }) =>
  `flex items-center gap-2.5 rounded-md px-3 py-2 text-sm transition-colors ${isActive ? 'bg-ink-700 text-white' : 'text-slate-400 hover:bg-ink-800 hover:text-slate-200'}`;

export default function Layout() {
  const { user, logout, isAdmin } = useAuth();
  const [open, setOpen] = useState(false);

  const nav = (
    <nav className="flex flex-1 flex-col gap-1" onClick={() => setOpen(false)}>
      <NavLink to="/" end className={linkCls}><LayoutDashboard className="h-4 w-4" /> Overview</NavLink>
      <NavLink to="/shipments" className={linkCls}><Package className="h-4 w-4" /> Shipments</NavLink>
      {isAdmin && <NavLink to="/users" className={linkCls}><Users className="h-4 w-4" /> Users</NavLink>}
      <a href={`${API_URL}/docs`} target="_blank" rel="noreferrer" className="mt-1 flex items-center gap-2.5 rounded-md px-3 py-2 text-sm text-slate-400 hover:bg-ink-800 hover:text-slate-200">
        <ScrollText className="h-4 w-4" /> API docs
      </a>
    </nav>
  );

  const account = (
    <div className="border-t border-ink-700 pt-4">
      <p className="truncate text-sm font-medium text-white">{user.name}</p>
      <p className="mb-3 truncate text-xs text-slate-500">{user.email} · {user.role.toLowerCase()}</p>
      <button className="btn-ghost w-full" onClick={logout}><LogOut className="h-4 w-4" /> Sign out</button>
    </div>
  );

  return (
    <div className="min-h-screen lg:flex">
      <aside className="hidden w-60 shrink-0 flex-col gap-6 border-r border-ink-700 bg-ink-900 p-4 lg:flex">
        <Brand />
        {nav}
        {account}
      </aside>

      <header className="flex items-center justify-between border-b border-ink-700 bg-ink-900 px-4 py-3 lg:hidden">
        <Brand />
        <button aria-label="Toggle menu" className="btn-ghost px-2" onClick={() => setOpen(!open)}>
          {open ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
        </button>
      </header>
      {open && <div className="flex flex-col gap-4 border-b border-ink-700 bg-ink-900 p-4 lg:hidden">{nav}{account}</div>}

      <main className="min-w-0 flex-1 p-4 sm:p-6 lg:p-8"><div className="mx-auto max-w-6xl"><Outlet /></div></main>
    </div>
  );
}

export const Brand = () => (
  <div className="flex items-center gap-2.5">
    <span className="flex h-7 w-7 items-center justify-center rounded-md bg-accent"><ScrollText className="h-4 w-4 text-white" /></span>
    <span className="font-semibold tracking-tight text-white">Audit Trail</span>
  </div>
);

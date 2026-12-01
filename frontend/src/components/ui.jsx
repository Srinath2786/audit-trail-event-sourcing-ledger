import { AlertTriangle, Inbox, Loader2 } from 'lucide-react';
import { STATUS_COLOR, STATUS_LABEL } from '../lib/format.js';

export const Loading = ({ label = 'Loading…' }) => (
  <div className="flex items-center justify-center gap-2 py-16 text-sm text-slate-400" role="status">
    <Loader2 className="h-4 w-4 animate-spin" /> {label}
  </div>
);

export const ErrorBox = ({ message, onRetry }) => (
  <div className="card flex flex-col items-center gap-3 px-6 py-10 text-center" role="alert">
    <AlertTriangle className="h-6 w-6 text-amber-400" />
    <p className="max-w-md text-sm text-slate-300">{message}</p>
    {onRetry && <button className="btn-ghost" onClick={onRetry}>Try again</button>}
  </div>
);

export const Empty = ({ title, hint, children }) => (
  <div className="card flex flex-col items-center gap-2 px-6 py-12 text-center">
    <Inbox className="h-6 w-6 text-slate-500" />
    <p className="text-sm font-medium text-slate-200">{title}</p>
    {hint && <p className="max-w-sm text-sm text-slate-400">{hint}</p>}
    {children}
  </div>
);

export const StatusBadge = ({ status }) => (
  <span className="inline-flex items-center gap-1.5 rounded-full border border-ink-600 px-2.5 py-0.5 text-xs font-medium text-slate-200">
    <span className="h-1.5 w-1.5 rounded-full" style={{ background: STATUS_COLOR[status] }} />
    {STATUS_LABEL[status] || status}
  </span>
);

export const PageHeader = ({ title, subtitle, children }) => (
  <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
    <div>
      <h1 className="text-xl font-semibold text-white">{title}</h1>
      {subtitle && <p className="mt-1 text-sm text-slate-400">{subtitle}</p>}
    </div>
    <div className="flex gap-2">{children}</div>
  </div>
);

export const Field = ({ label, children }) => (
  <label className="block"><span className="label">{label}</span>{children}</label>
);

export const FormError = ({ message }) => (message
  ? <p className="rounded-md border border-red-900 bg-red-950/50 px-3 py-2 text-sm text-red-300" role="alert">{message}</p>
  : null);

import { Link } from 'react-router-dom';

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 p-6 text-center">
      <p className="font-mono text-sm text-slate-500">404</p>
      <h1 className="text-xl font-semibold text-white">This page doesn’t exist</h1>
      <Link to="/" className="btn-primary">Go to overview</Link>
    </div>
  );
}

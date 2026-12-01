import axios from 'axios';

export const TOKEN_KEY = 'audit-trail-token';

// VITE_API_URL may or may not end with a slash. The long timeout covers Render's free-tier cold start (~30-50 s).
export const API_URL = (import.meta.env.VITE_API_URL || '/api').replace(/\/+$/, '');

const api = axios.create({ baseURL: API_URL, timeout: 60000 });

// crypto.randomUUID only exists in secure contexts (https / localhost); fall back for plain-http previews.
export const uuid = () => (typeof crypto !== 'undefined' && crypto.randomUUID
  ? crypto.randomUUID()
  : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 3) | 8).toString(16);
  }));

api.interceptors.request.use((config) => {
  const token = localStorage.getItem(TOKEN_KEY);
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use(
  (res) => res,
  (err) => {
    const url = err.config?.url || '';
    if (err.response?.status === 401 && !url.includes('/auth/login') && !url.includes('/auth/register')) {
      localStorage.removeItem(TOKEN_KEY);
      if (!window.location.pathname.startsWith('/login')) window.location.assign('/login');
    }
    return Promise.reject(err);
  },
);

export const errorMessage = (err) => {
  const e = err?.response?.data?.error;
  if (e?.details?.length && e.code === 'VALIDATION_ERROR') return e.details.map((d) => `${d.path}: ${d.message}`).join('; ');
  if (e?.message) return e.message;
  if (err?.code === 'ECONNABORTED') return 'The server took too long to respond. It may be waking up, so try again in a moment.';
  if (err?.message === 'Network Error') return 'Cannot reach the server. Check your connection and try again.';
  if (err?.response?.status === 429) return 'Too many requests. Wait a moment and try again.';
  return 'Something went wrong. Please try again.';
};

export const get = (url, params) => api.get(url, { params }).then((r) => r.data.data);
export const post = (url, body, headers) => api.post(url, body, { headers }).then((r) => r.data.data);
export const patch = (url, body) => api.patch(url, body).then((r) => r.data.data);
export default api;

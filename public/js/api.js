// JSON calls to the server. Writes run one at a time so the first one can
// create the (anonymous) account and the rest reuse its session.
export async function api(method, url, body) {
  const res = await fetch(url, {
    method,
    credentials: 'same-origin',
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error || `Request failed (${res.status})`);
  return data;
}

let chain = Promise.resolve();
export function write(method, url, body) {
  const p = chain.then(() => api(method, url, body));
  chain = p.catch(() => {});
  return p;
}

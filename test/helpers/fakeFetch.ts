export type Handler = (req: Request) => Response | Promise<Response>;

export interface FakeFetch {
  (input: string | URL | Request, init?: RequestInit): Promise<Response>;
  calls: string[];
  requests: Request[];
  readonly lastRequest: Request;
}

/** fetch() over a route table keyed by "METHOD url". Unknown routes return 599. */
export function fakeFetch(routes: Record<string, Handler>): FakeFetch {
  const f = (async (input: string | URL | Request, init?: RequestInit) => {
    const req = new Request(input, init);
    const key = `${req.method} ${req.url}`;
    f.calls.push(key);
    f.requests.push(req);
    const h = routes[key];
    return h ? h(req) : new Response(`no route: ${key}`, { status: 599 });
  }) as FakeFetch;
  f.calls = [];
  f.requests = [];
  Object.defineProperty(f, "lastRequest", { get: () => f.requests[f.requests.length - 1] });
  return f;
}

export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

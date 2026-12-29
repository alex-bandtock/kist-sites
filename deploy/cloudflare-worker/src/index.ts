export interface Env {
  CMS_ORIGIN: string;
  SITES_ORIGIN: string;
  CMS_APEX_HOST?: string;
  CMS_WWW_HOST?: string;
  EDGE_PROXY_SECRET?: string;
}

const EDGE_PROXY_SECRET_HEADER = 'x-kist-edge-secret';

function parseOrigin(raw: string | undefined): URL | null {
  if (!raw?.trim()) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function handleRequest(
  request: Request,
  env: Env,
  fetchImpl: typeof fetch = fetch,
): Promise<Response> {
  const url = new URL(request.url);
  const incomingHost = url.hostname.toLowerCase().replace(/\.$/, '');
  const apexHost = (env.CMS_APEX_HOST ?? 'kistcms.uk').trim().toLowerCase().replace(/\.$/, '');
  const wwwHost = (env.CMS_WWW_HOST ?? 'www.kistcms.uk').trim().toLowerCase().replace(/\.$/, '');

  // Canonicalise www -> apex at the edge before hitting Cloud Run.
  if (incomingHost === wwwHost) {
    return new Response(null, {
      status: 301,
      headers: {
        Location: `https://${apexHost}${url.pathname}${url.search}`,
        'Cache-Control': 'public, max-age=3600',
      },
    });
  }

  const isCms = incomingHost === apexHost;
  const edgeSecret = env.EDGE_PROXY_SECRET?.trim();

  // Fail closed if the shared edge secret is missing on kist-sites traffic.
  if (!isCms && !edgeSecret) {
    return new Response('Edge proxy misconfigured', { status: 500 });
  }

  const upstreamOrigin = parseOrigin(isCms ? env.CMS_ORIGIN : env.SITES_ORIGIN);
  if (!upstreamOrigin) {
    return new Response('Edge proxy misconfigured', { status: 500 });
  }

  const upstreamUrl = new URL(`${url.pathname}${url.search}`, upstreamOrigin);
  const upstreamHeaders = new Headers(request.headers);

  // Google Front End rejects requests whose Host does not match the *.a.run.app service host.
  upstreamHeaders.delete('host');
  upstreamHeaders.set('x-forwarded-host', incomingHost);
  upstreamHeaders.set('x-forwarded-proto', 'https');

  if (isCms) {
    // Never forward the kist-sites edge secret (or any client-supplied spoof) to cairn-cms.
    upstreamHeaders.delete(EDGE_PROXY_SECRET_HEADER);
  } else {
    upstreamHeaders.set(EDGE_PROXY_SECRET_HEADER, edgeSecret!);
  }

  const init: RequestInit = {
    method: request.method,
    headers: upstreamHeaders,
    redirect: 'manual',
  };

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    init.body = request.body;
  }

  const upstreamRes = await fetchImpl(upstreamUrl.toString(), init);
  const resHeaders = new Headers(upstreamRes.headers);

  // Defensively rewrite any upstream Location header pointing at the raw *.a.run.app origin.
  const location = resHeaders.get('location');
  if (location && location.startsWith(upstreamOrigin.origin)) {
    resHeaders.set(
      'location',
      `https://${incomingHost}${location.slice(upstreamOrigin.origin.length)}`,
    );
  }

  return new Response(upstreamRes.body, {
    status: upstreamRes.status,
    statusText: upstreamRes.statusText,
    headers: resHeaders,
  });
}

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return handleRequest(request, env);
  },
};

const apiHost = new URL(process.env.NEXT_PUBLIC_POSTHOG_HOST || "https://us.i.posthog.com").hostname;
const assetHost = apiHost.replace(".i.posthog.com", "-assets.i.posthog.com");

function selectHeaders(source: Headers, names: string[]) {
  const headers = new Headers();
  for (const name of names) {
    const value = source.get(name);
    if (value) headers.set(name, value);
  }
  return headers;
}

async function proxyPostHog(request: Request) {
  const incoming = new URL(request.url);
  const path = incoming.pathname.slice("/ingest".length) || "/";
  const isAsset = /^\/(static|array)(\/|$)/.test(path);
  const target = new URL(`https://${isAsset ? assetHost : apiHost}`);
  target.pathname = path;
  target.search = incoming.search;

  // External rewrites forward app cookies. Only send headers needed by the SDK.
  const options: RequestInit & { duplex: "half" } = {
    method: request.method,
    headers: selectHeaders(request.headers, ["accept", "content-type", "content-encoding", "user-agent"]),
    body: request.body,
    duplex: "half",
    cache: "no-store",
    redirect: "error",
  };
  const upstream = await fetch(target, options);

  // Never let upstream set cookies on the app's domain.
  return new Response(upstream.body, {
    status: upstream.status,
    headers: selectHeaders(upstream.headers, ["content-type", "cache-control", "retry-after"]),
  });
}

export { proxyPostHog as GET, proxyPostHog as POST };

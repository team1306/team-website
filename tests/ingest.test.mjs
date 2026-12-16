import assert from "node:assert/strict";
import test from "node:test";

process.env.NEXT_PUBLIC_POSTHOG_HOST = "https://eu.i.posthog.com";
const { GET, POST } = await import("../src/app/ingest/[[...path]]/route.ts");

for (const [path, host] of [
  ["/e/?compression=gzip-js", "eu.i.posthog.com"],
  ["/static/recorder.js", "eu-assets.i.posthog.com"],
  ["/array/project/config", "eu-assets.i.posthog.com"],
]) {
  test(`isolates app credentials on /ingest${path}`, async (t) => {
    const isPost = path.startsWith("/e/");
    const request = new Request(`https://app.example/ingest${path}`, {
      method: isPost ? "POST" : "GET",
      headers: {
        cookie: "sb-example-auth-token=dummy; other=private",
        authorization: "Bearer dummy",
        "content-type": "application/octet-stream",
      },
      body: isPost ? new Uint8Array([0, 255]) : undefined,
    });
    const upstream = t.mock.method(globalThis, "fetch", async (url, options) => {
      const forwarded = new Request(url, options);
      assert.equal(forwarded.url, `https://${host}${path}`);
      assert.equal(forwarded.method, request.method);
      assert.equal(forwarded.headers.has("cookie"), false);
      assert.equal(forwarded.headers.has("authorization"), false);
      assert.equal(forwarded.headers.get("content-type"), "application/octet-stream");
      if (isPost) assert.deepEqual([...await forwarded.bytes()], [0, 255]);
      return new Response("ok", { headers: { "set-cookie": "untrusted=1" } });
    });

    const response = await (isPost ? POST : GET)(request);
    assert.equal(upstream.mock.callCount(), 1);
    assert.equal(response.headers.has("set-cookie"), false);
    assert.equal(await response.text(), "ok");
  });
}

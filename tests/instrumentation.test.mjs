import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { onRequestError } from "../src/instrumentation.ts";

// Resolve the Next.js alias to this stub so no events leave the test process.
const reports = [];
export function getPostHogClient() {
  return {
    async captureExceptionImmediate(_error, report) {
      reports.push(report);
    },
  };
}

test("server error reports keep paths and omit OAuth parameters and fragments", async (t) => {
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === "@/lib/posthog-server") {
        return { url: import.meta.url, shortCircuit: true };
      }
      return nextResolve(specifier, context);
    },
  });
  t.after(() => hooks.deregister());
  const runtime = process.env.NEXT_RUNTIME;
  process.env.NEXT_RUNTIME = "nodejs";
  t.after(() => {
    if (runtime === undefined) delete process.env.NEXT_RUNTIME;
    else process.env.NEXT_RUNTIME = runtime;
  });

  for (const [path, expected] of [
    ["/api/broker/callback?code=dummy&state=private", "/api/broker/callback"],
    ["/auth/callback#access_token=dummy", "/auth/callback"],
    ["/orders/a%3Fb", "/orders/a%3Fb"],
  ]) {
    await onRequestError(new Error("example"), { path, method: "GET", headers: {} });
    assert.deepEqual(reports.shift(), {
      properties: { request_path: expected, request_method: "GET" },
    });
  }
});

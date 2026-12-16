import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

// Stand in for Next's response lifecycle and keep all delivery local.
const pending = [];
export function after(callback) {
  pending.push(callback);
}
export class PostHog {}

const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "next/server" || specifier === "posthog-node") {
      return { url: import.meta.url, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

test("PostHog delivery runs after the response and tolerates failures", async (t) => {
  const original = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN;
  t.after(() => {
    hooks.deregister();
    if (original === undefined) delete process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN;
    else process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN = original;
  });
  const { afterWithPostHog } = await import("../src/lib/posthog-server.ts");
  process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN = "dummy";

  const delivery = Promise.withResolvers();
  const send = t.mock.fn(() => delivery.promise);
  assert.equal(afterWithPostHog(send), undefined);
  assert.equal(send.mock.callCount(), 0);

  const background = pending.shift()();
  assert.equal(send.mock.callCount(), 1);
  assert.ok(send.mock.calls[0].arguments[0] instanceof PostHog);
  delivery.reject(new Error("PostHog unavailable"));
  await assert.doesNotReject(background);

  process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN = "";
  afterWithPostHog(send);
  await pending.shift()();
  assert.equal(send.mock.callCount(), 1);
});

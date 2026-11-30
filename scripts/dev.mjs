import { spawn } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const args = process.argv.slice(2);
const isNoDbFlag = (arg) => arg === "-nodb" || arg === "--nodb";
const local = args.some(isNoDbFlag) || process.env.npm_config_nodb === "true";
const nextArgs = args.filter((arg) => !isNoDbFlag(arg));

if (local && nextArgs.some((arg) => arg.startsWith("-H") || arg === "--hostname" || arg.startsWith("--hostname="))) {
  console.error("Local data mode always listens on 127.0.0.1. Remove the hostname option.");
  process.exit(1);
}

if (local) {
  nextArgs.unshift("--hostname", "127.0.0.1");
  console.log("Local data mode enabled. Signed in as Guest (Team Administrator).");
}

const child = spawn(process.execPath, [require.resolve("next/dist/bin/next"), "dev", ...nextArgs], {
  env: { ...process.env, NEXT_PUBLIC_TEAM_WEBSITE_NODB: local ? "1" : "0" },
  stdio: "inherit",
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => child.kill(signal));
}

child.on("exit", (code, signal) => {
  process.exitCode = code ?? (signal === "SIGINT" ? 130 : 143);
});

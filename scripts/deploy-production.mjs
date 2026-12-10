import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const workerName = "bdi-test-report-production";

export function deploymentEnvironment(source) {
  const env = { ...source };
  for (const key of Object.keys(env)) {
    if (key.toUpperCase() === "CLOUDFLARE_ENV") delete env[key];
  }
  return env;
}

export function productionBuildEnvironment(source) {
  return { ...deploymentEnvironment(source), CLOUDFLARE_ENV: "production" };
}

export function validateProductionConfig(config) {
  const database = config.d1_databases?.find((item) => item.binding === "DB");
  const images = config.r2_buckets?.find((item) => item.binding === "QUESTION_IMAGES");
  if (
    config.name !== workerName ||
    config.vars?.APP_ENV !== "production" ||
    database?.database_name !== "bdi-test-db-production-v2" ||
    database?.database_id !== "e75925a3-0409-42b9-968f-97dbac3ce105" ||
    images?.bucket_name !== "bdi-test-images-production"
  ) {
    throw new Error("Deploy dihentikan: nama worker, database, atau penyimpanan bukan target production yang benar.");
  }
}

function run(script, args, env) {
  const result = spawnSync(process.execPath, [script, ...args], {
    cwd: root,
    env,
    stdio: "inherit",
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error("Proses gagal. Deploy tidak dilanjutkan.");
}

export function deployProduction(args = process.argv.slice(2)) {
  if (args.some((arg) => arg !== "--dry-run") || args.length > 1)
    throw new Error("Gunakan npm run deploy atau npm run deploy -- --dry-run.");
  if (!process.env.npm_execpath)
    throw new Error("Jalankan melalui npm run deploy.");

  run(process.env.npm_execpath, ["run", "build"], productionBuildEnvironment(process.env));
  const configPath = resolve(root, "dist/bdi_test_report/wrangler.json");
  const config = JSON.parse(readFileSync(configPath, "utf8"));
  validateProductionConfig(config);
  console.log(`Target diperiksa: ${workerName} / bdi-test-db-production-v2`);
  // The flattened build already selects production. Reapplying CLOUDFLARE_ENV
  // to this explicit config makes Wrangler append the environment name again.
  run(resolve(root, "node_modules/wrangler/bin/wrangler.js"), [
    "deploy", "--config", configPath, "--name", workerName, ...args,
  ], deploymentEnvironment(process.env));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    deployProduction();
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Deploy gagal.");
    process.exitCode = 1;
  }
}

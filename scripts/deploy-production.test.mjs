import { expect, it } from "vitest";
import { deploymentEnvironment, productionBuildEnvironment, validateProductionConfig } from "./deploy-production.mjs";

const production = {
  name: "bdi-test-report-production",
  vars: { APP_ENV: "production" },
  d1_databases: [{ binding: "DB", database_name: "bdi-test-db-production-v2", database_id: "e75925a3-0409-42b9-968f-97dbac3ce105" }],
  r2_buckets: [{ binding: "QUESTION_IMAGES", bucket_name: "bdi-test-images-production" }],
};

it("selects production for builds without changing the caller's environment", () => {
  const original = { CLOUDFLARE_ENV: "development", PATH: "kept" };
  expect(productionBuildEnvironment(original)).toEqual({ CLOUDFLARE_ENV: "production", PATH: "kept" });
  expect(original.CLOUDFLARE_ENV).toBe("development");
});

it("removes inherited environment selectors before deploying a flattened config", () => {
  expect(deploymentEnvironment({ CLOUDFLARE_ENV: "production", Cloudflare_Env: "production", PATH: "kept" })).toEqual({ PATH: "kept" });
});

it("accepts only the intended production worker and resource bindings", () => {
  expect(() => validateProductionConfig(production)).not.toThrow();
  expect(() => validateProductionConfig({ ...production, name: "bdi-test-report-production-production" })).toThrow();
  expect(() => validateProductionConfig({ ...production, vars: { APP_ENV: "development" } })).toThrow();
  expect(() => validateProductionConfig({ ...production, d1_databases: [{ binding: "DB", database_name: "bdi-test-db" }] })).toThrow();
  expect(() => validateProductionConfig({ ...production, r2_buckets: [{ binding: "QUESTION_IMAGES", bucket_name: "bdi-test-images-dev" }] })).toThrow();
});

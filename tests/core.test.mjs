import assert from "node:assert/strict";
import {
  canInjectIntoPage,
  missingDependencies,
  normalizeLegacyPlugin,
  normalizePluginPackage,
  validatePluginPackage,
} from "../src/core/manifest.js";
import { createProfile, profileDiff, validateProfile } from "../plugins/profile/profile.js";

const pkg = {
  manifest: {
    id: "example.hello",
    name: "Привет",
    version: "1.0.0",
    permissions: ["page:inject", "storage:own"],
    services: ["hello"],
    dependsOn: ["core.saves"],
  },
  code: "console.log('hello')",
};

assert.deepEqual(validatePluginPackage(pkg), []);
const plugin = normalizePluginPackage(pkg, ["page:inject"]);
assert.equal(canInjectIntoPage(plugin), true);
assert.deepEqual(missingDependencies(plugin, [plugin]), ["core.saves"]);

const denied = normalizePluginPackage(pkg, []);
assert.equal(canInjectIntoPage(denied), false);

assert.ok(validatePluginPackage({ manifest: { id: "Bad ID" }, code: "" }).length >= 3);
assert.ok(validatePluginPackage({
  manifest: { id: "x.y", name: "X", version: "1.0.0", permissions: ["root:all"] },
  code: "1",
}).some((error) => error.includes("Неизвестное разрешение")));

const legacy = normalizeLegacyPlugin("Мой плагин.js", "alert(1)");
assert.equal(legacy.legacy, true);
assert.equal(legacy.manifest.permissions[0], "page:inject");

const profile = createProfile([plugin], "games");
assert.deepEqual(validateProfile(profile), []);
assert.deepEqual(profileDiff(profile, [plugin]), { missing: [], versionMismatch: [] });
assert.equal(profileDiff(profile, []).missing.length, 1);

console.log("core tests: OK");

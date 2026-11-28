import { expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { adaptToReleasedWgpu, dependency } from "./prepare-release";
import { validate } from "./publish-release";
import { fastName, readConfig, readToml } from "./release-common";

const config = readConfig();

test("publication validates caret sibling requirements and rejects exact pins", () => {
  const root = mkdtempSync(resolve(tmpdir(), "guiraffe-gpui-validate-"));
  // guiraffe: gpui_macros is not a sibling here (gpui-fast-macros is used as published), so the
  // wgpu crate stands in for it. Versions carry the gpui-fast release as build metadata.
  const release = { ...config, crates: ["gpui_wgpu", "gpui_platform"] };
  const version = "0.1.6+fast." + config.upstream_version;
  const manifests: Record<string, any> = {};
  try {
    for (const crate of release.crates) {
      const dir = resolve(root, crate);
      mkdirSync(resolve(dir, "src"), { recursive: true });
      writeFileSync(resolve(dir, "src/lib.rs"), "");
      writeFileSync(resolve(dir, "README.md"), "Release fixture");
      writeFileSync(resolve(dir, "LICENSE"), "Apache-2.0");
      manifests[crate] = {
        package: { name: fastName(crate), license: "Apache-2.0", description: "Release fixture",
          version, edition: "2021", publish: ["crates-io"],
          repository: config.repository, homepage: config.homepage },
      };
    }
    manifests.gpui_platform.dependencies = {
      gpui_wgpu: dependency("gpui_wgpu", { path: "unused" }, {}, config, "0.1.6"),
    };
    for (const crate of release.crates) {
      writeFileSync(resolve(root, crate, "Cargo.toml"), Bun.TOML.stringify(manifests[crate]));
    }
    expect(manifests.gpui_platform.dependencies.gpui_wgpu.version).toBe("^0.1.6");
    expect(validate(release, root)).toBe(version);
    manifests.gpui_platform.dependencies.gpui_wgpu.version = "=0.1.6";
    writeFileSync(resolve(root, "gpui_platform/Cargo.toml"), Bun.TOML.stringify(manifests.gpui_platform));
    expect(() => validate(release, root)).toThrow("gpui_platform: inconsistent sibling version");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("release dependencies retain inherited features and pin support snapshots", () => {
  const workspace = { dependencies: {
    gpui: { path: "crates/gpui", features: ["test-support"] },
    util: { path: "crates/util" },
  } };
  const input = { workspace: true, optional: true, features: ["test-support", "screen-capture"] };
  expect(dependency("gpui", input, workspace, config, "0.1.5")).toEqual({
    package: "guiraffe-gpui", version: "^0.1.5", path: "../gpui", optional: true,
    features: ["test-support", "screen-capture"],
  });
  expect(input.workspace).toBe(true);
  const requirement = dependency("gpui", { path: "unused" }, {}, config, "0.1.5").version;
  expect(Bun.semver.satisfies("0.1.6", requirement)).toBe(true);
  expect(Bun.semver.satisfies("0.2.0", requirement)).toBe(false);
  expect(Bun.semver.satisfies("0.1.4", requirement)).toBe(false);
  expect(dependency("util", { workspace: true }, workspace, config, "0.1.5")).toEqual({
    package: "gpui-pre-util", version: "=" + config.snapshot_version,
  });
});

test("packages are named guiraffe-gpui*, and the macro crate is gpui-fast's, pinned", () => {
  expect(fastName("gpui")).toBe("guiraffe-gpui");
  expect(fastName("gpui_linux")).toBe("guiraffe-gpui-linux");
  expect(fastName("gpui_platform")).toBe("guiraffe-gpui-platform");
  expect(config.crates).not.toContain("gpui_macros");
  // Whatever version is being released, the macros stay at the gpui-fast release underneath.
  for (const version of ["0.1.0", "0.2.0"]) {
    expect(dependency("gpui_macros", { path: "unused", features: ["inspector"] }, {}, config, version)).toEqual({
      package: "gpui-fast-macros", version: "=" + config.upstream_version, features: ["inspector"],
    });
  }
});

test("release dependencies relax upstream's exact registry pins", () => {
  const workspace = { dependencies: { taffy: { version: "=0.15.0", "default-features": false }, cocoa: "=0.26.0" } };
  expect(dependency("taffy", { workspace: true }, workspace, config, "0.1.5")).toEqual({
    version: "0.15.0", "default-features": false,
  });
  expect(dependency("cocoa", { workspace: true }, workspace, config, "0.1.5")).toEqual({ version: "0.26.0" });
  expect(dependency("unicode-properties", "=0.1.3", {}, config, "0.1.5")).toBe("0.1.3");
  expect(dependency("subsecond", { version: "=0.7.10", optional: true }, {}, config, "0.1.5")).toEqual({
    version: "0.7.10", optional: true,
  });
});

test("release dependencies replace wgpu's Git revision with its registry release", () => {
  const workspace = { dependencies: { wgpu: {
    git: "https://github.com/gfx-rs/wgpu", rev: "3b3506ea31154edc04de64debda0e780cba2639c",
    "default-features": false,
  } } };
  expect(dependency("wgpu", { workspace: true, features: ["wgsl"] }, workspace, config, "0.1.5")).toEqual({
    version: config.wgpu_version, "default-features": false, features: ["wgsl"],
  });
});

test("gpui_wgpu is adapted to the registry wgpu, and unknown queue setup is refused", () => {
  const descriptor = "wgpu::DeviceDescriptor {\n    label: None,\n    default_queue: wgpu::QueueDescriptor::default(),\n}\n";
  expect(adaptToReleasedWgpu(descriptor)).toBe("wgpu::DeviceDescriptor {\n    label: None,\n}\n");
  expect(adaptToReleasedWgpu("!format.has_srgb_suffix()")).toBe("!format.is_srgb()");
  expect(() => adaptToReleasedWgpu(descriptor.replace("::default()", " { label: None }")))
    .toThrow("queue configuration changed");
});

test("Cargo can update only guiraffe-gpui while its platform and the macros remain locked", () => {
  const root = mkdtempSync(resolve(tmpdir(), "guiraffe-gpui-update-"));
  const patches: Record<string, unknown> = {};
  // Model published manifests: Cargo strips sibling paths from registry packages.
  const publishedDependency = (key: string, version: string) => {
    const value = dependency(key, { path: "unused" }, {}, config, version);
    delete value.path;
    return value;
  };
  const writePackage = (name: string, version: string, dependencies = {}, source = "") => {
    const dir = resolve(root, name + "-" + version);
    mkdirSync(resolve(dir, "src"), { recursive: true });
    writeFileSync(resolve(dir, "Cargo.toml"), Bun.TOML.stringify({
      package: { name, version, edition: "2021" }, dependencies,
    }));
    writeFileSync(resolve(dir, "src/lib.rs"), source);
    patches[name + "-" + version.replaceAll(".", "-")] = { package: name, path: dir };
  };
  const writeConsumer = () => {
    writeFileSync(resolve(root, "Cargo.toml"), Bun.TOML.stringify({
      package: { name: "consumer", version: "0.0.0", edition: "2021" },
      dependencies: { gpui: { package: "guiraffe-gpui", version: "0.1.5" },
        platform: { package: "guiraffe-gpui-platform", version: "0.1.5" } },
      patch: { "crates-io": patches },
    }));
  };
  const cargo = (...args: string[]) => {
    const result = Bun.spawnSync(["cargo", ...args, "--offline"], {
      cwd: root, stdout: "pipe", stderr: "pipe",
    });
    expect(result.exitCode, result.stdout.toString() + result.stderr.toString()).toBe(0);
  };
  const versions = (name: string) => readToml(resolve(root, "Cargo.lock")).package
    .filter((pkg: any) => pkg.name === name).map((pkg: any) => pkg.version);
  try {
    mkdirSync(resolve(root, "src"));
    writeFileSync(resolve(root, "src/lib.rs"), "pub fn value() -> gpui::Value { platform::value() }");
    // The macro crate is gpui-fast's, pinned to the release underneath whatever we release.
    writePackage("gpui-fast-macros", config.upstream_version);
    writePackage("guiraffe-gpui", "0.1.5", { macros: publishedDependency("gpui_macros", "0.1.5") }, "pub struct Value;");
    writePackage("guiraffe-gpui-platform", "0.1.5", { gpui: publishedDependency("gpui", "0.1.5") },
      "pub fn value() -> gpui::Value { gpui::Value }");
    writeConsumer();
    cargo("generate-lockfile");
    expect(versions("guiraffe-gpui")).toEqual(["0.1.5"]);

    writePackage("guiraffe-gpui", "0.1.6", { macros: publishedDependency("gpui_macros", "0.1.6") }, "pub struct Value;");
    writeConsumer();
    cargo("update", "-p", "guiraffe-gpui");
    expect(versions("guiraffe-gpui")).toEqual(["0.1.6"]);
    expect(versions("gpui-fast-macros")).toEqual([config.upstream_version]);
    expect(versions("guiraffe-gpui-platform")).toEqual(["0.1.5"]);
    cargo("check", "--locked");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

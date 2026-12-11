const path = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");

const projectRoot = __dirname;
const monorepoRoot = path.resolve(projectRoot, "../..");

const config = getDefaultConfig(projectRoot);
config.watchFolders = [monorepoRoot];
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, "node_modules"),
  path.resolve(monorepoRoot, "node_modules"),
];
// Pastikan resolusi entryFile pada Gradle export:embed tetap relatif terhadap apps/mobile,
// sementara `expo start` / `expo export` tetap memakai serverRoot monorepo bawaan Expo SDK 53.
if (process.argv.includes("export:embed")) {
  config.server = {
    ...config.server,
    unstable_serverRoot: projectRoot,
  };
}

module.exports = config;

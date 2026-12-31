// Seals the packaged Mac app with an ad-hoc signature. Packaging changes files inside Electron's own signed bundle; without
// a new seal, macOS says that a downloaded copy "is damaged" and offers no way to open it.
const { execFileSync } = require("node:child_process");
const path = require("node:path");

exports.default = async ({ electronPlatformName, appOutDir, packager }) => {
  if (electronPlatformName !== "darwin") return;
  const app = path.join(appOutDir, `${packager.appInfo.productFilename}.app`);
  execFileSync("codesign", ["--force", "--deep", "--sign", "-", app], { stdio: "inherit" });
  execFileSync("codesign", ["--verify", "--deep", "--strict", app], { stdio: "inherit" });
};

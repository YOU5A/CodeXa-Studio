const fs = require("fs");
const path = require("path");
const { RpcBridge } = require("./rpc-bridge");
const { spawnSync } = require("child_process");

const REQUIRED_DOTNET_MAJOR = 10;

// Resolve the x64 dotnet CLI path explicitly.
// When spawned from a 32-bit process (e.g. x86 Electron), PATH resolution
// can pick up the x86 dotnet which won't run x64 assemblies.
const DOTNET_EXE = (() => {
  const prog = process.env["ProgramW6432"] || process.env["PROGRAMFILES"] || "C:\Program Files";
  return path.join(prog, "dotnet", "dotnet.exe");
})();

// ---- .NET Bridge (main bridge) ----
function startDotNetBridge(isDev, dotnetBridge) {
  const publishDir = isDev
    ? path.join(__dirname, "..", "dotnet-bridge", "publish-fd")
    : path.join(process.resourcesPath, "dotnet-bridge");
  const dllPath = path.join(publishDir, "CodeXaBridge.dll");
  const dataDir = isDev
    ? path.join(__dirname, "..", "data")
    : path.join(process.resourcesPath, "data");

  if (!fs.existsSync(dllPath)) {
    return {
      ok: false,
      code: "bridge-missing",
      message: "CodeXaBridge.dll not found at " + dllPath,
    };
  }

  const runtimeCheck = spawnSync(DOTNET_EXE, ["--list-runtimes"], {
    windowsHide: true,
    encoding: "utf-8",
  });
  const runtimeOutput = `${runtimeCheck.stdout || ""}\n${runtimeCheck.stderr || ""}`;
  const hasRequiredRuntime = runtimeCheck.status === 0 && runtimeOutput
    .split(/\r?\n/)
    .some((line) => {
      const match = line.match(/^Microsoft\.NETCore\.App\s+(\d+)\./);
      return match && Number(match[1]) === REQUIRED_DOTNET_MAJOR;
    });

  if (!hasRequiredRuntime) {
    return {
      ok: false,
      code: "dotnet-missing",
      message: `Microsoft.NETCore.App ${REQUIRED_DOTNET_MAJOR}.x x64 runtime is required.`,
    };
  }

  try {
    // Use dotnet exec to let the CLI handle framework resolution and architecture matching.
    dotnetBridge.current = new RpcBridge();
    dotnetBridge.current.start(DOTNET_EXE, ["exec", dllPath, dataDir]);
    console.log("[.NET Bridge] Started via dotnet exec (" + DOTNET_EXE + ")");
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      code: "bridge-start-failed",
      message: err.message,
    };
  }
}

// ---- Setup: main bridge ----
function setupBridge({ isDev, dotnetBridge, app }) {
  const result = startDotNetBridge(isDev, dotnetBridge);
  if (!result.ok) {
    console.error("[.NET Bridge] Startup blocked:", result.message);
    return result;
  }

  app.on("before-quit", () => {
    dotnetBridge.current?.stop();
  });

  return result;
}

module.exports = { setupBridge };

const { execFile } = require("child_process");

// Native display mode access through user32. This keeps enumeration and mode
// changes in one place and works with both the development and packaged app.
const POWERSHELL_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

Add-Type -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

public static class CodeXaDisplayNative {
    private const int ENUM_CURRENT_SETTINGS = -1;
    private const uint DISPLAY_DEVICE_PRIMARY_DEVICE = 0x4;
    private const uint DM_PELSWIDTH = 0x80000;
    private const uint DM_PELSHEIGHT = 0x100000;
    private const uint DM_DISPLAYFREQUENCY = 0x400000;
    private const uint CDS_TEST = 0x2;
    private const uint CDS_UPDATEREGISTRY = 0x1;

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern bool EnumDisplayDevices(string lpDevice, uint iDevNum, ref DISPLAY_DEVICE lpDisplayDevice, uint dwFlags);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern bool EnumDisplaySettings(string lpszDeviceName, int iModeNum, ref DEVMODE lpDevMode);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int ChangeDisplaySettingsEx(string lpszDeviceName, ref DEVMODE lpDevMode, IntPtr hwnd, uint dwflags, IntPtr lParam);

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct DISPLAY_DEVICE {
        public int cb;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string DeviceName;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string DeviceString;
        public uint StateFlags;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string DeviceID;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string DeviceKey;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct DEVMODE {
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string dmDeviceName;
        public ushort dmSpecVersion;
        public ushort dmDriverVersion;
        public ushort dmSize;
        public ushort dmDriverExtra;
        public uint dmFields;
        public int dmPositionX;
        public int dmPositionY;
        public uint dmDisplayOrientation;
        public uint dmDisplayFixedOutput;
        public short dmColor;
        public short dmDuplex;
        public short dmYResolution;
        public short dmTTOption;
        public short dmCollate;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string dmFormName;
        public ushort dmLogPixels;
        public uint dmBitsPerPel;
        public uint dmPelsWidth;
        public uint dmPelsHeight;
        public uint dmDisplayFlags;
        public uint dmDisplayFrequency;
        public uint dmICMMethod;
        public uint dmICMIntent;
        public uint dmMediaType;
        public uint dmDitherType;
        public uint dmReserved1;
        public uint dmReserved2;
        public uint dmPanningWidth;
        public uint dmPanningHeight;
    }

    public sealed class DisplayMode {
        public int Width { get; set; }
        public int Height { get; set; }
        public int RefreshRate { get; set; }
    }

    public sealed class DisplayInfo {
        public string Id { get; set; }
        public string Name { get; set; }
        public bool Primary { get; set; }
        public int CurrentWidth { get; set; }
        public int CurrentHeight { get; set; }
        public int CurrentRefreshRate { get; set; }
        public List<DisplayMode> Modes { get; set; }
        public DisplayInfo() { Modes = new List<DisplayMode>(); }
    }

    private static DEVMODE NewMode() {
        var mode = new DEVMODE();
        mode.dmSize = (ushort)Marshal.SizeOf(typeof(DEVMODE));
        return mode;
    }

    public static List<DisplayInfo> ListDisplays() {
        var result = new List<DisplayInfo>();
        for (uint i = 0; ; i++) {
            var device = new DISPLAY_DEVICE { cb = Marshal.SizeOf(typeof(DISPLAY_DEVICE)) };
            if (!EnumDisplayDevices(null, i, ref device, 0)) break;

            var item = new DisplayInfo {
                Id = device.DeviceName,
                Name = string.IsNullOrWhiteSpace(device.DeviceString) ? device.DeviceName : device.DeviceString,
                Primary = (device.StateFlags & DISPLAY_DEVICE_PRIMARY_DEVICE) != 0,
            };

            var current = NewMode();
            if (!EnumDisplaySettings(device.DeviceName, ENUM_CURRENT_SETTINGS, ref current)) continue;
            item.CurrentWidth = (int)current.dmPelsWidth;
            item.CurrentHeight = (int)current.dmPelsHeight;
            item.CurrentRefreshRate = (int)current.dmDisplayFrequency;

            var seen = new HashSet<string>(StringComparer.Ordinal);
            for (int modeIndex = 0; ; modeIndex++) {
                var mode = NewMode();
                if (!EnumDisplaySettings(device.DeviceName, modeIndex, ref mode)) break;
                if (mode.dmPelsWidth == 0 || mode.dmPelsHeight == 0) continue;
                var refresh = (int)mode.dmDisplayFrequency;
                var key = string.Format("{0}x{1}@{2}", mode.dmPelsWidth, mode.dmPelsHeight, refresh);
                if (seen.Add(key)) item.Modes.Add(new DisplayMode {
                    Width = (int)mode.dmPelsWidth,
                    Height = (int)mode.dmPelsHeight,
                    RefreshRate = refresh,
                });
            }
            result.Add(item);
        }
        // Some virtual display drivers do not enumerate through
        // EnumDisplayDevices(NULL, ...), while EnumDisplaySettings still
        // exposes their active DISPLAYn endpoint. Keep a deterministic
        // fallback for those drivers.
        if (result.Count == 0) {
            for (int i = 1; i <= 16; i++) {
                string deviceName = @"\\.\DISPLAY" + i;
                var current = NewMode();
                if (!EnumDisplaySettings(deviceName, ENUM_CURRENT_SETTINGS, ref current)) continue;
                var item = new DisplayInfo {
                    Id = deviceName,
                    Name = deviceName,
                    Primary = i == 1,
                    CurrentWidth = (int)current.dmPelsWidth,
                    CurrentHeight = (int)current.dmPelsHeight,
                    CurrentRefreshRate = (int)current.dmDisplayFrequency,
                };
                var seen = new HashSet<string>(StringComparer.Ordinal);
                for (int modeIndex = 0; ; modeIndex++) {
                    var mode = NewMode();
                    if (!EnumDisplaySettings(deviceName, modeIndex, ref mode)) break;
                    if (mode.dmPelsWidth == 0 || mode.dmPelsHeight == 0) continue;
                    var refresh = (int)mode.dmDisplayFrequency;
                    var key = string.Format("{0}x{1}@{2}", mode.dmPelsWidth, mode.dmPelsHeight, refresh);
                    if (seen.Add(key)) item.Modes.Add(new DisplayMode {
                        Width = (int)mode.dmPelsWidth,
                        Height = (int)mode.dmPelsHeight,
                        RefreshRate = refresh,
                    });
                }
                result.Add(item);
            }
        }
        return result;
    }

    public static int SetDisplay(string deviceName, int width, int height, int refreshRate) {
        var mode = NewMode();
        if (!EnumDisplaySettings(deviceName, ENUM_CURRENT_SETTINGS, ref mode)) return -1;
        mode.dmPelsWidth = (uint)width;
        mode.dmPelsHeight = (uint)height;
        mode.dmDisplayFrequency = (uint)refreshRate;
        mode.dmFields = DM_PELSWIDTH | DM_PELSHEIGHT | DM_DISPLAYFREQUENCY;
        var test = ChangeDisplaySettingsEx(deviceName, ref mode, IntPtr.Zero, CDS_TEST, IntPtr.Zero);
        if (test != 0) return test;
        // Persist the selected source mode in Windows' display database. HDR
        // toggles are applied through SetDisplayConfig and restore this
        // database; using flags=0 would make the resolution temporary and it
        // would revert as soon as HDR is toggled.
        return ChangeDisplaySettingsEx(deviceName, ref mode, IntPtr.Zero, CDS_UPDATEREGISTRY, IntPtr.Zero);
    }
}
"@

$request = ([Console]::In.ReadToEnd() | ConvertFrom-Json)
if ($request.action -eq 'list') {
    ConvertTo-Json -InputObject ([CodeXaDisplayNative]::ListDisplays()) -Depth 6 -Compress
    exit 0
}
if ($request.action -eq 'set') {
    $result = [CodeXaDisplayNative]::SetDisplay([string]$request.deviceId, [int]$request.width, [int]$request.height, [int]$request.refreshRate)
    @{ code = $result; success = ($result -eq 0) } | ConvertTo-Json -Compress
    exit 0
}
throw 'Unknown display action'
`;

function runPowerShell(action, params = {}) {
  if (process.platform !== "win32") {
    return { error: "Display mode changes are only available on Windows." };
  }
  const encoded = Buffer.from(POWERSHELL_SCRIPT, "utf16le").toString("base64");
  return new Promise((resolve) => {
    const child = execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encoded], {
      encoding: "utf8", windowsHide: true, maxBuffer: 8 * 1024 * 1024,
    }, (error, stdout) => {
      if (error) return resolve({ error: error.message || String(error) });
      try {
        const raw = String(stdout || "").trim();
        resolve(raw ? JSON.parse(raw) : { error: "Windows returned no display information." });
      } catch (parseError) {
        resolve({ error: parseError.message || String(parseError) });
      }
    });
    child.stdin?.end(JSON.stringify({ action, ...params }));
  });
}

async function listDisplays() {
  const result = await runPowerShell("list");
  const displays = Array.isArray(result) ? result : (result?.Id ? [result] : []);
  return { displays, error: result?.error };
}

async function setDisplay(params = {}) {
  const width = Number(params.width);
  const height = Number(params.height);
  const refreshRate = Number(params.refreshRate);
  const deviceId = String(params.deviceId || "");
  if (!deviceId || !Number.isInteger(width) || !Number.isInteger(height) || !Number.isInteger(refreshRate) || width < 320 || height < 200 || refreshRate < 1 || refreshRate > 1000) {
    return { success: false, error: "Invalid display mode." };
  }
  const result = await runPowerShell("set", { deviceId, width, height, refreshRate });
  if (result?.success) return { success: true, code: 0 };
  const messages = {
    [-2]: "显示驱动拒绝了该模式。",
    [-3]: "该显示模式不受支持。",
    [-4]: "无法保存显示设置。",
    [-5]: "显示器需要重启后才能应用。",
  };
  return { success: false, code: result?.code, error: messages[result?.code] || result?.error || "Windows 未能应用该显示模式。" };
}

module.exports = { listDisplays, setDisplay };

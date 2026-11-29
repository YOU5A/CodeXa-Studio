const { execFile } = require("child_process");

// NVIDIA Driver Settings (DRS) API wrapper. The Frame Rate Limiter setting is
// a driver profile value and is deliberately kept separate from display Hz.
const POWERSHELL_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;

public static class CodeXaNvidiaDrs {
    private const uint NVAPI_INITIALIZE = 0x0150E828;
    private const uint NVAPI_QUERY_INTERFACE = 0x0150E828;
    private const uint DRS_CREATE_SESSION = 0x0694D52E;
    private const uint DRS_DESTROY_SESSION = 0xDAD9CFF8;
    private const uint DRS_LOAD_SETTINGS = 0x375DBD6B;
    private const uint DRS_SAVE_SETTINGS = 0xFCBC7E14;
    private const uint DRS_GET_CURRENT_GLOBAL_PROFILE = 0x617BFF9F;
    private const uint DRS_GET_SETTING = 0x73BF8338;
    private const uint DRS_SET_SETTING = 0x577DD202;
    private const uint FRAME_RATE_LIMITER_ID = 0x10835002;
    private const int SETTING_DWORD = 0;
    private const int SETTING_CURRENT_PROFILE = 0;
    private const int SETTING_SIZE = 2048;
    private const int UNION_SIZE = 4100;

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr LoadLibrary(string name);

    [UnmanagedFunctionPointer(CallingConvention.Cdecl)] private delegate IntPtr QueryInterfaceDelegate(uint id);
    [UnmanagedFunctionPointer(CallingConvention.Cdecl)] private delegate int InitializeDelegate();
    [UnmanagedFunctionPointer(CallingConvention.Cdecl)] private delegate int CreateSessionDelegate(ref IntPtr session);
    [UnmanagedFunctionPointer(CallingConvention.Cdecl)] private delegate int DestroySessionDelegate(IntPtr session);
    [UnmanagedFunctionPointer(CallingConvention.Cdecl)] private delegate int LoadSettingsDelegate(IntPtr session);
    [UnmanagedFunctionPointer(CallingConvention.Cdecl)] private delegate int SaveSettingsDelegate(IntPtr session);
    [UnmanagedFunctionPointer(CallingConvention.Cdecl)] private delegate int GetGlobalProfileDelegate(IntPtr session, ref IntPtr profile);
    [UnmanagedFunctionPointer(CallingConvention.Cdecl)] private delegate int GetSettingDelegate(IntPtr session, IntPtr profile, uint id, ref NVDRS_SETTING setting, ref uint unknown);
    [UnmanagedFunctionPointer(CallingConvention.Cdecl)] private delegate int SetSettingDelegate(IntPtr session, IntPtr profile, ref NVDRS_SETTING setting, uint unknown1, uint unknown2);

    [StructLayout(LayoutKind.Sequential, Pack = 8)]
    private struct NVDRS_SETTING_UNION {
        [MarshalAs(UnmanagedType.ByValArray, SizeConst = UNION_SIZE)] public byte[] RawData;
    }

    [StructLayout(LayoutKind.Sequential, Pack = 8, CharSet = CharSet.Unicode)]
    private struct NVDRS_SETTING {
        public uint Version;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = SETTING_SIZE)] public string SettingName;
        public uint SettingId;
        public int SettingType;
        public int SettingLocation;
        public uint IsCurrentPredefined;
        public uint IsPredefinedValid;
        public NVDRS_SETTING_UNION PredefinedValue;
        public NVDRS_SETTING_UNION CurrentValue;
    }

    private static T GetDelegate<T>(QueryInterfaceDelegate query, uint id) where T : class {
        var ptr = query(id);
        if (ptr == IntPtr.Zero) return null;
        return Marshal.GetDelegateForFunctionPointer(ptr, typeof(T)) as T;
    }

    private static NVDRS_SETTING NewSetting() {
        var setting = new NVDRS_SETTING();
        setting.Version = (uint)Marshal.SizeOf(typeof(NVDRS_SETTING)) | (1u << 16);
        setting.SettingName = "";
        setting.SettingType = SETTING_DWORD;
        setting.SettingLocation = SETTING_CURRENT_PROFILE;
        setting.PredefinedValue = new NVDRS_SETTING_UNION { RawData = new byte[UNION_SIZE] };
        setting.CurrentValue = new NVDRS_SETTING_UNION { RawData = new byte[UNION_SIZE] };
        return setting;
    }

    private static void SetDword(ref NVDRS_SETTING_UNION value, uint number) {
        value.RawData = new byte[UNION_SIZE];
        Buffer.BlockCopy(BitConverter.GetBytes(number), 0, value.RawData, 0, 4);
    }

    private static uint GetDword(NVDRS_SETTING_UNION value) {
        if (value.RawData == null || value.RawData.Length < 4) return 0xFFFFFFFF;
        return BitConverter.ToUInt32(value.RawData, 0);
    }

    private static object Run(string action, int fps) {
        var dll = LoadLibrary("nvapi64.dll");
        if (dll == IntPtr.Zero) return new { success = false, supported = false, error = "NVIDIA NVAPI 未找到。" };
        var queryPtr = GetProcAddress(dll, "nvapi_QueryInterface");
        if (queryPtr == IntPtr.Zero) return new { success = false, supported = false, error = "NVIDIA NVAPI 接口不可用。" };
        var query = (QueryInterfaceDelegate)Marshal.GetDelegateForFunctionPointer(queryPtr, typeof(QueryInterfaceDelegate));
        var initialize = GetDelegate<InitializeDelegate>(query, NVAPI_INITIALIZE);
        var create = GetDelegate<CreateSessionDelegate>(query, DRS_CREATE_SESSION);
        var destroy = GetDelegate<DestroySessionDelegate>(query, DRS_DESTROY_SESSION);
        var load = GetDelegate<LoadSettingsDelegate>(query, DRS_LOAD_SETTINGS);
        var save = GetDelegate<SaveSettingsDelegate>(query, DRS_SAVE_SETTINGS);
        var getGlobal = GetDelegate<GetGlobalProfileDelegate>(query, DRS_GET_CURRENT_GLOBAL_PROFILE);
        var get = GetDelegate<GetSettingDelegate>(query, DRS_GET_SETTING);
        var set = GetDelegate<SetSettingDelegate>(query, DRS_SET_SETTING);
        if (initialize == null || create == null || destroy == null || load == null || save == null || getGlobal == null || get == null || set == null)
            return new { success = false, supported = false, error = "NVIDIA DRS 接口不完整。" };
        var initCode = initialize();
        if (initCode != 0) return new { success = false, supported = false, code = initCode, error = "NVIDIA NVAPI 初始化失败。" };

        IntPtr session = IntPtr.Zero;
        try {
            var createCode = create(ref session);
            if (createCode != 0 || session == IntPtr.Zero) return new { success = false, supported = false, code = createCode, error = "无法创建 NVIDIA 驱动配置会话。" };
            var loadCode = load(session);
            if (loadCode != 0) return new { success = false, supported = false, code = loadCode, error = "无法读取 NVIDIA 驱动配置。" };
            IntPtr profile = IntPtr.Zero;
            var profileCode = getGlobal(session, ref profile);
            if (profileCode != 0 || profile == IntPtr.Zero) return new { success = false, supported = false, code = profileCode, error = "无法读取 NVIDIA 全局配置。" };

            if (action == "get") {
                var current = NewSetting();
                uint ignored = 0;
                var getCode = get(session, profile, FRAME_RATE_LIMITER_ID, ref current, ref ignored);
                if (getCode != 0) return new { success = true, supported = true, enabled = false, fps = 0, code = getCode };
                var value = GetDword(current.CurrentValue);
                var enabled = value != 0xFFFFFFFF && value != 0;
                return new { success = true, supported = true, enabled = enabled, fps = enabled ? (int)value : 0, raw = value };
            }

            var next = NewSetting();
            next.SettingId = FRAME_RATE_LIMITER_ID;
            SetDword(ref next.CurrentValue, fps <= 0 ? 0xFFFFFFFF : (uint)fps);
            var setCode = set(session, profile, ref next, 0, 0);
            if (setCode != 0) return new { success = false, supported = true, code = setCode, error = "NVIDIA 驱动拒绝了 FPS 限制设置。" };
            var saveCode = save(session);
            if (saveCode != 0) return new { success = false, supported = true, code = saveCode, error = "NVIDIA 驱动配置保存失败。" };
            return new { success = true, supported = true, enabled = fps > 0, fps = fps > 0 ? fps : 0 };
        } finally {
            if (session != IntPtr.Zero) destroy(session);
        }
    }

    [DllImport("kernel32.dll", CharSet = CharSet.Ansi)]
    private static extern IntPtr GetProcAddress(IntPtr module, string name);

    public static object Get() { return Run("get", 0); }
    public static object Set(int fps) { return Run("set", fps); }
}
"@

$request = ([Console]::In.ReadToEnd() | ConvertFrom-Json)
if ($request.action -eq 'get') {
    [CodeXaNvidiaDrs]::Get() | ConvertTo-Json -Compress
    exit 0
}
if ($request.action -eq 'set') {
    [CodeXaNvidiaDrs]::Set([int]$request.fps) | ConvertTo-Json -Compress
    exit 0
}
throw 'Unknown NVIDIA action'
`;

function runPowerShell(action, fps = 0) {
  if (process.platform !== "win32") return { success: false, supported: false, error: "NVIDIA FPS 设置仅支持 Windows。" };
  const encoded = Buffer.from(POWERSHELL_SCRIPT, "utf16le").toString("base64");
  return new Promise((resolve) => {
    const child = execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encoded], {
      encoding: "utf8", windowsHide: true, maxBuffer: 2 * 1024 * 1024,
    }, (error, stdout) => {
      if (error) return resolve({ success: false, supported: false, error: error.message || String(error) });
      try {
        const raw = String(stdout || "").trim();
        resolve(raw ? JSON.parse(raw) : { success: false, supported: false, error: "NVIDIA 未返回结果。" });
      } catch (parseError) {
        resolve({ success: false, supported: false, error: parseError.message || String(parseError) });
      }
    });
    child.stdin?.end(JSON.stringify({ action, fps }));
  });
}

async function getFpsLimit() { return runPowerShell("get"); }
async function setFpsLimit(fps) {
  const value = Number(fps);
  if (!Number.isInteger(value) || value < 0 || value > 1000) return { success: false, error: "FPS 必须是 0 到 1000 的整数。" };
  return runPowerShell("set", value);
}

module.exports = { getFpsLimit, setFpsLimit };

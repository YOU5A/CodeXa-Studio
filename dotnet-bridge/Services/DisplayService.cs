using System.Runtime.InteropServices;
using System.Text.Json.Serialization;

namespace CodeXaBridge.Services;

public class DisplayService
{
    private const int ENUM_CURRENT_SETTINGS = -1;
    private const uint DISPLAY_DEVICE_PRIMARY_DEVICE = 0x4;
    private const uint DM_PELSWIDTH = 0x80000;
    private const uint DM_PELSHEIGHT = 0x100000;
    private const uint DM_DISPLAYFREQUENCY = 0x400000;
    private const uint CDS_TEST = 0x2;
    private const uint CDS_UPDATEREGISTRY = 0x1;

    private const uint NVAPI_INITIALIZE = 0x0150E828;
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

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern bool EnumDisplayDevices(string? lpDevice, uint iDevNum, ref DISPLAY_DEVICE lpDisplayDevice, uint dwFlags);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern bool EnumDisplaySettings(string lpszDeviceName, int iModeNum, ref DEVMODE lpDevMode);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int ChangeDisplaySettingsEx(string lpszDeviceName, ref DEVMODE lpDevMode, IntPtr hwnd, uint dwflags, IntPtr lParam);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr LoadLibrary(string name);

    [DllImport("kernel32.dll", CharSet = CharSet.Ansi)]
    private static extern IntPtr GetProcAddress(IntPtr module, string name);

    [UnmanagedFunctionPointer(CallingConvention.Cdecl)] private delegate IntPtr QueryInterfaceDelegate(uint id);
    [UnmanagedFunctionPointer(CallingConvention.Cdecl)] private delegate int InitializeDelegate();
    [UnmanagedFunctionPointer(CallingConvention.Cdecl)] private delegate int CreateSessionDelegate(ref IntPtr session);
    [UnmanagedFunctionPointer(CallingConvention.Cdecl)] private delegate int DestroySessionDelegate(IntPtr session);
    [UnmanagedFunctionPointer(CallingConvention.Cdecl)] private delegate int LoadSettingsDelegate(IntPtr session);
    [UnmanagedFunctionPointer(CallingConvention.Cdecl)] private delegate int SaveSettingsDelegate(IntPtr session);
    [UnmanagedFunctionPointer(CallingConvention.Cdecl)] private delegate int GetGlobalProfileDelegate(IntPtr session, ref IntPtr profile);
    [UnmanagedFunctionPointer(CallingConvention.Cdecl)] private delegate int GetSettingDelegate(IntPtr session, IntPtr profile, uint id, ref NVDRS_SETTING setting, ref uint unknown);
    [UnmanagedFunctionPointer(CallingConvention.Cdecl)] private delegate int SetSettingDelegate(IntPtr session, IntPtr profile, ref NVDRS_SETTING setting, uint unknown1, uint unknown2);

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct DISPLAY_DEVICE
    {
        public int cb;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string DeviceName;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string DeviceString;
        public uint StateFlags;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string DeviceID;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string DeviceKey;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct DEVMODE
    {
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

    [StructLayout(LayoutKind.Sequential, Pack = 8)]
    private struct NVDRS_SETTING_UNION
    {
        [MarshalAs(UnmanagedType.ByValArray, SizeConst = UNION_SIZE)] public byte[] RawData;
    }

    [StructLayout(LayoutKind.Sequential, Pack = 8, CharSet = CharSet.Unicode)]
    private struct NVDRS_SETTING
    {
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

    public sealed class DisplayModeDto
    {
        [JsonPropertyName("Width")] public int Width { get; set; }
        [JsonPropertyName("Height")] public int Height { get; set; }
        [JsonPropertyName("RefreshRate")] public int RefreshRate { get; set; }
    }

    public sealed class DisplayInfoDto
    {
        [JsonPropertyName("Id")] public string Id { get; set; } = "";
        [JsonPropertyName("Name")] public string Name { get; set; } = "";
        [JsonPropertyName("Primary")] public bool Primary { get; set; }
        [JsonPropertyName("CurrentWidth")] public int CurrentWidth { get; set; }
        [JsonPropertyName("CurrentHeight")] public int CurrentHeight { get; set; }
        [JsonPropertyName("CurrentRefreshRate")] public int CurrentRefreshRate { get; set; }
        [JsonPropertyName("Modes")] public List<DisplayModeDto> Modes { get; set; } = new();
    }

    private static DEVMODE NewMode() => new() { dmSize = (ushort)Marshal.SizeOf<DEVMODE>() };

    private static List<DisplayModeDto> EnumModes(string deviceName)
    {
        var list = new List<DisplayModeDto>();
        var seen = new HashSet<string>(StringComparer.Ordinal);
        for (int modeIndex = 0; ; modeIndex++)
        {
            var mode = NewMode();
            if (!EnumDisplaySettings(deviceName, modeIndex, ref mode)) break;
            if (mode.dmPelsWidth == 0 || mode.dmPelsHeight == 0) continue;
            var refresh = (int)mode.dmDisplayFrequency;
            var key = $"{mode.dmPelsWidth}x{mode.dmPelsHeight}@{refresh}";
            if (seen.Add(key))
            {
                list.Add(new DisplayModeDto
                {
                    Width = (int)mode.dmPelsWidth,
                    Height = (int)mode.dmPelsHeight,
                    RefreshRate = refresh,
                });
            }
        }
        return list;
    }

    public object ListDisplays()
    {
        var displays = new List<DisplayInfoDto>();
        for (uint i = 0; ; i++)
        {
            var device = new DISPLAY_DEVICE { cb = Marshal.SizeOf<DISPLAY_DEVICE>() };
            if (!EnumDisplayDevices(null, i, ref device, 0)) break;

            var current = NewMode();
            if (!EnumDisplaySettings(device.DeviceName, ENUM_CURRENT_SETTINGS, ref current)) continue;

            displays.Add(new DisplayInfoDto
            {
                Id = device.DeviceName,
                Name = string.IsNullOrWhiteSpace(device.DeviceString) ? device.DeviceName : device.DeviceString,
                Primary = (device.StateFlags & DISPLAY_DEVICE_PRIMARY_DEVICE) != 0,
                CurrentWidth = (int)current.dmPelsWidth,
                CurrentHeight = (int)current.dmPelsHeight,
                CurrentRefreshRate = (int)current.dmDisplayFrequency,
                Modes = EnumModes(device.DeviceName),
            });
        }

        if (displays.Count == 0)
        {
            for (int i = 1; i <= 16; i++)
            {
                var deviceName = @"\\.\DISPLAY" + i;
                var current = NewMode();
                if (!EnumDisplaySettings(deviceName, ENUM_CURRENT_SETTINGS, ref current)) continue;

                displays.Add(new DisplayInfoDto
                {
                    Id = deviceName,
                    Name = deviceName,
                    Primary = i == 1,
                    CurrentWidth = (int)current.dmPelsWidth,
                    CurrentHeight = (int)current.dmPelsHeight,
                    CurrentRefreshRate = (int)current.dmDisplayFrequency,
                    Modes = EnumModes(deviceName),
                });
            }
        }

        return new Dictionary<string, object?> { ["displays"] = displays };
    }

    public object SetDisplay(Dictionary<string, object?> p)
    {
        var deviceId = p.TryGetValue("deviceId", out var dv) ? dv?.ToString() ?? "" : "";
        var width = ToInt(p.GetValueOrDefault("width"));
        var height = ToInt(p.GetValueOrDefault("height"));
        var refreshRate = ToInt(p.GetValueOrDefault("refreshRate"));

        if (string.IsNullOrEmpty(deviceId) || width < 320 || height < 200 || refreshRate < 1 || refreshRate > 1000)
        {
            return new Dictionary<string, object?> { ["success"] = false, ["error"] = "Invalid display mode." };
        }

        var mode = NewMode();
        if (!EnumDisplaySettings(deviceId, ENUM_CURRENT_SETTINGS, ref mode))
        {
            return new Dictionary<string, object?> { ["success"] = false, ["code"] = -1, ["error"] = "Windows 未能应用该显示模式。" };
        }

        mode.dmPelsWidth = (uint)width;
        mode.dmPelsHeight = (uint)height;
        mode.dmDisplayFrequency = (uint)refreshRate;
        mode.dmFields = DM_PELSWIDTH | DM_PELSHEIGHT | DM_DISPLAYFREQUENCY;

        var test = ChangeDisplaySettingsEx(deviceId, ref mode, IntPtr.Zero, CDS_TEST, IntPtr.Zero);
        if (test != 0)
        {
            return new Dictionary<string, object?>
            {
                ["success"] = false,
                ["code"] = test,
                ["error"] = MapDisplayError(test),
            };
        }

        // Persist the selected source mode in Windows' display database so HDR toggles keep it.
        var code = ChangeDisplaySettingsEx(deviceId, ref mode, IntPtr.Zero, CDS_UPDATEREGISTRY, IntPtr.Zero);
        if (code == 0) return new Dictionary<string, object?> { ["success"] = true, ["code"] = 0 };

        return new Dictionary<string, object?>
        {
            ["success"] = false,
            ["code"] = code,
            ["error"] = MapDisplayError(code),
        };
    }

    public object GetFpsLimit() => RunNvidia("get", 0);

    public object SetFpsLimit(Dictionary<string, object?> p)
    {
        var fps = ToInt(p.GetValueOrDefault("fps"), -1);
        if (fps < 0 || fps > 1000)
        {
            return new Dictionary<string, object?> { ["success"] = false, ["error"] = "FPS 必须是 0 到 1000 的整数。" };
        }
        return RunNvidia("set", fps);
    }

    private static string MapDisplayError(int code) => code switch
    {
        -2 => "显示驱动拒绝了该模式。",
        -3 => "该显示模式不受支持。",
        -4 => "无法保存显示设置。",
        -5 => "显示器需要重启后才能应用。",
        _ => "Windows 未能应用该显示模式。",
    };

    private static int ToInt(object? value, int fallback = 0) => value switch
    {
        int i => i,
        long l => (int)l,
        double d => (int)d,
        string s when int.TryParse(s, out var parsed) => parsed,
        _ => fallback,
    };

    private static T? GetDelegate<T>(QueryInterfaceDelegate query, uint id) where T : class
    {
        var ptr = query(id);
        if (ptr == IntPtr.Zero) return null;
        return Marshal.GetDelegateForFunctionPointer(ptr, typeof(T)) as T;
    }

    private static NVDRS_SETTING NewSetting() => new()
    {
        Version = (uint)Marshal.SizeOf<NVDRS_SETTING>() | (1u << 16),
        SettingName = "",
        SettingType = SETTING_DWORD,
        SettingLocation = SETTING_CURRENT_PROFILE,
        PredefinedValue = new NVDRS_SETTING_UNION { RawData = new byte[UNION_SIZE] },
        CurrentValue = new NVDRS_SETTING_UNION { RawData = new byte[UNION_SIZE] },
    };

    private static void SetDword(ref NVDRS_SETTING_UNION value, uint number)
    {
        value.RawData = new byte[UNION_SIZE];
        Buffer.BlockCopy(BitConverter.GetBytes(number), 0, value.RawData, 0, 4);
    }

    private static uint GetDword(NVDRS_SETTING_UNION value)
    {
        if (value.RawData == null || value.RawData.Length < 4) return 0xFFFFFFFF;
        return BitConverter.ToUInt32(value.RawData, 0);
    }

    private static Dictionary<string, object?> RunNvidia(string action, int fps)
    {
        var dll = LoadLibrary("nvapi64.dll");
        if (dll == IntPtr.Zero)
            return new() { ["success"] = false, ["supported"] = false, ["error"] = "NVIDIA NVAPI 未找到。" };

        var queryPtr = GetProcAddress(dll, "nvapi_QueryInterface");
        if (queryPtr == IntPtr.Zero)
            return new() { ["success"] = false, ["supported"] = false, ["error"] = "NVIDIA NVAPI 接口不可用。" };

        var query = Marshal.GetDelegateForFunctionPointer<QueryInterfaceDelegate>(queryPtr);
        var initialize = GetDelegate<InitializeDelegate>(query, NVAPI_INITIALIZE);
        var create = GetDelegate<CreateSessionDelegate>(query, DRS_CREATE_SESSION);
        var destroy = GetDelegate<DestroySessionDelegate>(query, DRS_DESTROY_SESSION);
        var load = GetDelegate<LoadSettingsDelegate>(query, DRS_LOAD_SETTINGS);
        var save = GetDelegate<SaveSettingsDelegate>(query, DRS_SAVE_SETTINGS);
        var getGlobal = GetDelegate<GetGlobalProfileDelegate>(query, DRS_GET_CURRENT_GLOBAL_PROFILE);
        var get = GetDelegate<GetSettingDelegate>(query, DRS_GET_SETTING);
        var set = GetDelegate<SetSettingDelegate>(query, DRS_SET_SETTING);

        if (initialize == null || create == null || destroy == null || load == null || save == null ||
            getGlobal == null || get == null || set == null)
        {
            return new() { ["success"] = false, ["supported"] = false, ["error"] = "NVIDIA DRS 接口不完整。" };
        }

        var initCode = initialize();
        if (initCode != 0)
            return new() { ["success"] = false, ["supported"] = false, ["code"] = initCode, ["error"] = "NVIDIA NVAPI 初始化失败。" };

        IntPtr session = IntPtr.Zero;
        try
        {
            var createCode = create(ref session);
            if (createCode != 0 || session == IntPtr.Zero)
                return new() { ["success"] = false, ["supported"] = false, ["code"] = createCode, ["error"] = "无法创建 NVIDIA 驱动配置会话。" };

            var loadCode = load(session);
            if (loadCode != 0)
                return new() { ["success"] = false, ["supported"] = false, ["code"] = loadCode, ["error"] = "无法读取 NVIDIA 驱动配置。" };

            IntPtr profile = IntPtr.Zero;
            var profileCode = getGlobal(session, ref profile);
            if (profileCode != 0 || profile == IntPtr.Zero)
                return new() { ["success"] = false, ["supported"] = false, ["code"] = profileCode, ["error"] = "无法读取 NVIDIA 全局配置。" };

            if (action == "get")
            {
                var current = NewSetting();
                uint ignored = 0;
                var getCode = get(session, profile, FRAME_RATE_LIMITER_ID, ref current, ref ignored);
                if (getCode != 0)
                    return new() { ["success"] = true, ["supported"] = true, ["enabled"] = false, ["fps"] = 0, ["code"] = getCode };

                var value = GetDword(current.CurrentValue);
                var enabled = value != 0xFFFFFFFF && value != 0;
                return new()
                {
                    ["success"] = true,
                    ["supported"] = true,
                    ["enabled"] = enabled,
                    ["fps"] = enabled ? (int)value : 0,
                    ["raw"] = value,
                };
            }

            var next = NewSetting();
            next.SettingId = FRAME_RATE_LIMITER_ID;
            SetDword(ref next.CurrentValue, fps <= 0 ? 0xFFFFFFFF : (uint)fps);
            var setCode = set(session, profile, ref next, 0, 0);
            if (setCode != 0)
                return new() { ["success"] = false, ["supported"] = true, ["code"] = setCode, ["error"] = "NVIDIA 驱动拒绝了 FPS 限制设置。" };

            var saveCode = save(session);
            if (saveCode != 0)
                return new() { ["success"] = false, ["supported"] = true, ["code"] = saveCode, ["error"] = "NVIDIA 驱动配置保存失败。" };

            return new()
            {
                ["success"] = true,
                ["supported"] = true,
                ["enabled"] = fps > 0,
                ["fps"] = fps > 0 ? fps : 0,
            };
        }
        finally
        {
            if (session != IntPtr.Zero) destroy(session);
        }
    }
}

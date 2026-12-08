# Turns the widget's transparent window into clear glass on Windows:
#  - blur-behind with no tint or noise (the CSS layers supply tint, rim and depth),
#  - rounded corners, and no accent-colored border.
# Uses SetWindowCompositionAttribute (undocumented but stable since Windows 10; same call electron-acrylic-window used).
param([Parameter(Mandatory)][long]$Hwnd)

Add-Type @"
using System; using System.Runtime.InteropServices;
public static class RadarGlass {
  [StructLayout(LayoutKind.Sequential)] public struct AccentPolicy { public int State, Flags, GradientColor, AnimationId; }
  [StructLayout(LayoutKind.Sequential)] public struct CompData { public int Attribute; public IntPtr Data; public int Size; }
  [DllImport("user32.dll")] public static extern int SetWindowCompositionAttribute(IntPtr h, ref CompData d);
  [DllImport("dwmapi.dll")] public static extern int DwmSetWindowAttribute(IntPtr h, int attr, ref int value, int size);

  public static void Apply(IntPtr h) {
    var accent = new AccentPolicy { State = 3 }; // ACCENT_ENABLE_BLURBEHIND
    int size = Marshal.SizeOf(accent);
    IntPtr p = Marshal.AllocHGlobal(size);
    Marshal.StructureToPtr(accent, p, false);
    var data = new CompData { Attribute = 19, Data = p, Size = size }; // WCA_ACCENT_POLICY
    SetWindowCompositionAttribute(h, ref data);
    Marshal.FreeHGlobal(p);
    int round = 2; DwmSetWindowAttribute(h, 33, ref round, 4);        // DWMWA_WINDOW_CORNER_PREFERENCE = ROUND
    int none = unchecked((int)0xFFFFFFFE); DwmSetWindowAttribute(h, 34, ref none, 4); // DWMWA_BORDER_COLOR = none
  }
}
"@
[RadarGlass]::Apply([IntPtr]$Hwnd)

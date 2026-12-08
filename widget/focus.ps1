# Brings an agent's window to the front. Exit 0 = focused, 1 = no window found.
# Walks up the process tree from -TargetPid to the first ancestor that owns a window
# (terminal, editor, desktop app); falls back to the first process named -Names.
param([int]$TargetPid = 0, [string]$Names = "")

Add-Type @"
using System; using System.Runtime.InteropServices;
public static class RadarWin {
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
}
"@

function Get-WindowHandle([int]$id) {
  $p = Get-Process -Id $id -ErrorAction SilentlyContinue
  if ($p -and $p.MainWindowHandle -ne 0) { return $p.MainWindowHandle }
  return [IntPtr]::Zero
}

$hwnd = [IntPtr]::Zero
$id = $TargetPid
for ($i = 0; $id -gt 0 -and $i -lt 12 -and $hwnd -eq [IntPtr]::Zero; $i++) {
  # Reaching the shell or a service means the agent's own window is gone: don't focus File Explorer instead.
  if ((Get-Process -Id $id -ErrorAction SilentlyContinue).ProcessName -in @("explorer", "services", "svchost", "wininit")) { break }
  $hwnd = Get-WindowHandle $id
  if ($hwnd -ne [IntPtr]::Zero) { break }
  $id = [int](Get-CimInstance Win32_Process -Filter "ProcessId=$id" -ErrorAction SilentlyContinue).ParentProcessId
}

if ($hwnd -eq [IntPtr]::Zero -and $Names) {
  foreach ($n in $Names.Split(",")) {
    $p = Get-Process -Name $n -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
    if ($p) { $hwnd = $p.MainWindowHandle; break }
  }
}
if ($hwnd -eq [IntPtr]::Zero) { exit 1 }

if ([RadarWin]::IsIconic($hwnd)) { [RadarWin]::ShowWindow($hwnd, 9) | Out-Null } # SW_RESTORE
# A tapped Alt key lifts Windows' foreground lock for this call.
[RadarWin]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero)
[RadarWin]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)
if ([RadarWin]::SetForegroundWindow($hwnd)) { exit 0 } else { exit 1 }

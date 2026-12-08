# Agent Radar desktop poller (Windows). Every -IntervalMs it prints one JSON line per watched app:
#   {"app":"claude","pid":123,"title":"Claude","buttons":["Stop","Send",...]}  or  {"app":"claude","gone":true}
# It only reads the names of visible, enabled buttons; every rule about what they mean lives in watch.mjs.
param([string[]]$Apps = @("claude", "ChatGPT"), [int]$IntervalMs = 1500, [int]$ParentPid = 0)
$ErrorActionPreference = "SilentlyContinue"
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type @"
using System; using System.Text; using System.Runtime.InteropServices;
public static class RadarWin {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumChildWindows(IntPtr p, EnumProc f, IntPtr l);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  // Chromium builds its web accessibility tree only after a client touches the render window.
  public static IntPtr RenderWindow(IntPtr top) {
    IntPtr found = IntPtr.Zero;
    EnumChildWindows(top, (h, l) => { var sb = new StringBuilder(64); GetClassName(h, sb, 64);
      if (sb.ToString() == "Chrome_RenderWidgetHostHWND") { found = h; return false; } return true; }, IntPtr.Zero);
    return found;
  }
}
"@
$AE = [System.Windows.Automation.AutomationElement]
$isButton = New-Object System.Windows.Automation.PropertyCondition($AE::ControlTypeProperty, [System.Windows.Automation.ControlType]::Button)
$woken = @{}

while ($true) {
  # A killed parent can't clean up its children on Windows, so the poller checks on it instead.
  if ($ParentPid -and -not (Get-Process -Id $ParentPid)) { exit }
  foreach ($app in $Apps) {
    $p = Get-Process -Name $app | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
    if (-not $p) { [Console]::Out.WriteLine((@{ app = $app; gone = $true } | ConvertTo-Json -Compress)); continue }
    $h = $p.MainWindowHandle
    if (-not $woken.ContainsKey("$h")) {
      $r = [RadarWin]::RenderWindow($h)
      if ($r -ne [IntPtr]::Zero) { $null = $AE::FromHandle($r).Current.Name }
      $woken["$h"] = $true
    }
    $names = @()
    try {
      foreach ($b in $AE::FromHandle($h).FindAll([System.Windows.Automation.TreeScope]::Descendants, $isButton)) {
        $c = $b.Current
        if ($c.Name -and $c.IsEnabled -and -not $c.IsOffscreen) { $names += $c.Name }
      }
    } catch {}
    [Console]::Out.WriteLine((@{ app = $app; pid = $p.Id; title = $p.MainWindowTitle; buttons = $names } | ConvertTo-Json -Compress))
  }
  [Console]::Out.Flush()
  Start-Sleep -Milliseconds $IntervalMs
}

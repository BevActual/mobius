# Can Mobius click and type in a program that lies behind yours, without your mouse, your keyboard or your window?
#   powershell -NoProfile -ExecutionPolicy Bypass -File separate-pointer.ps1 [-Out result.json]
# About two minutes. It opens its own made-up windows, a browser with an empty profile of its own, Paint (only if no
# Paint is open) and one made-up folder, sends clicks and letters straight to those windows, and closes them again.
# It never moves the real pointer, presses a real key, or touches a window it did not open.
# -Only forms, wpf, browser, paint or explorer tries just those, for a repeat.
param([string]$Out = (Join-Path $PSScriptRoot 'separate-pointer-result.json'), [string[]]$Only = @('forms', 'wpf', 'browser', 'paint', 'explorer'))
$Only = $Only -split ','
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System; using System.Collections.Generic; using System.Drawing; using System.Runtime.InteropServices;
using System.Text; using System.Threading;
public static class Mp {
  [StructLayout(LayoutKind.Sequential)] public struct P { public int X, Y; }
  [StructLayout(LayoutKind.Sequential)] public struct R { public int L, T, Rt, B; }
  delegate bool Each(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(Each e, IntPtr l);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowTextW(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassNameW(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool GetCursorPos(out P p);
  [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr h, out R r);
  [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr h, ref P p);
  [DllImport("user32.dll")] static extern bool ScreenToClient(IntPtr h, ref P p);
  [DllImport("user32.dll")] static extern IntPtr ChildWindowFromPointEx(IntPtr h, P p, uint flags);
  [DllImport("user32.dll")] static extern bool PostMessageW(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr h, IntPtr dc, uint flags);
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int t, uint f);
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr c);
  public static void Exact() { try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch (Exception) { } }
  public static string Title(IntPtr h) { var s = new StringBuilder(1024); GetWindowTextW(h, s, 1024); return s.ToString(); }
  public static string Class(IntPtr h) { var s = new StringBuilder(256); GetClassNameW(h, s, 256); return s.ToString(); }
  public static uint Pid(IntPtr h) { uint p; GetWindowThreadProcessId(h, out p); return p; }
  public static IntPtr[] Windows() {
    var all = new List<IntPtr>();
    EnumWindows(delegate(IntPtr h, IntPtr l) { if (IsWindowVisible(h) && Title(h) != "") all.Add(h); return true; }, IntPtr.Zero);
    return all.ToArray();
  }
  // Under your window, without coming to the front.
  public static void Behind(IntPtr h, IntPtr front, int x, int y, int w, int t) { SetWindowPos(h, front, x, y, w, t, 0x0010); }
  public static P Spot(IntPtr h, double across, double down) {
    R r; GetClientRect(h, out r); var p = new P(); p.X = (int)(r.Rt * across); p.Y = (int)(r.B * down);
    ClientToScreen(h, ref p); return p;
  }
  // The control at a spot inside the window, whatever lies over it on the screen.
  static IntPtr Deepest(IntPtr h, P at) {
    for (int i = 0; i < 30; i++) {
      var p = at; ScreenToClient(h, ref p);
      var c = ChildWindowFromPointEx(h, p, 1 | 4);   // not the hidden or see-through ones
      if (c == IntPtr.Zero || c == h) break;
      h = c;
    }
    return h;
  }
  static IntPtr At(IntPtr h, P at) { var p = at; ScreenToClient(h, ref p); return new IntPtr((p.Y << 16) | (p.X & 0xffff)); }
  static IntPtr To(IntPtr top, P at, string how) { return how == "window" ? top : Deepest(top, at); }
  static void Told(IntPtr top, IntPtr to, string how) {
    if (how != "told") return;                        // tells it that it is in front, though it isn't
    PostMessageW(top, 0x0086, new IntPtr(1), IntPtr.Zero); PostMessageW(top, 0x0006, new IntPtr(1), IntPtr.Zero);
    PostMessageW(to, 0x0007, IntPtr.Zero, IntPtr.Zero);
  }
  public static string Click(IntPtr top, P at, string how) {
    var to = To(top, at, how); Told(top, to, how); var l = At(to, at);
    PostMessageW(to, 0x0200, IntPtr.Zero, l); Thread.Sleep(40);
    PostMessageW(to, 0x0201, new IntPtr(1), l); Thread.Sleep(60);
    PostMessageW(to, 0x0202, IntPtr.Zero, l); Thread.Sleep(250);
    return Class(to);
  }
  public static void Drag(IntPtr top, P a, P b, string how) {
    var to = To(top, a, how); Told(top, to, how);
    PostMessageW(to, 0x0200, IntPtr.Zero, At(to, a)); PostMessageW(to, 0x0201, new IntPtr(1), At(to, a));
    for (int i = 1; i <= 20; i++) {
      var p = new P(); p.X = a.X + (b.X - a.X) * i / 20; p.Y = a.Y + (b.Y - a.Y) * i / 20;
      PostMessageW(to, 0x0200, new IntPtr(1), At(to, p)); Thread.Sleep(15);
    }
    PostMessageW(to, 0x0202, IntPtr.Zero, At(to, b)); Thread.Sleep(400);
  }
  public static void Type(IntPtr top, P at, string words, string how) {
    var to = To(top, at, how);
    foreach (char c in words) { PostMessageW(to, 0x0102, new IntPtr(c), new IntPtr(1)); Thread.Sleep(15); }
    Thread.Sleep(250);
  }
  // How many dots of the window's picture changed.
  public static Bitmap Picture(IntPtr h) {
    R r; GetClientRect(h, out r); var b = new Bitmap(Math.Max(1, r.Rt), Math.Max(1, r.B));
    using (var g = Graphics.FromImage(b)) { var dc = g.GetHdc(); PrintWindow(h, dc, 3); g.ReleaseHdc(dc); }
    return b;
  }
  public static int Changed(Bitmap a, Bitmap b) {
    if (a.Width != b.Width || a.Height != b.Height) return -1;
    int n = 0; for (int y = 0; y < a.Height; y += 3) for (int x = 0; x < a.Width; x += 3) if (a.GetPixel(x, y) != b.GetPixel(x, y)) n++;
    return n;
  }
  // Watches, all the while, whether your window lost the front or the pointer moved.
  static volatile bool watching; public static int FrontLost, PointerMoved; public static string Took = "";
  static Thread watcher;
  public static void Watch(IntPtr front) {
    FrontLost = 0; PointerMoved = 0; Took = ""; watching = true; P was; GetCursorPos(out was); bool lost = false;
    watcher = new Thread(delegate() {
      while (watching) {
        var f = GetForegroundWindow(); bool now = f != front;
        if (now && !lost) { FrontLost++; Took = Class(f); }
        lost = now; P p; GetCursorPos(out p); if (p.X != was.X || p.Y != was.Y) { PointerMoved++; was = p; }
        Thread.Sleep(2);
      }
    });
    watcher.IsBackground = true; watcher.Start();
  }
  public static void Rest() { watching = false; if (watcher != null) watcher.Join(); }
}
'@
[Mp]::Exact()
$scratch = Join-Path ([IO.Path]::GetTempPath()) ("mptry-" + [Guid]::NewGuid().ToString('N').Substring(0, 8))
[void](New-Item -ItemType Directory $scratch)
$started = New-Object Collections.ArrayList
$results = New-Object Collections.ArrayList
$folder = $null
function Wait-Window([scriptblock]$Which, [int]$Seconds = 20) {
  $until = (Get-Date).AddSeconds($Seconds)
  do { foreach ($h in [Mp]::Windows()) { if (& $Which $h) { return $h } }; Start-Sleep -Milliseconds 200 } while ((Get-Date) -lt $until)
  return [IntPtr]::Zero
}
function Start-Host($kind, $x, $y) {
  $p = Start-Process powershell -PassThru -NoNewWindow -ArgumentList '-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-File', "`"$PSScriptRoot\host.ps1`"", '-Kind', $kind, '-X', $x, '-Y', $y
  [void]$started.Add($p)
}
function Add-Result($program, $how, $what, $worked, $note = '') {
  $r = [ordered]@{ program = $program; how = $how; what = $what; worked = [bool]$worked; frontLost = [Mp]::FrontLost; tookFront = [Mp]::Took; pointerMoved = [Mp]::PointerMoved; note = $note }
  [void]$results.Add($r)
  '{0,-9} {1,-8} {2,-6} worked={3,-5} your window lost the front {4}x, pointer moved {5}x {6}' -f $program, $how, $what, $r.worked, $r.frontLost, $r.pointerMoved, $note
}
# Clicks, then types, and reads in the title what reached the window.
function Try-Titled($program, $h) {
  foreach ($how in 'control', 'window', 'told') {
    if (-not (Wait-Front)) { Add-Result $program $how 'click' $false 'NOT TRIED: your window was not in front'; continue }
    $before = [Mp]::Title($h); $n = if ($before -match 'clicks=(\d+)') { [int]$Matches[1] } else { 0 }
    [Mp]::Watch($front)
    $class = [Mp]::Click($h, [Mp]::Spot($h, 0.5, 0.15), $how)
    [Mp]::Rest()
    $after = [Mp]::Title($h)
    Add-Result $program $how 'click' ($after -match "clicks=$($n + 1)( |$)") "($class)"
    if (-not (Wait-Front)) { Add-Result $program $how 'type' $false 'NOT TRIED: your window was not in front'; continue }
    $spot = [Mp]::Spot($h, 0.5, 0.85); $words = "$how ok"
    [Mp]::Watch($front)
    [void][Mp]::Click($h, $spot, $how); [Mp]::Type($h, $spot, $words, $how)
    [Mp]::Rest()
    Add-Result $program $how 'type' ([Mp]::Title($h).Contains($words))
  }
  Try-Own $program $h
}
# The button's and the field's own actions, through UI Automation, as Mobius uses them today: no pointer, no keys.
function Try-Own($program, $h) {
  $of = { param($type) (New-Object Windows.Automation.PropertyCondition([Windows.Automation.AutomationElement]::ControlTypeProperty, $type)) }
  foreach ($what in 'click', 'type') {
    if (-not (Wait-Front)) { Add-Result $program 'own' $what $false 'NOT TRIED: your window was not in front'; continue }
    $note = ''; $n = if ([Mp]::Title($h) -match 'clicks=(\d+)') { [int]$Matches[1] } else { 0 }
    [Mp]::Watch($front)
    try {
      $root = [Windows.Automation.AutomationElement]::FromHandle($h)
      if ($what -eq 'click') {
        $all = $root.FindAll('Descendants', (& $of ([Windows.Automation.ControlType]::Button)))
        $one = $all | Where-Object { $_.Current.Name -eq 'Press me' } | Select-Object -First 1
        if ($one) { $one.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke() } else { $note = 'no button found' }
      } else {
        $one = $root.FindFirst('Descendants', (& $of ([Windows.Automation.ControlType]::Edit)))
        if (-not $one) { $one = $root.FindFirst('Descendants', (& $of ([Windows.Automation.ControlType]::Document))) }
        if ($one) { $one.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern).SetValue('own ok') } else { $note = 'no field found' }
      }
    } catch { $note = $_.Exception.Message }
    Start-Sleep -Milliseconds 500
    [Mp]::Rest()
    $title = [Mp]::Title($h)
    Add-Result $program 'own' $what $(if ($what -eq 'click') { $title -match "clicks=$($n + 1)( |$)" } else { $title.Contains('own ok') }) $note
  }
}
# Any window that isn't being tried may be in front, and becomes the one that is watched. The script never forces it.
function Wait-Front {
  $until = (Get-Date).AddSeconds(90); $asked = $false
  while ($true) {
    $now = [Mp]::GetForegroundWindow()
    if ($now -ne [IntPtr]::Zero -and $tried -notcontains $now) { $script:front = $now; break }
    if (-not $asked) { Write-Host 'Bring any program forward that is not one of the windows being tried.'; $asked = $true }
    if ((Get-Date) -gt $until) { return $false }
    Start-Sleep -Milliseconds 100
  }
  Start-Sleep -Milliseconds 300
  return $true
}
try {
  if ($Only -contains 'forms') { Start-Host 'forms' 160 140 }
  if ($Only -contains 'wpf') { Start-Host 'wpf' 160 140 }
  $page = Join-Path $scratch 'page.html'
  @'
<!doctype html><meta charset="utf-8"><title>MPTRY browser clicks=0 text=</title>
<style>html,body{margin:0;height:100%}button,textarea{display:block;width:100%;box-sizing:border-box;border:0}button{height:60%}textarea{height:40%}</style>
<button>Press me</button><textarea></textarea>
<script>let n=0;const t=document.querySelector('textarea');const say=()=>{document.title=`MPTRY browser clicks=${n} text=${t.value}`};
document.querySelector('button').onclick=()=>{n++;say()};t.oninput=say</script>
'@ | Set-Content -Encoding UTF8 $page
  $edge = @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
  if ($edge -and $Only -contains 'browser') {
    [void]$started.Add((Start-Process $edge -PassThru -ArgumentList "--user-data-dir=`"$scratch\browser`"", '--no-first-run', '--no-default-browser-check', '--disable-sync', '--window-size=520,420', '--window-position=160,140', "--app=file:///$($page -replace '\\','/')"))
  }
  $forms = if ($Only -contains 'forms') { Wait-Window { param($h) [Mp]::Title($h) -like 'MPTRY forms*' } } else { [IntPtr]::Zero }
  $wpf = if ($Only -contains 'wpf') { Wait-Window { param($h) [Mp]::Title($h) -like 'MPTRY wpf*' } } else { [IntPtr]::Zero }
  $browser = if ($edge -and $Only -contains 'browser') { Wait-Window { param($h) [Mp]::Title($h) -like 'MPTRY browser*' } } else { [IntPtr]::Zero }
  # Paint only when none is open: nobody's picture is touched.
  $paint = [IntPtr]::Zero; $paintNote = 'NOT TRIED: a Paint was already open'
  if ($Only -contains 'paint' -and -not (Get-Process mspaint -ErrorAction SilentlyContinue)) {
    $paintNote = 'NOT TRIED: no Paint window came'
    try { [void](Start-Process mspaint); $paint = Wait-Window { param($h) [Mp]::Class($h) -eq 'MSPaintApp' } } catch { $paintNote = "NOT TRIED: $($_.Exception.Message)" }
    if ($paint -ne [IntPtr]::Zero) { [void]$started.Add((Get-Process -Id ([Mp]::Pid($paint)))) }
  }
  $files = Join-Path $scratch 'mptry-folder'; [void](New-Item -ItemType Directory $files)
  1..3 | ForEach-Object { "made up $_" | Set-Content (Join-Path $files "file $_.txt") }
  $shell = New-Object -ComObject Shell.Application
  $folderWindow = [IntPtr]::Zero
  if ($Only -contains 'explorer') {
    $shell.Open($files)
    $folderWindow = Wait-Window { param($h) [Mp]::Class($h) -eq 'CabinetWClass' -and [Mp]::Title($h) -like 'mptry-folder*' }
  }
  if ($folderWindow -ne [IntPtr]::Zero) { $folder = $shell.Windows() | Where-Object { [IntPtr][int64]$_.HWND -eq $folderWindow } | Select-Object -First 1 }

  # Whatever program is in front stands for yours: it is only watched, never touched. A window of the script's own is
  # opened for that only when one of the windows to be tried came to the front.
  $script:tried = @($forms, $wpf, $browser, $paint, $folderWindow) | Where-Object { $_ -ne [IntPtr]::Zero }
  Start-Sleep 1
  $front = [Mp]::GetForegroundWindow()
  if ($front -eq [IntPtr]::Zero -or $tried -contains $front) {
    Start-Host 'front' 100 80
    $front = Wait-Window { param($h) [Mp]::Title($h) -eq 'MPTRY front' }
    if ($front -eq [IntPtr]::Zero) { throw 'The window that stands for yours did not open.' }
  }
  foreach ($h in $forms, $wpf, $browser) { if ($h -ne [IntPtr]::Zero) { [Mp]::Behind($h, $front, 160, 140, 560, 460) } }
  foreach ($h in $paint, $folderWindow) { if ($h -ne [IntPtr]::Zero) { [Mp]::Behind($h, $front, 130, 120, 860, 640) } }
  Start-Sleep 1

  if ($forms -ne [IntPtr]::Zero) { Try-Titled 'forms' $forms }
  if ($wpf -ne [IntPtr]::Zero) { Try-Titled 'wpf' $wpf }
  if ($browser -ne [IntPtr]::Zero) { Try-Titled 'browser' $browser }

  foreach ($how in 'control', 'window', 'told') {
    if ($Only -notcontains 'paint') { break }
    if ($paint -eq [IntPtr]::Zero) { [Mp]::FrontLost = 0; [Mp]::PointerMoved = 0; [Mp]::Took = ''; Add-Result 'paint' $how 'draw' $false $paintNote; continue }
    if (-not (Wait-Front)) { Add-Result 'paint' $how 'draw' $false 'NOT TRIED: your window was not in front'; continue }
    $a = [Mp]::Picture($paint); $down = @{ control = 0.5; window = 0.55; told = 0.6 }[$how]
    [Mp]::Watch($front)
    [Mp]::Drag($paint, [Mp]::Spot($paint, 0.2, $down), [Mp]::Spot($paint, 0.45, $down), $how)
    [Mp]::Rest()
    $b = [Mp]::Picture($paint); $n = [Mp]::Changed($a, $b)
    $b.Save((Join-Path (Split-Path $Out) "paint-$how.png")); $a.Dispose(); $b.Dispose()
    Add-Result 'paint' $how 'draw' ($n -gt 20) "($n dots changed: look at paint-$how.png)"
  }

  if ($folder) {
    $i = 0
    foreach ($how in 'control', 'window', 'told') {
      $i++; $name = "file $i.txt"
      if (-not (Wait-Front)) { Add-Result 'explorer' $how 'click' $false 'NOT TRIED: your window was not in front'; continue }
      $root = [Windows.Automation.AutomationElement]::FromHandle($folderWindow)
      $items = $root.FindAll('Descendants', (New-Object Windows.Automation.PropertyCondition([Windows.Automation.AutomationElement]::ControlTypeProperty, [Windows.Automation.ControlType]::ListItem)))
      $item = $items | Where-Object { $_.Current.Name -in $name, "file $i" } | Select-Object -First 1
      if (-not $item) { Add-Result 'explorer' $how 'click' $false "NOT TRIED: $name was not found"; continue }
      $r = $item.Current.BoundingRectangle; $p = New-Object Mp+P; $p.X = [int]($r.X + [Math]::Min(60, $r.Width / 2)); $p.Y = [int]($r.Y + $r.Height / 2)
      [Mp]::Watch($front)
      $class = [Mp]::Click($folderWindow, $p, $how)
      [Mp]::Rest()
      $chosen = @($folder.Document.SelectedItems() | ForEach-Object { $_.Path } | ForEach-Object { Split-Path $_ -Leaf })
      Add-Result 'explorer' $how 'click' ($chosen -contains $name) "($class)"
    }
  }
} finally {
  [Mp]::Rest()
  if ($folder) { try { $folder.Quit() } catch { } }
  # Only what this script started. The browser has a profile of its own, so all of its processes name the scratch folder.
  foreach ($p in $started) { try { if (-not $p.HasExited) { $p.Kill() } } catch { } }
  $mine = Split-Path $scratch -Leaf
  Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | Where-Object { $_.CommandLine -like "*$mine*" } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  Start-Sleep 1
  Remove-Item -Recurse -Force $scratch -ErrorAction SilentlyContinue
  ConvertTo-Json -Depth 4 -InputObject @($results) | Set-Content -Encoding UTF8 $Out
  "Saved: $Out"
}

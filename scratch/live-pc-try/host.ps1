# A made-up window for separate-pointer.ps1: a button fills the top 60 %, a text box the rest. Its title tells what
# reached it: "MPTRY <kind> clicks=<n> text=<words>". Nothing is saved.
param([string]$Kind, [int]$X, [int]$Y, [int]$Seconds = 180)
if ($Kind -eq 'wpf') {
  Add-Type -AssemblyName PresentationFramework, PresentationCore, WindowsBase
  $w = New-Object Windows.Window
  $w.WindowStartupLocation = 'Manual'; $w.Left = $X; $w.Top = $Y; $w.Width = 520; $w.Height = 420
  $w.ShowActivated = $false
  $g = New-Object Windows.Controls.Grid
  foreach ($part in 6, 4) {
    $r = New-Object Windows.Controls.RowDefinition
    $r.Height = New-Object Windows.GridLength($part, [Windows.GridUnitType]::Star)
    $g.RowDefinitions.Add($r)
  }
  $b = New-Object Windows.Controls.Button; $b.Content = 'Press me'
  $t = New-Object Windows.Controls.TextBox; [Windows.Controls.Grid]::SetRow($t, 1)
  [void]$g.Children.Add($b); [void]$g.Children.Add($t); $w.Content = $g
  $script:n = 0
  $say = { $w.Title = "MPTRY wpf clicks=$($script:n) text=$($t.Text)" }
  $b.Add_Click({ $script:n++; & $say }); $t.Add_TextChanged({ & $say }); & $say
  $timer = New-Object Windows.Threading.DispatcherTimer
  $timer.Interval = [TimeSpan]::FromSeconds($Seconds); $timer.Add_Tick({ $w.Close() }); $timer.Start()
  [void]$w.ShowDialog()
} else {
  Add-Type -AssemblyName System.Windows.Forms, System.Drawing
  # Shown without coming to the front, unless it stands for your window.
  Add-Type -ReferencedAssemblies System.Windows.Forms -TypeDefinition 'public class MpBeside : System.Windows.Forms.Form { protected override bool ShowWithoutActivation { get { return true; } } }'
  $f = if ($Kind -eq 'front') { New-Object Windows.Forms.Form } else { New-Object MpBeside }
  $f.StartPosition = 'Manual'; $f.Location = New-Object Drawing.Point($X, $Y)
  $f.ClientSize = New-Object Drawing.Size(520, 420)
  $t = New-Object Windows.Forms.TextBox; $t.Multiline = $true; $t.Dock = 'Bottom'; $t.Height = 168
  if ($Kind -eq 'front') {
    # The program "you" are in: it lies over all the others.
    $f.ClientSize = New-Object Drawing.Size(900, 700); $t.Height = 600; $f.Text = 'MPTRY front'
    $f.Controls.Add($t); $f.Add_Shown({ $f.Activate(); $t.Focus() })
  } else {
    $b = New-Object Windows.Forms.Button; $b.Text = 'Press me'; $b.Dock = 'Fill'
    $f.Controls.Add($b); $f.Controls.Add($t)
    $script:n = 0
    $say = { $f.Text = "MPTRY forms clicks=$($script:n) text=$($t.Text)" }
    $b.Add_Click({ $script:n++; & $say }); $t.Add_TextChanged({ & $say }); & $say
  }
  $timer = New-Object Windows.Forms.Timer
  $timer.Interval = $Seconds * 1000; $timer.Add_Tick({ $f.Close() }); $timer.Start()
  [void]$f.ShowDialog()
}

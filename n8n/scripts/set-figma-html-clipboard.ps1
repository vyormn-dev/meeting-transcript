param(
  [Parameter(Mandatory = $true)]
  [string]$Path
)

Add-Type -AssemblyName System.Windows.Forms
$html = [System.IO.File]::ReadAllText($Path)
[System.Windows.Forms.Clipboard]::SetText($html, [System.Windows.Forms.TextDataFormat]::Html)
Write-Output ("clipboard_html_bytes=" + $html.Length)

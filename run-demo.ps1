$ErrorActionPreference = 'Stop'
$siteRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot 'lexi-v1'))
$server = [System.Net.HttpListener]::new()
$server.Prefixes.Add('http://localhost:8765/')

$contentTypes = @{
  '.html' = 'text/html; charset=utf-8'
  '.css' = 'text/css; charset=utf-8'
  '.js' = 'text/javascript; charset=utf-8'
  '.mjs' = 'text/javascript; charset=utf-8'
  '.json' = 'application/json; charset=utf-8'
  '.png' = 'image/png'
}

try {
  $server.Start()
  Write-Host 'Lexi demo dang chay tai http://localhost:8765/lexi-v1/'
  Write-Host 'Mo dia chi tren trong trinh duyet. Nhan Ctrl+C de dung.'

  while ($server.IsListening) {
    $request = $server.GetContext()
    $response = $request.Response
    $response.Headers['Cache-Control'] = 'no-store'

    try {
      $urlPath = [System.Uri]::UnescapeDataString($request.Request.Url.AbsolutePath)
      if ($urlPath -eq '/') {
        $response.Redirect('/lexi-v1/')
        continue
      }
      if (-not $urlPath.StartsWith('/lexi-v1/', [System.StringComparison]::OrdinalIgnoreCase)) {
        $response.StatusCode = 404
        continue
      }

      $relativePath = $urlPath.Substring('/lexi-v1/'.Length)
      if ([string]::IsNullOrEmpty($relativePath)) {
        $relativePath = 'index.html'
      }

      if ($relativePath -eq 'config.js') {
        $body = "window.LEXI_CONFIG = {supabaseUrl: '', supabaseKey: '', dailyNew: 10, dailyReview: 50};"
        $bytes = [System.Text.Encoding]::UTF8.GetBytes($body)
        $response.ContentType = $contentTypes['.js']
      } else {
        $filePath = [System.IO.Path]::GetFullPath((Join-Path $siteRoot ($relativePath.Replace('/', [System.IO.Path]::DirectorySeparatorChar))))
        if (-not $filePath.StartsWith($siteRoot + [System.IO.Path]::DirectorySeparatorChar, [System.StringComparison]::OrdinalIgnoreCase) -or
            -not [System.IO.File]::Exists($filePath)) {
          $response.StatusCode = 404
          continue
        }

        $extension = [System.IO.Path]::GetExtension($filePath).ToLowerInvariant()
        if (-not $contentTypes.ContainsKey($extension)) {
          $response.StatusCode = 404
          continue
        }
        $bytes = [System.IO.File]::ReadAllBytes($filePath)
        $response.ContentType = $contentTypes[$extension]
      }

      $response.ContentLength64 = $bytes.Length
      $response.OutputStream.Write($bytes, 0, $bytes.Length)
    } catch {
      $response.StatusCode = 500
      Write-Warning $_
    } finally {
      $response.Close()
    }
  }
} finally {
  $server.Stop()
  $server.Close()
}

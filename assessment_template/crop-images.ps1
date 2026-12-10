$inputFolder = "C:\Users\u002730\OneDrive - myAvaloq home\accessibility\assessments\2026\WhiteLabel-mobile\Android\img\"
$outputFolder = "C:\Users\u002730\OneDrive - myAvaloq home\accessibility\assessments\2026\WhiteLabel-mobile\Android\img_proc"
$cropTop = 65

Add-Type -AssemblyName System.Drawing

if (!(Test-Path $outputFolder)) {
    New-Item -ItemType Directory -Path $outputFolder | Out-Null
}

Get-ChildItem $inputFolder -File | Where-Object {
    $_.Extension -match "^\.(png|jpg|jpeg)$"
} | ForEach-Object {
    $img = [System.Drawing.Image]::FromFile($_.FullName)

    $newWidth = $img.Width
    $newHeight = $img.Height - $cropTop

    if ($newHeight -gt 0) {
        $bitmap = New-Object System.Drawing.Bitmap $newWidth, $newHeight
        $graphics = [System.Drawing.Graphics]::FromImage($bitmap)

        $sourceRect = New-Object System.Drawing.Rectangle 0, $cropTop, $newWidth, $newHeight
        $destRect = New-Object System.Drawing.Rectangle 0, 0, $newWidth, $newHeight

        $graphics.DrawImage($img, $destRect, $sourceRect, [System.Drawing.GraphicsUnit]::Pixel)

        $outPath = Join-Path $outputFolder $_.Name
        $bitmap.Save($outPath, $img.RawFormat)

        $graphics.Dispose()
        $bitmap.Dispose()
    }

    $img.Dispose()
}
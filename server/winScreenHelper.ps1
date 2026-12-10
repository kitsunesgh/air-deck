Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Windows.Forms

Add-Type -ReferencedAssemblies System.Drawing, System.Windows.Forms -TypeDefinition @"
using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Windows.Forms;

public static class AirDeckScreen {
    [StructLayout(LayoutKind.Sequential)]
    struct POINT {
        public int X;
        public int Y;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct CURSORINFO {
        public int cbSize;
        public int flags;
        public IntPtr hCursor;
        public POINT ptScreenPos;
    }

    [DllImport("user32.dll")]
    public static extern bool SetProcessDPIAware();

    [DllImport("user32.dll")]
    static extern bool GetCursorInfo(out CURSORINFO pci);

    [DllImport("user32.dll")]
    static extern bool DrawIconEx(
        IntPtr hdc, int xLeft, int yTop, IntPtr hIcon,
        int cxWidth, int cyWidth, int istepIfAniCur,
        IntPtr hbrFlickerFreeDraw, int diFlags);

    static ImageCodecInfo jpegCodec;
    static Bitmap fullBmp;
    static Bitmap scaledBmp;
    static Graphics fullG;
    static Graphics scaledG;
    static MemoryStream reusableMs = new MemoryStream(131072);
    static EncoderParameters encParams = new EncoderParameters(1);
    static long lastQuality = -1;
    static int lastSrcW = 0, lastSrcH = 0;
    static int lastDstW = 0, lastDstH = 0;

    static AirDeckScreen() {
        foreach (var c in ImageCodecInfo.GetImageEncoders()) {
            if (c.MimeType == "image/jpeg") {
                jpegCodec = c;
                break;
            }
        }
    }

    public static byte[] CaptureJpeg(double scale, long quality) {
        Rectangle bounds = Screen.PrimaryScreen.Bounds;
        int srcW = bounds.Width;
        int srcH = bounds.Height;
        if (srcW <= 0 || srcH <= 0) return null;

        int dstW = Math.Max(320, (int)Math.Round(srcW * scale));
        int dstH = Math.Max(180, (int)Math.Round(srcH * scale));

        if (fullBmp == null || lastSrcW != srcW || lastSrcH != srcH) {
            if (fullG != null) fullG.Dispose();
            if (fullBmp != null) fullBmp.Dispose();
            fullBmp = new Bitmap(srcW, srcH, PixelFormat.Format24bppRgb);
            fullG = Graphics.FromImage(fullBmp);
            lastSrcW = srcW;
            lastSrcH = srcH;
        }

        fullG.CopyFromScreen(bounds.X, bounds.Y, 0, 0, bounds.Size, CopyPixelOperation.SourceCopy);

        // Draw real Windows cursor
        CURSORINFO ci = new CURSORINFO();
        ci.cbSize = Marshal.SizeOf(typeof(CURSORINFO));
        if (GetCursorInfo(out ci) && (ci.flags & 0x00000001) != 0) {
            IntPtr hdc = fullG.GetHdc();
            try {
                DrawIconEx(
                    hdc,
                    ci.ptScreenPos.X - bounds.X,
                    ci.ptScreenPos.Y - bounds.Y,
                    ci.hCursor,
                    0, 0, 0, IntPtr.Zero, 0x0003);
            } finally {
                fullG.ReleaseHdc(hdc);
            }
        }

        Bitmap target = fullBmp;
        if (dstW != srcW || dstH != srcH) {
            if (scaledBmp == null || lastDstW != dstW || lastDstH != dstH) {
                if (scaledG != null) scaledG.Dispose();
                if (scaledBmp != null) scaledBmp.Dispose();
                scaledBmp = new Bitmap(dstW, dstH, PixelFormat.Format24bppRgb);
                scaledG = Graphics.FromImage(scaledBmp);
                scaledG.CompositingMode = CompositingMode.SourceCopy;
                scaledG.CompositingQuality = CompositingQuality.HighSpeed;
                scaledG.InterpolationMode = InterpolationMode.Low;
                scaledG.PixelOffsetMode = PixelOffsetMode.HighSpeed;
                scaledG.SmoothingMode = SmoothingMode.None;
                lastDstW = dstW;
                lastDstH = dstH;
            }
            scaledG.DrawImage(fullBmp, 0, 0, dstW, dstH);
            target = scaledBmp;
        }

        if (lastQuality != quality) {
            if (encParams.Param[0] != null) encParams.Param[0].Dispose();
            encParams.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, quality);
            lastQuality = quality;
        }

        reusableMs.SetLength(0);
        target.Save(reusableMs, jpegCodec, encParams);
        return reusableMs.ToArray();
    }
}
"@

[AirDeckScreen]::SetProcessDPIAware() | Out-Null

$stdout = [Console]::OpenStandardOutput()
$reader = New-Object System.IO.StreamReader([Console]::OpenStandardInput(), [System.Text.Encoding]::UTF8)

$readyBytes = [System.Text.Encoding]::ASCII.GetBytes("RDY!")
$stdout.Write($readyBytes, 0, 4)
$stdout.Flush()

while ($true) {
    $line = $reader.ReadLine()
    if ($null -eq $line) { break }
    $line = $line.Trim()
    if (-not $line) { continue }

    $parts = $line.Split([char[]]@(' '))
    if ($parts[0] -eq "SNAP") {
        $scale = if ($parts.Length -ge 2) { [double]::Parse($parts[1], [System.Globalization.CultureInfo]::InvariantCulture) } else { 0.54 }
        $qual = if ($parts.Length -ge 3) { [long]$parts[2] } else { 46 }
        try {
            $jpg = [AirDeckScreen]::CaptureJpeg($scale, $qual)
            if ($null -ne $jpg -and $jpg.Length -gt 0) {
                $lenBytes = [BitConverter]::GetBytes([int]$jpg.Length)
                $stdout.Write($lenBytes, 0, 4)
                $stdout.Write($jpg, 0, $jpg.Length)
                $stdout.Flush()
            } else {
                $zero = [BitConverter]::GetBytes([int]0)
                $stdout.Write($zero, 0, 4)
                $stdout.Flush()
            }
        } catch {
            $zero = [BitConverter]::GetBytes([int]0)
            $stdout.Write($zero, 0, 4)
            $stdout.Flush()
        }
    }
}

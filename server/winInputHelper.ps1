Add-Type -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

public static class AirDeckWin32 {
    [StructLayout(LayoutKind.Sequential)]
    public struct POINT {
        public int X;
        public int Y;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct INPUT {
        public uint type;
        public InputUnion U;
    }

    [StructLayout(LayoutKind.Explicit)]
    struct InputUnion {
        [FieldOffset(0)] public MOUSEINPUT mi;
        [FieldOffset(0)] public KEYBDINPUT ki;
        [FieldOffset(0)] public HARDWAREINPUT hi;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct MOUSEINPUT {
        public int dx;
        public int dy;
        public uint mouseData;
        public uint dwFlags;
        public uint time;
        public IntPtr dwExtraInfo;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct KEYBDINPUT {
        public ushort wVk;
        public ushort wScan;
        public uint dwFlags;
        public uint time;
        public IntPtr dwExtraInfo;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct HARDWAREINPUT {
        public uint uMsg;
        public ushort wParamL;
        public ushort wParamH;
    }

    const uint INPUT_MOUSE = 0;
    const uint INPUT_KEYBOARD = 1;

    const uint MOUSEEVENTF_MOVE = 0x0001;
    const uint MOUSEEVENTF_LEFTDOWN = 0x0002;
    const uint MOUSEEVENTF_LEFTUP = 0x0004;
    const uint MOUSEEVENTF_RIGHTDOWN = 0x0008;
    const uint MOUSEEVENTF_RIGHTUP = 0x0010;
    const uint MOUSEEVENTF_MIDDLEDOWN = 0x0020;
    const uint MOUSEEVENTF_MIDDLEUP = 0x0040;
    const uint MOUSEEVENTF_WHEEL = 0x0800;
    const uint MOUSEEVENTF_HWHEEL = 0x1000;

    const uint KEYEVENTF_EXTENDEDKEY = 0x0001;
    const uint KEYEVENTF_KEYUP = 0x0002;
    const uint KEYEVENTF_UNICODE = 0x0004;
    const uint KEYEVENTF_SCANCODE = 0x0008;

    [DllImport("user32.dll")]
    public static extern bool SetProcessDPIAware();

    [DllImport("user32.dll")]
    static extern int GetSystemMetrics(int nIndex);

    [DllImport("user32.dll", SetLastError = true)]
    public static extern bool GetCursorPos(out POINT lpPoint);

    [DllImport("user32.dll", SetLastError = true)]
    static extern bool SetCursorPos(int X, int Y);

    [DllImport("user32.dll", SetLastError = true)]
    static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);

    [DllImport("user32.dll")]
    static extern uint MapVirtualKey(uint uCode, uint uMapType);

    [DllImport("user32.dll")]
    public static extern bool LockWorkStation();

    static HashSet<ushort> heldKeys = new HashSet<ushort>();
    static HashSet<string> heldButtons = new HashSet<string>();

    public static bool CanControlDesktop() {
        POINT p;
        return GetCursorPos(out p);
    }

    public static void MoveToNormalized(double nx, double ny) {
        int sw = GetSystemMetrics(0);
        int sh = GetSystemMetrics(1);
        if (sw <= 0 || sh <= 0) return;
        int x = (int)Math.Round(Math.Max(0.0, Math.Min(1.0, nx)) * (sw - 1));
        int y = (int)Math.Round(Math.Max(0.0, Math.Min(1.0, ny)) * (sh - 1));
        SetCursorPos(x, y);
    }

    public static void MoveBy(int dx, int dy) {
        if (dx == 0 && dy == 0) return;
        INPUT[] inputs = new INPUT[1];
        inputs[0].type = INPUT_MOUSE;
        inputs[0].U.mi.dx = dx;
        inputs[0].U.mi.dy = dy;
        inputs[0].U.mi.dwFlags = MOUSEEVENTF_MOVE;
        uint sent = SendInput(1, inputs, Marshal.SizeOf(typeof(INPUT)));
        if (sent == 0) {
            POINT p;
            if (GetCursorPos(out p)) {
                SetCursorPos(p.X + dx, p.Y + dy);
            }
        }
    }

    public static void MouseFlag(uint flag, uint data = 0) {
        INPUT[] inputs = new INPUT[1];
        inputs[0].type = INPUT_MOUSE;
        inputs[0].U.mi.dwFlags = flag;
        inputs[0].U.mi.mouseData = data;
        SendInput(1, inputs, Marshal.SizeOf(typeof(INPUT)));
    }

    public static void MouseDown(string btn) {
        heldButtons.Add(btn);
        if (btn == "right") MouseFlag(MOUSEEVENTF_RIGHTDOWN);
        else if (btn == "middle") MouseFlag(MOUSEEVENTF_MIDDLEDOWN);
        else MouseFlag(MOUSEEVENTF_LEFTDOWN);
    }

    public static void MouseUp(string btn) {
        heldButtons.Remove(btn);
        if (btn == "right") MouseFlag(MOUSEEVENTF_RIGHTUP);
        else if (btn == "middle") MouseFlag(MOUSEEVENTF_MIDDLEUP);
        else MouseFlag(MOUSEEVENTF_LEFTUP);
    }

    public static void Click(string btn) {
        MouseDown(btn);
        MouseUp(btn);
    }

    public static void Scroll(int delta, bool horizontal) {
        MouseFlag(horizontal ? MOUSEEVENTF_HWHEEL : MOUSEEVENTF_WHEEL, unchecked((uint)delta));
    }

    public static void TypeUnicode(string text) {
        if (string.IsNullOrEmpty(text)) return;
        var list = new List<INPUT>(text.Length * 2);
        foreach (char ch in text) {
            if (ch == '\r') continue;
            if (ch == '\n') {
                SendVk(0x0D, false);
                SendVk(0x0D, true);
                continue;
            }
            INPUT down = new INPUT();
            down.type = INPUT_KEYBOARD;
            down.U.ki.wVk = 0;
            down.U.ki.wScan = ch;
            down.U.ki.dwFlags = KEYEVENTF_UNICODE;
            list.Add(down);

            INPUT up = new INPUT();
            up.type = INPUT_KEYBOARD;
            up.U.ki.wVk = 0;
            up.U.ki.wScan = ch;
            up.U.ki.dwFlags = KEYEVENTF_UNICODE | KEYEVENTF_KEYUP;
            list.Add(up);
        }
        if (list.Count > 0) {
            SendInput((uint)list.Count, list.ToArray(), Marshal.SizeOf(typeof(INPUT)));
        }
    }

    // Hardware ScanCode-enabled key event (works in AAA games like The Last of Us, Cyberpunk, GTA, FPS!)
    public static void SendVk(ushort vk, bool keyUp) {
        if (keyUp) heldKeys.Remove(vk);
        else heldKeys.Add(vk);

        INPUT[] inputs = new INPUT[1];
        inputs[0].type = INPUT_KEYBOARD;
        bool isMedia = (vk >= 0xAD && vk <= 0xB3);
        bool isExtended = (vk >= 0x21 && vk <= 0x2E) || vk == 0x5B || vk == 0x5C || isMedia;

        if (isMedia) {
            inputs[0].U.ki.wVk = vk;
            inputs[0].U.ki.wScan = 0;
            inputs[0].U.ki.dwFlags = (keyUp ? KEYEVENTF_KEYUP : 0) | KEYEVENTF_EXTENDEDKEY;
        } else {
            ushort scan = (ushort)MapVirtualKey(vk, 0);
            inputs[0].U.ki.wVk = vk;
            inputs[0].U.ki.wScan = scan;
            uint flags = keyUp ? KEYEVENTF_KEYUP : 0;
            if (scan != 0) flags |= KEYEVENTF_SCANCODE;
            if (isExtended) flags |= KEYEVENTF_EXTENDEDKEY;
            inputs[0].U.ki.dwFlags = flags;
        }
        SendInput(1, inputs, Marshal.SizeOf(typeof(INPUT)));
    }

    public static void TapCombo(ushort[] vks) {
        if (vks == null || vks.Length == 0) return;
        for (int i = 0; i < vks.Length; i++) SendVk(vks[i], false);
        for (int i = vks.Length - 1; i >= 0; i--) SendVk(vks[i], true);
    }

    public static void ReleaseAll() {
        var keysCopy = new List<ushort>(heldKeys);
        foreach (ushort vk in keysCopy) {
            SendVk(vk, true);
        }
        var btnsCopy = new List<string>(heldButtons);
        foreach (string b in btnsCopy) {
            MouseUp(b);
        }
    }
}
"@

[AirDeckWin32]::SetProcessDPIAware() | Out-Null

$vkMap = @{
    "backspace" = [uint16]0x08
    "tab"       = [uint16]0x09
    "enter"     = [uint16]0x0D
    "shift"     = [uint16]0x10
    "lshift"    = [uint16]0xA0
    "ctrl"      = [uint16]0x11
    "lctrl"     = [uint16]0xA2
    "alt"       = [uint16]0x12
    "escape"    = [uint16]0x1B
    "esc"       = [uint16]0x1B
    "space"     = [uint16]0x20
    "pageup"    = [uint16]0x21
    "pagedown"  = [uint16]0x22
    "end"       = [uint16]0x23
    "home"      = [uint16]0x24
    "left"      = [uint16]0x25
    "up"        = [uint16]0x26
    "right"     = [uint16]0x27
    "down"      = [uint16]0x28
    "delete"    = [uint16]0x2E
    "del"       = [uint16]0x2E
    "win"       = [uint16]0x5B
    "f1"        = [uint16]0x70
    "f2"        = [uint16]0x71
    "f3"        = [uint16]0x72
    "f4"        = [uint16]0x73
    "f5"        = [uint16]0x74
    "f6"        = [uint16]0x75
    "f7"        = [uint16]0x76
    "f8"        = [uint16]0x77
    "f9"        = [uint16]0x78
    "f10"       = [uint16]0x79
    "f11"       = [uint16]0x7A
    "f12"       = [uint16]0x7B
    "mute"      = [uint16]0xAD
    "voldown"   = [uint16]0xAE
    "volup"     = [uint16]0xAF
    "next"      = [uint16]0xB0
    "prev"      = [uint16]0xB1
    "playpause" = [uint16]0xB3
}

for ($c = 65; $c -le 90; $c++) {
    $vkMap[([char]$c).ToString().ToLower()] = [uint16]$c
}
for ($c = 48; $c -le 57; $c++) {
    $vkMap[([char]$c).ToString()] = [uint16]$c
}

$canControl = [AirDeckWin32]::CanControlDesktop()
if ($canControl) {
    Write-Output "READY OK"
} else {
    Write-Output "READY RESTRICTED"
}
[Console]::Out.Flush()

$reader = New-Object System.IO.StreamReader([Console]::OpenStandardInput(), [System.Text.Encoding]::UTF8)

while ($true) {
    $line = $reader.ReadLine()
    if ($null -eq $line) { break }
    $line = $line.Trim()
    if (-not $line) { continue }

    try {
        $parts = $line.Split([char[]]@(' '), 3)
        $cmd = $parts[0]

        switch ($cmd) {
            "M" {
                if ($parts.Length -ge 3) {
                    [AirDeckWin32]::MoveBy([int]$parts[1], [int]$parts[2])
                }
            }
            "A" {
                if ($parts.Length -ge 3) {
                    $nx = [double]::Parse($parts[1], [System.Globalization.CultureInfo]::InvariantCulture)
                    $ny = [double]::Parse($parts[2], [System.Globalization.CultureInfo]::InvariantCulture)
                    [AirDeckWin32]::MoveToNormalized($nx, $ny)
                }
            }
            "C" {
                $btn = if ($parts.Length -ge 2) { $parts[1] } else { "left" }
                [AirDeckWin32]::Click($btn)
            }
            "DBL" {
                [AirDeckWin32]::Click("left")
                Start-Sleep -Milliseconds 35
                [AirDeckWin32]::Click("left")
            }
            "D" {
                $btn = if ($parts.Length -ge 2) { $parts[1] } else { "left" }
                [AirDeckWin32]::MouseDown($btn)
            }
            "U" {
                $btn = if ($parts.Length -ge 2) { $parts[1] } else { "left" }
                [AirDeckWin32]::MouseUp($btn)
            }
            "W" {
                if ($parts.Length -ge 2) {
                    [AirDeckWin32]::Scroll([int]$parts[1], $false)
                }
            }
            "HW" {
                if ($parts.Length -ge 2) {
                    [AirDeckWin32]::Scroll([int]$parts[1], $true)
                }
            }
            "T" {
                if ($parts.Length -ge 2) {
                    $bytes = [Convert]::FromBase64String($parts[1])
                    $txt = [System.Text.Encoding]::UTF8.GetString($bytes)
                    [AirDeckWin32]::TypeUnicode($txt)
                }
            }
            "KD" {
                if ($parts.Length -ge 2) {
                    $k = $parts[1].ToLower()
                    if ($vkMap.ContainsKey($k)) {
                        [AirDeckWin32]::SendVk($vkMap[$k], $false)
                    }
                }
            }
            "KU" {
                if ($parts.Length -ge 2) {
                    $k = $parts[1].ToLower()
                    if ($vkMap.ContainsKey($k)) {
                        [AirDeckWin32]::SendVk($vkMap[$k], $true)
                    }
                }
            }
            "REL" {
                [AirDeckWin32]::ReleaseAll()
            }
            "K" {
                if ($parts.Length -ge 2) {
                    $combo = $parts[1].ToLower()
                    if ($combo -eq "win+l") {
                        [AirDeckWin32]::LockWorkStation() | Out-Null
                    } else {
                        $tokens = $combo.Split([char[]]@('+'))
                        $vks = New-Object 'System.Collections.Generic.List[uint16]'
                        foreach ($t in $tokens) {
                            if ($vkMap.ContainsKey($t)) {
                                $vks.Add($vkMap[$t])
                            }
                        }
                        if ($vks.Count -gt 0) {
                            [AirDeckWin32]::TapCombo($vks.ToArray())
                        }
                    }
                }
            }
        }
    } catch {
        [Console]::Error.WriteLine($_.Exception.Message)
    }
}

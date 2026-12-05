using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Text;
using System.Globalization;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

class Program {
    private static TcpListener v4Listener;
    private static TcpListener v6Listener;
    private static string distFolder;
    private static bool isRunning = true;
    private static NotifyIcon trayIcon;
    private static string baseDir;

    private static string logFile;
    private static readonly object hotkeyLock = new object();
    private static long hotkeySeq = 0;
    private static string lastHotkeyCmd = "";

    [DllImport("user32.dll")]
    private static extern bool RegisterHotKey(IntPtr hWnd, int id, uint fsModifiers, uint vk);

    [DllImport("user32.dll")]
    private static extern bool UnregisterHotKey(IntPtr hWnd, int id);

    [DllImport("user32.dll")]
    private static extern bool ReleaseCapture();

    [DllImport("user32.dll")]
    private static extern IntPtr SendMessage(IntPtr hWnd, int msg, int wParam, int lParam);

    private delegate IntPtr LowLevelKeyboardProc(int nCode, IntPtr wParam, IntPtr lParam);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern IntPtr SetWindowsHookEx(int idHook, LowLevelKeyboardProc lpfn, IntPtr hMod, uint dwThreadId);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool UnhookWindowsHookEx(IntPtr hhk);

    [DllImport("user32.dll")]
    private static extern IntPtr CallNextHookEx(IntPtr hhk, int nCode, IntPtr wParam, IntPtr lParam);

    [DllImport("user32.dll")]
    private static extern short GetAsyncKeyState(int vKey);

    [DllImport("user32.dll")]
    private static extern bool SetProcessDPIAware();

    [DllImport("kernel32.dll", CharSet = CharSet.Auto)]
    private static extern IntPtr GetModuleHandle(string lpModuleName);

    private static HotkeyForm uiHost;
    private static MiniPlayerForm miniForm;

    static void PushCommand(string cmd) {
        if (string.IsNullOrEmpty(cmd)) return;
        lock (hotkeyLock) {
            hotkeySeq++;
            lastHotkeyCmd = cmd;
        }
    }

    class HotkeyForm : Form {
        private const int WM_HOTKEY = 0x0312;
        private const int WH_KEYBOARD_LL = 13;
        private const int WM_SYSKEYDOWN = 0x0104;
        private const int WM_KEYDOWN = 0x0100;
        private IntPtr kbHook = IntPtr.Zero;
        private LowLevelKeyboardProc kbProc;
        private bool hookSpace = false;
        private bool hookNext = false;
        private bool hookPrev = false;

        public HotkeyForm() {
            this.ShowInTaskbar = false;
            this.WindowState = FormWindowState.Minimized;
            this.FormBorderStyle = FormBorderStyle.None;
            this.Opacity = 0;
            this.CreateHandle();
            // 2-key Option 1: Alt + Space (Play/Pause), Alt + . (Next), Alt + , (Prev)
            // Also register Ctrl+Alt variants so Right Alt (AltGr on international layouts) works identically.
            bool ok1 = RegisterHotKey(this.Handle, 1, 0x0001 | 0x4000, (uint)Keys.Space);
            bool ok2 = RegisterHotKey(this.Handle, 2, 0x0001 | 0x4000, (uint)Keys.OemPeriod);
            bool ok3 = RegisterHotKey(this.Handle, 3, 0x0001 | 0x4000, (uint)Keys.Oemcomma);
            RegisterHotKey(this.Handle, 7, 0x0003 | 0x4000, (uint)Keys.Space);
            RegisterHotKey(this.Handle, 8, 0x0003 | 0x4000, (uint)Keys.OemPeriod);
            RegisterHotKey(this.Handle, 9, 0x0003 | 0x4000, (uint)Keys.Oemcomma);
            // Hardware media keys (if available)
            RegisterHotKey(this.Handle, 4, 0x0000, 0xB3); // VK_MEDIA_PLAY_PAUSE
            RegisterHotKey(this.Handle, 5, 0x0000, 0xB0); // VK_MEDIA_NEXT_TRACK
            RegisterHotKey(this.Handle, 6, 0x0000, 0xB1); // VK_MEDIA_PREV_TRACK
            Log(string.Format("Hotkeys registered: Alt+Space={0}, Alt+.={1}, Alt+,={2}", ok1, ok2, ok3));

            hookSpace = !ok1;
            hookNext = !ok2;
            hookPrev = !ok3;
            if (hookSpace || hookNext || hookPrev) {
                kbProc = HookCallback;
                using (Process cur = Process.GetCurrentProcess())
                using (ProcessModule mod = cur.MainModule) {
                    kbHook = SetWindowsHookEx(WH_KEYBOARD_LL, kbProc, GetModuleHandle(mod.ModuleName), 0);
                }
                Log("Low-level keyboard hook fallback installed: " + (kbHook != IntPtr.Zero));
            }
        }
        private IntPtr HookCallback(int nCode, IntPtr wParam, IntPtr lParam) {
            if (nCode >= 0 && (wParam == (IntPtr)WM_SYSKEYDOWN || wParam == (IntPtr)WM_KEYDOWN)) {
                int vk = Marshal.ReadInt32(lParam);
                bool alt = (GetAsyncKeyState(0x12) & 0x8000) != 0 || (GetAsyncKeyState(0xA4) & 0x8000) != 0 || (GetAsyncKeyState(0xA5) & 0x8000) != 0;
                if (alt) {
                    if (hookSpace && vk == (int)Keys.Space) { PushCommand("toggle"); return (IntPtr)1; }
                    if (hookNext && vk == (int)Keys.OemPeriod) { PushCommand("next"); return (IntPtr)1; }
                    if (hookPrev && vk == (int)Keys.Oemcomma) { PushCommand("prev"); return (IntPtr)1; }
                }
            }
            return CallNextHookEx(kbHook, nCode, wParam, lParam);
        }
        protected override void SetVisibleCore(bool value) {
            base.SetVisibleCore(false);
        }
        protected override void WndProc(ref Message m) {
            if (m.Msg == WM_HOTKEY) {
                int id = m.WParam.ToInt32();
                string cmd = (id == 1 || id == 4 || id == 7) ? "toggle" : (id == 2 || id == 5 || id == 8) ? "next" : (id == 3 || id == 6 || id == 9) ? "prev" : "";
                PushCommand(cmd);
            }
            base.WndProc(ref m);
        }
        protected override void Dispose(bool disposing) {
            if (disposing) {
                if (kbHook != IntPtr.Zero) { UnhookWindowsHookEx(kbHook); kbHook = IntPtr.Zero; }
                if (this.IsHandleCreated) {
                    for (int i = 1; i <= 9; i++) UnregisterHotKey(this.Handle, i);
                }
            }
            base.Dispose(disposing);
        }
    }

    class MiniPlayerForm : Form {
        private string trackTitle = "Nothing Playing";
        private string trackArtist = "Select a song to play";
        private string currentArtUrl = "";
        private bool isPlaying = false;
        private double currentSec = 0;
        private double durationSec = 0;
        private int[] liveLevels = null;
        private Bitmap artBmp = null;
        private Color bgLeft = Color.FromArgb(42, 46, 58);
        private Color bgRight = Color.FromArgb(24, 26, 34);
        private Color glowColor = Color.FromArgb(130, 145, 175);

        private readonly Rectangle artRect = new Rectangle(14, 18, 72, 72);
        private readonly Rectangle waveRect = new Rectangle(98, 56, 178, 22);
        private readonly Rectangle prevRect = new Rectangle(290, 39, 30, 30);
        private readonly Rectangle playRect = new Rectangle(326, 36, 36, 36);
        private readonly Rectangle nextRect = new Rectangle(368, 39, 30, 30);
        private readonly Rectangle closeRect = new Rectangle(396, 8, 16, 16);
        private readonly float uiScale = 1f;

        private static readonly int[] WaveHeights = {
            34, 56, 42, 74, 50, 88, 60, 92, 46, 70, 84, 52, 78, 38, 90, 62,
            96, 70, 48, 82, 56, 74, 42, 88, 60, 48, 76, 38, 66, 52, 78, 44
        };

        private static float GetDpiScale() {
            try {
                using (Graphics g = Graphics.FromHwnd(IntPtr.Zero)) {
                    return Math.Max(1f, Math.Min(2.5f, g.DpiX / 96f));
                }
            } catch { return 1f; }
        }

        public MiniPlayerForm() {
            this.uiScale = GetDpiScale();
            this.FormBorderStyle = FormBorderStyle.None;
            this.TopMost = true;
            this.ShowInTaskbar = false;
            this.DoubleBuffered = true;
            this.ClientSize = new Size((int)Math.Round(420 * uiScale), (int)Math.Round(108 * uiScale));
            this.StartPosition = FormStartPosition.Manual;
            Rectangle wa = Screen.PrimaryScreen.WorkingArea;
            this.Location = new Point(wa.Right - this.Width - 20, wa.Bottom - this.Height - 20);
            using (GraphicsPath p = RoundedRect(new Rectangle(0, 0, this.Width, this.Height), (int)Math.Round(20 * uiScale))) {
                this.Region = new Region(p);
            }
        }

        private static GraphicsPath RoundedRect(Rectangle b, int r) {
            int d = r * 2;
            GraphicsPath path = new GraphicsPath();
            path.AddArc(b.X, b.Y, d, d, 180, 90);
            path.AddArc(b.Right - d, b.Y, d, d, 270, 90);
            path.AddArc(b.Right - d, b.Bottom - d, d, d, 0, 90);
            path.AddArc(b.X, b.Bottom - d, d, d, 90, 90);
            path.CloseFigure();
            return path;
        }

        public void ApplyState(string title, string artist, string artUrl, bool playing, double cur, double dur, int[] levels) {
            bool needPaint = trackTitle != title || trackArtist != artist || isPlaying != playing ||
                             Math.Abs(currentSec - cur) >= 0.35 || Math.Abs(durationSec - dur) >= 0.5 ||
                             levels != null || (levels == null && liveLevels != null);
            trackTitle = string.IsNullOrEmpty(title) ? "Nothing Playing" : title;
            trackArtist = string.IsNullOrEmpty(artist) ? "Select a song to play" : artist;
            isPlaying = playing;
            currentSec = cur;
            durationSec = dur;
            liveLevels = levels;

            if (artUrl != currentArtUrl) {
                currentArtUrl = artUrl ?? "";
                if (string.IsNullOrEmpty(currentArtUrl)) {
                    if (artBmp != null) { artBmp.Dispose(); artBmp = null; }
                    bgLeft = Color.FromArgb(42, 46, 58);
                    bgRight = Color.FromArgb(24, 26, 34);
                    glowColor = Color.FromArgb(130, 145, 175);
                    needPaint = true;
                } else {
                    string fetchUrl = currentArtUrl;
                    ThreadPool.QueueUserWorkItem(_ => LoadArtworkAsync(fetchUrl));
                }
            }
            if (needPaint && this.Visible) this.Invalidate();
        }

        private void LoadArtworkAsync(string url) {
            try {
                HttpWebRequest req = (HttpWebRequest)WebRequest.Create(url);
                req.Timeout = 8000;
                req.UserAgent = "Mozilla/5.0";
                using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
                using (Stream s = resp.GetResponseStream())
                using (Image raw = Image.FromStream(s)) {
                    int targetSize = Math.Min(512, Math.Max(256, Math.Max(raw.Width, raw.Height)));
                    Bitmap bmp = new Bitmap(targetSize, targetSize);
                    using (Graphics cg = Graphics.FromImage(bmp)) {
                        cg.InterpolationMode = InterpolationMode.HighQualityBicubic;
                        cg.PixelOffsetMode = PixelOffsetMode.HighQuality;
                        cg.CompositingQuality = CompositingQuality.HighQuality;
                        cg.DrawImage(raw, 0, 0, targetSize, targetSize);
                    }
                    int sr = 0, sg = 0, sb = 0, count = 0;
                    int ar = 130, ag = 145, ab = 175;
                    double bestSat = -1;
                    int step = Math.Max(4, bmp.Width / 24);
                    for (int y = 0; y < bmp.Height; y += step) {
                        for (int x = 0; x < bmp.Width; x += step) {
                            Color c = bmp.GetPixel(x, y);
                            sr += c.R; sg += c.G; sb += c.B; count++;
                            int mx = Math.Max(c.R, Math.Max(c.G, c.B));
                            int mn = Math.Min(c.R, Math.Min(c.G, c.B));
                            double sat = mx == 0 ? 0 : (double)(mx - mn) / mx;
                            if (sat > bestSat && mx > 60) {
                                bestSat = sat; ar = c.R; ag = c.G; ab = c.B;
                            }
                        }
                    }
                    int mr = count > 0 ? sr / count : 40;
                    int mg = count > 0 ? sg / count : 44;
                    int mb = count > 0 ? sb / count : 54;
                    Color lCol = Color.FromArgb(Math.Min(135, (int)(mr * 0.72) + 18), Math.Min(135, (int)(mg * 0.72) + 18), Math.Min(135, (int)(mb * 0.72) + 18));
                    Color rCol = Color.FromArgb(Math.Min(80, (int)(mr * 0.42) + 12), Math.Min(80, (int)(mg * 0.42) + 12), Math.Min(80, (int)(mb * 0.42) + 12));
                    Color gCol = bestSat > 0.12 ? Color.FromArgb(ar, ag, ab) : Color.FromArgb(Math.Min(220, mr + 30), Math.Min(220, mg + 30), Math.Min(220, mb + 30));

                    if (!this.IsDisposed && this.IsHandleCreated) {
                        this.BeginInvoke((Action)(() => {
                            if (currentArtUrl != url) { bmp.Dispose(); return; }
                            if (artBmp != null) artBmp.Dispose();
                            artBmp = bmp;
                            bgLeft = lCol;
                            bgRight = rCol;
                            glowColor = gCol;
                            this.Invalidate();
                        }));
                    } else {
                        bmp.Dispose();
                    }
                }
            } catch { }
        }

        private static string FormatClock(double sec) {
            int s = Math.Max(0, (int)Math.Floor(sec));
            return string.Format("{0}:{1:D2}", s / 60, s % 60);
        }

        protected override void OnPaint(PaintEventArgs e) {
            Graphics g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.InterpolationMode = InterpolationMode.HighQualityBicubic;
            g.PixelOffsetMode = PixelOffsetMode.HighQuality;
            g.CompositingQuality = CompositingQuality.HighQuality;
            g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
            g.ScaleTransform(uiScale, uiScale);

            Rectangle full = new Rectangle(0, 0, 420, 108);
            using (LinearGradientBrush bg = new LinearGradientBrush(full, bgLeft, bgRight, 15f)) {
                g.FillRectangle(bg, full);
            }
            using (LinearGradientBrush sheen = new LinearGradientBrush(new Rectangle(0, 0, 420, 54), Color.FromArgb(30, 255, 255, 255), Color.FromArgb(0, 255, 255, 255), 90f)) {
                g.FillRectangle(sheen, 0, 0, 420, 54);
            }
            using (GraphicsPath borderPath = RoundedRect(new Rectangle(0, 0, 419, 107), 20))
            using (Pen borderPen = new Pen(Color.FromArgb(46, 255, 255, 255), 1f)) {
                g.DrawPath(borderPen, borderPath);
            }

            // Album Art
            using (GraphicsPath artPath = RoundedRect(artRect, 12)) {
                g.SetClip(artPath);
                if (artBmp != null) {
                    g.DrawImage(artBmp, artRect);
                } else {
                    using (SolidBrush fb = new SolidBrush(Color.FromArgb(35, 255, 255, 255))) g.FillRectangle(fb, artRect);
                }
                g.ResetClip();
                using (Pen ap = new Pen(Color.FromArgb(38, 255, 255, 255), 1f)) g.DrawPath(ap, artPath);
            }

            // Title & Artist
            StringFormat sf = new StringFormat { Trimming = StringTrimming.EllipsisCharacter, FormatFlags = StringFormatFlags.NoWrap };
            using (Font tf = new Font("Segoe UI Semibold", 10f, FontStyle.Bold))
            using (SolidBrush tb = new SolidBrush(Color.FromArgb(245, 255, 255, 255))) {
                g.DrawString(trackTitle, tf, tb, new RectangleF(98, 17, 184, 20), sf);
            }
            using (Font af = new Font("Segoe UI", 8.5f, FontStyle.Regular))
            using (SolidBrush ab = new SolidBrush(Color.FromArgb(175, 255, 255, 255))) {
                g.DrawString(trackArtist, af, ab, new RectangleF(98, 36, 184, 17), sf);
            }

            // Waveform bars
            double pct = durationSec > 0 ? Math.Min(1.0, Math.Max(0.0, currentSec / durationSec)) : 0.0;
            int cutoff = (int)Math.Floor(pct * WaveHeights.Length);
            float bw = 3f;
            float gap = (waveRect.Width - (WaveHeights.Length * bw)) / (WaveHeights.Length - 1);
            using (SolidBrush activeBrush = new SolidBrush(Color.FromArgb(238, 255, 255, 255)))
            using (SolidBrush dimBrush = new SolidBrush(Color.FromArgb(65, 255, 255, 255))) {
                for (int i = 0; i < WaveHeights.Length; i++) {
                    int hPct = (liveLevels != null && i < liveLevels.Length) ? liveLevels[i] : WaveHeights[i];
                    float bh = Math.Max(3f, (hPct / 100f) * waveRect.Height);
                    float bx = waveRect.X + i * (bw + gap);
                    float by = waveRect.Y + (waveRect.Height - bh) / 2f;
                    using (GraphicsPath bp = RoundedRect(new Rectangle((int)bx, (int)by, (int)bw, (int)bh), 1)) {
                        g.FillPath((i <= cutoff && durationSec > 0) ? activeBrush : dimBrush, bp);
                    }
                }
            }

            // Timestamps
            using (Font cf = new Font("Segoe UI", 7.5f, FontStyle.Regular))
            using (SolidBrush cb = new SolidBrush(Color.FromArgb(150, 255, 255, 255))) {
                g.DrawString(FormatClock(currentSec), cf, cb, waveRect.X, waveRect.Bottom + 2);
                string rem = durationSec > 0 ? "-" + FormatClock(Math.Max(0, durationSec - currentSec)) : "-0:00";
                SizeF sz = g.MeasureString(rem, cf);
                g.DrawString(rem, cf, cb, waveRect.Right - sz.Width + 2, waveRect.Bottom + 2);
            }

            // Frosted Transport Buttons
            DrawGlassButton(g, prevRect, 10, Color.FromArgb(20, 255, 255, 255), Color.FromArgb(36, 255, 255, 255));
            DrawGlassButton(g, playRect, 12, Color.FromArgb(56, glowColor), Color.FromArgb(95, glowColor));
            DrawGlassButton(g, nextRect, 10, Color.FromArgb(20, 255, 255, 255), Color.FromArgb(36, 255, 255, 255));

            using (SolidBrush iconBrush = new SolidBrush(Color.FromArgb(235, 255, 255, 255))) {
                // Prev <<
                int pcx = prevRect.X + prevRect.Width / 2;
                int pcy = prevRect.Y + prevRect.Height / 2;
                g.FillPolygon(iconBrush, new Point[] { new Point(pcx - 6, pcy), new Point(pcx, pcy - 5), new Point(pcx, pcy + 5) });
                g.FillPolygon(iconBrush, new Point[] { new Point(pcx, pcy), new Point(pcx + 6, pcy - 5), new Point(pcx + 6, pcy + 5) });

                // Play / Pause
                int cx = playRect.X + playRect.Width / 2;
                int cy = playRect.Y + playRect.Height / 2;
                if (isPlaying) {
                    g.FillRectangle(iconBrush, cx - 5, cy - 6, 3, 12);
                    g.FillRectangle(iconBrush, cx + 2, cy - 6, 3, 12);
                } else {
                    g.FillPolygon(iconBrush, new Point[] { new Point(cx - 4, cy - 6), new Point(cx + 6, cy), new Point(cx - 4, cy + 6) });
                }

                // Next >>
                int ncx = nextRect.X + nextRect.Width / 2;
                int ncy = nextRect.Y + nextRect.Height / 2;
                g.FillPolygon(iconBrush, new Point[] { new Point(ncx - 6, ncy - 5), new Point(ncx, ncy), new Point(ncx - 6, ncy + 5) });
                g.FillPolygon(iconBrush, new Point[] { new Point(ncx, ncy - 5), new Point(ncx + 6, ncy), new Point(ncx, ncy + 5) });
            }

            // Close X
            using (Pen xp = new Pen(Color.FromArgb(145, 255, 255, 255), 1.5f)) {
                g.DrawLine(xp, closeRect.X + 4, closeRect.Y + 4, closeRect.Right - 4, closeRect.Bottom - 4);
                g.DrawLine(xp, closeRect.Right - 4, closeRect.Y + 4, closeRect.X + 4, closeRect.Bottom - 4);
            }
        }

        private static void DrawGlassButton(Graphics g, Rectangle r, int rad, Color fill, Color border) {
            using (GraphicsPath p = RoundedRect(r, rad))
            using (SolidBrush fb = new SolidBrush(fill))
            using (Pen bp = new Pen(border, 1f)) {
                g.FillPath(fb, p);
                g.DrawPath(bp, p);
            }
        }

        protected override void OnMouseDown(MouseEventArgs e) {
            if (e.Button != MouseButtons.Left) return;
            Point pt = new Point((int)(e.X / uiScale), (int)(e.Y / uiScale));
            if (closeRect.Contains(pt)) {
                this.Hide();
                return;
            }
            if (prevRect.Contains(pt)) { PushCommand("prev"); return; }
            if (playRect.Contains(pt)) { PushCommand("toggle"); return; }
            if (nextRect.Contains(pt)) { PushCommand("next"); return; }
            if (waveRect.Contains(pt) && durationSec > 0) {
                double ratio = Math.Min(1.0, Math.Max(0.0, (double)(pt.X - waveRect.X) / waveRect.Width));
                double target = ratio * durationSec;
                currentSec = target;
                this.Invalidate();
                PushCommand("seek:" + target.ToString("0.00", CultureInfo.InvariantCulture));
                return;
            }
            ReleaseCapture();
            SendMessage(this.Handle, 0xA1, 0x2, 0);
        }

        protected override void Dispose(bool disposing) {
            if (disposing && artBmp != null) { artBmp.Dispose(); artBmp = null; }
            base.Dispose(disposing);
        }
    }

    static void Log(string msg) {
        try {
            if (!string.IsNullOrEmpty(logFile)) {
                File.AppendAllText(logFile, string.Format("[{0:HH:mm:ss.fff}] {1}\r\n", DateTime.Now, msg));
            }
        } catch { }
    }

    static void EnsureDesktopShortcut() {
        try {
            string desktop = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
            string lnkPath = Path.Combine(desktop, "Hemu.lnk");
            string exePath = Process.GetCurrentProcess().MainModule.FileName;
            string iconPath = Path.Combine(baseDir, "Hemu.ico");
            if (File.Exists(lnkPath)) return;

            Type shellType = Type.GetTypeFromProgID("WScript.Shell");
            if (shellType == null) return;
            object shell = Activator.CreateInstance(shellType);
            object sc = shellType.InvokeMember("CreateShortcut", System.Reflection.BindingFlags.InvokeMethod, null, shell, new object[] { lnkPath });
            Type scType = sc.GetType();
            scType.InvokeMember("TargetPath", System.Reflection.BindingFlags.SetProperty, null, sc, new object[] { exePath });
            scType.InvokeMember("WorkingDirectory", System.Reflection.BindingFlags.SetProperty, null, sc, new object[] { baseDir });
            if (File.Exists(iconPath)) {
                scType.InvokeMember("IconLocation", System.Reflection.BindingFlags.SetProperty, null, sc, new object[] { iconPath + ",0" });
            }
            scType.InvokeMember("Description", System.Reflection.BindingFlags.SetProperty, null, sc, new object[] { "Hemu Music Player" });
            scType.InvokeMember("Save", System.Reflection.BindingFlags.InvokeMethod, null, sc, null);
            Log("Created desktop shortcut: " + lnkPath);
        } catch (Exception ex) {
            Log("Shortcut creation failed: " + ex.Message);
        }
    }

    [STAThread]
    static void Main() {
        try { SetProcessDPIAware(); } catch { }
        baseDir = AppDomain.CurrentDomain.BaseDirectory;
        logFile = Path.Combine(baseDir, "hemu.log");
        Log("=== Hemu starting ===");

        try {
            ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072 | SecurityProtocolType.Tls12 | SecurityProtocolType.Tls11 | SecurityProtocolType.Tls;
            ServicePointManager.DefaultConnectionLimit = 64;
        } catch { }

        EnsureDesktopShortcut();

        bool createdNew = true;
        Mutex mutex = null;
        try {
            mutex = new Mutex(true, "Hemu_Music_Player_Instance", out createdNew);
        } catch (Exception ex) {
            Log("Mutex exception: " + ex.Message);
        }

        if (!createdNew) {
            try {
                Process current = Process.GetCurrentProcess();
                string myPath = current.MainModule.FileName;
                bool killedOld = false;
                foreach (Process p in Process.GetProcessesByName(current.ProcessName)) {
                    if (p.Id == current.Id) continue;
                    try {
                        if (!string.Equals(p.MainModule.FileName, myPath, StringComparison.OrdinalIgnoreCase)) {
                            Log("Replacing older instance from: " + p.MainModule.FileName);
                            p.Kill();
                            p.WaitForExit(2000);
                            killedOld = true;
                        }
                    } catch { }
                }
                if (killedOld) {
                    try { if (mutex != null) mutex.Dispose(); } catch { }
                    mutex = new Mutex(true, "Hemu_Music_Player_Instance", out createdNew);
                }
            } catch { }
        }

        if (!createdNew) {
            Log("Already running, launching browser and exiting.");
            LaunchBrowser("http://localhost:5173");
            return;
        }

        try {
            // Locate dist folder (in portable root or repo web/app/dist)
            if (Directory.Exists(Path.Combine(baseDir, "dist"))) {
                distFolder = Path.Combine(baseDir, "dist");
            } else if (Directory.Exists(Path.Combine(baseDir, "web", "app", "dist"))) {
                distFolder = Path.Combine(baseDir, "web", "app", "dist");
            } else {
                distFolder = baseDir;
            }
            Log("Serving dist folder: " + distFolder);

            // Start the zero-permission TCP static server
            StartServer(5173);
            Log("Server started on port 5173");

            // Small delay to ensure sockets are ready
            Thread.Sleep(100);

            // Launch browser in app mode
            Log("Launching browser...");
            LaunchBrowser("http://localhost:5173");

            // Initialize system tray icon to keep process alive reliably
            Application.EnableVisualStyles();
            trayIcon = new NotifyIcon();
            trayIcon.Text = "Hemu Music Player";

            string iconPath = Path.Combine(baseDir, "Hemu.ico");
            if (File.Exists(iconPath)) {
                try {
                    trayIcon.Icon = new Icon(iconPath);
                } catch {
                    trayIcon.Icon = SystemIcons.Application;
                }
            } else {
                trayIcon.Icon = SystemIcons.Application;
            }

            ContextMenu contextMenu = new ContextMenu();
            contextMenu.MenuItems.Add("Open Hemu", (s, e) => LaunchBrowser("http://localhost:5173"));
            contextMenu.MenuItems.Add("-");
            contextMenu.MenuItems.Add("Exit Hemu", (s, e) => {
                Log("Exit requested from tray menu.");
                isRunning = false;
                try { if (v4Listener != null) v4Listener.Stop(); } catch { }
                try { if (v6Listener != null) v6Listener.Stop(); } catch { }
                trayIcon.Visible = false;
                trayIcon.Dispose();
                Application.Exit();
            });

            trayIcon.ContextMenu = contextMenu;
            trayIcon.Visible = true;

            trayIcon.Click += (s, e) => {
                MouseEventArgs me = e as MouseEventArgs;
                if (me == null || me.Button == MouseButtons.Left) {
                    LaunchBrowser("http://localhost:5173");
                }
            };

            Log("Entering Application.Run...");
            using (HotkeyForm hk = new HotkeyForm())
            using (MiniPlayerForm mp = new MiniPlayerForm()) {
                uiHost = hk;
                miniForm = mp;
                Application.Run(new ApplicationContext());
            }
            Log("Application.Run exited.");
        } catch (Exception ex) {
            Log("Fatal error: " + ex.ToString());
            MessageBox.Show("Hemu failed to start: " + ex.Message, "Hemu Error", MessageBoxButtons.OK, MessageBoxIcon.Error);
        } finally {
            isRunning = false;
            try { if (v4Listener != null) v4Listener.Stop(); } catch { }
            try { if (v6Listener != null) v6Listener.Stop(); } catch { }
            if (trayIcon != null) {
                trayIcon.Visible = false;
                trayIcon.Dispose();
            }
            if (mutex != null) {
                try { mutex.ReleaseMutex(); } catch { }
                mutex.Dispose();
            }
            Log("=== Hemu stopped ===");
        }
    }

    static void StartServer(int port) {
        try {
            v4Listener = new TcpListener(IPAddress.Loopback, port);
            v4Listener.Start();

            Thread t4 = new Thread(() => ListenLoop(v4Listener));
            t4.IsBackground = true;
            t4.Start();
        } catch { }

        try {
            if (Socket.OSSupportsIPv6) {
                v6Listener = new TcpListener(IPAddress.IPv6Loopback, port);
                v6Listener.Start();

                Thread t6 = new Thread(() => ListenLoop(v6Listener));
                t6.IsBackground = true;
                t6.Start();
            }
        } catch { }
    }

    static void ListenLoop(TcpListener listener) {
        while (isRunning) {
            try {
                TcpClient client = listener.AcceptTcpClient();
                ThreadPool.QueueUserWorkItem((state) => HandleClient((TcpClient)state), client);
            } catch {
                if (!isRunning) break;
            }
        }
    }

    static int FindHeaderEnd(byte[] buf, int len) {
        for (int i = 0; i <= len - 4; i++) {
            if (buf[i] == 13 && buf[i + 1] == 10 && buf[i + 2] == 13 && buf[i + 3] == 10) return i + 4;
        }
        return -1;
    }

    static void SendJson(NetworkStream stream, int code, string statusText, string json) {
        byte[] data = Encoding.UTF8.GetBytes(json);
        SendHeaders(stream, code, statusText, "application/json; charset=utf-8", data.Length, null, true);
        stream.Write(data, 0, data.Length);
    }

    static void HandleBridgeFetch(NetworkStream stream, byte[] bodyBytes) {
        try {
            JavaScriptSerializer js = new JavaScriptSerializer { MaxJsonLength = 64 * 1024 * 1024 };
            Dictionary<string, object> reqObj = js.Deserialize<Dictionary<string, object>>(Encoding.UTF8.GetString(bodyBytes));
            string targetUrl = reqObj.ContainsKey("url") ? Convert.ToString(reqObj["url"]) : "";
            string method = reqObj.ContainsKey("method") && reqObj["method"] != null ? Convert.ToString(reqObj["method"]).ToUpperInvariant() : "GET";

            HttpWebRequest webReq = (HttpWebRequest)WebRequest.Create(targetUrl);
            webReq.Method = method;
            webReq.Proxy = null;
            webReq.KeepAlive = true;
            webReq.Timeout = 20000;
            webReq.ReadWriteTimeout = 20000;
            webReq.AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate;

            if (targetUrl.Contains("youtube.com") || targetUrl.Contains("googlevideo.com")) {
                webReq.Headers["Origin"] = "https://music.youtube.com";
                webReq.Referer = "https://music.youtube.com/";
                webReq.UserAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
            } else {
                webReq.UserAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36";
            }

            if (reqObj.ContainsKey("headers") && reqObj["headers"] is Dictionary<string, object>) {
                foreach (var kv in (Dictionary<string, object>)reqObj["headers"]) {
                    string hk = kv.Key.ToLowerInvariant();
                    string hv = Convert.ToString(kv.Value);
                    if (hk == "content-type") webReq.ContentType = hv;
                    else if (hk == "accept") webReq.Accept = hv;
                    else if (hk == "user-agent") webReq.UserAgent = hv;
                    else if (hk != "origin" && hk != "referer" && hk != "host" && hk != "content-length") {
                        try { webReq.Headers[kv.Key] = hv; } catch { }
                    }
                }
            }

            if (reqObj.ContainsKey("body") && reqObj["body"] != null && method != "GET" && method != "HEAD") {
                string bStr = Convert.ToString(reqObj["body"]);
                string enc = reqObj.ContainsKey("bodyEncoding") ? Convert.ToString(reqObj["bodyEncoding"]) : "text";
                byte[] outBytes = (enc == "base64") ? Convert.FromBase64String(bStr) : Encoding.UTF8.GetBytes(bStr);
                webReq.ContentLength = outBytes.Length;
                using (Stream rs = webReq.GetRequestStream()) rs.Write(outBytes, 0, outBytes.Length);
            }

            HttpWebResponse webResp = null;
            try {
                webResp = (HttpWebResponse)webReq.GetResponse();
            } catch (WebException wex) {
                webResp = wex.Response as HttpWebResponse;
                if (webResp == null) throw;
            }

            using (webResp)
            using (Stream respStream = webResp.GetResponseStream())
            using (MemoryStream ms = new MemoryStream()) {
                if (respStream != null) respStream.CopyTo(ms);
                byte[] respBytes = ms.ToArray();
                string ctype = webResp.ContentType ?? "";
                bool isText = ctype.Contains("json") || ctype.Contains("text") || ctype.Contains("javascript") || ctype.Contains("xml");

                Dictionary<string, string> respHeaders = new Dictionary<string, string>();
                foreach (string k in webResp.Headers.AllKeys) {
                    respHeaders[k.ToLowerInvariant()] = webResp.Headers[k];
                }

                var result = new Dictionary<string, object> {
                    { "status", (int)webResp.StatusCode },
                    { "headers", respHeaders },
                    { "url", webResp.ResponseUri != null ? webResp.ResponseUri.ToString() : targetUrl },
                    { "bodyEncoding", isText ? "text" : "base64" },
                    { "body", isText ? Encoding.UTF8.GetString(respBytes) : Convert.ToBase64String(respBytes) }
                };
                SendJson(stream, 200, "OK", js.Serialize(result));
            }
        } catch (Exception ex) {
            SendJson(stream, 502, "Bad Gateway", "{\"error\":\"" + ex.Message.Replace("\"", "'") + "\"}");
        }
    }

    static void HandleProxy(NetworkStream stream, string method, string rawQuery, Dictionary<string, string> reqHeaders, byte[] bodyBytes) {
        try {
            string targetUrl = null;
            int idx = rawQuery.IndexOf("url=");
            if (idx >= 0) {
                string val = rawQuery.Substring(idx + 4);
                int amp = val.IndexOf('&');
                if (amp >= 0) val = val.Substring(0, amp);
                targetUrl = Uri.UnescapeDataString(val);
            }
            if (string.IsNullOrEmpty(targetUrl) || (!targetUrl.StartsWith("https://") && !targetUrl.StartsWith("http://"))) {
                SendHeaders(stream, 400, "Bad Request", "text/plain", 0, null, true);
                return;
            }

            HttpWebRequest webReq = (HttpWebRequest)WebRequest.Create(targetUrl);
            webReq.Method = method;
            webReq.Proxy = null;
            webReq.KeepAlive = true;
            webReq.Timeout = 25000;
            webReq.ReadWriteTimeout = 25000;
            webReq.AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate;

            if (targetUrl.Contains("youtube.com") || targetUrl.Contains("googlevideo.com")) {
                webReq.Headers["Origin"] = "https://music.youtube.com";
                webReq.Referer = "https://music.youtube.com/";
                webReq.UserAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
            }

            string ct;
            if (reqHeaders.TryGetValue("content-type", out ct)) webReq.ContentType = ct;
            string rng;
            if (reqHeaders.TryGetValue("range", out rng) && rng.StartsWith("bytes=")) {
                string[] rp = rng.Substring(6).Split('-');
                long r0 = 0, r1 = -1;
                if (long.TryParse(rp[0], out r0)) {
                    if (rp.Length > 1 && long.TryParse(rp[1], out r1)) webReq.AddRange(r0, r1);
                    else webReq.AddRange(r0);
                }
            }

            if (bodyBytes != null && bodyBytes.Length > 0 && method != "GET" && method != "HEAD") {
                webReq.ContentLength = bodyBytes.Length;
                using (Stream rs = webReq.GetRequestStream()) rs.Write(bodyBytes, 0, bodyBytes.Length);
            }

            HttpWebResponse webResp = null;
            try {
                webResp = (HttpWebResponse)webReq.GetResponse();
            } catch (WebException wex) {
                webResp = wex.Response as HttpWebResponse;
                if (webResp == null) throw;
            }

            using (webResp)
            using (Stream respStream = webResp.GetResponseStream())
            using (MemoryStream ms = new MemoryStream()) {
                if (respStream != null && method != "HEAD") respStream.CopyTo(ms);
                byte[] respBytes = ms.ToArray();
                string ctype = string.IsNullOrEmpty(webResp.ContentType) ? "application/octet-stream" : webResp.ContentType;
                string crange = webResp.Headers["Content-Range"];
                SendHeaders(stream, (int)webResp.StatusCode, webResp.StatusDescription ?? "OK", ctype, respBytes.Length, crange, true);
                if (respBytes.Length > 0) stream.Write(respBytes, 0, respBytes.Length);
            }
        } catch (Exception ex) {
            byte[] err = Encoding.UTF8.GetBytes("Proxy error: " + ex.Message);
            SendHeaders(stream, 502, "Bad Gateway", "text/plain", err.Length, null, true);
            stream.Write(err, 0, err.Length);
        }
    }

    static void HandleClient(TcpClient client) {
        using (client)
        using (NetworkStream stream = client.GetStream()) {
            try {
                client.ReceiveTimeout = 15000;
                client.SendTimeout = 15000;

                byte[] headerBuf = new byte[65536];
                int totalRead = 0;
                int headerEnd = -1;
                while (totalRead < headerBuf.Length) {
                    int n = stream.Read(headerBuf, totalRead, headerBuf.Length - totalRead);
                    if (n <= 0) break;
                    totalRead += n;
                    headerEnd = FindHeaderEnd(headerBuf, totalRead);
                    if (headerEnd >= 0) break;
                }
                if (headerEnd < 0) return;

                string requestText = Encoding.UTF8.GetString(headerBuf, 0, headerEnd);
                string[] lines = requestText.Split(new string[] { "\r\n", "\n" }, StringSplitOptions.None);
                if (lines.Length == 0) return;

                string[] parts = lines[0].Split(' ');
                if (parts.Length < 2) return;

                string method = parts[0].ToUpperInvariant();
                string rawUrl = parts[1];

                Dictionary<string, string> reqHeaders = new Dictionary<string, string>();
                int reqContentLength = 0;
                long rangeStart = -1;
                long rangeEnd = -1;

                for (int i = 1; i < lines.Length; i++) {
                    int colon = lines[i].IndexOf(':');
                    if (colon <= 0) continue;
                    string hk = lines[i].Substring(0, colon).Trim().ToLowerInvariant();
                    string hv = lines[i].Substring(colon + 1).Trim();
                    reqHeaders[hk] = hv;
                    if (hk == "content-length") int.TryParse(hv, out reqContentLength);
                    if (hk == "range" && hv.StartsWith("bytes=")) {
                        string[] rparts = hv.Substring(6).Split('-');
                        long.TryParse(rparts[0], out rangeStart);
                        if (rparts.Length > 1 && !string.IsNullOrEmpty(rparts[1])) {
                            long.TryParse(rparts[1], out rangeEnd);
                        }
                    }
                }

                byte[] bodyBytes = new byte[0];
                if (reqContentLength > 0 && reqContentLength <= 32 * 1024 * 1024) {
                    bodyBytes = new byte[reqContentLength];
                    int already = Math.Min(totalRead - headerEnd, reqContentLength);
                    if (already > 0) Buffer.BlockCopy(headerBuf, headerEnd, bodyBytes, 0, already);
                    int pos = already;
                    while (pos < reqContentLength) {
                        int n = stream.Read(bodyBytes, pos, reqContentLength - pos);
                        if (n <= 0) break;
                        pos += n;
                    }
                }

                if (method == "OPTIONS") {
                    SendHeaders(stream, 204, "No Content", "text/plain", 0, null, true);
                    return;
                }

                if (rawUrl == "/_bridge/ping") {
                    SendJson(stream, 200, "OK", "{\"version\":\"0.4.4\",\"protocol\":1,\"browser\":\"chromium\",\"capabilities\":[\"yt\",\"lyrics\"]}");
                    return;
                }
                if (rawUrl == "/_bridge/hotkeys") {
                    long seq;
                    string cmd;
                    lock (hotkeyLock) {
                        seq = hotkeySeq;
                        cmd = lastHotkeyCmd;
                    }
                    SendJson(stream, 200, "OK", string.Format("{{\"seq\":{0},\"cmd\":\"{1}\"}}", seq, cmd));
                    return;
                }
                if (rawUrl == "/_bridge/mini/toggle" && method == "POST") {
                    bool open = false;
                    if (uiHost != null && miniForm != null && !uiHost.IsDisposed) {
                        ManualResetEvent done = new ManualResetEvent(false);
                        uiHost.BeginInvoke((Action)(() => {
                            if (miniForm.Visible) miniForm.Hide();
                            else miniForm.Show();
                            open = miniForm.Visible;
                            done.Set();
                        }));
                        done.WaitOne(1500);
                    }
                    SendJson(stream, 200, "OK", open ? "{\"open\":true}" : "{\"open\":false}");
                    return;
                }
                if (rawUrl == "/_bridge/mini/state" && method == "POST") {
                    bool open = miniForm != null && miniForm.Visible;
                    if (open && uiHost != null && !uiHost.IsDisposed) {
                        try {
                            JavaScriptSerializer js = new JavaScriptSerializer();
                            Dictionary<string, object> st = js.Deserialize<Dictionary<string, object>>(Encoding.UTF8.GetString(bodyBytes));
                            string t = st.ContainsKey("title") ? Convert.ToString(st["title"]) : "";
                            string a = st.ContainsKey("artist") ? Convert.ToString(st["artist"]) : "";
                            string art = st.ContainsKey("artworkUrl") ? Convert.ToString(st["artworkUrl"]) : "";
                            bool pl = st.ContainsKey("playing") && Convert.ToBoolean(st["playing"]);
                            double cur = st.ContainsKey("currentSec") ? Convert.ToDouble(st["currentSec"], CultureInfo.InvariantCulture) : 0;
                            double dur = st.ContainsKey("durationSec") ? Convert.ToDouble(st["durationSec"], CultureInfo.InvariantCulture) : 0;
                            int[] lv = null;
                            if (st.ContainsKey("levels") && st["levels"] is object[]) {
                                object[] arr = (object[])st["levels"];
                                lv = new int[arr.Length];
                                for (int i = 0; i < arr.Length; i++) lv[i] = Convert.ToInt32(arr[i]);
                            } else if (st.ContainsKey("levels") && st["levels"] is System.Collections.ArrayList) {
                                var arr = (System.Collections.ArrayList)st["levels"];
                                lv = new int[arr.Count];
                                for (int i = 0; i < arr.Count; i++) lv[i] = Convert.ToInt32(arr[i]);
                            }
                            uiHost.BeginInvoke((Action)(() => miniForm.ApplyState(t, a, art, pl, cur, dur, lv)));
                        } catch { }
                    }
                    SendJson(stream, 200, "OK", open ? "{\"open\":true}" : "{\"open\":false}");
                    return;
                }
                if (rawUrl == "/_bridge/fetch" && method == "POST") {
                    HandleBridgeFetch(stream, bodyBytes);
                    return;
                }
                if (rawUrl.StartsWith("/_proxy?")) {
                    HandleProxy(stream, method, rawUrl.Substring(8), reqHeaders, bodyBytes);
                    return;
                }

                if (method != "GET" && method != "HEAD") {
                    SendHeaders(stream, 405, "Method Not Allowed", "text/plain", 0, null, false);
                    return;
                }

                int queryIdx = rawUrl.IndexOf('?');
                if (queryIdx >= 0) rawUrl = rawUrl.Substring(0, queryIdx);

                string decodedPath = Uri.UnescapeDataString(rawUrl).TrimStart('/');
                if (string.IsNullOrEmpty(decodedPath)) decodedPath = "index.html";

                // Prevent directory traversal
                decodedPath = decodedPath.Replace('/', Path.DirectorySeparatorChar);
                if (decodedPath.Contains("..")) {
                    SendHeaders(stream, 403, "Forbidden", "text/plain", 0, null, false);
                    return;
                }

                string filePath = Path.Combine(distFolder, decodedPath);

                // SPA fallback: if file does not exist, serve index.html
                if (!File.Exists(filePath)) {
                    filePath = Path.Combine(distFolder, "index.html");
                }

                if (!File.Exists(filePath)) {
                    SendHeaders(stream, 404, "Not Found", "text/plain", 0, null, false);
                    return;
                }

                FileInfo fi = new FileInfo(filePath);
                long totalLength = fi.Length;
                string mimeType = GetMimeType(filePath);

                if (rangeStart >= 0) {
                    if (rangeEnd < 0 || rangeEnd >= totalLength) {
                        rangeEnd = totalLength - 1;
                    }
                    long contentLength = rangeEnd - rangeStart + 1;

                    string contentRange = string.Format("bytes {0}-{1}/{2}", rangeStart, rangeEnd, totalLength);
                    SendHeaders(stream, 206, "Partial Content", mimeType, contentLength, contentRange, false);

                    if (method == "GET") {
                        using (FileStream fs = new FileStream(filePath, FileMode.Open, FileAccess.Read, FileShare.Read)) {
                            fs.Seek(rangeStart, SeekOrigin.Begin);
                            byte[] chunk = new byte[65536];
                            long bytesRemaining = contentLength;
                            while (bytesRemaining > 0) {
                                int toRead = (int)Math.Min(chunk.Length, bytesRemaining);
                                int read = fs.Read(chunk, 0, toRead);
                                if (read <= 0) break;
                                stream.Write(chunk, 0, read);
                                bytesRemaining -= read;
                            }
                        }
                    }
                } else {
                    SendHeaders(stream, 200, "OK", mimeType, totalLength, null, false);

                    if (method == "GET") {
                        using (FileStream fs = new FileStream(filePath, FileMode.Open, FileAccess.Read, FileShare.Read)) {
                            byte[] chunk = new byte[65536];
                            int read;
                            while ((read = fs.Read(chunk, 0, chunk.Length)) > 0) {
                                stream.Write(chunk, 0, read);
                            }
                        }
                    }
                }
            } catch { }
        }
    }

    static void SendHeaders(NetworkStream stream, int statusCode, string statusText, string mimeType, long contentLength, string contentRange, bool isOptions) {
        StringBuilder sb = new StringBuilder();
        sb.AppendFormat("HTTP/1.1 {0} {1}\r\n", statusCode, statusText);
        sb.AppendFormat("Content-Type: {0}\r\n", mimeType);
        sb.AppendFormat("Content-Length: {0}\r\n", contentLength);
        sb.Append("Access-Control-Allow-Origin: *\r\n");
        sb.Append("Access-Control-Allow-Methods: GET, HEAD, OPTIONS\r\n");
        sb.Append("Access-Control-Allow-Headers: *\r\n");
        sb.Append("Access-Control-Expose-Headers: *\r\n");
        sb.Append("Accept-Ranges: bytes\r\n");
        if (!string.IsNullOrEmpty(contentRange)) {
            sb.AppendFormat("Content-Range: {0}\r\n", contentRange);
        }
        if (mimeType != null && mimeType.StartsWith("text/html")) {
            sb.Append("Cache-Control: no-cache, no-store, must-revalidate\r\n");
        } else if (mimeType != null && (mimeType.StartsWith("application/javascript") || mimeType.StartsWith("text/css") || mimeType == "application/wasm" || mimeType.StartsWith("font/"))) {
            sb.Append("Cache-Control: public, max-age=31536000, immutable\r\n");
        }
        sb.Append("Connection: close\r\n\r\n");

        byte[] headerBytes = Encoding.UTF8.GetBytes(sb.ToString());
        stream.Write(headerBytes, 0, headerBytes.Length);
    }

    static string GetMimeType(string path) {
        string ext = Path.GetExtension(path).ToLowerInvariant();
        switch (ext) {
            case ".html": return "text/html; charset=utf-8";
            case ".js":
            case ".mjs": return "application/javascript; charset=utf-8";
            case ".css": return "text/css; charset=utf-8";
            case ".json": return "application/json; charset=utf-8";
            case ".webmanifest": return "application/manifest+json; charset=utf-8";
            case ".png": return "image/png";
            case ".jpg":
            case ".jpeg": return "image/jpeg";
            case ".svg": return "image/svg+xml";
            case ".ico": return "image/x-icon";
            case ".wasm": return "application/wasm";
            case ".woff2": return "font/woff2";
            case ".woff": return "font/woff";
            case ".mp3": return "audio/mpeg";
            case ".mp4":
            case ".m4a": return "audio/mp4";
            case ".webm": return "audio/webm";
            default: return "application/octet-stream";
        }
    }

    static void LaunchBrowser(string url) {
        string[] candidates = new string[] {
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Google\\Chrome\\Application\\chrome.exe"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), "Google\\Chrome\\Application\\chrome.exe"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Google\\Chrome\\Application\\chrome.exe"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Microsoft\\Edge\\Application\\msedge.exe"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), "Microsoft\\Edge\\Application\\msedge.exe"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "BraveSoftware\\Brave-Browser\\Application\\brave.exe"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "BraveSoftware\\Brave-Browser\\Application\\brave.exe")
        };

        foreach (string browser in candidates) {
            if (File.Exists(browser)) {
                try {
                    ProcessStartInfo psi = new ProcessStartInfo {
                        FileName = browser,
                        Arguments = "--app=" + url,
                        UseShellExecute = false
                    };
                    Process.Start(psi);
                    return;
                } catch { }
            }
        }

        try {
            Process.Start(new ProcessStartInfo {
                FileName = url,
                UseShellExecute = true
            });
        } catch { }
    }
}

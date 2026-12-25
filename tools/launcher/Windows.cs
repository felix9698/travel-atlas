using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Text;
using System.Text.RegularExpressions;
using System.Windows.Forms;
[assembly: AssemblyTitle("Travel Atlas")]
[assembly: AssemblyProduct("Travel Atlas")]
[assembly: AssemblyVersion("@RELEASE@.0")]
[assembly: AssemblyInformationalVersion("@RELEASE@+@BUILD@")]

static class Launcher {
    const string Generic = "여행 기록을 열 수 없습니다. ZIP을 로컬 폴더에 모두 풀었는지 확인해 주세요.";
    static readonly string Log = Path.Combine(Environment.GetEnvironmentVariable("LOCALAPPDATA") ?? "", "TravelAtlas", "Logs", "launcher.log");

    static void Failure(string reason, string code) {
        try {
            if (Path.IsPathRooted(Log)) {
                Directory.CreateDirectory(Path.GetDirectoryName(Log));
                if (File.Exists(Log) && new FileInfo(Log).Length > 262144 - 512) {
                    if (File.Exists(Log + ".1")) File.Delete(Log + ".1");
                    File.Move(Log, Log + ".1");
                }
                File.AppendAllText(Log, "{\"time\":\"" + DateTime.UtcNow.ToString("o")
                    + "\",\"release\":\"@RELEASE@\",\"build\":\"@BUILD@\",\"os\":\"windows\",\"stage\":\"launcher\",\"error\":\""
                    + code + "\",\"exit\":1}\n", new UTF8Encoding(false));
            }
        } catch { }
        MessageBox.Show(reason + "\n\n진단 로그 위치\n" + Log, "Travel Atlas", MessageBoxButtons.OK, MessageBoxIcon.Warning);
    }

    static string Allowed(string value) {
        switch (value) {
            case "프로그램 파일이 모두 있는지 확인한 뒤 다시 실행해 주세요.":
            case "여행 기록의 포트 43170~43174가 모두 사용 중입니다. 다른 프로그램을 확인해 주세요.":
            case "기존 서버의 기동 상태를 확인할 수 없습니다. 잠시 후 다시 실행해 주세요.":
            case "실행 중인 앱과 배포 버전이 다릅니다. 작성 중인 내용을 보존하고 기존 앱을 종료한 뒤 다시 실행해 주세요.":
            case "여행 기록을 열 수 없습니다. 패키지 파일과 폴더 접근 권한을 확인해 주세요.":
                return value;
        }
        if (Regex.IsMatch(value, @"^(Microsoft Edge 설치를 확인해 주세요\. 앱 주소 http://127\.0\.0\.1:4317[0-4]/|Edge 창을 열 수 없습니다\. 브라우저에서 http://127\.0\.0\.1:4317[0-4]/ 주소를 열어 주세요\.)\z"))
            return value;
        return Generic;
    }

    [STAThread]
    static int Main() {
        try {
            string root = Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location);
            string node = Path.Combine(root, "runtime", "node.exe");
            string entry = Path.Combine(root, "dist", "server.mjs");
            if (!File.Exists(node) || !File.Exists(entry)) {
                Failure(Generic, "ENOENT");
                return 1;
            }
            var info = new ProcessStartInfo(node, "\"" + entry + "\" --packaged --launch");
            info.WorkingDirectory = root;
            info.UseShellExecute = false;
            info.CreateNoWindow = true;
            info.RedirectStandardError = true;
            info.StandardErrorEncoding = Encoding.UTF8;
            foreach (string key in new [] {"NODE_OPTIONS","NODE_PATH","NODE_DEBUG","NODE_DEBUG_NATIVE","NODE_EXTRA_CA_CERTS","NODE_V8_COVERAGE","NODE_COMPILE_CACHE","NODE_REDIRECT_WARNINGS"})
                info.EnvironmentVariables.Remove(key);
            using (Process child = Process.Start(info)) {
                string text = child.StandardError.ReadToEnd().Trim();
                child.WaitForExit();
                if (child.ExitCode == 0) return 0;
                Failure(Allowed(text), "START_FAILED");
            }
        } catch { Failure(Generic, "START_FAILED"); }
        return 1;
    }
}

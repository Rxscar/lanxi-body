using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Globalization;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;

namespace FishPet;

internal sealed record ModelEntry(string Path, string Name, int BuiltInMotions);
internal sealed record MotionLibraryEntry(string Path, string Name, int Motions);
internal sealed record ModelExpression(string Name);
internal sealed record ModelParameter(string Id, double Minimum, double Default, double Maximum)
{
    internal string Label => $"{Id}  ({Minimum:0.##} – {Maximum:0.##})";
}
internal sealed record MotionFileEntry(string Path, string Name, string Source);

// User-provided models and motion packs live in managed folders. Imports are copied there; the source is
// never modified, and archive paths are checked before any file is written.
internal static class ModelLibrary
{
    private const long MaximumImportBytes = 2L * 1024 * 1024 * 1024;
    private const int MaximumImportFiles = 20_000;

    internal static IReadOnlyList<ModelEntry> Models()
    {
        var roots = new[] { Path.Combine(Places.Root, "model"), Path.Combine(Places.Root, "models") };
        return roots.Where(Directory.Exists)
            .SelectMany(root => Directory.EnumerateFiles(root, "*.model3.json", SearchOption.AllDirectories))
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .Select(path => new ModelEntry(Path.GetFullPath(path), ModelName(path), CountMotions(Path.Combine(Path.GetDirectoryName(path)!, "Animation"))))
            .OrderBy(item => item.Name, StringComparer.CurrentCultureIgnoreCase)
            .ToArray();
    }

    // The renderer loads every expression in this folder and addresses it by filename, so the panel
    // uses that same list instead of assuming a particular model's wardrobe or labels.
    internal static IReadOnlyList<ModelExpression> Expressions(string? modelFile)
    {
        if (string.IsNullOrWhiteSpace(modelFile)) return [];
        string? modelFolder = Path.GetDirectoryName(Path.GetFullPath(modelFile));
        if (modelFolder == null) return [];
        string expressionFolder = Path.Combine(modelFolder, "Exp3");
        if (!Directory.Exists(expressionFolder)) return [];

        const string suffix = ".exp3.json";
        return Directory.EnumerateFiles(expressionFolder, "*.exp3.json", SearchOption.TopDirectoryOnly)
            .Select(path => Path.GetFileName(path))
            .Where(file => file.EndsWith(suffix, StringComparison.OrdinalIgnoreCase))
            .Select(file => file[..^suffix.Length])
            .Where(name => !string.IsNullOrWhiteSpace(name) && name == name.Trim() &&
                name.Length <= 200 && !name.Any(char.IsControl))
            .Distinct(StringComparer.Ordinal)
            .Select(name => new ModelExpression(name))
            .OrderBy(item => item.Name, StringComparer.CurrentCultureIgnoreCase)
            .ToArray();
    }

    internal static string[] NormalizeExpressions(IEnumerable<string> expressions, IReadOnlyCollection<ModelExpression> available)
    {
        var allowed = available.Select(item => item.Name).ToHashSet(StringComparer.Ordinal);
        var selected = expressions.Distinct(StringComparer.Ordinal).ToArray();
        if (selected.Any(expression => string.IsNullOrWhiteSpace(expression) || expression != expression.Trim() || expression.Any(char.IsControl) ||
            expression.Length > 200 || !allowed.Contains(expression)))
            throw new ArgumentException("差分列表包含当前模型没有的表达式。");
        return selected;
    }

    internal static IReadOnlyList<MotionLibraryEntry> MotionLibraries()
    {
        var root = Path.Combine(Places.Root, "motions");
        if (!Directory.Exists(root)) return [];
        return Directory.EnumerateDirectories(root)
            .Select(folder => new MotionLibraryEntry(Path.GetFullPath(folder), LibraryName(folder), CountMotions(folder)))
            .Where(item => item.Motions > 0)
            .OrderBy(item => item.Name, StringComparer.CurrentCultureIgnoreCase)
            .ToArray();
    }

    internal static IReadOnlyList<MotionFileEntry> MotionFiles(string modelFile, string? motionFolder)
    {
        var files = new List<MotionFileEntry>();
        string? modelFolder = Path.GetDirectoryName(Path.GetFullPath(modelFile));
        if (modelFolder != null)
        {
            string builtIn = Path.Combine(modelFolder, "Animation");
            if (Directory.Exists(builtIn))
                files.AddRange(Directory.EnumerateFiles(builtIn, "*.motion3.json", SearchOption.TopDirectoryOnly)
                    .Select(path => new MotionFileEntry(Path.GetFullPath(path), Path.GetFileName(path), "模型自带")));
        }
        if (!string.IsNullOrWhiteSpace(motionFolder) && Directory.Exists(motionFolder))
            files.AddRange(Directory.EnumerateFiles(motionFolder, "*.motion3.json", SearchOption.TopDirectoryOnly)
                .Select(path => new MotionFileEntry(Path.GetFullPath(path), Path.GetFileName(path), "附加动作库")));
        return files.OrderBy(item => item.Name, StringComparer.CurrentCultureIgnoreCase)
            .ThenBy(item => item.Source, StringComparer.CurrentCultureIgnoreCase).ToArray();
    }

    internal static string? PlayableMotionName(string modelFile, string? motionFolder, string selectedPath)
    {
        string fullPath = Path.GetFullPath(selectedPath);
        StringComparison comparison = OperatingSystem.IsWindows()
            ? StringComparison.OrdinalIgnoreCase
            : StringComparison.Ordinal;
        var source = MotionFiles(modelFile, motionFolder)
            .FirstOrDefault(item => string.Equals(item.Path, fullPath, comparison));
        if (source == null) return null;

        const string suffix = ".motion3.json";
        string fileName = Path.GetFileName(source.Path);
        if (!fileName.EndsWith(suffix, StringComparison.OrdinalIgnoreCase))
            throw new InvalidDataException("选中的文件不是 Live2D 动作文件。");
        string name = fileName[..^suffix.Length];
        if (string.IsNullOrWhiteSpace(name) || name.Any(char.IsControl))
            throw new InvalidDataException("动作名称无效。");
        return name;
    }

    // These aliases keep the bundled model's spoken cues working. The actual pose representation and
    // motion reader are generic: any motion's parameter curves can be converted into a timed pose.
    private static readonly IReadOnlyDictionary<string, string> PoseSources =
        new Dictionary<string, string>(StringComparer.Ordinal)
        {
            ["hand-up"] = "默认手切举手.motion3.json",
            ["hand-down"] = "举手切默认手.motion3.json",
            ["finger-up"] = "竖手指切出来动画.motion3.json",
            ["finger-down"] = "竖手指切回默认.motion3.json",
            ["grass-up"] = "狗尾草切换出来.motion3.json",
            ["grass-down"] = "狗尾草切回默认手.motion3.json",
            ["neutral"] = "举手切默认手.motion3.json",
        };

    internal static ModelPose? Pose(string? modelFile, string poseId)
    {
        if (string.IsNullOrWhiteSpace(modelFile) || !PoseSources.TryGetValue(poseId, out var source)) return null;
        string? folder = Path.GetDirectoryName(Path.GetFullPath(modelFile));
        if (folder == null) return null;
        string motionPath = Path.Combine(folder, "Animation", source);
        if (!File.Exists(motionPath)) return null;

        ModelPose pose = PoseFromMotion(motionPath, holdAfterTransition: !poseId.EndsWith("-down", StringComparison.Ordinal) && poseId != "neutral");
        var parameters = Enumerable.Range(1, 3).Select(index => "Movement" + index)
            .Concat(Enumerable.Range(56, 7).Select(index => "Param" + index))
            .ToDictionary(id => id, _ => 0.0, StringComparer.Ordinal);
        foreach (var (id, value) in pose.Parameters) parameters[id] = value;
        bool neutral = poseId == "neutral" || poseId.EndsWith("-down", StringComparison.Ordinal);
        if (neutral)
        {
            // These aliases are a small compatibility adapter for the bundled model's spoken hand cues. The
            // general pose reader below is parameter-agnostic and does not rely on these names.
            foreach (string movement in new[] { "Movement1", "Movement2", "Movement3" }) parameters[movement] = 0;
            foreach (string id in parameters.Keys.Where(id => id.StartsWith("Param", StringComparison.Ordinal)).ToArray())
                if (Math.Abs(parameters[id]) < 0.005) parameters[id] = 0;
        }
        return pose with { Id = poseId, HoldAfterTransition = !neutral, Parameters = parameters };
    }

    internal static ModelPose PoseFromMotion(string motionPath, bool holdAfterTransition = true, double? transitionSeconds = null)
    {
        string fullPath = Path.GetFullPath(motionPath);
        if (!File.Exists(fullPath)) throw new FileNotFoundException("没有找到选中的动作文件。", fullPath);

        using var document = JsonDocument.Parse(File.ReadAllText(fullPath));
        var root = document.RootElement;
        if (!TryProperty(root, "Meta", out var meta) ||
            !TryProperty(meta, "Duration", out var durationValue) ||
            !durationValue.TryGetDouble(out double duration) || !double.IsFinite(duration) || duration <= 0)
            throw new InvalidDataException(Path.GetFileName(fullPath) + " 的动作时长无效。");
        double transition = transitionSeconds ?? Math.Clamp(duration, 0.1, 10);
        if (!double.IsFinite(transition) || transition is < 0.1 or > 10)
            throw new ArgumentOutOfRangeException(nameof(transitionSeconds), "姿势过渡时间需在 0.1 到 10 秒之间。");
        if (!TryProperty(root, "Curves", out var curves) || curves.ValueKind != JsonValueKind.Array)
            throw new InvalidDataException(Path.GetFileName(fullPath) + " 缺少动作曲线。");

        var parameters = new Dictionary<string, double>(StringComparer.Ordinal);
        foreach (var curve in curves.EnumerateArray())
        {
            if (!TryProperty(curve, "Target", out var target) || target.ValueKind != JsonValueKind.String || target.GetString() != "Parameter" ||
                !TryProperty(curve, "Id", out var idValue) || idValue.ValueKind != JsonValueKind.String)
                continue;
            string id = idValue.GetString()!;
            if (string.IsNullOrWhiteSpace(id) || id.Length > 128 || id.Any(char.IsWhiteSpace) || id.Any(char.IsControl))
                throw new InvalidDataException(Path.GetFileName(fullPath) + " 含无效的模型参数 ID。");
            if (!TryProperty(curve, "Segments", out var segments) || segments.ValueKind != JsonValueKind.Array ||
                segments.GetArrayLength() < 2)
                throw new InvalidDataException(Path.GetFileName(fullPath) + " 的 " + id + " 曲线不完整。");
            var last = segments[segments.GetArrayLength() - 1];
            if (!last.TryGetDouble(out double value) || !double.IsFinite(value) ||
                !segments[segments.GetArrayLength() - 2].TryGetDouble(out _))
                throw new InvalidDataException(Path.GetFileName(fullPath) + " 的 " + id + " 曲线终点无效。");
            parameters[id] = value;
            if (parameters.Count > 512) throw new InvalidDataException("一个姿势最多支持 512 个模型参数。");
        }
        if (parameters.Count == 0) throw new InvalidDataException(Path.GetFileName(fullPath) + " 没有可用于姿势的参数曲线。");
        return new ModelPose(Path.GetFileNameWithoutExtension(Path.GetFileNameWithoutExtension(fullPath)),
            transition, holdAfterTransition, parameters);
    }

    internal static string CreateMotionLibrary(string name = "自定义动作")
    {
        var parent = Path.Combine(Places.Root, "motions");
        var folder = NewFolder(parent, "motion-edit");
        try
        {
            File.WriteAllText(Path.Combine(folder, "library-name.txt"), SafeDisplayName(name));
            return folder;
        }
        catch
        {
            DeleteOwnedFolder(folder, parent);
            throw;
        }
    }

    internal static void DeleteEmptyMotionLibrary(string folder)
    {
        string motionsRoot = Path.GetFullPath(Path.Combine(Places.Root, "motions"));
        string fullFolder = Path.GetFullPath(folder);
        if (IsWithin(motionsRoot, fullFolder) && Directory.Exists(fullFolder) && CountMotions(fullFolder) == 0)
            DeleteOwnedFolder(fullFolder, motionsRoot);
    }

    internal static async Task<IReadOnlyList<ModelParameter>> ReadModelParametersAsync(
        string modelFile, CancellationToken cancellationToken = default)
    {
        if (!File.Exists(Places.Renderer))
            throw new FileNotFoundException("没有找到 Live2D 渲染器，请先运行 desktop\\setup.ps1 构建桌宠。", Places.Renderer);
        string? packageIssue = ValidateModelPackage(PackageRoot(modelFile), modelFile);
        if (packageIssue != null) throw new InvalidDataException(packageIssue);

        Directory.CreateDirectory(Places.Cache);
        string outputFile = Path.Combine(Places.Cache, $"parameters-{Guid.NewGuid():N}.tsv");
        using var process = new Process
        {
            StartInfo = new ProcessStartInfo
            {
                FileName = Places.Renderer,
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                StandardOutputEncoding = System.Text.Encoding.UTF8,
                StandardErrorEncoding = System.Text.Encoding.UTF8,
            },
            EnableRaisingEvents = true,
        };
        foreach (var argument in new[]
        {
            "--parameters", outputFile, "--model", Path.GetFullPath(modelFile), "--width", "360", "--height", "620",
            "--texscale", "0.25", "--masksize", "1024", "--cache", Places.Cache,
        }) process.StartInfo.ArgumentList.Add(argument);

        try
        {
            if (!process.Start()) throw new IOException("渲染器没有启动。");
            Task<string> output = process.StandardOutput.ReadToEndAsync();
            Task<string> error = process.StandardError.ReadToEndAsync();
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
            timeout.CancelAfter(TimeSpan.FromSeconds(60));
            try { await process.WaitForExitAsync(timeout.Token); }
            catch (OperationCanceledException)
            {
                try { process.Kill(entireProcessTree: true); } catch { }
                if (cancellationToken.IsCancellationRequested) throw;
                throw new TimeoutException("读取模型参数超过 60 秒，已停止读取。");
            }
            if (process.ExitCode != 0 || !File.Exists(outputFile))
                throw new InvalidDataException("渲染器读取模型参数失败：" + Tail((await error) + Environment.NewLine + (await output), 700));

            var parameters = new List<ModelParameter>();
            foreach (string line in File.ReadLines(outputFile).Skip(1))
            {
                string[] fields = line.Split('\t');
                if (fields.Length != 4 ||
                    !double.TryParse(fields[1], NumberStyles.Float, CultureInfo.InvariantCulture, out double minimum) ||
                    !double.TryParse(fields[2], NumberStyles.Float, CultureInfo.InvariantCulture, out double value) ||
                    !double.TryParse(fields[3], NumberStyles.Float, CultureInfo.InvariantCulture, out double maximum) ||
                    string.IsNullOrWhiteSpace(fields[0]) ||
                    !double.IsFinite(minimum) || !double.IsFinite(value) || !double.IsFinite(maximum) ||
                    minimum > maximum || value < minimum || value > maximum) continue;
                parameters.Add(new ModelParameter(fields[0], minimum, value, maximum));
            }
            _ = await output;
            _ = await error;
            if (parameters.Count == 0) throw new InvalidDataException("模型没有可编辑的参数。");
            return parameters;
        }
        finally
        {
            try { if (File.Exists(outputFile)) File.Delete(outputFile); } catch { }
        }
    }

    internal static string ImportModelFolder(string sourceFolder)
    {
        var source = Path.GetFullPath(sourceFolder);
        var manifests = Directory.EnumerateFiles(source, "*.model3.json", SearchOption.AllDirectories).ToArray();
        if (manifests.Length != 1)
            throw new InvalidDataException($"这个文件夹里要正好有一个 .model3.json 文件，现在找到 {manifests.Length} 个。");
        string? issue = ValidateModelPackage(source, manifests[0]);
        if (issue != null) throw new InvalidDataException(issue);

        var destination = NewFolder(Path.Combine(Places.Root, "models"), "model");
        try
        {
            CopyTree(source, destination);
            return Path.Combine(destination, Path.GetRelativePath(source, manifests[0]));
        }
        catch
        {
            DeleteOwnedFolder(destination, Path.Combine(Places.Root, "models"));
            throw;
        }
    }

    internal static string ImportModelZip(string zipFile)
    {
        var staging = NewFolder(Path.GetTempPath(), "fishpet-model-import");
        try
        {
            ExtractSafeZip(zipFile, staging);
            return ImportModelFolder(staging);
        }
        finally { DeleteOwnedFolder(staging, Path.GetTempPath()); }
    }

    internal static string ImportMotionFolder(string sourceFolder)
        => ImportMotionFolder(sourceFolder, Path.GetFileName(Path.GetFullPath(sourceFolder)));

    private static string ImportMotionFolder(string sourceFolder, string displayName)
    {
        var source = Path.GetFullPath(sourceFolder);
        var files = Directory.EnumerateFiles(source, "*.motion3.json", SearchOption.AllDirectories).ToArray();
        if (files.Length == 0) throw new InvalidDataException("没有找到 .motion3.json 动作文件。");
        ValidateMotionFiles(files);
        var destination = NewFolder(Path.Combine(Places.Root, "motions"), "motion");
        try
        {
            CopyMotionFiles(files, destination);
            File.WriteAllText(Path.Combine(destination, "library-name.txt"), SafeDisplayName(displayName));
            return destination;
        }
        catch
        {
            DeleteOwnedFolder(destination, Path.Combine(Places.Root, "motions"));
            throw;
        }
    }

    internal static string ImportMotionZip(string zipFile)
    {
        var staging = NewFolder(Path.GetTempPath(), "fishpet-motion-import");
        try
        {
            ExtractSafeZip(zipFile, staging);
            return ImportMotionFolder(staging, Path.GetFileNameWithoutExtension(zipFile));
        }
        finally { DeleteOwnedFolder(staging, Path.GetTempPath()); }
    }

    internal static string? ValidateModelPackage(string packageRoot, string modelFile)
    {
        try
        {
            string root = Path.GetFullPath(packageRoot);
            string manifest = Path.GetFullPath(modelFile);
            if (!IsWithin(root, manifest)) return "模型配置文件必须位于所选模型文件夹内。";
            using var json = JsonDocument.Parse(File.ReadAllText(manifest));
            if (!TryProperty(json.RootElement, "FileReferences", out var references) || references.ValueKind != JsonValueKind.Object)
                return "模型配置缺少 FileReferences，无法识别模型资源。";
            if (!TryProperty(references, "Moc", out var moc) || moc.ValueKind != JsonValueKind.String ||
                !ReferenceExists(root, Path.GetDirectoryName(manifest)!, moc.GetString()))
                return "找不到模型的 moc3 文件。";
            if (!TryProperty(references, "Physics", out var physics) || physics.ValueKind != JsonValueKind.String ||
                !ReferenceExists(root, Path.GetDirectoryName(manifest)!, physics.GetString()))
                return "找不到模型的 physics3.json 文件；当前桌宠需要物理配置才能启动。";
            if (!TryProperty(references, "Textures", out var textures) || textures.ValueKind != JsonValueKind.Array || textures.GetArrayLength() == 0)
                return "模型配置里没有贴图列表。";
            foreach (var texture in textures.EnumerateArray())
                if (texture.ValueKind != JsonValueKind.String || !ReferenceExists(root, Path.GetDirectoryName(manifest)!, texture.GetString()))
                    return "模型贴图文件不完整或指向模型文件夹之外。";
            return null;
        }
        catch (JsonException error) { return "模型配置不是有效 JSON：" + error.Message; }
        catch (IOException error) { return "读取模型文件失败：" + error.Message; }
        catch (UnauthorizedAccessException error) { return "无法读取模型文件：" + error.Message; }
    }

    internal static async Task<string?> ValidateWithRendererAsync(string modelFile, string? motionFolder, CancellationToken cancellationToken = default)
    {
        if (!File.Exists(Places.Renderer)) return "没有找到 Live2D 渲染器，请先运行 desktop\\setup.ps1 构建桌宠。";
        string? packageIssue = ValidateModelPackage(PackageRoot(modelFile), modelFile);
        if (packageIssue != null) return packageIssue;

        using var process = new Process
        {
            StartInfo = new ProcessStartInfo
            {
                FileName = Places.Renderer,
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                StandardOutputEncoding = System.Text.Encoding.UTF8,
                StandardErrorEncoding = System.Text.Encoding.UTF8,
            },
            EnableRaisingEvents = true,
        };
        foreach (var argument in new[]
        {
            "--validate", "--model", Path.GetFullPath(modelFile), "--width", "360", "--height", "620",
            "--texscale", "0.25", "--masksize", "1024", "--cache", Places.Cache,
        }) process.StartInfo.ArgumentList.Add(argument);
        if (!string.IsNullOrWhiteSpace(motionFolder))
        {
            process.StartInfo.ArgumentList.Add("--motions");
            process.StartInfo.ArgumentList.Add(Path.GetFullPath(motionFolder));
        }

        try
        {
            Directory.CreateDirectory(Places.Cache);
            if (!process.Start()) return "渲染器没有启动。";
            Task<string> output = process.StandardOutput.ReadToEndAsync();
            Task<string> error = process.StandardError.ReadToEndAsync();
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
            timeout.CancelAfter(TimeSpan.FromSeconds(60));
            try { await process.WaitForExitAsync(timeout.Token); }
            catch (OperationCanceledException)
            {
                try { process.Kill(entireProcessTree: true); } catch { }
                if (cancellationToken.IsCancellationRequested) throw;
                return "模型校验超过 60 秒，已停止校验。";
            }
            string detail = (await error) + Environment.NewLine + (await output);
            return process.ExitCode == 0 ? null : "渲染器无法加载这个模型或动作库：" + Tail(detail, 700);
        }
        catch (OperationCanceledException) { throw; }
        catch (Exception error) { return "启动模型校验失败：" + error.Message; }
    }

    internal static string ModelName(string modelFile)
    {
        const string suffix = ".model3.json";
        var name = Path.GetFileName(modelFile);
        return name.EndsWith(suffix, StringComparison.OrdinalIgnoreCase) ? name[..^suffix.Length] : name;
    }

    internal static int CountMotions(string? folder) =>
        !string.IsNullOrWhiteSpace(folder) && Directory.Exists(folder)
            ? Directory.EnumerateFiles(folder, "*.motion3.json", SearchOption.TopDirectoryOnly).Count()
            : 0;

    internal static string? ValidateMotionFiles(IEnumerable<string> files)
    {
        int count = 0;
        var names = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var file in files)
        {
            count++;
            if (!names.Add(Path.GetFileName(file))) return "动作包里有重名的 .motion3.json 文件；请先给它们改成不同名字。";
            try
            {
                using var json = JsonDocument.Parse(File.ReadAllText(file));
                if (!TryProperty(json.RootElement, "Curves", out var curves) || curves.ValueKind != JsonValueKind.Array || curves.GetArrayLength() == 0)
                    return Path.GetFileName(file) + " 缺少动作曲线，不能作为 Live2D 动作使用。";
            }
            catch (JsonException error) { return Path.GetFileName(file) + " 不是有效 JSON：" + error.Message; }
            catch (IOException error) { return "读取动作失败：" + error.Message; }
        }
        return count == 0 ? "没有找到 .motion3.json 动作文件。" : null;
    }

    private static void CopyMotionFiles(IReadOnlyCollection<string> files, string destination)
    {
        long bytes = 0;
        if (files.Count > MaximumImportFiles) throw new InvalidDataException("动作文件太多，无法导入。");
        Directory.CreateDirectory(destination);
        foreach (string file in files)
        {
            if ((File.GetAttributes(file) & FileAttributes.ReparsePoint) != 0) throw new InvalidDataException("动作包不能包含符号链接。");
            var info = new FileInfo(file);
            bytes += info.Length;
            if (bytes > MaximumImportBytes) throw new InvalidDataException("动作包超过 2 GB，无法导入。");
            var target = Path.Combine(destination, Path.GetFileName(file));
            File.Copy(file, target);
        }
    }

    private static void ExtractSafeZip(string zipFile, string destination)
    {
        using var archive = ZipFile.OpenRead(zipFile);
        if (archive.Entries.Count > MaximumImportFiles) throw new InvalidDataException("压缩包文件太多，无法导入。");
        long total = 0;
        foreach (var entry in archive.Entries)
        {
            string name = entry.FullName.Replace('/', '\\');
            if (name.Length == 0 || Path.IsPathRooted(name) || name.Split('\\').Any(part => part is ".." or "."))
                throw new InvalidDataException("压缩包内含有不安全的路径，已停止导入。");
            // Reject Unix symbolic links; their targets could otherwise escape the selected folder.
            if (((entry.ExternalAttributes >> 16) & 0xF000) == 0xA000)
                throw new InvalidDataException("压缩包不能包含符号链接。");
            total += entry.Length;
            if (entry.Length > MaximumImportBytes || total > MaximumImportBytes)
                throw new InvalidDataException("压缩包解压后超过 2 GB，无法导入。");
            string target = Path.GetFullPath(Path.Combine(destination, name));
            if (!IsWithin(destination, target)) throw new InvalidDataException("压缩包内含有不安全的路径，已停止导入。");
            if (name.EndsWith('\\')) { Directory.CreateDirectory(target); continue; }
            Directory.CreateDirectory(Path.GetDirectoryName(target)!);
            using var input = entry.Open();
            using var output = new FileStream(target, FileMode.CreateNew, FileAccess.Write, FileShare.None);
            input.CopyTo(output);
        }
    }

    private static void CopyTree(string source, string destination)
    {
        var files = Directory.EnumerateFiles(source, "*", SearchOption.AllDirectories).ToArray();
        if (files.Length > MaximumImportFiles) throw new InvalidDataException("模型文件太多，无法导入。");
        long total = 0;
        Directory.CreateDirectory(destination);
        foreach (var directory in Directory.EnumerateDirectories(source, "*", SearchOption.AllDirectories))
        {
            if ((File.GetAttributes(directory) & FileAttributes.ReparsePoint) != 0) throw new InvalidDataException("模型文件夹不能包含符号链接。");
            Directory.CreateDirectory(Path.Combine(destination, Path.GetRelativePath(source, directory)));
        }
        foreach (var file in files)
        {
            if ((File.GetAttributes(file) & FileAttributes.ReparsePoint) != 0) throw new InvalidDataException("模型文件夹不能包含符号链接。");
            var info = new FileInfo(file);
            total += info.Length;
            if (total > MaximumImportBytes) throw new InvalidDataException("模型文件夹超过 2 GB，无法导入。");
            string target = Path.Combine(destination, Path.GetRelativePath(source, file));
            Directory.CreateDirectory(Path.GetDirectoryName(target)!);
            File.Copy(file, target);
        }
    }

    private static bool ReferenceExists(string root, string modelFolder, string? reference)
    {
        if (string.IsNullOrWhiteSpace(reference) || Path.IsPathRooted(reference)) return false;
        string target = Path.GetFullPath(Path.Combine(modelFolder, reference.Replace('/', Path.DirectorySeparatorChar)));
        return IsWithin(root, target) && File.Exists(target);
    }

    private static bool TryProperty(JsonElement element, string name, out JsonElement value)
    {
        if (element.ValueKind == JsonValueKind.Object)
            foreach (var property in element.EnumerateObject())
                if (string.Equals(property.Name, name, StringComparison.OrdinalIgnoreCase)) { value = property.Value; return true; }
        value = default;
        return false;
    }

    private static string NewFolder(string parent, string prefix)
    {
        Directory.CreateDirectory(parent);
        string path = Path.Combine(parent, prefix + "-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(path);
        return path;
    }

    private static string PackageRoot(string modelFile)
    {
        string managedRoot = Path.GetFullPath(Path.Combine(Places.Root, "models"));
        string fullModel = Path.GetFullPath(modelFile);
        if (IsWithin(managedRoot, fullModel))
        {
            string relative = Path.GetRelativePath(managedRoot, fullModel);
            string topFolder = relative.Split(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar)[0];
            return Path.Combine(managedRoot, topFolder);
        }
        return Path.GetDirectoryName(fullModel)!;
    }

    private static string LibraryName(string folder)
    {
        string label = Path.GetFileName(folder);
        string nameFile = Path.Combine(folder, "library-name.txt");
        try { if (File.Exists(nameFile)) label = File.ReadAllText(nameFile).Trim(); } catch { }
        return string.IsNullOrWhiteSpace(label) ? Path.GetFileName(folder) : label;
    }

    private static string SafeDisplayName(string? name)
    {
        string cleaned = (name ?? "").Trim();
        foreach (char invalid in Path.GetInvalidFileNameChars()) cleaned = cleaned.Replace(invalid, '_');
        return cleaned.Length == 0 ? "动作库" : cleaned[..Math.Min(cleaned.Length, 80)];
    }

    private static bool IsWithin(string root, string path)
    {
        string fullRoot = Path.GetFullPath(root).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar) + Path.DirectorySeparatorChar;
        string fullPath = Path.GetFullPath(path);
        return fullPath.StartsWith(fullRoot, StringComparison.OrdinalIgnoreCase) || string.Equals(
            fullPath.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar),
            fullRoot.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar),
            StringComparison.OrdinalIgnoreCase);
    }

    private static void DeleteOwnedFolder(string folder, string parent)
    {
        var fullParent = Path.GetFullPath(parent).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar) + Path.DirectorySeparatorChar;
        var fullFolder = Path.GetFullPath(folder);
        if (fullFolder.StartsWith(fullParent, StringComparison.OrdinalIgnoreCase) && Directory.Exists(fullFolder))
            Directory.Delete(fullFolder, recursive: true);
    }

    private static string Tail(string value, int maximum) =>
        value.Length <= maximum ? value.Trim() : value[^maximum..].Trim();
}

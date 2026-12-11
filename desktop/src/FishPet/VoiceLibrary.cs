using System;
using System.IO;
using System.IO.Compression;
using System.Linq;

namespace FishPet;

// Imported weights and reference recordings stay on this machine. FishPet never executes files from this library.
internal static class VoiceLibrary
{
    private const int MaximumFiles = 100_000;
    private const long MaximumBytes = 32L * 1024 * 1024 * 1024;
    private static string Root => Directory.Exists(@"D:\")
        ? Path.Combine(@"D:\", "LanxiBody", "voice-models")
        : Path.Combine(Places.Root, "voice-models");
    internal static string RootPath => Root;

    internal static string ImportFile(string sourceFile, bool referenceAudio = false)
    {
        string source = Path.GetFullPath(sourceFile);
        if (!File.Exists(source)) throw new FileNotFoundException("找不到要导入的文件。", source);
        if ((File.GetAttributes(source) & FileAttributes.ReparsePoint) != 0)
            throw new InvalidDataException("不能导入符号链接。");
        string extension = Path.GetExtension(source);
        string[] allowed = referenceAudio
            ? [".wav"]
            : [".ckpt", ".pth", ".pt", ".safetensors", ".onnx", ".bin", ".model", ".wav", ".flac", ".mp3"];
        if (!allowed.Contains(extension, StringComparer.OrdinalIgnoreCase))
            throw new InvalidDataException(referenceAudio
                ? "GPT-SoVITS 参考音频请使用 WAV 文件。"
                : "支持导入 .ckpt、.pth、.pt、.safetensors、.onnx、.bin、.model、WAV、FLAC 或 MP3 文件。");
        if (referenceAudio && !IsWave(source))
            throw new InvalidDataException("这个文件没有 WAV 音频头，无法作为参考音频。");

        string folder = NewFolder();
        try
        {
            string target = Path.Combine(folder, Path.GetFileName(source));
            File.Copy(source, target);
            return target;
        }
        catch { DeleteOwned(folder); throw; }
    }

    internal static string ImportFolder(string sourceFolder)
    {
        string source = Path.GetFullPath(sourceFolder);
        if (!Directory.Exists(source)) throw new DirectoryNotFoundException("找不到要导入的模型文件夹。");
        string folder = NewFolder();
        try
        {
            CopyTree(source, folder);
            if (!Directory.EnumerateFiles(folder, "*", SearchOption.AllDirectories).Any())
                throw new InvalidDataException("模型文件夹是空的。");
            return folder;
        }
        catch { DeleteOwned(folder); throw; }
    }

    internal static string ImportZip(string zipFile)
    {
        string staging = Path.Combine(Path.GetTempPath(), "fishpet-voice-import-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(staging);
        try
        {
            ExtractSafeZip(zipFile, staging);
            return ImportFolder(staging);
        }
        finally { DeleteOwned(staging, Path.GetTempPath()); }
    }

    internal static bool IsWave(string path)
    {
        try
        {
            using var stream = File.OpenRead(path);
            Span<byte> header = stackalloc byte[12];
            return stream.Read(header) == header.Length &&
                header[..4].SequenceEqual("RIFF"u8) &&
                header[8..12].SequenceEqual("WAVE"u8);
        }
        catch (IOException) { return false; }
    }

    private static string NewFolder()
    {
        Directory.CreateDirectory(Root);
        string folder = Path.Combine(Root, "voice-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(folder);
        return folder;
    }

    private static void CopyTree(string source, string destination)
    {
        var files = Directory.EnumerateFiles(source, "*", SearchOption.AllDirectories).ToArray();
        if (files.Length > MaximumFiles) throw new InvalidDataException("模型文件太多，无法导入。");
        long total = 0;
        foreach (string directory in Directory.EnumerateDirectories(source, "*", SearchOption.AllDirectories))
        {
            if ((File.GetAttributes(directory) & FileAttributes.ReparsePoint) != 0)
                throw new InvalidDataException("模型文件夹不能包含符号链接。");
            Directory.CreateDirectory(Path.Combine(destination, Path.GetRelativePath(source, directory)));
        }
        foreach (string file in files)
        {
            if ((File.GetAttributes(file) & FileAttributes.ReparsePoint) != 0)
                throw new InvalidDataException("模型文件夹不能包含符号链接。");
            total += new FileInfo(file).Length;
            if (total > MaximumBytes) throw new InvalidDataException("模型文件夹超过 32 GB，无法导入。");
            string target = Path.Combine(destination, Path.GetRelativePath(source, file));
            Directory.CreateDirectory(Path.GetDirectoryName(target)!);
            File.Copy(file, target);
        }
    }

    private static void ExtractSafeZip(string zipFile, string destination)
    {
        using var archive = ZipFile.OpenRead(zipFile);
        if (archive.Entries.Count > MaximumFiles) throw new InvalidDataException("压缩包文件太多，无法导入。");
        long total = 0;
        foreach (var entry in archive.Entries)
        {
            string name = entry.FullName.Replace('/', '\\');
            if (name.Length == 0 || Path.IsPathRooted(name) || name.Split('\\').Any(part => part is ".." or "."))
                throw new InvalidDataException("压缩包内含有不安全的路径，已停止导入。");
            if (((entry.ExternalAttributes >> 16) & 0xF000) == 0xA000)
                throw new InvalidDataException("压缩包不能包含符号链接。");
            total += entry.Length;
            if (entry.Length > MaximumBytes || total > MaximumBytes)
                throw new InvalidDataException("压缩包解压后超过 32 GB，无法导入。");
            string target = Path.GetFullPath(Path.Combine(destination, name));
            string root = Path.GetFullPath(destination).TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
            if (!target.StartsWith(root, StringComparison.OrdinalIgnoreCase))
                throw new InvalidDataException("压缩包内含有不安全的路径，已停止导入。");
            if (name.EndsWith('\\')) { Directory.CreateDirectory(target); continue; }
            Directory.CreateDirectory(Path.GetDirectoryName(target)!);
            using var input = entry.Open();
            using var output = new FileStream(target, FileMode.CreateNew, FileAccess.Write, FileShare.None);
            input.CopyTo(output);
        }
    }

    private static void DeleteOwned(string folder, string? expectedParent = null)
    {
        try
        {
            string full = Path.GetFullPath(folder);
            if (expectedParent != null)
            {
                string parent = Path.GetFullPath(expectedParent).TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
                if (!full.StartsWith(parent, StringComparison.OrdinalIgnoreCase)) return;
            }
            if (Directory.Exists(full)) Directory.Delete(full, recursive: true);
        }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
    }
}

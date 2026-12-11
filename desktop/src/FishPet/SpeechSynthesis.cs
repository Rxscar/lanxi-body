using System;
using System.Collections.Concurrent;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Threading;
using System.Threading.Tasks;

namespace FishPet;

// The inference runtime belongs to the provider the user installs. This client only asks it for WAV audio.
internal static class SpeechSynthesis
{
    internal static readonly string[] EngineIds = ["none", "gpt-sovits", "openai-audio", "custom-http"];
    private const int MaximumText = 2000;
    private const long MaximumAudioBytes = 128L * 1024 * 1024;
    private static readonly HttpClient SharedClient = new() { Timeout = TimeSpan.FromMinutes(3) };
    private static readonly ConcurrentDictionary<string, SemaphoreSlim> WeightLocks = new(StringComparer.OrdinalIgnoreCase);
    private static readonly ConcurrentDictionary<string, string> LoadedWeights = new(StringComparer.OrdinalIgnoreCase);

    internal static async Task<byte[]> GenerateAsync(Settings source, string text, HttpClient? client = null,
        CancellationToken cancellationToken = default)
    {
        var settings = source.Checked();
        if (string.IsNullOrWhiteSpace(text) || text.Length > MaximumText)
            throw new ArgumentException("语音文字须为 1–2000 个字。");
        if (settings.SpeechEngine == "none") throw new InvalidOperationException("还没有启用语音引擎。");
        Uri endpoint = Endpoint(settings.SpeechEndpoint);
        var http = client ?? SharedClient;

        if (settings.SpeechEngine == "gpt-sovits")
        {
            if (string.IsNullOrWhiteSpace(settings.SpeechReferenceAudio))
                throw new InvalidOperationException("GPT-SoVITS 还没有设置服务端可读取的参考音频路径。");
            if (string.IsNullOrWhiteSpace(settings.SpeechPromptText))
                throw new InvalidOperationException("请填写参考 WAV 对应的文本，GPT-SoVITS 需要它来合成语音。");
            Uri serviceRoot = ServiceRoot(endpoint);
            await EnsureWeights(http, serviceRoot, settings, cancellationToken);
            var uri = WithQuery(Join(serviceRoot, "tts"), new (string, string)[]
            {
                ("text", text),
                ("text_lang", EmptyDefault(settings.SpeechTextLanguage, "zh")),
                ("ref_audio_path", settings.SpeechReferenceAudio),
                ("prompt_text", settings.SpeechPromptText),
                ("prompt_lang", EmptyDefault(settings.SpeechPromptLanguage, "zh")),
                ("text_split_method", "cut0"),
                ("batch_size", "1"),
                ("media_type", "wav"),
                ("streaming_mode", "false"),
            });
            using var request = new HttpRequestMessage(HttpMethod.Get, uri);
            AddAuthorization(request, settings.SpeechApiKey);
            return await SendWav(http, request, cancellationToken);
        }

        string path = string.IsNullOrWhiteSpace(settings.SpeechApiPath) ? "/v1/audio/speech" : settings.SpeechApiPath.Trim();
        if (path.Contains("://", StringComparison.Ordinal) || path.StartsWith("//", StringComparison.Ordinal) ||
            path.Contains('?') || path.Contains('#') ||
            path.Split('/').Any(part => part is "." or ".."))
            throw new InvalidOperationException("语音接口路径请填写相对路径，例如 /v1/audio/speech。");
        using var compatibleRequest = new HttpRequestMessage(HttpMethod.Post, Join(endpoint, path.TrimStart('/')));
        AddAuthorization(compatibleRequest, settings.SpeechApiKey);
        object payload;
        if (settings.SpeechEngine == "openai-audio")
        {
            var openAiPayload = new Dictionary<string, object?>
            {
                ["input"] = text,
                ["response_format"] = "wav",
                ["model"] = string.IsNullOrWhiteSpace(settings.SpeechModel) ? "cosyvoice" : settings.SpeechModel,
            };
            if (!string.IsNullOrWhiteSpace(settings.SpeechVoice)) openAiPayload["voice"] = settings.SpeechVoice;
            payload = openAiPayload;
        }
        else
        {
            JsonNode template;
            try { template = JsonNode.Parse(settings.SpeechRequestTemplate) ?? throw new JsonException(); }
            catch (JsonException) { throw new InvalidOperationException("自定义语音请求模板必须是有效 JSON。"); }
            payload = ResolveTemplate(template, new Dictionary<string, string>(StringComparer.Ordinal)
            {
                ["text"] = text,
                ["model"] = settings.SpeechModel,
                ["voice"] = settings.SpeechVoice,
                ["reference_audio"] = settings.SpeechReferenceAudio,
                ["prompt_text"] = settings.SpeechPromptText,
                ["prompt_language"] = settings.SpeechPromptLanguage,
                ["text_language"] = settings.SpeechTextLanguage,
            }) ?? new JsonObject();
        }
        compatibleRequest.Content = new StringContent(JsonSerializer.Serialize(payload), Encoding.UTF8, "application/json");
        return await SendWav(http, compatibleRequest, cancellationToken);
    }

    private static JsonNode? ResolveTemplate(JsonNode? node, IReadOnlyDictionary<string, string> values)
    {
        if (node is JsonValue value && value.TryGetValue<string>(out string? text))
        {
            foreach (var (key, replacement) in values)
            {
                string token = "{{" + key + "}}";
                if (text == token) return JsonValue.Create(replacement);
                text = text.Replace(token, replacement, StringComparison.Ordinal);
            }
            return JsonValue.Create(text);
        }
        if (node is JsonObject obj)
        {
            var copy = new JsonObject();
            foreach (var (key, child) in obj) copy[key] = ResolveTemplate(child, values);
            return copy;
        }
        if (node is JsonArray array)
        {
            var copy = new JsonArray();
            foreach (var child in array) copy.Add(ResolveTemplate(child, values));
            return copy;
        }
        return node?.DeepClone();
    }

    internal static async Task<string> GenerateFileAsync(Settings settings, string text, CancellationToken cancellationToken = default)
    {
        byte[] audio = await GenerateAsync(settings, text, cancellationToken: cancellationToken);
        if (!IsWave(audio)) throw new InvalidDataException("语音服务没有返回 WAV 音频。请确认接口的输出格式设为 WAV。");
        string folder = Path.Combine(Places.Cache, "voice");
        Directory.CreateDirectory(folder);
        Cleanup(folder);
        string path = Path.Combine(folder, DateTime.UtcNow.Ticks.ToString(System.Globalization.CultureInfo.InvariantCulture) + "-" +
            Guid.NewGuid().ToString("N") + ".wav");
        await File.WriteAllBytesAsync(path, audio, cancellationToken);
        return path;
    }

    private static async Task EnsureWeights(HttpClient http, Uri endpoint, Settings settings, CancellationToken token)
    {
        if (string.IsNullOrWhiteSpace(settings.SpeechGptWeightsPath) && string.IsNullOrWhiteSpace(settings.SpeechSovitsWeightsPath)) return;
        string key = endpoint.GetLeftPart(UriPartial.Authority) + endpoint.AbsolutePath;
        var gate = WeightLocks.GetOrAdd(key, _ => new SemaphoreSlim(1, 1));
        await gate.WaitAsync(token);
        try
        {
            string desired = settings.SpeechGptWeightsPath + "\n" + settings.SpeechSovitsWeightsPath;
            if (LoadedWeights.TryGetValue(key, out string? loaded) && loaded == desired) return;
            if (!string.IsNullOrWhiteSpace(settings.SpeechGptWeightsPath))
                await LoadWeight(http, Join(endpoint, "set_gpt_weights"), settings.SpeechGptWeightsPath, settings.SpeechApiKey, token);
            if (!string.IsNullOrWhiteSpace(settings.SpeechSovitsWeightsPath))
                await LoadWeight(http, Join(endpoint, "set_sovits_weights"), settings.SpeechSovitsWeightsPath, settings.SpeechApiKey, token);
            LoadedWeights[key] = desired;
        }
        finally { gate.Release(); }
    }

    private static async Task LoadWeight(HttpClient http, Uri uri, string path, string apiKey, CancellationToken token)
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, WithQuery(uri, [("weights_path", path)]));
        AddAuthorization(request, apiKey);
        using var response = await http.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, token);
        if (!response.IsSuccessStatusCode)
            throw new InvalidOperationException($"GPT-SoVITS 加载模型失败（HTTP {(int)response.StatusCode}）。请检查服务端能否读取这个权重路径。");
    }

    private static async Task<byte[]> SendWav(HttpClient client, HttpRequestMessage request, CancellationToken token)
    {
        using var response = await client.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, token);
        if (!response.IsSuccessStatusCode)
            throw new InvalidOperationException($"语音服务返回 HTTP {(int)response.StatusCode}。请检查引擎、接口地址和服务日志。");
        if (response.Content.Headers.ContentLength is > MaximumAudioBytes)
            throw new InvalidDataException("语音文件超过 128 MB，已停止接收。");
        await using var stream = await response.Content.ReadAsStreamAsync(token);
        using var audio = new MemoryStream();
        var buffer = new byte[64 * 1024];
        while (true)
        {
            int read = await stream.ReadAsync(buffer, token);
            if (read == 0) break;
            if (audio.Length + read > MaximumAudioBytes) throw new InvalidDataException("语音文件超过 128 MB，已停止接收。");
            audio.Write(buffer, 0, read);
        }
        byte[] bytes = audio.ToArray();
        if (!IsWave(bytes)) throw new InvalidDataException("语音服务没有返回 WAV 音频。请确认接口的输出格式设为 WAV。");
        return bytes;
    }

    private static bool IsWave(byte[] bytes) =>
        bytes.Length >= 12 && bytes.AsSpan(0, 4).SequenceEqual("RIFF"u8) && bytes.AsSpan(8, 4).SequenceEqual("WAVE"u8);

    private static Uri Endpoint(string value)
    {
        if (!Uri.TryCreate(value, UriKind.Absolute, out var endpoint) ||
            endpoint.Scheme is not ("http" or "https") || !string.IsNullOrEmpty(endpoint.UserInfo) ||
            !string.IsNullOrEmpty(endpoint.Query) || !string.IsNullOrEmpty(endpoint.Fragment))
            throw new InvalidOperationException("请填写不带账号密码的 HTTP/HTTPS 服务地址，例如 http://127.0.0.1:9880。");
        return endpoint;
    }

    private static Uri Join(Uri root, string path)
    {
        string basePath = root.AbsolutePath.TrimEnd('/');
        string normalized = path.TrimStart('/');
        if (basePath.Equals("/" + normalized, StringComparison.OrdinalIgnoreCase) ||
            basePath.EndsWith("/" + normalized, StringComparison.OrdinalIgnoreCase))
            return root;
        var builder = new UriBuilder(root) { Path = basePath + "/" + normalized };
        return builder.Uri;
    }

    private static Uri ServiceRoot(Uri endpoint)
    {
        string path = endpoint.AbsolutePath.TrimEnd('/');
        if (path.EndsWith("/tts", StringComparison.OrdinalIgnoreCase))
            return new UriBuilder(endpoint) { Path = path[..^4] }.Uri;
        return endpoint;
    }

    private static Uri WithQuery(Uri uri, (string Key, string Value)[] values)
    {
        string existing = uri.Query.TrimStart('?');
        string added = string.Join("&", values.Select(value =>
            Uri.EscapeDataString(value.Key) + "=" + Uri.EscapeDataString(value.Value)));
        var builder = new UriBuilder(uri) { Query = existing.Length == 0 ? added : existing + "&" + added };
        return builder.Uri;
    }

    private static void AddAuthorization(HttpRequestMessage request, string key)
    {
        if (!string.IsNullOrWhiteSpace(key))
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", key.Trim());
    }

    private static string EmptyDefault(string value, string fallback) => string.IsNullOrWhiteSpace(value) ? fallback : value;

    private static void Cleanup(string folder)
    {
        try
        {
            foreach (string file in Directory.EnumerateFiles(folder, "*.wav"))
                if (DateTime.UtcNow - File.GetLastWriteTimeUtc(file) > TimeSpan.FromDays(1))
                    try { File.Delete(file); } catch (IOException) { } catch (UnauthorizedAccessException) { }
        }
        catch (IOException) { }
    }
}

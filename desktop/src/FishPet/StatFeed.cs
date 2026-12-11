using System;
using System.IO;
using System.Linq;
using System.Text.Json;

namespace FishPet;

// What her own body keeps, in the two files the plugins write: how tired, how hungry, how much she wants
// (lanxi-body), and the slower feelings — happy, sad, worry, angry, stress, bored, curious (emotion-state).
// Read only. A missing or unreadable file is no data, not an error: she simply stays as she is, and the log
// says something only after thirty misses in a row (an ordinary restart looks like that for a few seconds).
internal sealed record StatView(
    double Energy, double Hunger, double Desire,
    string EnergyBand, string HungerBand, string StuffyBand, string DesireBand,
    double Happy, double Sad, double Worry, double Angry, double Stress, double Bored, double Curious, double Surprise);

internal sealed class StatFeed
{
    private static readonly TimeSpan Every = TimeSpan.FromSeconds(2);
    private const int FailuresBeforeLog = 30;

    private readonly string bodyFile, emotionFile;
    // Where a run of misses is finally said; a test passes its own, so it needs no plugin folder.
    private readonly Action<string> log;
    private DateTime next;
    private int failures;

    internal StatFeed(string bodyFile, string emotionFile, Action<string>? log = null)
    {
        this.bodyFile = bodyFile;
        this.emotionFile = emotionFile;
        this.log = log ?? (_ => { });
    }

    // Both files live under DSH_HOME (or ~/.dsh) unless the settings say otherwise.
    internal static StatFeed Default(string? bodyFile, string? emotionFile, Action<string>? log = null)
    {
        var home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        var dsh = Environment.GetEnvironmentVariable("DSH_HOME");
        if (string.IsNullOrWhiteSpace(dsh)) dsh = Path.Combine(home, ".dsh");
        return new StatFeed(
            HttpHealth.ResolveBodyStatePath(bodyFile, dsh, home),
            emotionFile ?? Path.Combine(dsh, "emotion", "state.json"),
            log);
    }

    internal StatView? Last { get; private set; }

    // Called from the window's timer; reads both snapshots every two seconds.
    internal void Poll(DateTime now)
    {
        if (now < next) return;
        next = now.Add(Every);
        var view = Read();
        if (view == null)
        {
            // Missing or malformed state is no state. In particular, deleting state.json releases her to normal
            // idle behavior instead of keeping a stale face indefinitely.
            Last = null;
            if (++failures == FailuresBeforeLog) log("身体状态文件读不出来，先按常态走");
            return;
        }
        failures = 0;
        Last = view;
    }

    private StatView? Read()
    {
        try
        {
            using var body = JsonDocument.Parse(File.ReadAllText(bodyFile));
            using var emotion = JsonDocument.Parse(File.ReadAllText(emotionFile));
            var bodyState = body.RootElement.GetProperty("body");
            var values = bodyState.GetProperty("values");
            var bands = bodyState.GetProperty("bands");
            var dims = emotion.RootElement.GetProperty("dims");
            double energy = Number(values, "energy", -1, 1);
            double hunger = Number(values, "hunger", 0, 1);
            double desire = Number(values, "desire", 0, 1);
            _ = Number(values, "stuffy", 0, 1);
            double happy = Number(dims, "happy", 0, 100);
            double sad = Number(dims, "sad", 0, 100);
            double worry = Number(dims, "worry", 0, 100);
            double angry = Number(dims, "angry", 0, 100);
            double stress = Number(dims, "stress", 0, 100);
            double bored = Number(dims, "bored", 0, 100);
            double curious = Number(dims, "curious", 0, 100);
            double surprise = Number(dims, "surprise", 0, 100);
            string energyBand = Text(bands, "energy");
            string hungerBand = Text(bands, "hunger");
            string stuffyBand = Text(bands, "stuffy");
            string desireBand = Text(bands, "desire");
            // These two names were accepted by earlier body snapshots; the current plugin emits floating.
            if (desireBand is "growing" or "yearning") desireBand = "floating";
            if (!new[] { "very-low", "low", "steady", "rising", "high" }.Contains(energyBand) ||
                !new[] { "none", "rising", "clear" }.Contains(hungerBand) ||
                !new[] { "none", "rising", "clear" }.Contains(stuffyBand) ||
                !new[] { "quiet", "floating", "settled" }.Contains(desireBand))
                throw new JsonException("身体状态档位无法识别");
            return new StatView(energy, hunger, desire, energyBand, hungerBand, stuffyBand, desireBand,
                happy, sad, worry, angry, stress, bored, curious, surprise);
        }
        catch { return null; }
    }

    private static double Number(JsonElement parent, string name, double minimum, double maximum)
    {
        if (!parent.TryGetProperty(name, out var value) || !value.TryGetDouble(out var number) ||
            !double.IsFinite(number) || number < minimum || number > maximum)
            throw new JsonException($"身体状态字段 {name} 无效");
        return number;
    }

    private static string Text(JsonElement parent, string name) =>
        parent.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.String
            ? value.GetString() ?? throw new JsonException($"身体状态缺少 {name} 档位")
            : throw new JsonException($"身体状态缺少 {name} 档位");
}

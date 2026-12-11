using System;
using System.Collections.Generic;
using System.Collections.ObjectModel;
using System.ComponentModel;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Runtime.CompilerServices;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace FishPet;

internal enum MotionInterpolation
{
    Linear = 0,
    Bezier = 1,
    Stepped = 2,
    InverseStepped = 3,
}

internal sealed record MotionInterpolationChoice(string Label, MotionInterpolation Value)
{
    internal static readonly MotionInterpolationChoice[] All =
    [
        new("线性", MotionInterpolation.Linear),
        new("贝塞尔", MotionInterpolation.Bezier),
        new("保持", MotionInterpolation.Stepped),
        new("反向保持", MotionInterpolation.InverseStepped),
    ];
}

internal sealed class MotionKeyframe : INotifyPropertyChanged
{
    private double time;
    private double value;
    private MotionInterpolation interpolation;
    private double? control1Time;
    private double? control1Value;
    private double? control2Time;
    private double? control2Value;

    public double Time { get => time; set => Set(ref time, value); }
    public double Value { get => this.value; set => Set(ref this.value, value); }
    public MotionInterpolation Interpolation { get => interpolation; set => Set(ref interpolation, value); }
    public double? Control1Time { get => control1Time; set => Set(ref control1Time, value); }
    public double? Control1Value { get => control1Value; set => Set(ref control1Value, value); }
    public double? Control2Time { get => control2Time; set => Set(ref control2Time, value); }
    public double? Control2Value { get => control2Value; set => Set(ref control2Value, value); }

    public event PropertyChangedEventHandler? PropertyChanged;

    private void Set<T>(ref T field, T value, [CallerMemberName] string? propertyName = null)
    {
        if (EqualityComparer<T>.Default.Equals(field, value)) return;
        field = value;
        PropertyChanged?.Invoke(this, new PropertyChangedEventArgs(propertyName));
    }
}

internal sealed class MotionCurve
{
    private bool isDirty;

    internal string Target { get; set; }
    internal string Id { get; set; }
    internal ObservableCollection<MotionKeyframe> Keyframes { get; } = [];
    internal JsonObject? OriginalJson { get; set; }
    internal bool IsDirty
    {
        get => isDirty;
        set => isDirty = value;
    }
    internal string Label => Target == "Parameter" ? Id : $"{Id} · {Target}";

    internal MotionCurve(string target, string id, bool dirty = false)
    {
        Target = target;
        Id = id;
        isDirty = dirty;
        Keyframes.CollectionChanged += (_, args) =>
        {
            if (args.OldItems != null)
                foreach (MotionKeyframe item in args.OldItems) item.PropertyChanged -= KeyframeChanged;
            if (args.NewItems != null)
                foreach (MotionKeyframe item in args.NewItems) item.PropertyChanged += KeyframeChanged;
            IsDirty = true;
        };
    }

    internal void Add(MotionKeyframe keyframe) => Keyframes.Add(keyframe);
    private void KeyframeChanged(object? sender, PropertyChangedEventArgs args) => IsDirty = true;
}

internal sealed class MotionDraft
{
    private JsonObject? originalRoot;
    private bool beziersRestricted;

    internal string Name { get; set; } = "新动作";
    internal double Duration { get; set; } = 2;
    internal double Fps { get; set; } = 30;
    internal bool Loop { get; set; }
    internal ObservableCollection<MotionCurve> Curves { get; } = [];

    internal static MotionDraft Create(string name = "新动作") => new() { Name = name };

    internal static MotionDraft Load(string path)
    {
        JsonNode parsed = JsonNode.Parse(File.ReadAllText(path))
            ?? throw new InvalidDataException("动作文件内容为空。");
        if (parsed is not JsonObject root) throw new InvalidDataException("动作文件顶层必须是 JSON 对象。");
        if (root["Meta"] is not JsonObject meta || root["Curves"] is not JsonArray curves)
            throw new InvalidDataException("动作文件缺少 Meta 或 Curves。");

        var draft = new MotionDraft
        {
            originalRoot = root,
            Name = Path.GetFileName(path).Replace(".motion3.json", "", StringComparison.OrdinalIgnoreCase),
            Duration = ReadNumber(meta["Duration"], 0),
            Fps = ReadNumber(meta["Fps"], 30),
            Loop = ReadBoolean(meta["Loop"], false),
            beziersRestricted = ReadBoolean(meta["AreBeziersRestricted"], false),
        };
        foreach (var node in curves)
        {
            if (node is not JsonObject curveJson || curveJson["Segments"] is not JsonArray segments)
                throw new InvalidDataException("动作里有一条曲线格式不正确。");
            string target = ReadText(curveJson["Target"], "Parameter");
            string id = ReadText(curveJson["Id"], "");
            if (string.IsNullOrWhiteSpace(id)) throw new InvalidDataException("动作里有一条曲线没有参数 ID。");
            var curve = new MotionCurve(target, id) { OriginalJson = (JsonObject)curveJson.DeepClone() };
            ReadSegments(curve, segments);
            curve.IsDirty = false;
            draft.Curves.Add(curve);
        }
        return draft;
    }

    internal string? Validate(IReadOnlyCollection<ModelParameter> parameters)
    {
        if (!double.IsFinite(Duration) || Duration is < 0.05 or > 600) return "动作时长要在 0.05 到 600 秒之间。";
        if (!double.IsFinite(Fps) || Fps is < 1 or > 120) return "帧率要在 1 到 120 之间。";
        if (Curves.Count == 0) return "至少添加一条参数曲线。";

        var parameterMap = parameters.ToDictionary(item => item.Id, StringComparer.Ordinal);
        foreach (var curve in Curves)
        {
            if (string.IsNullOrWhiteSpace(curve.Target) || string.IsNullOrWhiteSpace(curve.Id))
                return "曲线的目标和参数 ID 不能为空。";
            if (!curve.IsDirty)
            {
                if (curve.Keyframes.Any(key => key.Time > Duration))
                    return $"{curve.Id} 有关键帧超出了动作时长。";
                continue;
            }
            if (curve.Keyframes.Count < 2) return $"{curve.Id} 至少需要两个关键帧。";
            var keys = curve.Keyframes.OrderBy(item => item.Time).ToArray();
            for (int i = 0; i < keys.Length; i++)
            {
                var key = keys[i];
                if (!double.IsFinite(key.Time) || key.Time < 0 || key.Time > Duration)
                    return $"{curve.Id} 的关键帧时间要落在 0 到动作时长之间。";
                if (!double.IsFinite(key.Value)) return $"{curve.Id} 有一个数值不是有效数字。";
                if (i > 0 && key.Time - keys[i - 1].Time < 0.0001)
                    return $"{curve.Id} 的关键帧时间不能重复。";
                if (key.Interpolation == MotionInterpolation.Bezier)
                {
                    if (i < keys.Length - 1)
                    {
                        double c1t = key.Control1Time ?? key.Time + (keys[i + 1].Time - key.Time) / 3;
                        double c2t = key.Control2Time ?? key.Time + (keys[i + 1].Time - key.Time) * 2 / 3;
                        if (!double.IsFinite(c1t) || !double.IsFinite(key.Control1Value ?? key.Value) ||
                            !double.IsFinite(c2t) || !double.IsFinite(key.Control2Value ?? keys[i + 1].Value) ||
                            c1t < key.Time || c2t > keys[i + 1].Time || c2t < c1t)
                            return $"{curve.Id} 的贝塞尔控制点要按时间从左到右排列，并放在相邻关键帧之间。";
                    }
                }
                if (curve.Target == "Parameter" && parameterMap.TryGetValue(curve.Id, out var parameter) &&
                    (key.Value < parameter.Minimum - 0.0001 || key.Value > parameter.Maximum + 0.0001))
                    return $"{curve.Id} 的数值超出模型范围（{parameter.Minimum:0.##} 到 {parameter.Maximum:0.##}）。";
            }
        }
        return null;
    }

    internal string ToJson()
    {
        JsonObject root = originalRoot == null ? new JsonObject() : (JsonObject)originalRoot.DeepClone();
        root["Version"] = 3;
        JsonObject meta = root["Meta"] is JsonObject originalMeta ? (JsonObject)originalMeta.DeepClone() : new JsonObject();
        var curves = new JsonArray();
        int segmentCount = 0, pointCount = 0;
        foreach (var curve in Curves)
        {
            JsonObject output = curve.OriginalJson == null ? new JsonObject() : (JsonObject)curve.OriginalJson.DeepClone();
            output["Target"] = curve.Target;
            output["Id"] = curve.Id;
            JsonArray segments;
            if (curve.IsDirty || curve.OriginalJson == null)
            {
                segments = BuildSegments(curve);
                output["Segments"] = segments;
            }
            else
            {
                segments = output["Segments"] as JsonArray
                    ?? throw new InvalidDataException($"{curve.Id} 缺少动作段。");
            }
            MeasureSegments(segments, out int segmentsInCurve, out int pointsInCurve);
            segmentCount += segmentsInCurve;
            pointCount += pointsInCurve;
            curves.Add(output);
        }

        meta["Duration"] = Duration;
        meta["Fps"] = Fps;
        meta["Loop"] = Loop;
        meta["AreBeziersRestricted"] = beziersRestricted;
        meta["CurveCount"] = Curves.Count;
        meta["TotalSegmentCount"] = segmentCount;
        meta["TotalPointCount"] = pointCount;
        meta["UserDataCount"] ??= 0;
        meta["TotalUserDataSize"] ??= 0;
        root["Meta"] = meta;
        root["Curves"] = curves;
        return root.ToJsonString(new JsonSerializerOptions { WriteIndented = true });
    }

    internal object ToPanelData() => new
    {
        name = Name,
        duration = Duration,
        fps = Fps,
        loop = Loop,
        curves = Curves.Where(curve => curve.Target == "Parameter").Select(curve => new
        {
            id = curve.Id,
            keyframes = curve.Keyframes.Select(key => new
            {
                time = key.Time,
                value = key.Value,
                interpolation = key.Interpolation switch
                {
                    MotionInterpolation.Bezier => "bezier",
                    MotionInterpolation.Stepped => "stepped",
                    MotionInterpolation.InverseStepped => "inverse-stepped",
                    _ => "linear",
                },
                control1Time = key.Control1Time,
                control1Value = key.Control1Value,
                control2Time = key.Control2Time,
                control2Value = key.Control2Value,
            }).ToArray(),
        }).ToArray(),
        preservedCurveCount = Curves.Count(curve => curve.Target != "Parameter"),
    };

    internal void ApplyPanelChanges(JsonElement value)
    {
        if (value.ValueKind != JsonValueKind.Object) throw new ArgumentException("动作内容无效。");
        Name = PanelText(value, "name", Name, 100);
        Duration = PanelNumber(value, "duration", Duration);
        Fps = PanelNumber(value, "fps", Fps);
        Loop = value.TryGetProperty("loop", out var loop) && loop.ValueKind == JsonValueKind.True;
        if (!value.TryGetProperty("curves", out var curves) || curves.ValueKind != JsonValueKind.Array)
            throw new ArgumentException("动作至少需要一组参数曲线。");

        var preserved = Curves.Where(curve => curve.Target != "Parameter").ToList();
        Curves.Clear();
        foreach (var curve in preserved) Curves.Add(curve);
        var ids = new HashSet<string>(StringComparer.Ordinal);
        foreach (var item in curves.EnumerateArray())
        {
            if (item.ValueKind != JsonValueKind.Object) throw new ArgumentException("参数曲线格式无效。");
            string id = PanelText(item, "id", "", 200);
            if (string.IsNullOrWhiteSpace(id) || !ids.Add(id))
                throw new ArgumentException("参数曲线不能为空，也不能重复。");
            if (!item.TryGetProperty("keyframes", out var keys) || keys.ValueKind != JsonValueKind.Array)
                throw new ArgumentException($"{id} 的关键帧列表无效。");

            var output = new MotionCurve("Parameter", id, dirty: true);
            foreach (var key in keys.EnumerateArray())
            {
                if (key.ValueKind != JsonValueKind.Object) throw new ArgumentException($"{id} 的关键帧格式无效。");
                var frame = new MotionKeyframe
                {
                    Time = PanelNumber(key, "time", double.NaN),
                    Value = PanelNumber(key, "value", double.NaN),
                    Interpolation = PanelText(key, "interpolation", "linear", 30) switch
                    {
                        "bezier" => MotionInterpolation.Bezier,
                        "stepped" => MotionInterpolation.Stepped,
                        "inverse-stepped" => MotionInterpolation.InverseStepped,
                        "linear" => MotionInterpolation.Linear,
                        _ => throw new ArgumentException($"{id} 使用了不支持的曲线连接方式。"),
                    },
                    Control1Time = PanelOptionalNumber(key, "control1Time"),
                    Control1Value = PanelOptionalNumber(key, "control1Value"),
                    Control2Time = PanelOptionalNumber(key, "control2Time"),
                    Control2Value = PanelOptionalNumber(key, "control2Value"),
                };
                output.Add(frame);
            }
            Curves.Add(output);
        }
    }

    private static string PanelText(JsonElement value, string name, string fallback, int maximum)
    {
        if (!value.TryGetProperty(name, out var item)) return fallback;
        if (item.ValueKind != JsonValueKind.String || item.GetString()!.Length > maximum)
            throw new ArgumentException($"动作字段 {name} 无效。");
        return item.GetString()!;
    }

    private static double PanelNumber(JsonElement value, string name, double fallback)
    {
        if (!value.TryGetProperty(name, out var item)) return fallback;
        return item.ValueKind == JsonValueKind.Number && item.TryGetDouble(out double number) ? number : double.NaN;
    }

    private static double? PanelOptionalNumber(JsonElement value, string name)
    {
        if (!value.TryGetProperty(name, out var item) || item.ValueKind == JsonValueKind.Null) return null;
        return item.ValueKind == JsonValueKind.Number && item.TryGetDouble(out double number) ? number : double.NaN;
    }

    private static void ReadSegments(MotionCurve curve, JsonArray segments)
    {
        double[] values = segments.Select(node => ReadNumber(node, double.NaN)).ToArray();
        if (values.Length < 2 || values.Any(value => !double.IsFinite(value)))
            throw new InvalidDataException($"{curve.Id} 的关键帧数据不完整。");
        curve.Add(new MotionKeyframe { Time = values[0], Value = values[1] });
        int index = 2;
        while (index < values.Length)
        {
            int rawType = (int)values[index++];
            if (rawType is < 0 or > 3) throw new InvalidDataException($"{curve.Id} 使用了未知的曲线段类型。");
            var previous = curve.Keyframes[^1];
            previous.Interpolation = (MotionInterpolation)rawType;
            if (rawType == (int)MotionInterpolation.Bezier)
            {
                if (index + 5 >= values.Length) throw new InvalidDataException($"{curve.Id} 的贝塞尔控制点不完整。");
                previous.Control1Time = values[index++];
                previous.Control1Value = values[index++];
                previous.Control2Time = values[index++];
                previous.Control2Value = values[index++];
            }
            if (index + 1 >= values.Length) throw new InvalidDataException($"{curve.Id} 的末尾关键帧不完整。");
            curve.Add(new MotionKeyframe { Time = values[index++], Value = values[index++] });
        }
    }

    private static JsonArray BuildSegments(MotionCurve curve)
    {
        var keys = curve.Keyframes.OrderBy(item => item.Time).ToArray();
        var segments = new JsonArray
        {
            JsonValue.Create(keys[0].Time),
            JsonValue.Create(keys[0].Value),
        };
        for (int i = 0; i < keys.Length - 1; i++)
        {
            MotionKeyframe current = keys[i], next = keys[i + 1];
            segments.Add((int)current.Interpolation);
            if (current.Interpolation == MotionInterpolation.Bezier)
            {
                segments.Add(current.Control1Time ?? current.Time + (next.Time - current.Time) / 3);
                segments.Add(current.Control1Value ?? current.Value + (next.Value - current.Value) / 3);
                segments.Add(current.Control2Time ?? current.Time + (next.Time - current.Time) * 2 / 3);
                segments.Add(current.Control2Value ?? current.Value + (next.Value - current.Value) * 2 / 3);
            }
            segments.Add(next.Time);
            segments.Add(next.Value);
        }
        return segments;
    }

    private static void MeasureSegments(JsonArray segments, out int segmentCount, out int pointCount)
    {
        segmentCount = 0;
        pointCount = 1;
        int index = 2;
        while (index < segments.Count)
        {
            int type = (int)ReadNumber(segments[index++], -1);
            if (type is < 0 or > 3) throw new InvalidDataException("动作曲线包含未知的段类型。");
            segmentCount++;
            if (type == (int)MotionInterpolation.Bezier)
            {
                index += 6;
                pointCount += 3;
            }
            else
            {
                index += 2;
                pointCount++;
            }
            if (index > segments.Count) throw new InvalidDataException("动作曲线的段数据不完整。");
        }
    }

    private static double ReadNumber(JsonNode? node, double fallback)
    {
        if (node == null) return fallback;
        return double.TryParse(node.ToJsonString(), NumberStyles.Float, CultureInfo.InvariantCulture, out double value)
            ? value : fallback;
    }

    private static bool ReadBoolean(JsonNode? node, bool fallback)
    {
        try { return node?.GetValue<bool>() ?? fallback; } catch { return fallback; }
    }

    private static string ReadText(JsonNode? node, string fallback)
    {
        try { return node?.GetValue<string>() ?? fallback; } catch { return fallback; }
    }
}

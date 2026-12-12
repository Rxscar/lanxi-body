using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Media.Imaging;
using System.Windows.Threading;

namespace FishPet;

// The pet: a transparent topmost window with her in it, her speech bubble above her head, her reflexes when
// clicked, dragged or left alone (Behavior), her own body language from what the agent has her say (Body,
// Line), and her mirror. Everything the agent does goes through Execute (Tools.cs for what each tool means).
internal sealed class PetWindow : Window
{
    private readonly Settings settings;
    private string? model;
    private readonly bool test;
    private readonly SpriteImage image = new() { Stretch = Stretch.Fill };
    private readonly BubbleWindow bubble;
    private readonly Speech speech;
    private readonly Behavior behavior;
    private readonly Body body;
    private readonly Updates updates;
    private readonly StatFeed stats;
    private readonly DispatcherTimer timer;
    // Out of the way while another program fills the screen (settings: hide_on_fullscreen), looked at twice a second.
    private bool hiddenForFullscreen;
    private DateTime nextFullscreenLook;
    private Player? player;
    private ControlServer? server;
    private HttpApi? api;
    private SettingsWindow? settingsWindow;
    private string? trouble;
    private bool exiting, exitReady;
    private long shapeChange;
    private Shape Shape => Shape.Find(settings.Shape);

    // Dragging her about.
    private bool dragging, dragged;
    private Point dragStart, windowStart;

    // What the window does to her: moving pushes her body, the taskbar hides what reaches it.
    private double lastLeft, lastTop, lookX = 9, lookY = 9;
    private Rect open;

    // Her lines: one at a time, in order; a line of nothing but 〔〕 plays with no bubble.
    private Task lines = Task.CompletedTask;
    private Line? silent;
    private readonly Stopwatch silentClock = new();
    private DateTime? relaxAt;
    private const double LingerSeconds = 3.5;

    // Her recorded voice, and her mouth.
    private readonly MediaPlayer voicePlayer = new();
    private float[]? voice;
    private DateTime voiceUntil;
    private double mouth;
    private const int VoiceStepMilliseconds = 33;

    // Every line she says is filmed, for looking back at afterwards; kept half an hour.
    private sealed record Photo(DateTime At, string Said, string Picture);
    private readonly List<Photo> photos = [];
    private List<BitmapSource>? film;
    private string filmSaid = "";
    private DateTime filmShot;
    private DateTime? filmEnded;
    private const int PhotosKept = 20, FilmFrames = 120;
    private static readonly TimeSpan PhotoLife = TimeSpan.FromMinutes(30), FilmEvery = TimeSpan.FromMilliseconds(150), FilmAfter = TimeSpan.FromMilliseconds(600);
    private const int MirrorHeight = 520, MirrorGridHeight = 360, MirrorShots = 6, MirrorColumns = 3;
    private const double MirrorSpan = .5;

    // What the user did to her, for the agent (recent_events).
    private sealed record Happening(long Sequence, DateTime At, string Kind, object Detail);
    private readonly List<Happening> happenings = [];
    private long sequence;

    internal PetWindow(Settings settings, string? model, bool test, string? pipe = null)
    {
        this.settings = settings; this.model = model; this.test = test;
        Title = "大肥鱼";
        WindowStyle = WindowStyle.None; AllowsTransparency = true; Background = Brushes.Transparent; ResizeMode = ResizeMode.NoResize;
        ShowInTaskbar = false; ShowActivated = false; Topmost = true;
        RenderOptions.SetBitmapScalingMode(image, BitmapScalingMode.HighQuality);
        image.Opacity = 0;
        Content = new Grid { Children = { image } };
        bubble = new BubbleWindow(this, () => Height * Shape.HeadTop);
        bubble.Quiet = test;
        bubble.Scale = settings.BubbleScale;
        speech = new Speech(bubble) { Seconds = settings.BubbleSeconds };
        body = new Body(Send);
        updates = new Updates(Places.Root, Places.Log);
        stats = StatFeed.Default(
            settings.BodyStateFile == "" ? null : settings.BodyStateFile,
            settings.EmotionStateFile == "" ? null : settings.EmotionStateFile,
            Places.Log);
        behavior = new Behavior(Send, () => [.. settings.ExpressionsFor(model), .. body.Overlays], new Random()) { HandBusy = () => body.HandUp, Ended = body.Restore };
        body.TakeHand = behavior.GiveUpHand;
        ApplySize();
        Place();
        timer = new DispatcherTimer(TimeSpan.FromMilliseconds(33), DispatcherPriority.Background, (_, _) => Tick(), Dispatcher);
        SourceInitialized += (_, _) =>
        {
            var handle = new WindowInteropHelper(this).Handle;
            // Never takes the focus from what the user is doing, not in Alt+Tab.
            SetWindowLongPtr(handle, -20, (nint)((long)GetWindowLongPtr(handle, -20) | 0x8000080));
        };
        Loaded += (_, _) =>
        {
            Start();
            server = new ControlServer(Execute, pipe);
            try { api = HttpApi.Start(Places.ApiFile, test ? 0 : HttpApi.DefaultPort, settings.BodyStateFile,
                (name, args, token) => Execute(name, args, token), () => lastHttp = DateTime.UtcNow,
                (action, args, token) => HandlePanelAsync(action, args, token),
                () => Dispatcher.BeginInvoke(new Action(() => Close()))); }
            catch (Exception error) { Places.Log("网页接口开不起来：" + error.Message); }
            // A newer plugin on GitHub, looked for now and twice a day; the agent hears of it with its next tool (Execute).
            if (!test) _ = Task.Run(async () =>
            {
                while (true)
                {
                    if (settings.CheckUpdates) await updates.Check();
                    await Task.Delay(TimeSpan.FromHours(12));
                }
            });
        };
        PreviewMouseLeftButtonDown += Down;
        PreviewMouseMove += Move;
        PreviewMouseLeftButtonUp += Up;
        PreviewMouseRightButtonUp += OpenSettingsMenu;
        LostMouseCapture += (_, _) => { if (dragging) { dragging = false; if (dragged) Dropped(); } };
        Closing += Leaving;
        Closed += (_, _) => { settingsWindow?.Close(); server?.Dispose(); api?.Dispose(); player?.Dispose(); bubble.Close(); };
    }

    private void Send(string command)
    {
        const string prefix = "set_pose ";
        if (command.StartsWith(prefix, StringComparison.Ordinal))
        {
            string poseId = command[prefix.Length..].Trim();
            try
            {
                if (model != null && ModelLibrary.Pose(model, poseId) is { } pose)
                {
                    Places.Log("姿势 " + poseId + " => " + pose.RendererCommand());
                    player?.Send(pose.RendererCommand());
                    return;
                }
                Places.Log("模型没有这个内置姿势：" + poseId);
            }
            catch (Exception error) when (error is IOException or JsonException or InvalidDataException)
            {
                Places.Log("读取内置姿势失败：" + poseId + " " + error.Message);
            }
            return;
        }
        player?.Send(command);
    }

    internal void PlayMotion(string name)
    {
        if (!string.IsNullOrWhiteSpace(name) && !name.Any(char.IsControl))
            Send("motion " + name);
    }

    // ---- Her renderer ----

    private Task Start(bool greet = true)
    {
        if (model == null) { Trouble("没找到模型：把模型文件夹放进插件的 model 文件夹里（里面要有 " + Places.ModelFile + "）。"); return Task.CompletedTask; }
        if (!File.Exists(Places.Renderer)) { Trouble("没找到渲染程序：先运行插件里的 setup.ps1 编译它。"); return Task.CompletedTask; }
        var ready = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var started = new Player(image);
        started.Ready += () => { ready.TrySetResult(); Ready(greet); };
        started.Failed += message =>
        {
            ready.TrySetException(new IOException(message));
            Trouble("渲染出问题了：" + message);
        };
        player = started;
        lastLeft = Left; lastTop = Top;
        var dpi = VisualTreeHelper.GetDpi(this);
        started.Start(model, settings.MotionLibraryFor(model), Shape, settings.ExpressionsFor(model),
            (int)(Width * dpi.DpiScaleX), (int)(Height * dpi.DpiScaleY), settings.Fps);
        body.Forget(); silent = null; relaxAt = null;
        behavior.Resume(DateTime.UtcNow, settings.IdleSeconds);
        timer.Start();
        open = default;
        UpdateCut();
        return ready.Task;
    }

    private void Trouble(string message)
    {
        trouble = message;
        Places.Log(message);
        bubble.Say(message);
    }

    // She comes in and greets once her body type has settled.
    private void Ready(bool greet = true)
    {
        image.BeginAnimation(OpacityProperty, new DoubleAnimation(0, 1, TimeSpan.FromMilliseconds(300)));
        if (greet) behavior.Show("问候", DateTime.UtcNow);
    }

    private void OpenSettingsMenu(object sender, MouseButtonEventArgs e)
    {
        if (test || exiting) return;
        e.Handled = true;
        var menu = new ContextMenu();
        var settingsItem = new MenuItem { Header = "模型与动作设置…" };
        settingsItem.Click += (_, _) => ShowSettings();
        menu.Items.Add(settingsItem);
        menu.Items.Add(new Separator());
        var closeItem = new MenuItem { Header = "收起鱼的身体" };
        closeItem.Click += (_, _) => Close();
        menu.Items.Add(closeItem);
        ContextMenu = menu;
        menu.IsOpen = true;
    }

    private void ShowSettings()
    {
        if (settingsWindow is { IsVisible: true }) { settingsWindow.Activate(); return; }
        settingsWindow = new SettingsWindow(settings, model,
            (path, motions) => ApplyModel(path, motions),
            SetScale,
            path => { _ = PlayVoice(path); });
        settingsWindow.Closed += (_, _) => settingsWindow = null;
        settingsWindow.Show();
    }

    private void SetScale(double value)
    {
        settings.Scale = Math.Clamp(double.IsFinite(value) ? value : 1, .25, 3);
        ApplySize();
        Clamp();
        SavePlace();
    }

    private object PanelState()
    {
        var activeModel = model;
        var motionLibrary = settings.MotionLibraryFor(activeModel);
        return new
        {
            available = true,
            activeModel,
            scale = settings.Scale,
            appearance = new
            {
                shape = settings.Shape,
                shapes = FishPet.Shape.All.Select(item => new { id = item.Id, label = item.Label }).ToArray(),
                enabledExpressions = settings.ExpressionsFor(activeModel),
                expressions = ModelLibrary.Expressions(activeModel).Select(item => new { name = item.Name }).ToArray(),
            },
            models = ModelLibrary.Models().Select(item => new { path = item.Path, name = item.Name, builtInMotions = item.BuiltInMotions }).ToArray(),
            motionLibraries = ModelLibrary.MotionLibraries().Select(item => new { path = item.Path, name = item.Name, motions = item.Motions }).ToArray(),
            activeMotionLibrary = motionLibrary,
            motionFiles = activeModel == null ? [] : ModelLibrary.MotionFiles(activeModel, motionLibrary)
                .Select(item => new { path = item.Path, name = item.Name, source = item.Source }).ToArray(),
            speech = new
            {
                engine = settings.SpeechEngine,
                endpoint = settings.SpeechEndpoint,
                apiPath = settings.SpeechApiPath,
                requestTemplate = settings.SpeechRequestTemplate,
                model = settings.SpeechModel,
                voice = settings.SpeechVoice,
                apiKeyConfigured = !string.IsNullOrEmpty(settings.SpeechApiKey),
                referenceAudio = settings.SpeechReferenceAudio,
                promptText = settings.SpeechPromptText,
                promptLanguage = settings.SpeechPromptLanguage,
                textLanguage = settings.SpeechTextLanguage,
                gptWeightsPath = settings.SpeechGptWeightsPath,
                sovitsWeightsPath = settings.SpeechSovitsWeightsPath,
            },
        };
    }

    private async Task<object> HandlePanelAsync(string action, JsonElement args, CancellationToken token)
    {
        if (action == "state")
            return await Dispatcher.InvokeAsync(PanelState).Task;

        if (args.ValueKind != JsonValueKind.Object)
            throw new ArgumentException("桌宠设置请求无效。");

        switch (action)
        {
            case "set-scale":
            {
                if (!args.TryGetProperty("scale", out var scaleValue) || !scaleValue.TryGetDouble(out double scale) ||
                    !double.IsFinite(scale) || scale is < .25 or > 3)
                    throw new ArgumentException("模型大小需在 25% 到 300% 之间。");
                await Dispatcher.InvokeAsync(() => SetScale(scale)).Task;
                return await Dispatcher.InvokeAsync(PanelState).Task;
            }
            case "set-appearance":
                return await SetPanelAppearanceAsync(args);
            case "pose-from-motion":
            {
                string sourcePath = RequiredPanelText(args, "sourcePath", 4000);
                string? currentModel = await Dispatcher.InvokeAsync(() => model).Task;
                if (currentModel == null) throw new InvalidOperationException("还没有正在使用的模型。");
                string? library = await Dispatcher.InvokeAsync(() => settings.MotionLibraryFor(model)).Task;
                var source = ModelLibrary.MotionFiles(currentModel, library)
                    .FirstOrDefault(item => SamePath(item.Path, sourcePath));
                if (source == null) throw new ArgumentException("请选择当前模型或已应用动作库中的动作。");
                bool hold = ReadOptionalBoolean(args, "hold", true);
                double? transition = ReadOptionalNumber(args, "transitionSeconds", .1, 10);
                ModelPose pose = ModelLibrary.PoseFromMotion(source.Path, hold, transition);
                await Dispatcher.InvokeAsync(() => player?.Send(pose.RendererCommand())).Task;
                return new
                {
                    ok = true,
                    motion = source.Name,
                    message = $"已用 {pose.Parameters.Count} 个模型参数过渡到“{source.Name}”的终点姿势。",
                };
            }
            case "apply-model":
            case "apply-motion":
            {
                string? currentModel = await Dispatcher.InvokeAsync(() => model).Task;
                string modelPath = action == "apply-motion"
                    ? currentModel ?? throw new InvalidOperationException("还没有正在使用的模型。")
                    : RequiredPanelText(args, "modelPath", 4000);
                string? motionPath = OptionalPanelText(args, "motionPath", 4000);
                if (!ModelLibrary.Models().Any(item => SamePath(item.Path, modelPath)))
                    throw new ArgumentException("请选择桌宠动作库中的模型。");
                if (motionPath != null && !ModelLibrary.MotionLibraries().Any(item => SamePath(item.Path, motionPath)))
                    throw new ArgumentException("请选择桌宠动作库中的附加动作库。");
                string? issue = await Dispatcher.InvokeAsync(() => ApplyModel(modelPath, motionPath)).Task.Unwrap();
                if (issue != null) throw new InvalidOperationException(issue);
                return await Dispatcher.InvokeAsync(PanelState).Task;
            }
            case "import-model-zip":
            {
                string file = RequirePanelUpload(args, "path", ".zip");
                string imported = await Task.Run(() => ModelLibrary.ImportModelZip(file), token);
                return new { imported, state = await Dispatcher.InvokeAsync(PanelState).Task };
            }
            case "import-motion-zip":
            {
                string file = RequirePanelUpload(args, "path", ".zip");
                string imported = await Task.Run(() => ModelLibrary.ImportMotionZip(file), token);
                return new { imported, state = await Dispatcher.InvokeAsync(PanelState).Task };
            }
            case "import-voice-zip":
            {
                string file = RequirePanelUpload(args, "path", ".zip");
                string imported = await Task.Run(() => VoiceLibrary.ImportZip(file), token);
                return new { imported };
            }
            case "import-voice-file":
            case "import-reference":
            {
                string file = RequirePanelUpload(args, "path");
                string imported = await Task.Run(
                    () => VoiceLibrary.ImportFile(file, referenceAudio: action == "import-reference"), token);
                return new { imported };
            }
            case "save-speech":
                return await SavePanelSpeechAsync(args, token);
            case "test-speech":
            {
                string file = await SpeechSynthesis.GenerateFileAsync(settings, "你好，这是鱼的身体语音测试。", token);
                await Dispatcher.InvokeAsync(() => PlayVoice(file)).Task;
                return new { ok = true, message = "测试语音已生成并交给桌宠播放。" };
            }
            case "motion-data":
                return await MotionPanelDataAsync(token);
            case "load-motion":
                return await LoadPanelMotionAsync(args, token);
            case "play-motion":
                return await PlayPanelMotionAsync(args);
            case "save-motion":
                return await SavePanelMotionAsync(args, token);
            default:
                throw new ArgumentException("不支持这个桌宠面板操作。");
        }
    }

    private async Task<object> SetPanelAppearanceAsync(JsonElement args)
    {
        string shapeId = RequiredPanelText(args, "shape", 40);
        var shape = FishPet.Shape.All.FirstOrDefault(item => item.Id == shapeId)
            ?? throw new ArgumentException("请选择一个可用的桌宠形态。");
        string? activeModel = await Dispatcher.InvokeAsync(() => model).Task;
        if (activeModel == null) throw new InvalidOperationException("还没有正在使用的模型。");
        var available = ModelLibrary.Expressions(activeModel);
        string arrayName = args.TryGetProperty("expressions", out _) ? "expressions" : "wearing";
        string[] selected = RequiredPanelStringArray(args, arrayName, available);

        await Dispatcher.InvokeAsync(() =>
        {
            if (settings.Shape != shape.Id) SetShape(shape.Id);
            SetModelExpressions(selected);
        }).Task;
        return await Dispatcher.InvokeAsync(PanelState).Task;
    }

    private async Task<object> SavePanelSpeechAsync(JsonElement args, CancellationToken token)
    {
        if (!args.TryGetProperty("speech", out var value) || value.ValueKind != JsonValueKind.Object)
            throw new ArgumentException("语音设置内容无效。");
        await Dispatcher.InvokeAsync(() =>
        {
            settings.SpeechEngine = PanelText(value, "engine", settings.SpeechEngine, 40);
            settings.SpeechEndpoint = PanelText(value, "endpoint", settings.SpeechEndpoint, 1000);
            settings.SpeechApiPath = PanelText(value, "apiPath", settings.SpeechApiPath, 300);
            settings.SpeechRequestTemplate = PanelText(value, "requestTemplate", settings.SpeechRequestTemplate, 10000);
            settings.SpeechModel = PanelText(value, "model", settings.SpeechModel, 500);
            settings.SpeechVoice = PanelText(value, "voice", settings.SpeechVoice, 500);
            settings.SpeechReferenceAudio = PanelText(value, "referenceAudio", settings.SpeechReferenceAudio, 2000);
            settings.SpeechPromptText = PanelText(value, "promptText", settings.SpeechPromptText, 2000);
            settings.SpeechPromptLanguage = PanelText(value, "promptLanguage", settings.SpeechPromptLanguage, 40);
            settings.SpeechTextLanguage = PanelText(value, "textLanguage", settings.SpeechTextLanguage, 40);
            settings.SpeechGptWeightsPath = PanelText(value, "gptWeightsPath", settings.SpeechGptWeightsPath, 2000);
            settings.SpeechSovitsWeightsPath = PanelText(value, "sovitsWeightsPath", settings.SpeechSovitsWeightsPath, 2000);
            if (value.TryGetProperty("clearApiKey", out var clearKey) && clearKey.ValueKind == JsonValueKind.True)
                settings.SpeechApiKey = "";
            else if (value.TryGetProperty("apiKey", out var apiKey) && apiKey.ValueKind == JsonValueKind.String &&
                     !string.IsNullOrWhiteSpace(apiKey.GetString()))
                settings.SpeechApiKey = apiKey.GetString()!;
            settings.Checked();
            settings.Save();
        }).Task;
        return await Dispatcher.InvokeAsync(PanelState).Task;
    }

    private async Task<object> MotionPanelDataAsync(CancellationToken token)
    {
        string? activeModel = await Dispatcher.InvokeAsync(() => model).Task;
        if (activeModel == null) throw new InvalidOperationException("先导入并切换一个模型，再编辑动作。");
        var parameters = await ModelLibrary.ReadModelParametersAsync(activeModel, token);
        string? library = await Dispatcher.InvokeAsync(() => settings.MotionLibraryFor(model)).Task;
        return new
        {
            model = new { path = activeModel, name = ModelLibrary.ModelName(activeModel) },
            parameters = parameters.Select(item => new { id = item.Id, minimum = item.Minimum, @default = item.Default, maximum = item.Maximum }).ToArray(),
            motionFiles = ModelLibrary.MotionFiles(activeModel, library)
                .Select(item => new { path = item.Path, name = item.Name, source = item.Source }).ToArray(),
            library,
        };
    }

    private async Task<object> LoadPanelMotionAsync(JsonElement args, CancellationToken token)
    {
        string sourcePath = RequiredPanelText(args, "sourcePath", 4000);
        string? activeModel = await Dispatcher.InvokeAsync(() => model).Task;
        if (activeModel == null) throw new InvalidOperationException("还没有正在使用的模型。");
        string? library = await Dispatcher.InvokeAsync(() => settings.MotionLibraryFor(model)).Task;
        var source = ModelLibrary.MotionFiles(activeModel, library)
            .FirstOrDefault(item => SamePath(item.Path, sourcePath));
        if (source == null) throw new ArgumentException("这个动作不属于当前模型或当前动作库。");
        var parameters = await ModelLibrary.ReadModelParametersAsync(activeModel, token);
        var draft = MotionDraft.Load(source.Path);
        string? issue = draft.Validate(parameters);
        if (issue != null) throw new InvalidDataException(issue);
        return new
        {
            sourcePath = source.Path,
            draft = draft.ToPanelData(),
            parameters = parameters.Select(item => new { id = item.Id, minimum = item.Minimum, @default = item.Default, maximum = item.Maximum }).ToArray(),
            library,
        };
    }

    private async Task<object> PlayPanelMotionAsync(JsonElement args)
    {
        string sourcePath = RequiredPanelText(args, "sourcePath", 4000);
        string? activeModel = await Dispatcher.InvokeAsync(() => model).Task;
        if (activeModel == null) throw new InvalidOperationException("还没有正在使用的模型。");
        string? library = await Dispatcher.InvokeAsync(() => settings.MotionLibraryFor(model)).Task;
        string motionName = ModelLibrary.PlayableMotionName(activeModel, library, sourcePath)
            ?? throw new ArgumentException("只能播放当前模型或已应用动作库中的动作。");
        await Dispatcher.InvokeAsync(() => PlayMotion(motionName)).Task;
        return new { ok = true, name = motionName, message = $"正在播放动作“{motionName}”。" };
    }

    private async Task<object> SavePanelMotionAsync(JsonElement args, CancellationToken token)
    {
        string? activeModel = await Dispatcher.InvokeAsync(() => model).Task;
        if (activeModel == null) throw new InvalidOperationException("还没有正在使用的模型。");
        if (!args.TryGetProperty("draft", out var value) || value.ValueKind != JsonValueKind.Object)
            throw new ArgumentException("动作草稿无效。");
        string? sourcePath = OptionalPanelText(args, "sourcePath", 4000);
        string? currentLibrary = await Dispatcher.InvokeAsync(() => settings.MotionLibraryFor(model)).Task;
        if (sourcePath != null && !ModelLibrary.MotionFiles(activeModel, currentLibrary)
            .Any(item => SamePath(item.Path, sourcePath)))
            throw new ArgumentException("只能编辑当前模型或动作库中的动作。");

        var parameters = await ModelLibrary.ReadModelParametersAsync(activeModel, token);
        var draft = sourcePath == null ? MotionDraft.Create() : MotionDraft.Load(sourcePath);
        draft.ApplyPanelChanges(value);
        var knownParameters = parameters.Select(item => item.Id).ToHashSet(StringComparer.Ordinal);
        if (draft.Curves.Any(curve => curve.Target == "Parameter" && !knownParameters.Contains(curve.Id)))
            throw new ArgumentException("动作里包含当前模型不存在的参数。");
        if (string.IsNullOrWhiteSpace(draft.Name) || draft.Name.Length > 100 ||
            draft.Name.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0 ||
            draft.Name.Contains('/') || draft.Name.Contains('\\'))
            throw new ArgumentException("动作名称不能为空、不能含路径符号，长度最多 100 个字符。");
        string? issue = draft.Validate(parameters);
        if (issue != null) throw new InvalidDataException(issue);

        string library = currentLibrary ?? ModelLibrary.CreateMotionLibrary();
        bool createdLibrary = currentLibrary == null;
        string target = Path.Combine(library, draft.Name + ".motion3.json");
        bool overwritingSource = sourcePath != null && SamePath(sourcePath, target);
        if (File.Exists(target) && !overwritingSource)
        {
            if (createdLibrary) ModelLibrary.DeleteEmptyMotionLibrary(library);
            throw new InvalidOperationException("动作库里已经有同名动作，请换个名字再保存。");
        }

        string temp = target + "." + Guid.NewGuid().ToString("N") + ".tmp";
        byte[]? backup = null;
        bool installed = false;
        try
        {
            Directory.CreateDirectory(library);
            if (File.Exists(target)) backup = File.ReadAllBytes(target);
            await File.WriteAllTextAsync(temp, draft.ToJson(), new System.Text.UTF8Encoding(false), token);
            string? localIssue = ModelLibrary.ValidateMotionFiles([temp]);
            if (localIssue != null) throw new InvalidDataException(localIssue);
            File.Move(temp, target, true);
            installed = true;
            string? rendererIssue = await ModelLibrary.ValidateWithRendererAsync(activeModel, library, token);
            if (rendererIssue != null) throw new InvalidDataException(rendererIssue);

            string? applyIssue = await Dispatcher.InvokeAsync(() => ApplyModel(activeModel, library)).Task.Unwrap();
            if (applyIssue != null) throw new InvalidOperationException("动作已通过检查，但应用到桌面失败：" + applyIssue);
            bool play = args.TryGetProperty("play", out var playValue) && playValue.ValueKind == JsonValueKind.True;
            if (play) await Dispatcher.InvokeAsync(() => PlayMotion(draft.Name)).Task;
            return new { ok = true, name = draft.Name, sourcePath = target, library, state = await Dispatcher.InvokeAsync(PanelState).Task };
        }
        catch
        {
            if (installed)
            {
                if (backup == null) { if (File.Exists(target)) File.Delete(target); }
                else
                {
                    string restore = target + "." + Guid.NewGuid().ToString("N") + ".restore";
                    await File.WriteAllBytesAsync(restore, backup, token);
                    File.Move(restore, target, true);
                }
            }
            if (createdLibrary) ModelLibrary.DeleteEmptyMotionLibrary(library);
            throw;
        }
        finally { try { if (File.Exists(temp)) File.Delete(temp); } catch { } }
    }

    private static string RequiredPanelText(JsonElement value, string name, int maximum)
    {
        if (!value.TryGetProperty(name, out var item) || item.ValueKind != JsonValueKind.String ||
            string.IsNullOrWhiteSpace(item.GetString()) || item.GetString()!.Length > maximum)
            throw new ArgumentException($"{name} 需要 1–{maximum} 个字符。");
        return item.GetString()!;
    }

    private static string[] RequiredPanelStringArray(JsonElement value, string name, IReadOnlyCollection<ModelExpression> available)
    {
        if (!value.TryGetProperty(name, out var item) || item.ValueKind != JsonValueKind.Array ||
            item.GetArrayLength() > available.Count)
            throw new ArgumentException($"{name} 必须是有效的差分列表。");
        var expressions = new List<string>();
        foreach (var entry in item.EnumerateArray())
        {
            if (entry.ValueKind != JsonValueKind.String || string.IsNullOrWhiteSpace(entry.GetString()))
                throw new ArgumentException($"{name} 必须只包含当前模型的差分名称。");
            expressions.Add(entry.GetString()!);
        }
        return ModelLibrary.NormalizeExpressions(expressions, available);
    }

    private static string? OptionalPanelText(JsonElement value, string name, int maximum)
    {
        if (!value.TryGetProperty(name, out var item) || item.ValueKind == JsonValueKind.Null) return null;
        if (item.ValueKind != JsonValueKind.String || item.GetString()!.Length > maximum)
            throw new ArgumentException($"{name} 无效。");
        return string.IsNullOrWhiteSpace(item.GetString()) ? null : item.GetString();
    }

    private static string PanelText(JsonElement value, string name, string fallback, int maximum)
    {
        if (!value.TryGetProperty(name, out var item)) return fallback;
        if (item.ValueKind != JsonValueKind.String || item.GetString()!.Length > maximum)
            throw new ArgumentException($"语音设置 {name} 无效。");
        return item.GetString()!;
    }

    private static string RequirePanelUpload(JsonElement value, string name, string? extension = null)
    {
        string path = Path.GetFullPath(RequiredPanelText(value, name, 4000));
        string root = Path.GetFullPath(Path.Combine(Places.Root, ".panel-imports"))
            .TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar) + Path.DirectorySeparatorChar;
        if (!path.StartsWith(root, StringComparison.OrdinalIgnoreCase) || !File.Exists(path) ||
            (File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0)
            throw new ArgumentException("上传文件不在本次面板导入目录中。");
        if (extension != null && !string.Equals(Path.GetExtension(path), extension, StringComparison.OrdinalIgnoreCase))
            throw new ArgumentException($"上传文件需要是 {extension} 文件。");
        return path;
    }

    private static bool SamePath(string? first, string? second)
    {
        if (string.IsNullOrWhiteSpace(first) || string.IsNullOrWhiteSpace(second))
            return string.IsNullOrWhiteSpace(first) && string.IsNullOrWhiteSpace(second);
        return string.Equals(Path.GetFullPath(first), Path.GetFullPath(second), StringComparison.OrdinalIgnoreCase);
    }

    private async Task<string?> ApplyModel(string path, string? motionFolder)
    {
        string targetModel = Path.GetFullPath(path);
        string? validation = await ModelLibrary.ValidateWithRendererAsync(targetModel, motionFolder);
        if (validation != null) return validation;

        string? previousModel = model;
        string? previousMotions = settings.MotionLibraryFor(previousModel);
        player?.Dispose();
        player = null;
        timer.Stop();
        image.BeginAnimation(OpacityProperty, null);
        image.Opacity = 0;
        model = targetModel;
        settings.ModelPath = targetModel;
        settings.SetMotionLibrary(targetModel, motionFolder);
        settings.Save();

        try
        {
            await Start(greet: false).WaitAsync(TimeSpan.FromSeconds(50));
            return null;
        }
        catch (Exception error)
        {
            player?.Dispose();
            player = null;
            timer.Stop();
            if (previousModel is null) return "模型启动失败：" + error.Message;
            model = previousModel;
            settings.ModelPath = previousModel;
            settings.SetMotionLibrary(previousModel, previousMotions);
            settings.Save();
            try { await Start(greet: false).WaitAsync(TimeSpan.FromSeconds(50)); }
            catch { }
            return "新模型启动失败，已经恢复原来的模型。原因：" + error.Message;
        }
    }

    private void ApplySize()
    {
        var shape = Shape;
        // Her feet stay where they are, not the window's corner, so resizing does not lift her out of the taskbar.
        double middle = Left + Width / 2, feet = Top + Height * shape.FootAt;
        Width = Math.Round(shape.Width * settings.Scale);
        Height = Math.Round(shape.Height * settings.Scale);
        if (double.IsFinite(middle) && double.IsFinite(feet)) { Left = middle - Width / 2; Top = feet - Height * shape.FootAt; }
        if (PresentationSource.FromVisual(this) != null)
        {
            var dpi = VisualTreeHelper.GetDpi(this);
            Send($"resize {(int)(Width * dpi.DpiScaleX)} {(int)(Height * dpi.DpiScaleY)}");
        }
        UpdateCut();
    }

    // Where she was, or the bottom right corner half sunk behind the taskbar. In a test, out of sight.
    private void Place()
    {
        if (test) { Left = -6000; Top = 100; return; }
        var area = SystemParameters.WorkArea;
        Left = settings.Left ?? area.Right - Width - 8;
        Top = settings.Top ?? area.Bottom - Height * .5;
        Clamp();
    }

    // She may sink behind the taskbar, but her face stays out.
    private void Clamp()
    {
        if (test) return;
        var area = SystemParameters.WorkArea;
        var shape = Shape;
        var bounds = new Rect(Width * shape.Side, Height * shape.HeadTop, Width * (1 - 2 * shape.Side), Height * (shape.HeadAt + .12 - shape.HeadTop));
        Left = Math.Clamp(Left, area.Left - bounds.Left, Math.Max(area.Left - bounds.Left, area.Right - bounds.Right));
        Top = Math.Clamp(Top, area.Top - bounds.Top, Math.Max(area.Top - bounds.Top, area.Bottom - bounds.Bottom));
    }

    private void SavePlace()
    {
        if (test) return;
        settings.Left = Left; settings.Top = Top;
        settings.Save();
    }

    // A topmost window draws over the taskbar: whatever of her reaches it is not drawn, and clicks there
    // pass through, so she stands behind it.
    private void UpdateCut()
    {
        if (!IsVisible || test) return;
        var work = SystemParameters.WorkArea;
        var monitor = new Rect(0, 0, SystemParameters.PrimaryScreenWidth, SystemParameters.PrimaryScreenHeight);
        var window = new Rect(Left, Top, Width, Height);
        double left = work.Left > monitor.Left ? Math.Clamp(work.Left - window.Left, 0, window.Width) : 0;
        double top = work.Top > monitor.Top ? Math.Clamp(work.Top - window.Top, 0, window.Height) : 0;
        double right = work.Right < monitor.Right ? Math.Clamp(work.Right - window.Left, left, window.Width) : window.Width;
        double bottom = work.Bottom < monitor.Bottom ? Math.Clamp(work.Bottom - window.Top, top, window.Height) : window.Height;
        var uncovered = new Rect(left, top, right - left, bottom - top);
        if (uncovered == open) return;
        open = uncovered;
        image.Clip = uncovered == new Rect(0, 0, Width, Height) ? null : new RectangleGeometry(uncovered);
    }

    // Her body takes a moment to change while the window changes at once: she goes out, changes unseen, and comes back.
    private async void SetShape(string id)
    {
        settings.Shape = Shape.Find(id).Id;
        settings.Save();
        if (player is not { } current) return;
        long change = ++shapeChange;
        image.BeginAnimation(OpacityProperty, new DoubleAnimation(0, TimeSpan.FromMilliseconds(120)));
        await Task.Delay(130);
        if (change != shapeChange) return;
        ApplySize();
        current.SetShape(Shape);
        Clamp();
        long seen = current.Frames;
        for (int wait = 0; wait < 40 && current.Frames < seen + 3; wait++) await Task.Delay(20);
        if (change == shapeChange) image.BeginAnimation(OpacityProperty, new DoubleAnimation(1, TimeSpan.FromMilliseconds(200)));
    }

    private void Tick()
    {
        GoWithAgent();
        if (player is not { } current) return;
        if (DateTime.UtcNow >= nextFullscreenLook)
        {
            nextFullscreenLook = DateTime.UtcNow.AddMilliseconds(500);
            UpdateFullscreen(current);
        }
        if (hiddenForFullscreen) return;
        // Moving the window pushes her body; physics carries that into her hair, skirt and tail.
        double swayX = (Left - lastLeft) * 30, swayY = (Top - lastTop) * 30;
        lastLeft = Left; lastTop = Top;
        if (swayX != 0 || swayY != 0) current.Send(FormattableString.Invariant($"sway {swayX:0} {swayY:0}"));
        UpdateCut();
        UpdateMouth(current);
        // When the last agent goes, nobody is left to say its work ended. A program on the HTTP interface has no
        // connection to lose: what it starts stays until it says it is done.
        int agents = server?.Connections ?? 0;
        if (agents == 0 && agentsBefore > 0) behavior.ClearActivities();
        agentsBefore = agents;
        UpdateBody();
        UpdateFilm();
        speech.Tick();
        stats.Poll(DateTime.UtcNow);
        var state = stats.Last;
        bool busy = voice != null || speech.IsSaying || silent != null || body.Posing;
        // Nothing of her own while she says something or still holds the look she said it with.
        behavior.Tick(DateTime.UtcNow, busy, Behavior.StateIdleSeconds(settings.IdleSeconds, state));
        // Her body and feelings, after her own words: she never talks with a face the state picked for her.
        behavior.Stat(state, DateTime.UtcNow, busy);
        if (!settings.FollowMouse || test)
        {
            if (lookX == 0 && lookY == 0) return;
            lookX = lookY = 0;
            current.Send("look 0 0");
            return;
        }
        GetCursorPos(out var cursor);
        var dpi = VisualTreeHelper.GetDpi(this);
        double headX = (Left + Width / 2) * dpi.DpiScaleX, headY = (Top + Height * Shape.HeadAt) * dpi.DpiScaleY;
        double x = Math.Clamp((cursor.X - headX) / 500, -1, 1), y = Math.Clamp((headY - cursor.Y) / 400, -1, 1);
        if (Math.Abs(x - lookX) + Math.Abs(y - lookY) < .01) return;
        lookX = x; lookY = y;
        current.Send(FormattableString.Invariant($"look {x:0.00} {y:0.00}"));
    }

    // She comes and goes with the agent (the owner, 2026-11-03: the agent closed, she was still there). Once an agent
    // has been connected, she bows out after a while with none, long enough for one that reconnects or restarts its
    // servers. A program on the HTTP interface keeps her while it uses her; started by hand with no agent, she stays.
    private static readonly TimeSpan AloneFor = TimeSpan.FromSeconds(15), HttpUse = TimeSpan.FromMinutes(10);
    private bool hadAgent;
    private int agentsBefore;
    private DateTime? aloneSince;
    private DateTime lastHttp = DateTime.MinValue;

    private void GoWithAgent()
    {
        if (test || exiting) return;
        if ((server?.Connections ?? 0) > 0) { hadAgent = true; aloneSince = null; return; }
        // A manually opened pet with no agent and no API use is allowed to stay. When FishPet is embedded behind
        // the body's local HTTP bridge, the last API touch gives it the same ten-minute grace as an MCP session.
        if (!hadAgent && lastHttp == DateTime.MinValue) return;
        if (DateTime.UtcNow - lastHttp < HttpUse) { aloneSince = null; return; }
        aloneSince ??= DateTime.UtcNow;
        if (DateTime.UtcNow - aloneSince < AloneFor) return;
        Places.Log("接她的 Agent 都断开了，她先退下");
        Close();
    }

    // While another program fills the screen she is hidden and her renderer draws nothing; her words still play on,
    // unseen, and she is back on top once it is gone. Not in a test, which is out of sight anyway.
    private void UpdateFullscreen(Player current)
    {
        bool covered = settings.HideOnFullscreen && !test && Fullscreen.InFront();
        if (covered == hiddenForFullscreen) return;
        hiddenForFullscreen = covered;
        current.Send($"pause {(covered ? 1 : 0)}");
        bubble.Quiet = covered || test;
        if (covered) { bubble.Hide(); Hide(); return; }
        Show();
        Topmost = false; Topmost = true;
    }

    // ---- The user's hands on her ----

    private void Down(object sender, MouseButtonEventArgs e)
    {
        if (exiting || e.ChangedButton != MouseButton.Left) return;
        e.Handled = true;
        dragging = true; dragged = false;
        GetCursorPos(out var p);
        dragStart = new Point(p.X, p.Y);
        windowStart = new Point(Left, Top);
        CaptureMouse();
    }

    private void Move(object sender, MouseEventArgs e)
    {
        if (!dragging || e.LeftButton != MouseButtonState.Pressed) return;
        GetCursorPos(out var p);
        var dpi = VisualTreeHelper.GetDpi(this);
        double dx = (p.X - dragStart.X) / dpi.DpiScaleX, dy = (p.Y - dragStart.Y) / dpi.DpiScaleY;
        if (Math.Abs(dx) + Math.Abs(dy) > 4 && !dragged)
        {
            dragged = true;
            behavior.DragStart();
            Happened("drag_start", new { });
        }
        if (dragged) { Left = windowStart.X + dx; Top = windowStart.Y + dy; }
        e.Handled = true;
    }

    private void Up(object sender, MouseButtonEventArgs e)
    {
        if (!dragging) return;
        e.Handled = true;
        dragging = false;
        ReleaseMouseCapture();
        if (dragged) { Dropped(); return; }
        // The window also gets clicks on her faint edges, which count as missing her.
        var at = e.GetPosition(this);
        if (VisualTreeHelper.HitTest(image, at) == null) return;
        var zone = Behavior.Zone(Shape.Id, at.X / Width, at.Y / Height, settings.ExpressionsFor(model));
        behavior.Click(zone, DateTime.UtcNow, at.X / Width < .5 ? 1 : -1);
        Happened("click", new { zone, reaction = behavior.Showing });
    }

    private void Dropped()
    {
        Clamp();
        SavePlace();
        behavior.DragEnd(DateTime.UtcNow);
        Happened("drag_end", new { });
    }

    private void Happened(string kind, object detail)
    {
        var happening = new Happening(++sequence, DateTime.UtcNow, kind, detail);
        happenings.Add(happening);
        if (happenings.Count > 100) happenings.RemoveAt(0);
        server?.Publish(kind, detail);
    }

    // ---- What she says ----

    // A new line waits for the one before to be played out, or her body would be cut off mid-move. At most as long as
    // its words take and 20 s more, so a long line or recording plays out but nothing stuck holds her up for good.
    private async Task WaitForLine(CancellationToken token)
    {
        var waited = Stopwatch.StartNew();
        while ((silent != null || speech.IsSaying) && waited.Elapsed.TotalSeconds < 20 + speech.Spoken) await Task.Delay(50, token);
    }

    // In the order they came, each once the one before has been acted out.
    private async Task InTurn(Func<Task> act, CancellationToken token)
    {
        var turn = new TaskCompletionSource();
        var before = lines;
        lines = turn.Task;
        try { await before; await WaitForLine(token); await act(); }
        finally { turn.SetResult(); }
    }

    private void SayLine(string text, double? voiceSeconds)
    {
        relaxAt = null;
        var line = new Line(text, body.Apply, voiceSeconds);
        if (line.Plain.Trim().Length == 0) { PlaySilently(text); return; }
        StartFilming(line.Plain);
        speech.Say(line);
    }

    // film: false for what she tries in the mirror, which she sees there already.
    private void PlaySilently(string text, bool filmed = true)
    {
        relaxAt = null;
        silent = new Line(text, body.Apply);
        if (filmed) StartFilming(silent.Plain);
        silentClock.Restart();
        silent.Advance(0);
    }

    // Her own look stays a while after her words, then she relaxes; not in the middle of one of her reflexes.
    private void UpdateBody()
    {
        if (silent is { } line)
        {
            line.Advance(silentClock.Elapsed.TotalSeconds);
            if (line.Done) silent = null;
        }
        if (!body.Posing || silent != null || speech.IsSaying) { relaxAt = null; return; }
        relaxAt ??= DateTime.UtcNow.AddSeconds(LingerSeconds);
        if (DateTime.UtcNow < relaxAt || behavior.Showing != null) return;
        body.Relax();
        relaxAt = null;
    }

    // Returns how long the recording is, for spreading what she does over it.
    private double? PlayVoice(string? file)
    {
        if (string.IsNullOrWhiteSpace(file) || !Path.IsPathRooted(file) || !file.EndsWith(".wav", StringComparison.OrdinalIgnoreCase) || !File.Exists(file))
            throw new ArgumentException("audio 要是本机 wav 文件的完整路径，而且文件要在。");
        voicePlayer.Stop();
        voicePlayer.Open(new Uri(file));
        voicePlayer.Play();
        try { voice = Behavior.VoiceLevels(File.ReadAllBytes(file), VoiceStepMilliseconds); }
        catch (IOException) { voice = null; }
        // A voice that never starts playing must not hold her mouth for ever.
        if (voice != null) voiceUntil = DateTime.UtcNow.AddMilliseconds(voice.Length * VoiceStepMilliseconds + 2000);
        return voice?.Length * VoiceStepMilliseconds / 1000.0;
    }

    private async Task<string?> SayWithVoice(string text, string? suppliedAudio, CancellationToken token)
    {
        string? audio = suppliedAudio;
        bool shouldSynthesize = audio == null && settings.SpeechEngine != "none" && Body.Strip(text).Trim().Length > 0;
        if (shouldSynthesize)
        {
            try { audio = await SpeechSynthesis.GenerateFileAsync(settings, Body.Strip(text), token); }
            catch (OperationCanceledException) when (token.IsCancellationRequested) { throw; }
            catch (Exception error)
            {
                // Do not write the spoken text, endpoint credentials, or provider response to the local log.
                Places.Log("语音合成失败：" + error.GetType().Name);
            }
        }
        SayLine(text, audio != null ? PlayVoice(audio) : null);
        return audio == null && shouldSynthesize
            ? "这次语音生成没有成功，桌宠仍显示了文字。"
            : null;
    }

    // Her recorded voice when there is one; otherwise her mouth moves while the words come out.
    private void UpdateMouth(Player current)
    {
        double level = 0;
        if (voice is { } levels)
        {
            int step = (int)(voicePlayer.Position.TotalMilliseconds / VoiceStepMilliseconds);
            if (step < levels.Length && DateTime.UtcNow < voiceUntil) level = levels[step];
            else voice = null;
        }
        if (voice == null && speech.IsTalking) level = .2 + .35 * Math.Abs(Math.Sin(Environment.TickCount64 / 70.0));
        if (level == mouth) return;
        mouth = level;
        current.Send(FormattableString.Invariant($"mouth {level:0.00}"));
    }

    // ---- Her mirror and her photos ----

    // What she looks like right now, head to waist so her face is big enough to read, on white.
    private BitmapSource? Snapshot(int most = MirrorHeight)
    {
        if (image.Source is not BitmapSource frame || frame.PixelWidth == 0) return null;
        int top = (int)(frame.PixelHeight * Math.Max(0, Shape.HeadTop - .03)), span = Math.Min(frame.PixelHeight - top, (int)(frame.PixelHeight * MirrorSpan));
        var upper = new CroppedBitmap(frame, new Int32Rect(0, top, frame.PixelWidth, span));
        double scale = Math.Min(1, most / (double)span);
        int width = (int)Math.Round(frame.PixelWidth * scale), height = (int)Math.Round(span * scale);
        var visual = new DrawingVisual();
        using (var draw = visual.RenderOpen())
        {
            draw.DrawRectangle(Brushes.White, null, new Rect(0, 0, width, height));
            draw.DrawImage(upper, new Rect(0, 0, width, height));
        }
        var flat = new RenderTargetBitmap(width, height, 96, 96, PixelFormats.Pbgra32);
        flat.Render(visual);
        flat.Freeze();
        return flat;
    }

    // Looks in rows of three, left to right and down in the order they were seen, as a PNG data URL.
    private static string Picture(IReadOnlyList<BitmapSource> shots)
    {
        int columns = Math.Min(MirrorColumns, shots.Count), rows = (shots.Count + columns - 1) / columns;
        int cellWidth = shots.Max(shot => shot.PixelWidth), cellHeight = shots.Max(shot => shot.PixelHeight);
        var visual = new DrawingVisual();
        using (var draw = visual.RenderOpen())
        {
            draw.DrawRectangle(Brushes.White, null, new Rect(0, 0, cellWidth * columns, cellHeight * rows));
            for (int i = 0; i < shots.Count; i++)
                draw.DrawImage(shots[i], new Rect(i % columns * cellWidth, i / columns * cellHeight, shots[i].PixelWidth, shots[i].PixelHeight));
        }
        var strip = new RenderTargetBitmap(cellWidth * columns, cellHeight * rows, 96, 96, PixelFormats.Pbgra32);
        strip.Render(visual);
        var encoder = new PngBitmapEncoder();
        encoder.Frames.Add(BitmapFrame.Create(strip));
        using var bytes = new MemoryStream();
        encoder.Save(bytes);
        return "data:image/png;base64," + Convert.ToBase64String(bytes.ToArray());
    }

    private static IReadOnlyList<BitmapSource> Moments(IReadOnlyList<BitmapSource> seen) => seen.Count <= MirrorShots ? seen
        : Enumerable.Range(0, MirrorShots).Select(i => seen[(int)Math.Round(i * (seen.Count - 1) / (double)(MirrorShots - 1))]).ToList();

    // She tries something in front of the mirror: done for real, watched all through, six moments given back.
    private async Task<IReadOnlyList<BitmapSource>> TryInMirror(string pose, CancellationToken token)
    {
        var seen = new List<BitmapSource>();
        await InTurn(async () =>
        {
            PlaySilently(pose.Contains('〔') ? pose : "〔" + pose + "〕", filmed: false);
            var line = silent!;
            var clock = Stopwatch.StartNew();
            // Until it has all played and settled a moment, never longer than six seconds.
            while (clock.Elapsed.TotalSeconds < 6 && !(line.Done && clock.Elapsed.TotalSeconds > line.Until + .3))
            {
                if (Snapshot(MirrorGridHeight) is { } shot) seen.Add(shot);
                await Task.Delay(120, token);
            }
        }, token);
        return Moments(seen);
    }

    private void StartFilming(string said)
    {
        FinishFilming();
        film = []; filmSaid = said; filmEnded = null; filmShot = default;
    }

    // A look every FilmEvery while she says it and a moment after; too long a line keeps every other one.
    private void UpdateFilm()
    {
        if (film is not { } shots) return;
        var now = DateTime.UtcNow;
        if (speech.IsSaying || silent != null) filmEnded = null; else filmEnded ??= now;
        if (now - filmShot >= FilmEvery && Snapshot(MirrorGridHeight) is { } shot)
        {
            shots.Add(shot); filmShot = now;
            if (shots.Count >= FilmFrames) { var kept = shots.Where((_, i) => i % 2 == 0).ToList(); shots.Clear(); shots.AddRange(kept); }
        }
        if (filmEnded is { } ended && now - ended >= FilmAfter) FinishFilming();
    }

    private void FinishFilming()
    {
        var shots = film;
        film = null;
        if (shots is not { Count: > 0 }) return;
        photos.Add(new(DateTime.UtcNow, filmSaid, Picture(Moments(shots))));
        TrimPhotos();
    }

    private void TrimPhotos()
    {
        photos.RemoveAll(photo => DateTime.UtcNow - photo.At > PhotoLife);
        if (photos.Count > PhotosKept) photos.RemoveRange(0, photos.Count - PhotosKept);
    }

    // ---- Leaving ----

    // She bows and fades out while still bowed, rather than vanishing halfway down.
    private async void Leaving(object? sender, CancelEventArgs e)
    {
        if (exitReady) return;
        e.Cancel = true;
        if (exiting) return;
        exiting = true;
        speech.Stop();
        if (player != null && image.Opacity > 0)
        {
            behavior.Show("告别", DateTime.UtcNow);
            await Task.Delay(1600);
            image.BeginAnimation(OpacityProperty, new DoubleAnimation(0, TimeSpan.FromMilliseconds(500)));
            await Task.Delay(600);
        }
        exitReady = true;
        Close();
        Application.Current.Shutdown();
    }

    // ---- The agent's tools ----

    // A newer plugin found on GitHub rides along with whatever the agent asks next, once, for it to tell the user.
    private async Task<object> Execute(string name, JsonElement args, CancellationToken token)
    {
        var result = await Dispatcher.InvokeAsync(() => Run(name, args, token)).Task.Unwrap();
        return updates.Unannounced() is { } found ? Tools.WithNotice(result, UpdateNotice(found)) : result;
    }

    // What her body could not read in what she said, and while her lines move only before their words, a reminder to
    // think of her body as she speaks (the owner, 2026-11-05). Her last ten lines since she started.
    private readonly List<bool> acting = [];
    private string Heard(IReadOnlyList<string> lines)
    {
        acting.AddRange(lines.Select(Body.ActsWithin));
        if (acting.Count > 10) acting.RemoveRange(0, acting.Count - 10);
        var unread = Body.Unread(string.Join("\n", lines));
        var missed = unread.Count == 0 ? "" : "身体没跟上：" + string.Join("、", unread.Select(item => "〔" + item.Word + "〕" + (item.Like != null ? "（想写的是〔" + item.Like + "〕？）" : ""))) +
            "，" + (unread.Count > 1 ? "这几个" : "这个") + "没做出来。";
        return missed + (Body.NeedsActing(acting) ? "下次说之前，在心里把这几句演一遍：说到哪儿脸和身子怎么变，就在哪儿写〔〕。" : "");
    }

    private static string UpdateNotice(Updates.Found found) =>
        "【插件有新版本】GitHub 上比现在这份多了 " + found.Behind + " 处改动（新的在前）：" + string.Join("；", found.Changes) +
        "。" + (found.Guide ? "这次身体说明也改了，更新完要把你人设里【你的身体】到【你的身体·完】那段换成新版（“更新插件”第 6 步）。" : "") +
        "找个合适的时候，用一两句话告诉用户有更新、大概改了什么，问他要不要更新；他说要，就照插件 AGENTS.md 最后的“更新插件”做。" +
        "还没更新的话，过一天会再提醒一次；get_state 的 update 里随时能看到。";

    private async Task<object> Run(string name, JsonElement args, CancellationToken token)
    {
        if (exiting) throw new InvalidOperationException("你正在告别，收起之后再叫你出来。");
        if (name is not ("get_state" or "quit" or "recent_events") && trouble != null && player == null) throw new InvalidOperationException(trouble);
        switch (name)
        {
            case "say":
                var text = Tools.RequiredText(args, "text");
                var audio = Tools.OptionalText(args, "audio");
                // A line each, in turn; the call returns once the first has begun, the rest wait their turn whoever
                // asked. A recording is one utterance, so with one it is a single bubble.
                var bubbles = audio != null ? [text] : Line.Split(text);
                string? speechNotice = null;
                await InTurn(async () =>
                {
                    speechNotice = await SayWithVoice(bubbles[0], audio, token);
                }, token);
                foreach (var next in bubbles.Skip(1))
                    _ = InTurn(async () =>
                    {
                        if (!exiting) _ = await SayWithVoice(next, null, CancellationToken.None);
                    }, CancellationToken.None);
                var note = Heard(bubbles);
                note = string.Join(" ", new[] { note, speechNotice }.Where(value => !string.IsNullOrWhiteSpace(value)));
                return Tools.Text(note.Length == 0 ? new { started = true, bubbles = bubbles.Count, said = Body.Strip(text) }
                    : (object)new { started = true, bubbles = bubbles.Count, said = Body.Strip(text), note });
            case "set_pose":
                if (model == null) throw new InvalidOperationException("还没有正在使用的模型。");
                string requestedMotion = Tools.RequiredText(args, "motion", 200);
                string? currentLibrary = settings.MotionLibraryFor(model);
                var matchingMotions = ModelLibrary.MotionFiles(model, currentLibrary)
                    .Where(item => string.Equals(
                        Path.GetFileNameWithoutExtension(Path.GetFileNameWithoutExtension(item.Path)),
                        requestedMotion, StringComparison.Ordinal))
                    .ToArray();
                if (matchingMotions.Length == 0)
                    throw new ArgumentException("motion 要填写 get_state 返回的 availableMotions 中的动作名。");
                if (matchingMotions.Length > 1)
                    throw new ArgumentException("当前有多个同名动作，请先在面板里选中要用的动作。");
                bool holdPose = args.TryGetProperty("hold", out var holdValue) &&
                    holdValue.ValueKind is JsonValueKind.True or JsonValueKind.False
                    ? holdValue.GetBoolean()
                    : true;
                double? poseTransition = null;
                if (args.TryGetProperty("transitionSeconds", out var transitionValue))
                {
                    if (!transitionValue.TryGetDouble(out double poseDurationSeconds) ||
                        !double.IsFinite(poseDurationSeconds) || poseDurationSeconds is < .1 or > 10)
                        throw new ArgumentException("transitionSeconds 需在 0.1 到 10 秒之间。");
                    poseTransition = poseDurationSeconds;
                }
                ModelPose selectedPose = ModelLibrary.PoseFromMotion(matchingMotions[0].Path, holdPose, poseTransition);
                Send(selectedPose.RendererCommand());
                return Tools.Text(new
                {
                    motion = requestedMotion,
                    parameters = selectedPose.Parameters.Count,
                    started = true,
                    held = holdPose,
                    message = $"正在用 {selectedPose.Parameters.Count} 个模型参数过渡到“{requestedMotion}”的终点姿势。",
                });
            case "look_in_mirror":
                var pose = Tools.OptionalText(args, "try");
                IReadOnlyList<BitmapSource> shots = pose != null ? await TryInMirror(pose, token) : Snapshot() is { } now ? [now] : [];
                if (shots.Count == 0) throw new InvalidOperationException("镜子里还什么都看不到，等你出现了再照。");
                return Tools.Image(Picture(shots), new { shots = shots.Count, tried = pose });
            case "look_back":
                int which = args.TryGetProperty("which", out var value) && value.TryGetInt32(out var number) ? number : 1;
                if (film != null && !speech.IsSaying && silent == null) FinishFilming();
                TrimPhotos();
                if (photos.Count == 0) throw new InvalidOperationException("这半小时里还没有拍下你说话的样子。");
                if (which < 1 || which > photos.Count) throw new ArgumentException("只留着最近 " + photos.Count + " 句的样子。");
                var photo = photos[^which];
                int Ago(DateTime at) => (int)(DateTime.UtcNow - at).TotalSeconds;
                return Tools.Image(photo.Picture, new { said = photo.Said, secondsAgo = Ago(photo.At),
                    recent = Enumerable.Range(1, photos.Count).Select(n => new { which = n, said = photos[^n].Said, secondsAgo = Ago(photos[^n].At) }).ToArray() });
            case "set_activity":
                var kind = Tools.RequiredText(args, "kind", 40);
                if (!args.TryGetProperty("active", out var active) || active.ValueKind is not (JsonValueKind.True or JsonValueKind.False)) throw new ArgumentException("要给 active（true 或 false）。");
                behavior.Activity(kind, active.GetBoolean());
                return Tools.Text(new { kind, active = active.GetBoolean() });
            case "dress":
                if (model == null) throw new InvalidOperationException("还没有正在使用的模型。");
                var availableExpressions = ModelLibrary.Expressions(model);
                foreach (var expressionName in Tools.Texts(args, "wear").Concat(Tools.Texts(args, "remove")))
                    ModelLibrary.NormalizeExpressions([expressionName], availableExpressions);
                foreach (var expressionName in Tools.Texts(args, "wear")) SetModelExpression(expressionName, true);
                foreach (var expressionName in Tools.Texts(args, "remove")) SetModelExpression(expressionName, false);
                return Tools.Text(new { expressions = Wearing() });
            case "get_state":
                return Tools.Text(State());
            case "update_settings":
                if (args.TryGetProperty("fps", out var fps) && fps.TryGetInt32(out var rate))
                {
                    if (!Settings.FpsChoices.Contains(rate)) throw new ArgumentException("fps 只能是 30、60、90、120。");
                    settings.Fps = rate; Send($"fps {rate}");
                }
                if (args.TryGetProperty("scale", out var scale) && scale.TryGetDouble(out var size))
                {
                    SetScale(size);
                }
                if (args.TryGetProperty("bubble_scale", out var bubbleScale) && bubbleScale.TryGetDouble(out var bubbleSize))
                {
                    settings.BubbleScale = Math.Clamp(bubbleSize, .5, 2); bubble.Scale = settings.BubbleScale;
                }
                if (args.TryGetProperty("bubble_seconds", out var stay) && stay.TryGetInt32(out var stays))
                {
                    settings.BubbleSeconds = Settings.StayFor(stays); speech.Seconds = settings.BubbleSeconds;
                }
                // Taken up at once: hidden behind a fullscreen program she comes back if it is turned off.
                if (args.TryGetProperty("hide_on_fullscreen", out var hide) && hide.ValueKind is JsonValueKind.True or JsonValueKind.False)
                {
                    settings.HideOnFullscreen = hide.GetBoolean(); nextFullscreenLook = default;
                }
                if (args.TryGetProperty("check_updates", out var check) && check.ValueKind is JsonValueKind.True or JsonValueKind.False) settings.CheckUpdates = check.GetBoolean();
                if (args.TryGetProperty("follow_mouse", out var follow) && follow.ValueKind is JsonValueKind.True or JsonValueKind.False) settings.FollowMouse = follow.GetBoolean();
                if (args.TryGetProperty("idle_seconds", out var idle) && idle.TryGetInt32(out var seconds)) settings.IdleSeconds = Math.Clamp(seconds, 15, 600);
                settings.Save();
                if (args.TryGetProperty("shape", out var shape) && shape.ValueKind == JsonValueKind.String) SetShape(shape.GetString()!);
                return Tools.Text(State());
            case "recent_events":
                long after = args.TryGetProperty("after", out var since) && since.TryGetInt64(out var mark) ? mark : 0;
                return Tools.Text(happenings.Where(item => item.Sequence > after)
                    .Select(item => new { sequence = item.Sequence, secondsAgo = (int)(DateTime.UtcNow - item.At).TotalSeconds, kind = item.Kind, detail = item.Detail }).ToArray());
            case "quit":
                _ = Dispatcher.BeginInvoke(new Action(Close));
                return Tools.Text(new { leaving = true });
            default:
                throw new ArgumentException("没有这个工具。");
        }
    }

    private void SetModelExpression(string expression, bool enabled)
    {
        string[] selected = settings.ExpressionsFor(model);
        bool alreadyEnabled = selected.Contains(expression, StringComparer.Ordinal);
        if (alreadyEnabled == enabled) return;
        SetModelExpressions(enabled
            ? [.. selected, expression]
            : selected.Where(item => item != expression).ToArray());
    }

    private void SetModelExpressions(IEnumerable<string> selected)
    {
        string[] expressions = ModelLibrary.NormalizeExpressions(selected, ModelLibrary.Expressions(model));
        string[] previous = settings.ExpressionsFor(model);
        foreach (string expression in previous.Where(item => !expressions.Contains(item, StringComparer.Ordinal)))
            Send($"exp {expression} 0");
        foreach (string expression in expressions.Where(item => !previous.Contains(item, StringComparer.Ordinal)))
            Send($"exp {expression} 1");
        settings.SetExpressions(model, expressions);
        behavior.UpdateGlasses();
        settings.Save();
    }

    private string[] Wearing() => settings.ExpressionsFor(model);

    private object State() => new
    {
        shape = settings.Shape, shapeLabel = Shape.Label, expressions = Wearing(), fps = settings.Fps, scale = settings.Scale, bubble_scale = settings.BubbleScale, bubble_seconds = settings.BubbleSeconds,
        hide_on_fullscreen = settings.HideOnFullscreen, hidden_for_fullscreen = hiddenForFullscreen, follow_mouse = settings.FollowMouse,
        check_updates = settings.CheckUpdates,
        update = updates.Latest is { } found ? new { current = found.Current, latest = found.Latest, behind = found.Behind, changes = found.Changes, guide = found.Guide } : null,
        idle_seconds = settings.IdleSeconds, position = new { Left, Top }, saying = speech.IsSaying, reaction = behavior.Showing, trouble,
        availableExpressions = ModelLibrary.Expressions(model).Select(item => item.Name).ToArray(),
        availableMotions = model == null ? [] : ModelLibrary.MotionFiles(model, settings.MotionLibraryFor(model))
            .Select(item => new
            {
                name = Path.GetFileNameWithoutExtension(Path.GetFileNameWithoutExtension(item.Path)),
                source = item.Source,
            }).ToArray(),
    };

    private static bool ReadOptionalBoolean(JsonElement args, string name, bool fallback)
    {
        if (!args.TryGetProperty(name, out var value)) return fallback;
        if (value.ValueKind is not (JsonValueKind.True or JsonValueKind.False))
            throw new ArgumentException(name + " 必须是 true 或 false。");
        return value.GetBoolean();
    }

    private static double? ReadOptionalNumber(JsonElement args, string name, double minimum, double maximum)
    {
        if (!args.TryGetProperty(name, out var value)) return null;
        if (!value.TryGetDouble(out double number) || !double.IsFinite(number) || number < minimum || number > maximum)
            throw new ArgumentException($"{name} 需在 {minimum} 到 {maximum} 之间。");
        return number;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct NativePoint { public int X, Y; }
    [DllImport("user32.dll")]
    private static extern bool GetCursorPos(out NativePoint point);
    [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")]
    private static extern nint GetWindowLongPtr(nint hwnd, int index);
    [DllImport("user32.dll", EntryPoint = "SetWindowLongPtrW")]
    private static extern nint SetWindowLongPtr(nint hwnd, int index, nint value);
}

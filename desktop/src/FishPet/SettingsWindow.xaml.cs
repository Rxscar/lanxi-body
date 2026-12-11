using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Threading;
using Microsoft.Win32;

namespace FishPet;

internal sealed record ModelRow(string Path, string Name, int BuiltInMotions, string Detail, string CurrentLabel);
internal sealed record MotionChoice(string Label, string? Path);

public partial class SettingsWindow : Window
{
    private readonly Settings settings;
    private readonly Func<string, string?, Task<string?>> applyModel;
    private readonly Action<double> applyScale;
    private readonly Action<string> playTestAudio;
    private readonly DispatcherTimer scaleDelay;
    private string? activeModel;
    private bool loading;

    internal SettingsWindow(Settings settings, string? activeModel,
        Func<string, string?, Task<string?>> applyModel, Action<double> applyScale, Action<string> playTestAudio)
    {
        this.settings = settings;
        this.activeModel = activeModel;
        this.applyModel = applyModel;
        this.applyScale = applyScale;
        this.playTestAudio = playTestAudio;
        scaleDelay = new DispatcherTimer(TimeSpan.FromMilliseconds(250), DispatcherPriority.Background,
            (_, _) => { scaleDelay?.Stop(); this.applyScale(ScaleSlider!.Value); }, Dispatcher);
        InitializeComponent();
        Owner = Application.Current.Windows.OfType<PetWindow>().FirstOrDefault();
        Topmost = true;
        LoadSpeechSettings();
        ScaleSlider.Value = settings.Scale;
        UpdateScaleLabel(settings.Scale);
        Loaded += (_, _) => RefreshModels(activeModel);
        Closed += (_, _) => { scaleDelay.Stop(); applyScale(ScaleSlider!.Value); };
        SelectPage(showMotions: false);
    }

    private ModelRow? SelectedModel => ModelsList.SelectedItem as ModelRow;
    private ModelRow? ActiveRow => ModelsList.Items.Cast<ModelRow>().FirstOrDefault(row => SamePath(row.Path, activeModel));

    private void RefreshModels(string? prefer)
    {
        loading = true;
        var paths = ModelLibrary.Models().ToList();
        if (!string.IsNullOrWhiteSpace(prefer) && File.Exists(prefer) && paths.All(item => !SamePath(item.Path, prefer)))
            paths.Add(new ModelEntry(Path.GetFullPath(prefer), ModelLibrary.ModelName(prefer),
                ModelLibrary.CountMotions(Path.Combine(Path.GetDirectoryName(prefer)!, "Animation"))));

        var rows = paths.Select(item => new ModelRow(item.Path, item.Name, item.BuiltInMotions,
                Path.GetRelativePath(Places.Root, item.Path),
                SamePath(item.Path, activeModel) ? "正在使用" : ""))
            .OrderBy(item => item.Name, StringComparer.CurrentCultureIgnoreCase).ToArray();
        ModelsList.ItemsSource = rows;
        ModelsList.SelectedItem = rows.FirstOrDefault(item => SamePath(item.Path, prefer))
            ?? rows.FirstOrDefault(item => SamePath(item.Path, activeModel))
            ?? rows.FirstOrDefault();
        loading = false;
        UpdateSelection();
    }

    private void UpdateSelection()
    {
        var selected = SelectedModel;
        var active = ActiveRow;
        CurrentModelName.Text = active?.Name ?? (activeModel == null ? "尚未选择模型" : ModelLibrary.ModelName(activeModel));
        CurrentModelDetail.Text = active == null ? "导入一个 Live2D 模型开始设置" :
            $"{active.Detail}  ·  模型自带动作 {active.BuiltInMotions} 个";
        ApplyModelButton.IsEnabled = selected != null;
        ApplyModelButton.Content = selected != null && SamePath(selected.Path, activeModel) ? "应用模型与动作设置" : "切换到所选模型";
        EditMotionButton.IsEnabled = activeModel != null;

        var modelFolder = activeModel == null ? null : Path.GetDirectoryName(activeModel);
        MotionModelName.Text = activeModel == null ? "还没有正在使用的模型" : "当前模型：" + ModelLibrary.ModelName(activeModel);
        BuiltInMotionDetail.Text = activeModel == null ? "导入并切换一个模型后，这里会显示模型自带动作。" :
            $"检测到 {ModelLibrary.CountMotions(modelFolder == null ? null : Path.Combine(modelFolder, "Animation"))} 个模型自带动作。";
        RefreshMotionChoices();
    }

    private void RefreshMotionChoices(string? selectPath = null)
    {
        loading = true;
        var choices = new List<MotionChoice> { new("不添加附加动作库（仅用模型自带动作）", null) };
        choices.AddRange(ModelLibrary.MotionLibraries().Select(item => new MotionChoice($"{item.Name}  ·  {item.Motions} 个动作", item.Path)));
        MotionLibrariesList.ItemsSource = choices;
        string? path = selectPath ?? (activeModel == null ? null : settings.MotionLibraryFor(activeModel));
        MotionLibrariesList.SelectedItem = choices.FirstOrDefault(item => SamePath(item.Path, path)) ?? choices[0];
        loading = false;
    }

    private void SelectPage(bool showMotions)
    {
        ModelPage.Visibility = showMotions ? Visibility.Collapsed : Visibility.Visible;
        MotionPage.Visibility = showMotions ? Visibility.Visible : Visibility.Collapsed;
        VoicePage.Visibility = Visibility.Collapsed;
        ModelsNav.Background = showMotions ? Brushes.Transparent : new SolidColorBrush(Color.FromRgb(25, 58, 61));
        ModelsNav.BorderBrush = showMotions ? Brushes.Transparent : new SolidColorBrush(Color.FromRgb(100, 216, 197));
        MotionsNav.Background = showMotions ? new SolidColorBrush(Color.FromRgb(25, 58, 61)) : Brushes.Transparent;
        MotionsNav.BorderBrush = showMotions ? new SolidColorBrush(Color.FromRgb(100, 216, 197)) : Brushes.Transparent;
        VoiceNav.Background = Brushes.Transparent;
        VoiceNav.BorderBrush = Brushes.Transparent;
    }

    private void SelectVoicePage()
    {
        ModelPage.Visibility = Visibility.Collapsed;
        MotionPage.Visibility = Visibility.Collapsed;
        VoicePage.Visibility = Visibility.Visible;
        ModelsNav.Background = Brushes.Transparent;
        ModelsNav.BorderBrush = Brushes.Transparent;
        MotionsNav.Background = Brushes.Transparent;
        MotionsNav.BorderBrush = Brushes.Transparent;
        VoiceNav.Background = new SolidColorBrush(Color.FromRgb(25, 58, 61));
        VoiceNav.BorderBrush = new SolidColorBrush(Color.FromRgb(100, 216, 197));
    }

    private static bool SamePath(string? first, string? second)
    {
        if (string.IsNullOrWhiteSpace(first) || string.IsNullOrWhiteSpace(second)) return string.IsNullOrWhiteSpace(first) && string.IsNullOrWhiteSpace(second);
        try { return string.Equals(Path.GetFullPath(first), Path.GetFullPath(second), StringComparison.OrdinalIgnoreCase); }
        catch { return string.Equals(first, second, StringComparison.OrdinalIgnoreCase); }
    }

    private void ModelsNav_Click(object sender, RoutedEventArgs e) => SelectPage(showMotions: false);
    private void MotionsNav_Click(object sender, RoutedEventArgs e) => SelectPage(showMotions: true);
    private void VoiceNav_Click(object sender, RoutedEventArgs e) => SelectVoicePage();
    private void Close_Click(object sender, RoutedEventArgs e) => Close();

    private void LoadSpeechSettings()
    {
        loading = true;
        settings.Checked();
        VoiceEngineBox.SelectedItem = VoiceEngineBox.Items.OfType<ComboBoxItem>()
            .FirstOrDefault(item => string.Equals(item.Tag as string, settings.SpeechEngine, StringComparison.OrdinalIgnoreCase));
        VoiceEndpointBox.Text = settings.SpeechEndpoint;
        VoiceModelBox.Text = settings.SpeechModel;
        VoiceSpeakerBox.Text = settings.SpeechVoice;
        VoiceApiPathBox.Text = string.IsNullOrWhiteSpace(settings.SpeechApiPath) ? "/v1/audio/speech" : settings.SpeechApiPath;
        VoiceRequestTemplateBox.Text = settings.SpeechRequestTemplate;
        VoiceApiKeyBox.Password = settings.SpeechApiKey;
        VoiceReferenceBox.Text = settings.SpeechReferenceAudio;
        VoicePromptTextBox.Text = settings.SpeechPromptText;
        VoicePromptLanguageBox.Text = settings.SpeechPromptLanguage;
        VoiceTextLanguageBox.Text = settings.SpeechTextLanguage;
        VoiceGptWeightsBox.Text = settings.SpeechGptWeightsPath;
        VoiceSovitsWeightsBox.Text = settings.SpeechSovitsWeightsPath;
        loading = false;
        UpdateVoiceEnginePanel();
    }

    private void CaptureSpeechSettings()
    {
        settings.SpeechEngine = (VoiceEngineBox.SelectedItem as ComboBoxItem)?.Tag as string ?? "none";
        settings.SpeechEndpoint = VoiceEndpointBox.Text.Trim();
        settings.SpeechModel = VoiceModelBox.Text.Trim();
        settings.SpeechVoice = VoiceSpeakerBox.Text.Trim();
        settings.SpeechApiPath = VoiceApiPathBox.Text.Trim();
        settings.SpeechRequestTemplate = VoiceRequestTemplateBox.Text.Trim();
        settings.SpeechApiKey = VoiceApiKeyBox.Password;
        settings.SpeechReferenceAudio = VoiceReferenceBox.Text.Trim();
        settings.SpeechPromptText = VoicePromptTextBox.Text.Trim();
        settings.SpeechPromptLanguage = VoicePromptLanguageBox.Text.Trim();
        settings.SpeechTextLanguage = VoiceTextLanguageBox.Text.Trim();
        settings.SpeechGptWeightsPath = VoiceGptWeightsBox.Text.Trim();
        settings.SpeechSovitsWeightsPath = VoiceSovitsWeightsBox.Text.Trim();
        settings.Checked();
    }

    private void VoiceEngineBox_SelectionChanged(object sender, SelectionChangedEventArgs e)
    {
        if (!loading) UpdateVoiceEnginePanel();
    }

    private void UpdateVoiceEnginePanel()
    {
        string engine = (VoiceEngineBox.SelectedItem as ComboBoxItem)?.Tag as string ?? "none";
        GptVoicePanel.Visibility = engine == "gpt-sovits" ? Visibility.Visible : Visibility.Collapsed;
        VoiceApiPathLabel.Visibility = engine is "openai-audio" or "custom-http" ? Visibility.Visible : Visibility.Collapsed;
        VoiceApiPathLabel.Text = engine == "custom-http" ? "自定义 HTTP 接口路径" : "OpenAI 兼容语音接口路径";
        VoiceApiPathBox.Visibility = engine is "openai-audio" or "custom-http" ? Visibility.Visible : Visibility.Collapsed;
        CustomVoicePanel.Visibility = engine == "custom-http" ? Visibility.Visible : Visibility.Collapsed;
        VoiceModelBox.IsEnabled = engine != "none";
        VoiceSpeakerBox.IsEnabled = engine != "none";
        TestSpeechButton.IsEnabled = engine != "none";
        VoiceEngineHelp.Text = engine switch
        {
            "gpt-sovits" => "连接已启动的 GPT-SoVITS API；如果填了权重路径，桌宠会在首次合成时请求服务加载对应权重。",
            "openai-audio" => "连接兼容 /v1/audio/speech 的 CosyVoice 服务。不同 CosyVoice 部署的 API 有差别，可在服务端启用兼容接口。",
            "custom-http" => "用于没有 OpenAI 兼容层的 CosyVoice 或其他推理服务。按服务文档填写路径和 JSON 字段，接口响应必须是 WAV 字节。",
            _ => "选择引擎后配置服务地址；模型推理由你运行的本机服务完成。",
        };
    }

    private void SaveSpeech_Click(object sender, RoutedEventArgs e)
    {
        CaptureSpeechSettings();
        settings.Save();
        StatusText.Foreground = new SolidColorBrush(Color.FromRgb(156, 176, 191));
        StatusText.Text = settings.SpeechEngine == "none"
            ? "语音已关闭；桌宠继续显示文字气泡。"
            : "语音设置已保存到本机。下次 say 会调用所选推理服务。";
    }

    private async void TestSpeech_Click(object sender, RoutedEventArgs e)
    {
        CaptureSpeechSettings();
        settings.Save();
        SetVoiceBusy(true);
        StatusText.Foreground = new SolidColorBrush(Color.FromRgb(156, 176, 191));
        StatusText.Text = "正在请求语音服务生成测试 WAV…";
        try
        {
            string file = await SpeechSynthesis.GenerateFileAsync(settings, "你好，这是鱼的身体语音测试。");
            playTestAudio(file);
            StatusText.Text = "测试语音已生成并交给桌宠播放。";
        }
        catch (Exception error) { ShowError("语音测试失败", error.Message); }
        finally { SetVoiceBusy(false); }
    }

    private async void ImportReferenceAudio_Click(object sender, RoutedEventArgs e)
    {
        var dialog = new OpenFileDialog { Title = "选择 GPT-SoVITS 参考音频", Filter = "WAV 音频 (*.wav)|*.wav", CheckFileExists = true };
        if (dialog.ShowDialog(this) != true) return;
        await ImportVoiceAsset(() => VoiceLibrary.ImportFile(dialog.FileName, referenceAudio: true), imported =>
        {
            VoiceReferenceBox.Text = imported;
            StatusText.Text = "参考音频已复制。若推理服务在 WSL 或另一台机器，请把路径改成服务端能读取的路径。";
        });
    }

    private async void ImportGptWeights_Click(object sender, RoutedEventArgs e)
    {
        var dialog = VoiceWeightDialog("选择 GPT 权重文件");
        if (dialog.ShowDialog(this) != true) return;
        await ImportVoiceAsset(() => VoiceLibrary.ImportFile(dialog.FileName), imported =>
        {
            VoiceGptWeightsBox.Text = imported;
            StatusText.Text = "GPT 权重已复制。请确认推理服务能读取这个路径；WSL 服务需要填写它对应的 Linux 路径。";
        });
    }

    private async void ImportSovitsWeights_Click(object sender, RoutedEventArgs e)
    {
        var dialog = VoiceWeightDialog("选择 SoVITS 权重文件");
        if (dialog.ShowDialog(this) != true) return;
        await ImportVoiceAsset(() => VoiceLibrary.ImportFile(dialog.FileName), imported =>
        {
            VoiceSovitsWeightsBox.Text = imported;
            StatusText.Text = "SoVITS 权重已复制。请确认推理服务能读取这个路径；WSL 服务需要填写它对应的 Linux 路径。";
        });
    }

    private static OpenFileDialog VoiceWeightDialog(string title) => new()
    {
        Title = title,
        Filter = "声音模型权重 (*.ckpt;*.pth;*.pt;*.safetensors;*.onnx;*.bin;*.model)|*.ckpt;*.pth;*.pt;*.safetensors;*.onnx;*.bin;*.model|所有支持文件|*.ckpt;*.pth;*.pt;*.safetensors;*.onnx;*.bin;*.model;*.wav;*.flac;*.mp3",
        CheckFileExists = true,
    };

    private async void ImportSpeechFolder_Click(object sender, RoutedEventArgs e)
    {
        var dialog = new OpenFolderDialog { Title = "选择声音模型文件夹", Multiselect = false };
        if (dialog.ShowDialog(this) != true) return;
        await ImportVoiceAsset(() => VoiceLibrary.ImportFolder(dialog.FolderName), imported =>
        {
            VoiceModelBox.Text = imported;
            StatusText.Text = "模型文件夹已复制。请填写推理服务能识别的模型名称或路径。";
        });
    }

    private async void ImportSpeechZip_Click(object sender, RoutedEventArgs e)
    {
        var dialog = new OpenFileDialog { Title = "选择声音模型 ZIP", Filter = "ZIP 文件 (*.zip)|*.zip", CheckFileExists = true };
        if (dialog.ShowDialog(this) != true) return;
        await ImportVoiceAsset(() => VoiceLibrary.ImportZip(dialog.FileName), imported =>
        {
            VoiceModelBox.Text = imported;
            StatusText.Text = "模型 ZIP 已安全解压并复制。请填写推理服务能识别的模型名称或路径。";
        });
    }

    private async void ImportSpeechFile_Click(object sender, RoutedEventArgs e)
    {
        var dialog = VoiceWeightDialog("选择声音模型文件");
        if (dialog.ShowDialog(this) != true) return;
        await ImportVoiceAsset(() => VoiceLibrary.ImportFile(dialog.FileName), imported =>
        {
            VoiceModelBox.Text = imported;
            StatusText.Text = "声音模型文件已复制。GPT-SoVITS 的权重请分别用下方 GPT / SoVITS 导入按钮配置。";
        });
    }

    private async Task ImportVoiceAsset(Func<string> import, Action<string> accepted)
    {
        SetVoiceBusy(true);
        try
        {
            string imported = await Task.Run(import);
            accepted(imported);
        }
        catch (Exception error) { ShowError("语音资源导入失败", error.Message); }
        finally { SetVoiceBusy(false); }
    }

    private void SetVoiceBusy(bool busy)
    {
        VoicePage.IsEnabled = !busy;
        if (!busy) UpdateVoiceEnginePanel();
    }

    private void ModelsList_SelectionChanged(object sender, SelectionChangedEventArgs e)
    {
        if (loading) return;
        UpdateSelection();
    }

    private void ScaleSlider_ValueChanged(object sender, RoutedPropertyChangedEventArgs<double> e)
    {
        UpdateScaleLabel(e.NewValue);
        if (scaleDelay != null)
        {
            scaleDelay.Stop();
            scaleDelay.Start();
        }
    }

    private void UpdateScaleLabel(double value) => ScaleLabel.Text = $"{value * 100:0}%";

    private void ResetScale_Click(object sender, RoutedEventArgs e) => ScaleSlider.Value = 1;

    private async void ApplyModel_Click(object sender, RoutedEventArgs e)
    {
        if (SelectedModel is not { } selected) return;
        await ApplySelection(selected.Path, SelectedMotionPath());
    }

    private async void ApplyMotion_Click(object sender, RoutedEventArgs e)
    {
        if (activeModel == null)
        {
            ShowError("还没有模型", "先导入并切换一个模型，再为它选动作库。");
            return;
        }
        await ApplySelection(activeModel, SelectedMotionPath());
    }

    private void EditMotion_Click(object sender, RoutedEventArgs e)
    {
        if (activeModel == null)
        {
            ShowError("还没有模型", "先导入并切换一个模型，再编辑动作。");
            return;
        }

        string modelPath = activeModel;
        string? configuredLibrary = SelectedMotionPath() ?? settings.MotionLibraryFor(modelPath);
        bool createdLibrary = configuredLibrary == null;
        string libraryPath = configuredLibrary ?? ModelLibrary.CreateMotionLibrary();
        var editor = new MotionEditorWindow(modelPath, libraryPath, async (folder, actionName, play) =>
        {
            string? issue = await applyModel(modelPath, folder);
            if (issue != null) return issue;
            activeModel = Path.GetFullPath(modelPath);
            settings.ModelPath = activeModel;
            settings.SetMotionLibrary(activeModel, folder);
            settings.Save();
            RefreshModels(activeModel);
            RefreshMotionChoices(folder);
            StatusText.Foreground = new SolidColorBrush(Color.FromRgb(156, 176, 191));
            StatusText.Text = "动作库和模型已应用到桌面上的鱼。";
            if (play) Application.Current.Windows.OfType<PetWindow>().FirstOrDefault()?.PlayMotion(actionName);
            return null;
        });
        editor.Owner = this;
        editor.ShowDialog();
        if (createdLibrary) ModelLibrary.DeleteEmptyMotionLibrary(libraryPath);
        RefreshMotionChoices(libraryPath);
        UpdateSelection();
    }

    private async Task ApplySelection(string modelPath, string? motionPath)
    {
        SetBusy(true);
        StatusText.Text = "正在验证模型和动作资源，通常需要几秒钟…";
        try
        {
            string? issue = await applyModel(modelPath, motionPath);
            if (issue != null) { ShowError("没有切换", issue); return; }
            activeModel = Path.GetFullPath(modelPath);
            settings.ModelPath = activeModel;
            settings.SetMotionLibrary(activeModel, motionPath);
            settings.Save();
            RefreshModels(activeModel);
            if (ModelLibrariesListContains(motionPath)) RefreshMotionChoices(motionPath);
            StatusText.Foreground = new SolidColorBrush(Color.FromRgb(156, 176, 191));
            StatusText.Text = "已应用到桌面上的鱼。";
        }
        catch (Exception error) { ShowError("切换失败", error.Message); }
        finally { SetBusy(false); }
    }

    private string? SelectedMotionPath() => (MotionLibrariesList.SelectedItem as MotionChoice)?.Path;
    private bool ModelLibrariesListContains(string? path) =>
        MotionLibrariesList.Items.Cast<MotionChoice>().Any(item => SamePath(item.Path, path));

    private async void ImportModelFolder_Click(object sender, RoutedEventArgs e)
    {
        var dialog = new OpenFolderDialog { Title = "选择包含一个 .model3.json 的模型文件夹", Multiselect = false };
        if (dialog.ShowDialog(this) != true) return;
        await ImportAsset(() => ModelLibrary.ImportModelFolder(dialog.FolderName), model: true);
    }

    private async void ImportModelZip_Click(object sender, RoutedEventArgs e)
    {
        var dialog = new OpenFileDialog { Title = "选择模型 ZIP", Filter = "模型压缩包 (*.zip)|*.zip", CheckFileExists = true };
        if (dialog.ShowDialog(this) != true) return;
        await ImportAsset(() => ModelLibrary.ImportModelZip(dialog.FileName), model: true);
    }

    private async void ImportMotionFolder_Click(object sender, RoutedEventArgs e)
    {
        var dialog = new OpenFolderDialog { Title = "选择包含 .motion3.json 文件的动作文件夹", Multiselect = false };
        if (dialog.ShowDialog(this) != true) return;
        await ImportAsset(() => ModelLibrary.ImportMotionFolder(dialog.FolderName), model: false);
    }

    private async void ImportMotionZip_Click(object sender, RoutedEventArgs e)
    {
        var dialog = new OpenFileDialog { Title = "选择动作库 ZIP", Filter = "动作压缩包 (*.zip)|*.zip", CheckFileExists = true };
        if (dialog.ShowDialog(this) != true) return;
        await ImportAsset(() => ModelLibrary.ImportMotionZip(dialog.FileName), model: false);
    }

    private async Task ImportAsset(Func<string> import, bool model)
    {
        SetBusy(true);
        StatusText.Text = model ? "正在检查并复制模型…" : "正在检查并复制动作库…";
        try
        {
            string imported = await Task.Run(import);
            if (model) RefreshModels(imported);
            else
            {
                RefreshMotionChoices(imported);
                SelectPage(showMotions: true);
            }
            StatusText.Text = model
                ? "模型已导入。选中它并点“切换到所选模型”后才会显示在桌面。"
                : "动作库已导入。选择它并点“应用动作库”后才会生效。";
        }
        catch (Exception error) { ShowError(model ? "模型导入失败" : "动作库导入失败", error.Message); }
        finally { SetBusy(false); }
    }

    private void MotionLibrariesList_SelectionChanged(object sender, SelectionChangedEventArgs e)
    {
        if (!loading) ApplyMotionButton.IsEnabled = activeModel != null && MotionLibrariesList.SelectedItem is MotionChoice;
    }

    private void SetBusy(bool busy)
    {
        ModelsNav.IsEnabled = !busy;
        MotionsNav.IsEnabled = !busy;
        VoiceNav.IsEnabled = !busy;
        VoicePage.IsEnabled = !busy;
        ModelsList.IsEnabled = !busy;
        MotionLibrariesList.IsEnabled = !busy;
        ApplyModelButton.IsEnabled = !busy && SelectedModel != null;
        ApplyMotionButton.IsEnabled = !busy && activeModel != null;
        EditMotionButton.IsEnabled = !busy && activeModel != null;
    }

    private void ShowError(string title, string message)
    {
        StatusText.Text = title + "：" + message;
        StatusText.Foreground = new SolidColorBrush(Color.FromRgb(255, 170, 155));
        MessageBox.Show(this, message, title, MessageBoxButton.OK, MessageBoxImage.Warning);
    }
}

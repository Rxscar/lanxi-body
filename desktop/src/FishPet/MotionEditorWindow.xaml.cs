using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Data;
using System.Windows.Media;

namespace FishPet;

internal sealed record MotionSourceChoice(string Label, string? Path);

public partial class MotionEditorWindow : Window
{
    private readonly string modelFile;
    private readonly string motionFolder;
    private readonly Func<string, string, bool, Task<string?>> applyLibrary;
    private IReadOnlyList<ModelParameter> parameters = [];
    private MotionDraft draft = MotionDraft.Create();
    private bool loading;
    private bool busy;
    private bool hasUnsavedChanges;
    private string? currentSourcePath;
    private bool HasUnsavedChanges => hasUnsavedChanges || draft.Curves.Any(curve => curve.IsDirty);

    internal MotionEditorWindow(string modelFile, string motionFolder,
        Func<string, string, bool, Task<string?>> applyLibrary)
    {
        this.modelFile = Path.GetFullPath(modelFile);
        this.motionFolder = Path.GetFullPath(motionFolder);
        this.applyLibrary = applyLibrary;
        InitializeComponent();
        Owner = Application.Current.Windows.OfType<SettingsWindow>().FirstOrDefault();
        Topmost = true;
        ModelLabel.Text = "当前模型：" + ModelLibrary.ModelName(modelFile);
        BuildKeyframeColumns();
        LoadMotionSources();
        Loaded += async (_, _) => await LoadParameters();
    }

    protected override void OnClosing(CancelEventArgs e)
    {
        if (busy)
        {
            e.Cancel = true;
            return;
        }
        if (HasUnsavedChanges &&
            MessageBox.Show(this, "当前动作还有未保存的修改。确定放弃吗？", "放弃修改",
                MessageBoxButton.YesNo, MessageBoxImage.Question) != MessageBoxResult.Yes)
        {
            e.Cancel = true;
            return;
        }
        KeyframesGrid.CommitEdit(DataGridEditingUnit.Row, true);
        base.OnClosing(e);
    }

    private void BuildKeyframeColumns()
    {
        KeyframesGrid.Columns.Add(TextColumn("时间（秒）", nameof(MotionKeyframe.Time), 0.9));
        KeyframesGrid.Columns.Add(TextColumn("数值", nameof(MotionKeyframe.Value), 0.9));
        KeyframesGrid.Columns.Add(new DataGridComboBoxColumn
        {
            Header = "到下一帧",
            Width = new DataGridLength(1.05, DataGridLengthUnitType.Star),
            ItemsSource = MotionInterpolationChoice.All,
            DisplayMemberPath = nameof(MotionInterpolationChoice.Label),
            SelectedValuePath = nameof(MotionInterpolationChoice.Value),
            SelectedValueBinding = new Binding(nameof(MotionKeyframe.Interpolation)) { UpdateSourceTrigger = UpdateSourceTrigger.PropertyChanged },
        });
        KeyframesGrid.Columns.Add(TextColumn("控制点1 时间", nameof(MotionKeyframe.Control1Time), 1));
        KeyframesGrid.Columns.Add(TextColumn("控制点1 值", nameof(MotionKeyframe.Control1Value), 1));
        KeyframesGrid.Columns.Add(TextColumn("控制点2 时间", nameof(MotionKeyframe.Control2Time), 1));
        KeyframesGrid.Columns.Add(TextColumn("控制点2 值", nameof(MotionKeyframe.Control2Value), 1));
    }

    private static DataGridTextColumn TextColumn(string title, string property, double width) => new()
    {
        Header = title,
        Width = new DataGridLength(width, DataGridLengthUnitType.Star),
        Binding = new Binding(property)
        {
            UpdateSourceTrigger = UpdateSourceTrigger.LostFocus,
            StringFormat = "0.###",
        },
    };

    private void LoadMotionSources(string? prefer = null)
    {
        loading = true;
        var choices = new List<MotionSourceChoice>
        {
            new("选择一个现有动作作为起点…", null),
        };
        choices.AddRange(ModelLibrary.MotionFiles(modelFile, motionFolder)
            .Select(item => new MotionSourceChoice($"{Path.GetFileNameWithoutExtension(Path.GetFileNameWithoutExtension(item.Name))}  ·  {item.Source}", item.Path)));
        MotionSources.ItemsSource = choices;
        MotionSources.SelectedItem = choices.FirstOrDefault(item =>
            !string.IsNullOrWhiteSpace(prefer) && string.Equals(item.Path, prefer, StringComparison.OrdinalIgnoreCase))
            ?? choices[0];
        currentSourcePath = (MotionSources.SelectedItem as MotionSourceChoice)?.Path;
        loading = false;
    }

    private async Task LoadParameters()
    {
        SetBusy(true);
        StatusText.Text = "正在读取模型参数和数值范围…";
        try
        {
            parameters = await ModelLibrary.ReadModelParametersAsync(modelFile);
            ParametersList.ItemsSource = parameters;
            ParametersList.SelectedItem = parameters.FirstOrDefault();
            ModelLabel.Text = $"当前模型：{ModelLibrary.ModelName(modelFile)}  ·  {parameters.Count} 个参数";
            SetDraft(MotionDraft.Create(), selectFirstCurve: false);
            StatusText.Text = "选一个模型自带动作作起点，或新建动作并添加参数曲线。";
        }
        catch (Exception error)
        {
            StatusText.Text = "读取模型参数失败：" + error.Message;
            StatusText.Foreground = new SolidColorBrush(Color.FromRgb(255, 170, 155));
            AddCurveButtonEnabled(false);
            SaveEnabled(false);
        }
        finally { SetBusy(false); }
    }

    private void SetDraft(MotionDraft value, bool selectFirstCurve = true)
    {
        loading = true;
        draft = value;
        NameTextBox.Text = draft.Name;
        DurationTextBox.Text = draft.Duration.ToString("0.###", CultureInfo.InvariantCulture);
        FpsTextBox.Text = draft.Fps.ToString("0.###", CultureInfo.InvariantCulture);
        LoopCheckBox.IsChecked = draft.Loop;
        CurvesList.ItemsSource = draft.Curves;
        CurvesList.SelectedItem = selectFirstCurve ? draft.Curves.FirstOrDefault() : null;
        KeyframesGrid.ItemsSource = null;
        currentSourcePath = (MotionSources.SelectedItem as MotionSourceChoice)?.Path;
        hasUnsavedChanges = false;
        loading = false;
        UpdateCurveDetails();
    }

    private void UpdateCurveDetails()
    {
        var curve = CurvesList.SelectedItem as MotionCurve;
        if (curve != null)
        {
            var view = CollectionViewSource.GetDefaultView(curve.Keyframes);
            view.SortDescriptions.Clear();
            view.SortDescriptions.Add(new SortDescription(nameof(MotionKeyframe.Time), ListSortDirection.Ascending));
            if (view is ICollectionViewLiveShaping live && live.CanChangeLiveSorting)
            {
                live.LiveSortingProperties.Clear();
                live.LiveSortingProperties.Add(nameof(MotionKeyframe.Time));
                live.IsLiveSorting = true;
            }
            KeyframesGrid.ItemsSource = view;
        }
        else KeyframesGrid.ItemsSource = null;
        bool editable = curve?.Target == "Parameter" && !busy;
        KeyframesGrid.IsEnabled = editable;
        AddKeyframeButton.IsEnabled = editable && !busy;
        RemoveKeyframeButton.IsEnabled = editable && !busy;
        RemoveCurveButtonEnabled(curve != null);

        if (curve == null)
        {
            SelectedCurveLabel.Text = "选择或添加一条参数曲线";
            ParameterRangeLabel.Text = "";
            CurveInfo.Text = "修改关键帧表格中的时间、数值和与下一帧的连接方式。";
            return;
        }
        SelectedCurveLabel.Text = curve.Label;
        ModelParameter? parameter = parameters.FirstOrDefault(item => item.Id == curve.Id);
        ParameterRangeLabel.Text = parameter == null
            ? ""
            : $"{parameter.Minimum:0.##} – {parameter.Maximum:0.##}  ·  默认 {parameter.Default:0.##}";
        CurveInfo.Text = curve.Target == "Parameter"
            ? "每一行是一个关键帧；“到下一帧”可以选平滑、贝塞尔或保持。"
            : "这是模型文件中的非参数曲线，保留原始数据供动作正常使用；当前编辑器不修改它。";
    }

    private void NewMotion_Click(object sender, RoutedEventArgs e)
    {
        if (!ConfirmDiscard()) return;
        loading = true;
        MotionSources.SelectedIndex = 0;
        loading = false;
        SetDraft(MotionDraft.Create(), selectFirstCurve: false);
        StatusText.Foreground = new SolidColorBrush(Color.FromRgb(156, 176, 191));
        StatusText.Text = "新动作还没有曲线。选择参数并添加曲线。";
    }

    private void MotionSources_SelectionChanged(object sender, SelectionChangedEventArgs e)
    {
        if (loading || MotionSources.SelectedItem is not MotionSourceChoice { Path: { } path } source) return;
        if (!ConfirmDiscard())
        {
            loading = true;
            MotionSources.SelectedItem = (MotionSources.ItemsSource as IEnumerable<MotionSourceChoice>)?
                .FirstOrDefault(item => string.Equals(item.Path, currentSourcePath, StringComparison.OrdinalIgnoreCase))
                ?? MotionSources.Items.Cast<MotionSourceChoice>().FirstOrDefault();
            loading = false;
            return;
        }
        try
        {
            var loaded = MotionDraft.Load(path);
            SetDraft(loaded);
            StatusText.Foreground = new SolidColorBrush(Color.FromRgb(156, 176, 191));
            StatusText.Text = source.Label.Contains("模型自带", StringComparison.Ordinal)
                ? "这是模型自带动作的副本；保存会写入插件自己的动作库，源文件不会改动。"
                : "已打开动作库里的动作，可编辑后覆盖保存。";
        }
        catch (Exception error) { ShowError("动作读取失败", error.Message); }
    }

    private void DurationTextBox_TextChanged(object sender, TextChangedEventArgs e)
    {
        if (loading) return;
        hasUnsavedChanges = true;
        if (!TryReadNumber(DurationTextBox.Text, out double duration) || duration is < 0.05 or > 600) return;
        double previous = draft.Duration;
        draft.Duration = duration;
        foreach (var curve in draft.Curves)
        {
            if (curve.Keyframes.Count == 0) continue;
            var last = curve.Keyframes.OrderBy(item => item.Time).Last();
            if (Math.Abs(last.Time - previous) < 0.0001) last.Time = duration;
        }
    }

    private void AddCurve_Click(object sender, RoutedEventArgs e)
    {
        if (ParametersList.SelectedItem is not ModelParameter parameter) return;
        if (draft.Curves.Any(curve => curve.Target == "Parameter" && curve.Id == parameter.Id))
        {
            StatusText.Text = "这个参数已经有一条曲线了。";
            return;
        }
        if (!TryReadNumber(DurationTextBox.Text, out double duration) || duration is < 0.05 or > 600)
        {
            ShowError("时长不合适", "先把动作时长设在 0.05 到 600 秒之间。");
            return;
        }
        draft.Duration = duration;
        var curve = new MotionCurve("Parameter", parameter.Id, dirty: true);
        curve.Add(new MotionKeyframe { Time = 0, Value = parameter.Default });
        curve.Add(new MotionKeyframe { Time = duration, Value = parameter.Default });
        draft.Curves.Add(curve);
        hasUnsavedChanges = true;
        CurvesList.SelectedItem = curve;
        StatusText.Text = $"已添加 {parameter.Id}。把两个关键帧改成想要的时间和值，也可以继续插入关键帧。";
    }

    private void RemoveCurve_Click(object sender, RoutedEventArgs e)
    {
        if (CurvesList.SelectedItem is not MotionCurve curve) return;
        draft.Curves.Remove(curve);
        hasUnsavedChanges = true;
        CurvesList.SelectedItem = draft.Curves.FirstOrDefault();
        UpdateCurveDetails();
    }

    private void CurvesList_SelectionChanged(object sender, SelectionChangedEventArgs e)
    {
        if (!loading) UpdateCurveDetails();
    }

    private void KeyframesGrid_SelectionChanged(object sender, SelectionChangedEventArgs e)
    {
        var curve = CurvesList.SelectedItem as MotionCurve;
        bool canRemove = curve?.Target == "Parameter" && curve.Keyframes.Count > 2 &&
            KeyframesGrid.SelectedItem is MotionKeyframe;
        RemoveKeyframeButton.IsEnabled = canRemove && !busy;
    }

    private void AddKeyframe_Click(object sender, RoutedEventArgs e)
    {
        if (CurvesList.SelectedItem is not MotionCurve { Target: "Parameter" } curve) return;
        var ordered = curve.Keyframes.OrderBy(item => item.Time).ToArray();
        if (ordered.Length < 2) return;
        int current = Array.IndexOf(ordered, KeyframesGrid.SelectedItem as MotionKeyframe);
        int from = current < 0 ? 0 : Math.Min(current, ordered.Length - 2);
        MotionKeyframe left = ordered[from], right = ordered[from + 1];
        var key = new MotionKeyframe
        {
            Time = (left.Time + right.Time) / 2,
            Value = (left.Value + right.Value) / 2,
        };
        curve.Keyframes.Add(key);
        KeyframesGrid.SelectedItem = key;
        KeyframesGrid.ScrollIntoView(key);
        KeyframesGrid.BeginEdit();
    }

    private void RemoveKeyframe_Click(object sender, RoutedEventArgs e)
    {
        if (CurvesList.SelectedItem is not MotionCurve curve || KeyframesGrid.SelectedItem is not MotionKeyframe key ||
            curve.Keyframes.Count <= 2) return;
        curve.Keyframes.Remove(key);
        KeyframesGrid.SelectedItem = curve.Keyframes.OrderBy(item => item.Time).FirstOrDefault();
    }

    private async void Save_Click(object sender, RoutedEventArgs e) => await SaveAsync(play: false);

    private async void SaveAndPlay_Click(object sender, RoutedEventArgs e) => await SaveAsync(play: true);

    private async Task SaveAsync(bool play)
    {
        if (busy) return;
        KeyframesGrid.CommitEdit(DataGridEditingUnit.Cell, true);
        KeyframesGrid.CommitEdit(DataGridEditingUnit.Row, true);
        if (!TryReadNumber(DurationTextBox.Text, out double duration) ||
            !TryReadNumber(FpsTextBox.Text, out double fps))
        {
            ShowError("信息不完整", "请检查动作时长和帧率，填写有效数字。");
            return;
        }

        string name = NameTextBox.Text.Trim();
        const string suffix = ".motion3.json";
        if (name.EndsWith(suffix, StringComparison.OrdinalIgnoreCase)) name = name[..^suffix.Length];
        if (string.IsNullOrWhiteSpace(name) || name.Length > 100 ||
            name.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0 || name.Contains('/') || name.Contains('\\'))
        {
            ShowError("动作名称不合适", "名称不能为空、不能含路径符号，长度最多 100 个字符。");
            return;
        }

        draft.Name = name;
        draft.Duration = duration;
        draft.Fps = fps;
        draft.Loop = LoopCheckBox.IsChecked == true;
        string? issue = draft.Validate(parameters);
        if (issue != null) { ShowError("动作还不能保存", issue); return; }

        string target = Path.Combine(motionFolder, name + suffix);
        var selectedSource = MotionSources.SelectedItem as MotionSourceChoice;
        bool savingOverOpenedLibraryFile = selectedSource?.Path != null &&
            string.Equals(Path.GetFullPath(selectedSource.Path), target, StringComparison.OrdinalIgnoreCase);
        if (File.Exists(target) && !savingOverOpenedLibraryFile &&
            MessageBox.Show(this, $"动作库里已经有“{name}”。要覆盖它吗？", "覆盖动作",
                MessageBoxButton.YesNo, MessageBoxImage.Question) != MessageBoxResult.Yes) return;

        SetBusy(true);
        string temp = target + "." + Guid.NewGuid().ToString("N") + ".tmp";
        byte[]? backup = null;
        bool installed = false;
        try
        {
            Directory.CreateDirectory(motionFolder);
            if (File.Exists(target)) backup = File.ReadAllBytes(target);
            File.WriteAllText(temp, draft.ToJson(), new UTF8Encoding(false));
            string? localIssue = ModelLibrary.ValidateMotionFiles([temp]);
            if (localIssue != null) throw new InvalidDataException(localIssue);
            File.Move(temp, target, true);
            installed = true;

            StatusText.Text = "正在用 Live2D 渲染器检查动作…";
            string? rendererIssue = await ModelLibrary.ValidateWithRendererAsync(modelFile, motionFolder);
            if (rendererIssue != null)
            {
                Restore(target, backup);
                installed = false;
                ShowError("动作没有保存", rendererIssue);
                return;
            }

            string? applyIssue = await applyLibrary(motionFolder, name, play);
            if (applyIssue != null)
            {
                StatusText.Text = "动作已保存，桌面暂时没有切换到新动作库：" + applyIssue;
                StatusText.Foreground = new SolidColorBrush(Color.FromRgb(255, 207, 135));
            }
            else
            {
                StatusText.Text = play
                    ? "动作检查通过，已保存、应用并开始播放。"
                    : "动作检查通过，已保存并应用到桌面。";
                StatusText.Foreground = new SolidColorBrush(Color.FromRgb(156, 176, 191));
            }
            LoadMotionSources(target);
            var saved = MotionDraft.Load(target);
            SetDraft(saved);
        }
        catch (Exception error)
        {
            if (installed) Restore(target, backup);
            ShowError("保存动作失败", error.Message);
        }
        finally
        {
            try { if (File.Exists(temp)) File.Delete(temp); } catch { }
            SetBusy(false);
        }
    }

    private static void Restore(string target, byte[]? backup)
    {
        if (backup == null)
        {
            if (File.Exists(target)) File.Delete(target);
            return;
        }
        string restore = target + "." + Guid.NewGuid().ToString("N") + ".restore";
        File.WriteAllBytes(restore, backup);
        File.Move(restore, target, true);
    }

    private static bool TryReadNumber(string text, out double value) =>
        double.TryParse(text, NumberStyles.Float, CultureInfo.CurrentCulture, out value) ||
        double.TryParse(text, NumberStyles.Float, CultureInfo.InvariantCulture, out value);

    private void SetBusy(bool value)
    {
        busy = value;
        MotionSources.IsEnabled = !value;
        NameTextBox.IsEnabled = !value;
        DurationTextBox.IsEnabled = !value;
        FpsTextBox.IsEnabled = !value;
        LoopCheckBox.IsEnabled = !value;
        ParametersList.IsEnabled = !value;
        AddCurveButtonEnabled(!value && parameters.Count > 0);
        CurvesList.IsEnabled = !value;
        KeyframesGrid.IsReadOnly = value;
        HeaderCloseButton.IsEnabled = !value;
        CancelButton.IsEnabled = !value;
        SaveEnabled(!value && parameters.Count > 0);
        UpdateCurveDetails();
    }

    private bool ConfirmDiscard() =>
        !HasUnsavedChanges ||
        MessageBox.Show(this, "当前动作还有未保存的修改。切换后会放弃这些修改，继续吗？", "切换动作",
            MessageBoxButton.YesNo, MessageBoxImage.Question) == MessageBoxResult.Yes;

    private void NameTextBox_TextChanged(object sender, TextChangedEventArgs e)
    {
        if (!loading) hasUnsavedChanges = true;
    }

    private void FpsTextBox_TextChanged(object sender, TextChangedEventArgs e)
    {
        if (!loading) hasUnsavedChanges = true;
    }

    private void LoopCheckBox_Changed(object sender, RoutedEventArgs e)
    {
        if (!loading) hasUnsavedChanges = true;
    }

    private void AddCurveButtonEnabled(bool enabled)
    {
        if (FindName("AddCurveButton") is Button button) button.IsEnabled = enabled;
    }

    private void RemoveCurveButtonEnabled(bool enabled)
    {
        if (FindName("RemoveCurveButton") is Button button) button.IsEnabled = enabled && !busy;
    }

    private void SaveEnabled(bool enabled)
    {
        SaveButton.IsEnabled = enabled;
        SaveAndPlayButton.IsEnabled = enabled;
    }

    private void ShowError(string title, string message)
    {
        StatusText.Text = title + "：" + message;
        StatusText.Foreground = new SolidColorBrush(Color.FromRgb(255, 170, 155));
        MessageBox.Show(this, message, title, MessageBoxButton.OK, MessageBoxImage.Warning);
    }

    private void Close_Click(object sender, RoutedEventArgs e) => Close();
}

// Her reflexes and her body language, checked without a window or a renderer: what commands they send.
using FishPet;
using System.Globalization;
using System.Text.Json;
using System.Text.Json.Nodes;

int checks = 0;
void Check(bool condition, string message) { if (!condition) throw new Exception(message); checks++; }
VerifyLive2DBehavior();
VerifyHerState();
VerifyWhatHerBodyTellsHer();
VerifyHttpHealthIdentity();
await VerifyParentProcessGuard();
VerifyUpdateReminders();
VerifyAppearanceSelection();
VerifyBuiltInPoses();
VerifyMotionDocuments();
VerifyModelManagement();
await VerifySpeechSynthesis();
VerifyVoiceLibrary();
Console.WriteLine($"FishPet: {checks} checks passed.");

void VerifyLive2DBehavior()
{
    var sent = new List<string>();
    var worn = new List<string>();
    var start = new DateTime(2026, 11, 2, 12, 0, 0, DateTimeKind.Utc);
    var live2d = new Behavior(sent.Add, () => worn, new Random(1));
    live2d.Resume(start, 40);
    bool Said(string command) => sent.Contains(command);

    foreach (var mood in Behavior.Moods)
    {
        Check(mood.Value.Motion is { Length: > 0 } && !mood.Value.Expressions.Contains("加载"), "every mood moves her body: " + mood.Key);
        foreach (var (id, keys) in mood.Value.Motion!)
        {
            var parts = keys.Split(' ');
            Check(parts[0].StartsWith("0:") && parts[^1].EndsWith(":0"), $"{mood.Key} {id} starts and ends at rest");
            var times = parts.Select(key => double.Parse(key.Split(':')[0], System.Globalization.CultureInfo.InvariantCulture)).ToArray();
            Check(times.Zip(times.Skip(1)).All(pair => pair.First < pair.Second), $"{mood.Key} {id} runs forward");
        }
    }
    // Swinging round her feet looked like a roly-poly (the owner, 2026-11-02): only the head pat he liked keeps a little of it.
    Check(Behavior.Moods.Where(mood => mood.Key != "摸头").All(mood => mood.Value.Motion!.All(track => track.Id is not ("ViewRoll" or "ViewX"))), "no roly-poly swaying");
    // She jumps only when startled, and heart eyes are for love, which none of her reflexes is (the owner, 2026-11-02).
    Check(Behavior.Moods.Where(mood => mood.Value.Motion!.Any(track => track.Id == "ViewY")).Select(mood => mood.Key).Order().SequenceEqual(["打瞌睡", "震惊"]), "jumping only in fright");
    Check(Behavior.Moods.All(mood => !mood.Value.Expressions.Contains("爱心眼")), "no heart eyes without love");
    Check(Behavior.Zone("small", .5, .05, worn) == "head" && Behavior.Zone("small", .5, .24, worn) == "face", "small head and face");
    Check(Behavior.Zone("small", .5, .5, worn) == "skirt" && Behavior.Zone("small", .85, .75, worn) == "tail", "small skirt and tail");
    Check(Behavior.Zone("small", .22, .58, worn) == "hand" && Behavior.Zone("small", .5, .8, worn) == "body", "small hand and legs");
    Check(Behavior.Zone("chibi", .5, .42, worn) == "face" && Behavior.Zone("chibi", .5, .2, worn) == "head", "chibi head and face");
    Check(Behavior.Zone("full", .5, .2, worn) == "face" && Behavior.Zone("full", .1, .7, worn) == "tail", "full body zones");
    Check(Behavior.Zone("small", .85, .75, ["尾巴开关"]) == "skirt" && Behavior.Zone("full", .1, .7, ["尾巴开关"]) == "skirt", "no tail to touch once it is put away");
    Check(Behavior.Zone("small", .5, .8, ["裙子切换"]) == "skirt" && Behavior.Zone("small", .5, .3, ["裙子切换"]) == "body", "a long skirt covers her legs, not her chest");

    live2d.Click("head", start);
    Check(live2d.Showing == "摸头" && Said("exp 脸红 1") && Said("set EyeSmile 0.9"), "stroking her head");
    Check(sent.Any(command => command.StartsWith("anim ViewRoll ")), "her body moves with her face");
    live2d.Tick(start.AddSeconds(1), false, 40);
    Check(live2d.Showing == "摸头", "a mood stays for its time");
    sent.Clear();
    live2d.Tick(start.AddSeconds(3.1), false, 40);
    Check(live2d.Showing == null && Said("exp 脸红 0") && Said("clear EyeSmile"), "a mood ends and leaves nothing on");

    sent.Clear();
    live2d.Click("face", start.AddSeconds(4), 1);
    Check(Said("set FaceAngleX 14") && Said("anim FaceAngleX 0:0 .08:12 .3:6 1.2:0"), "poked from the left she turns away to the right");
    live2d.Click("tail", start.AddSeconds(4.2));
    Check(Said("exp ＞＜ 0") && live2d.Showing == "震惊", "a new reaction replaces the one before");
    Check(!sent.Any(command => command.StartsWith("anim ViewY ")), "movements do not pile up on quick clicks");
    for (int i = 0; i < 3; i++) live2d.Click("body", start.AddSeconds(4.4 + i * .2));
    Check(live2d.Showing == "挨打" && Said("exp 钢盆 1") && Said("anim ViewSquash 0:0 .09:.11 .3:.02 .5:.05 .75:.01 1.4:0"), "clicking too often brings the basin down");
    sent.Clear();
    worn.Add("钢盆");
    live2d.Tick(start.AddSeconds(9), false, 40);
    Check(!Said("exp 钢盆 0") && Said("exp 流冷汗 0"), "what the owner put on her stays after a mood used it");
    worn.Clear();

    sent.Clear();
    live2d.Activity("video", true);
    Check(Said("exp 黑框眼镜 1"), "glasses on while she watches");
    live2d.Show("开心", start.AddSeconds(10));
    Check(!Said("exp 黑框眼镜 0"), "a reaction leaves them on");
    live2d.Activity("writing", true);
    live2d.Activity("video", false);
    Check(!Said("exp 黑框眼镜 0"), "still on while she writes");
    live2d.Activity("writing", false);
    Check(Said("exp 黑框眼镜 0"), "off when everything is done");
    sent.Clear();
    worn.Add("单片眼镜");
    live2d.Activity("share", true);
    Check(!Said("exp 黑框眼镜 1"), "no second pair over the owner's");
    live2d.ClearActivities();
    worn.Clear(); worn.Add("黑框眼镜");
    sent.Clear();
    live2d.Activity("share", true);
    live2d.Activity("share", false);
    Check(sent.Count == 0, "the owner's own pair is never taken off");
    worn.Clear();
    live2d.Activity("bilibili", true);
    sent.Clear();
    live2d.ClearActivities();
    Check(Said("exp 黑框眼镜 0"), "nobody left to say the work ended");

    sent.Clear();
    live2d.Click("skirt", start.AddSeconds(12));
    // The owner found swinging round her feet like a roly-poly the least natural (2026-11-02).
    Check(live2d.Showing == "护裙" && Said("set_pose hand-up") && !sent.Any(command => command.StartsWith("anim ViewRoll ") || command.StartsWith("anim ViewX ")), "touching her skirt she guards it without swaying");
    live2d.Tick(start.AddSeconds(14), false, 40);
    sent.Clear();
    live2d.DragStart();
    Check(live2d.Showing == null && Said("exp 圈圈眼 1") && Said("set ParamMouthOpenY 0.35") && sent.Any(command => command.StartsWith("animloop ")), "dragged she goes dizzy and dangles");
    live2d.DragEnd(start.AddSeconds(16)); live2d.DragEnd(start.AddSeconds(16.1));
    Check(live2d.Showing == "落地" && sent.Count(command => command.StartsWith("anim ViewSquash ")) == 1 && Said("animstop") && Said("clear JawOpen"), "and lands once");
    Check(!Said("exp 圈圈眼 0"), "still dizzy as she lands");
    live2d.Tick(start.AddSeconds(17.3), false, 40);
    Check(sent.Count(command => command == "exp 圈圈眼 0") == 1, "and blinks it away");
    Check(Behavior.Moods["问候"].Gesture != null && Behavior.Moods["告别"].Motion!.Any(track => track.Id == "EyeOpen"), "a maid's greeting and goodbye");

    var right = new Behavior(sent.Add, () => worn, new Random(3));
    sent.Clear();
    right.Resume(start, 40);
    right.Click("face", start, -1);
    Check(Said("set FaceAngleX -14") && Said("anim FaceAngleX 0:0 .08:-12 .3:-6 1.2:0"), "poked from the right she turns away to the left");
    Check(Said("anim FaceAngleY 0:0 .08:-6 .4:-2 1.2:0") && Said("anim ViewSquash 0:0 .06:.04 .25:0 1.2:0"), "only her turning flips, not her flinch");
    sent.Clear();
    right.Click("hand", start.AddSeconds(10));
    Check(Said("set_pose hand-up"), "clicked on the hand she raises it");
    right.Tick(start.AddSeconds(14), false, 40);
    Check(Said("set_pose hand-down"), "and lowers it again");

    var quiet = new Behavior(sent.Add, () => worn, new Random(2));
    sent.Clear();
    quiet.Resume(start, 40);
    quiet.Tick(start.AddSeconds(100), true, 40);
    Check(sent.Count == 0, "no small move while she speaks");
    quiet.Tick(start.AddSeconds(30), false, 40);
    Check(sent.Count == 0, "none before the interval");
    quiet.Tick(start.AddSeconds(41), false, 40);
    Check(sent.Count > 0, "a small move after the interval");

    // A hand lifted on its own for no reason looked odd (the owner, 2026-11-02): only a move that needs it
    // brings one up. She never does the same thing twice in a row, and late at night she gets sleepy.
    var idle = new Behavior(sent.Add, () => worn, new Random(5));
    idle.Resume(start, 40);
    string? previous = null;
    bool repeated = false, strayHand = false, grass = false;
    var done = new HashSet<string>();
    for (int i = 0; i < 300; i++)
    {
        var at = start.AddSeconds(41 + i * 50);
        idle.Tick(at.AddSeconds(-20), false, 40);
        sent.Clear();
        idle.Tick(at, false, 40);
        var name = idle.Showing!;
        repeated |= name == previous;
        previous = name;
        done.Add(name);
        strayHand |= sent.Any(command => command.StartsWith("set_pose ")) && Behavior.Moods[name].Gesture == null;
        grass |= name == "玩狗尾草" && Said("set_pose grass-up") && Said("anim FaceAngleX 0:0 .5:0 1.2:-10 4.7:-10 5.4:0");
    }
    Check(done.Count == 11 && !repeated, "all her small moves come round, never one twice in a row");
    Check(!strayHand && grass, "a hand comes up only with a move that uses it");
    Check(Behavior.IdleWeight("打瞌睡", 2) > Behavior.IdleWeight("打瞌睡", 14)
        && Behavior.IdleWeight("张望", 2) == Behavior.IdleWeight("张望", 14), "sleepy late at night only");

    const int rate = 24000, milliseconds = 100;
    var samples = new short[rate];
    for (int i = rate / 2; i < rate; i++) samples[i] = (short)(Math.Sin(i * .1) * 12000);
    var wav = new List<byte>();
    void Add(params byte[] bytes) => wav.AddRange(bytes);
    Add("RIFF"u8.ToArray()); Add(BitConverter.GetBytes(36 + rate * 2)); Add("WAVEfmt "u8.ToArray()); Add(BitConverter.GetBytes(16));
    Add(BitConverter.GetBytes((short)1)); Add(BitConverter.GetBytes((short)1)); Add(BitConverter.GetBytes(rate)); Add(BitConverter.GetBytes(rate * 2));
    Add(BitConverter.GetBytes((short)2)); Add(BitConverter.GetBytes((short)16)); Add("data"u8.ToArray()); Add(BitConverter.GetBytes(rate * 2));
    foreach (var sample in samples) Add(BitConverter.GetBytes(sample));
    var levels = Behavior.VoiceLevels(wav.ToArray(), milliseconds)!;
    Check(levels.Length == 10 && levels[1] == 0 && levels[8] > .9, "her mouth follows the loudness of the recording");
    Check(Behavior.VoiceLevels(new byte[100], milliseconds) == null, "anything but a wav is left alone");

    // Her own body language (the owner reviewed it, 2026-11-02): words in 〔〕, each a hand-tuned piece, stacked
    // by the rules learned on this model, and her words waiting for what her body does.
    var acting = new List<string>();
    var body = new Body(acting.Add);
    bool Did(string command) => acting.Contains(command);
    double waited = body.Apply("歪头:右 眯眼笑 点头");
    Check(Did("set FaceAngleZ -16") && Did("set EyeOpen 0") && Did("set EyeSmile 1"), "a cue becomes her body, directions as the owner sees her");
    Check(Did("anim FaceAngleY 0:0 0.17:-10 0.4:1 0.63:-10 0.86:1 1.06:0") && Math.Abs(waited - 1.06) < 1e-9, "a nod is two, and her words wait for both");
    acting.Clear();
    Check(body.Apply("快点头×3") < 1.06 && acting.Single().Split(":-10").Length == 4, "quicker and counted");
    acting.Clear();
    body.Apply("笑眼 转头:左 看左边");
    Check(Did("set EyeOpen 0.45") && !acting.Any(command => command.StartsWith("set EyeSmile")) && Did("set FaceAngleX 27"), "a new look on the same place replaces the old, looking aside while turned adds up");
    acting.Clear();
    body.Apply("脸红 大笑 微微笑");
    Check(Did("exp 脸红 1") && body.Overlays.Contains("脸红") && Did("set ParamMouthForm 0.5") && !Did("set ParamMouthOpenY 0.6"), "大笑 is a word of its own, 微 makes 微笑 smaller, the later mouth wins");
    acting.Clear();
    body.Apply("吐舌 屑屑眼 -脸红");
    Check(!Did("set TongueOut 1") && Did("exp 屑屑眼 1") && Did("exp 脸红 0"), "the smug eyes bring their own mouth, and a minus takes one thing off");
    acting.Clear();
    Check(body.Apply("抚胸") >= 1.1 && Did("set_pose hand-up") && body.HandUp, "her hand comes up and she waits for it");
    body.Apply("竖手指");
    Check(acting.SkipWhile(command => command != "set_pose hand-down").Contains("set_pose finger-up"), "one hand at a time");
    acting.Clear();
    body.Apply("叉腰");
    Check(acting.Count == 0 && body.Unknown.Contains("叉腰"), "what her body cannot do is left out and noted");
    body.Apply("歪头:右");
    acting.Clear();
    body.Restore();
    Check(Did("set FaceAngleZ -16"), "after a reflex her own look comes back");
    acting.Clear();
    body.Apply("恢复");
    Check(!body.Posing && Did("clear FaceAngleZ") && Did("exp 屑屑眼 0") && Did("set_pose finger-down") && !acting.Any(command => command.StartsWith("exp 体型")),
        "back to how she is, leaving her body type alone");
    acting.Clear();
    body.Apply("举手");
    body.Apply("放下手");
    Check(acting.SequenceEqual(["set_pose hand-up", "set_pose hand-down"]), "the two requested gesture words raise and lower her hand");
    Check(Body.Strip("〔点头〕好呀〔微笑〕") == "好呀" && !Body.HasCues("好呀"), "the words without her cues");

    // Her moves go with her words (the owner, 2026-11-02: "动作要配合语气和句子长短").
    acting.Clear();
    Check(body.Apply("点头", 3) == .35 && acting.Single().EndsWith(" 1.696:0"), "a long sentence: the nod stretches over it and the words go on as it starts");
    acting.Clear();
    body.Apply("点头", .3);
    Check(acting.Single().EndsWith(" 0.742:0"), "a short one: quicker");
    acting.Clear();
    body.Apply("点头", 1.06, '！');
    Check(acting.Single().Contains(":-12 "), "said with a ！: bigger");
    acting.Clear();
    Check(body.Apply("吓一跳", 3) == .45 && acting.Any(command => command == "anim ViewY 0:0 0.06:0 0.2:0.06 0.4:0"), "a fright keeps its own speed");
    acting.Clear();
    body.Apply("慢点头", 3);
    Check(acting.Single().EndsWith(" 1.802:0"), "what she says of the speed herself wins");
    body.Apply("恢复");
    var heard = new List<(double Spoken, char Tone)>();
    var shouted = new Line("〔点头〕好呀！〔微笑〕嗯……", (cue, spoken, tone) => { heard.Add((spoken, tone)); return .35; });
    shouted.Advance(10);
    Check(heard.Count == 2 && Math.Abs(heard[0].Spoken - (2 / 9.0 + .12)) < 1e-9 && heard[0].Tone == '！' && heard[1].Tone == '…', "each cue knows the words it goes with");

    var cues = new List<string>();
    var said = new Line("〔点头〕好呀……嗯", (cue, _, _) => { cues.Add(cue); return 1; });
    said.Advance(0);
    Check(cues.SequenceEqual(["点头"]) && said.Shown == 0 && !said.Talking, "she acts before she speaks");
    said.Advance(.5);
    Check(said.Shown == 0, "and her words wait for it");
    said.Advance(1.05);
    Check(said.Plain == "好呀……嗯" && said.Shown == 1 && said.Talking, "then the words come at a speaking pace");
    said.Advance(1.3);
    Check(said.Shown == 3 && !said.Talking, "her mouth rests on the dots");
    said.Advance(5);
    Check(said.Done && said.Shown == said.Plain.Length, "all said");
    var spoken = new Line("〔点头〕好呀", (_, _, _) => 1, voiceSeconds: 2);
    spoken.Advance(1.5);
    Check(spoken.Shown == 2 && !spoken.Done, "with her voice the words spread over the recording and nothing waits");
    spoken.Advance(2.1);
    Check(spoken.Done, "and end with it");
    Check(Math.Abs(said.Spoken - (3 / 9.0 + .5)) < 1e-9 && spoken.Spoken == 2, "how long the words take: the recording when there is one");
    var ending = new Line("好呀〔点头×2〕", (_, _, _) => 1.5);
    ending.Advance(.3);
    Check(ending.Shown == 2 && !ending.Done, "a move at the end has begun once the words are out");
    ending.Advance(1.6);
    Check(!ending.Done, "and the line is not over while it plays, so the next one waits");
    ending.Advance(2);
    Check(ending.Done, "then it is");
    var alone = new Line("〔点头〕", (_, _, _) => 1.5);
    alone.Advance(0);
    Check(!alone.Done, "a move without words takes its time too");
    alone.Advance(1.6);
    Check(alone.Done, "and ends with it");
    // What she says at once is a bubble a line, cues alone on a line going with the words after them.
    Check(Line.Split("〔看过来〕\n好呀〔点头〕\r\n\n  明天见  \n〔眯眼笑〕").SequenceEqual(["〔看过来〕好呀〔点头〕", "明天见〔眯眼笑〕"]), "several lines are several bubbles");
    Check(Line.Split("好呀").SequenceEqual(["好呀"]) && Line.Split("〔点头〕").SequenceEqual(["〔点头〕"]), "one line, or cues alone, is one");

    var restored = 0;
    var underneath = new Behavior(sent.Add, () => worn, new Random(4)) { HandBusy = () => true, Ended = () => restored++ };
    underneath.Resume(start, 40);
    sent.Clear();
    underneath.Click("hand", start);
    Check(underneath.Showing == "开心" && !Said("set_pose hand-up"), "a reflex leaves the hand she has up");
    underneath.Tick(start.AddSeconds(3.1), false, 40);
    Check(restored == 1, "and gives her look back when it ends");

    // A hand a mood of hers raised is hers once she moves a hand herself: put away first, never left out.
    var hands = new Body(sent.Add);
    var moods = new Behavior(sent.Add, () => worn, new Random(4)) { HandBusy = () => hands.HandUp };
    hands.TakeHand = moods.GiveUpHand;
    moods.Resume(start, 40);
    moods.Show("玩狗尾草", start);
    sent.Clear();
    hands.Apply("竖手指");
    int putAway = sent.IndexOf("set_pose grass-down");
    Check(putAway >= 0 && sent.IndexOf("set_pose finger-up") > putAway, "her hand going up puts away the grass a mood of hers holds, first");
    sent.Clear();
    moods.Tick(start.AddSeconds(6), false, 40);
    Check(moods.Showing == null && !sent.Any(command => command.StartsWith("set_pose ")), "which the mood then leaves alone");
    hands.Relax();
    Check(Said("set_pose finger-down"), "and hers goes down when she relaxes");
    moods.Click("hand", start.AddSeconds(20));
    sent.Clear();
    hands.Apply("抚胸");
    Check(hands.HandUp && !sent.Any(command => command.StartsWith("set_pose ")), "a hand a reaction raised that she wants too stays up as it is");
    hands.Apply("放下手");
    Check(Said("set_pose hand-down"), "and goes down when she says so");
}

// What her body tells her after she speaks, and the guide she learns it from (2026-11-05).
void VerifyWhatHerBodyTellsHer()
{
    var unread = Body.Unread("〔瞒一眼:左 坏笑〕那这把〔微皂眉 摆手〕算你〔大哭 快点头×3 -脸红〕强");
    Check(unread.SequenceEqual([("瞒一眼:左", "瞟一眼"), ("微皂眉", null), ("摆手", "举手"), ("大哭", null)]), "only the words her body cannot read, each with the one word a character away");
    Check(Body.Unread("〔歪一下头:右〕好〔恢复〕〔看过来〕").Count == 0, "nothing for words it knows");
    Check(Body.ActsWithin("〔鼓腮 转头:右〕打错字那叫〔挑一下眉〕活人感") && Body.ActsWithin("好呀〔眯眼笑〕"), "a look after some words moves within");
    Check(!Body.ActsWithin("〔坏笑〕两天两把轮椅") && !Body.ActsWithin("没写"), "only before the words, or none, does not");
    bool[] Lines(int within, int before) => [.. Enumerable.Repeat(true, within), .. Enumerable.Repeat(false, before)];
    Check(Body.NeedsActing(Lines(3, 1)) && Body.NeedsActing(Lines(1, 9)) && !Body.NeedsActing(Lines(2, 8)), "reminded until two of the last ten move within");
    var folder = new DirectoryInfo(AppContext.BaseDirectory);
    while (folder != null && !File.Exists(Path.Combine(folder.FullName, "prompt", "身体说明.md"))) folder = folder.Parent;
    Check(folder != null, "the body guide is found");
    var guide = File.ReadAllText(Path.Combine(folder!.FullName, "prompt", "身体说明.md"));
    Check(Body.GuideVersion(guide) == "2026-12-12-2" && guide.TrimEnd().EndsWith("【你的身体·完】（身体说明 2026-12-12-2 版）"), "the guide ends with its version");
    Check(guide.Contains("〔〕里只能写下面这些词") && guide.Contains("挑衅") && guide.Contains("- 苦笑：微笑 八字眉"), "only what her body can do, and the small moves in full");
    var examples = guide.Split('\n').Select(line => line.TrimEnd('\r')).Where(line => line.StartsWith("- 【") && line.Contains('→')).ToArray();
    Check(examples.Length == 12, "twelve examples");
    foreach (var example in examples)
    {
        var said = example[(example.IndexOf('→') + 1)..].Split('／');
        Check(said.Length == 3 && said.Any(Body.ActsWithin), "three lines, a look within the words: " + example[..12]);
        Check(Body.Unread(string.Join("\n", said)).Count == 0, "every word in it her body can do: " + example[..12]);
    }
    Check(!guide.Contains("欢迎回来~") && !guide.Contains("作业写完了吗"), "the old short ones are gone");
}

void VerifyHttpHealthIdentity()
{
    var expected = Path.GetFullPath(Path.Combine(Path.GetTempPath(), "lanxi-test", "state.json"));
    var health = HttpHealth.Create(expected, 4242, 39556);
    Check(health.ready && health.bodyStateFile == expected && health.pid == 4242 && health.port == 39556,
        "health reports readiness, actual state path, process id, and port");
    var json = System.Text.Json.JsonSerializer.Serialize(health);
    Check(json.Contains("\"bodyStateFile\"", StringComparison.Ordinal) &&
        json.Contains("\"pid\"", StringComparison.Ordinal) &&
        json.Contains("\"port\"", StringComparison.Ordinal),
        "health fields serialize with the bridge's expected names");

    var fallback = HttpHealth.Create(null, 7, 8, @"C:\dsh-home", @"C:\users\test");
    Check(fallback.bodyStateFile == Path.GetFullPath(@"C:\dsh-home\lanxi-body\state.json"),
        "health reports the default body state path when no override is set");
}

async Task VerifyParentProcessGuard()
{
    var exited = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
    bool shutDown = false;
    TimeSpan? grace = null;
    var monitor = ParentProcessGuard.WaitForExitThenShutdownAsync(
        exited.Task,
        TimeSpan.FromSeconds(5),
        () => shutDown = true,
        CancellationToken.None,
        (duration, _) => { grace = duration; return Task.CompletedTask; });
    Check(!shutDown, "a live DSH parent keeps the desktop pet open");
    exited.SetResult();
    await monitor;
    Check(grace == TimeSpan.FromSeconds(5) && shutDown,
        "the desktop pet exits after a five-second grace from parent termination");

    using var canceled = new CancellationTokenSource();
    canceled.Cancel();
    bool canceledShutdown = false;
    await ParentProcessGuard.WaitForExitThenShutdownAsync(
        Task.CompletedTask, TimeSpan.FromSeconds(5), () => canceledShutdown = true, canceled.Token,
        (_, _) => Task.CompletedTask);
    Check(!canceledShutdown, "closing the pet cancels its parent watcher");
}

// The update notice comes again each day it is not taken, and says when the body guide changed.
void VerifyUpdateReminders()
{
    using var withGuide = System.Text.Json.JsonDocument.Parse("""{"files":[{"filename":"src/FishPet/Body.cs"},{"filename":"prompt/身体说明.md"}]}""");
    using var without = System.Text.Json.JsonDocument.Parse("""{"files":[{"filename":"README.md"}]}""");
    Check(Updates.TouchesGuide(withGuide.RootElement) && !Updates.TouchesGuide(without.RootElement), "the body guide among the changes is seen");
    var updates = new Updates(Path.GetTempPath(), _ => { }) { Latest = new Updates.Found("aaaaaaa", "bbbbbbb", 2, ["新例子"], true) };
    var start = new DateTime(2026, 11, 5, 4, 0, 0, DateTimeKind.Utc);
    Check(updates.Unannounced(start) != null && updates.Unannounced(start.AddHours(1)) == null, "told once, not again at once");
    Check(updates.Unannounced(start.AddHours(25)) != null && updates.Unannounced(start.AddHours(26)) == null, "told again a day later");
    updates.Latest = updates.Latest! with { Latest = "ccccccc" };
    Check(updates.Unannounced(start.AddHours(26.5)) != null, "a newer one is told at once");
}

// Her body and her feelings: the two files are read as numbers, and the numbers pick one face, strongest first.
void VerifyHerState()
{
    static FishPet.StatView V(double energy = 0, double hunger = 0, double desire = 0, double happy = 0,
        double sad = 0, double worry = 0, double angry = 0, double stress = 0, double bored = 0, double curious = 0, double surprise = 0,
        string energyBand = "steady", string hungerBand = "none", string stuffyBand = "none", string desireBand = "quiet") =>
        new(energy, hunger, desire, energyBand, hungerBand, stuffyBand, desireBand, happy, sad, worry, angry, stress, bored, curious, surprise);

    Check(Behavior.StateMood(V()) == null, "nothing wrong, no face of its own");
    Check(Behavior.StateMood(V(angry: 45)) == "生气", "anger shows");
    Check(Behavior.StateMood(V(sad: 50)) == "委屈", "sadness shows");
    Check(Behavior.StateMood(V(worry: 55)) == "思考", "worry shows");
    Check(Behavior.StateMood(V(surprise: 65)) == "震惊", "surprise shows");
    Check(Behavior.StateMood(V(stress: 65)) == "叹气", "stress shows");
    Check(Behavior.StateMood(V(happy: 65)) == "哼歌", "happiness shows");
    Check(Behavior.StateMood(V(curious: 70)) == "张望", "curiosity shows");
    Check(Behavior.StateMood(V(bored: 55)) == "发呆", "boredom shows");
    Check(Behavior.StateMood(V(energy: 0, energyBand: "very-low")) == "打瞌睡", "very low band shows even if the snapshot value disagrees");
    Check(Behavior.StateMood(V(energy: -.5, energyBand: "low")) == "打瞌睡", "low energy shows");
    Check(Behavior.StateMood(V(energy: -.9, energyBand: "high")) == "哼歌", "the high band is used even if the snapshot value disagrees");
    Check(Behavior.StateMood(V(hunger: 0, hungerBand: "rising")) == "饿", "rising hunger band shows");
    Check(Behavior.StateMood(V(hunger: .8, hungerBand: "clear")) == "饿", "clear hunger shows");
    Check(Behavior.StateMood(V(desire: 0, desireBand: "floating")) == "害羞", "the floating desire band shows even when the value is below the old threshold");
    Check(Behavior.StateMood(V(desire: .99, desireBand: "settled")) == null, "settled desire does not use a made-up higher tier");
    Check(Behavior.StateMood(V(energyBand: "high")) == "哼歌", "high energy is visible");
    Check(Behavior.StateMood(V(stuffyBand: "rising")) == "发呆", "rising stuffiness is visible");
    Check(Behavior.StateMood(V(stuffyBand: "clear")) == "张望", "clear stuffiness is visible");
    Check(Behavior.StateIdleSeconds(40, V(energyBand: "low")) == 60, "low energy spaces idle behavior out");
    Check(Behavior.StateIdleSeconds(40, V(energyBand: "high")) == 32, "high energy shortens idle intervals");
    // Only one face: emotion wins over body, and the strongest emotion wins.
    Check(Behavior.StateMood(V(angry: 60, sad: 60, energy: -1)) == "生气", "the strongest one wins");
    Check(Behavior.StateMood(V(happy: 60, surprise: 60, energyBand: "low")) == "震惊", "surprise beats happiness and body state");

    // A changed status takes over after the current expression ends, even when its old cooldown has not elapsed.
    var now = new DateTime(2026, 12, 10, 8, 0, 0, DateTimeKind.Utc);
    var sent = new List<string>();
    var behavior = new Behavior(sent.Add, () => [], new Random(1));
    behavior.Resume(now, 40);
    behavior.Stat(V(angry: 50), now, busy: false);
    behavior.Tick(now.AddSeconds(4), speaking: false, intervalSeconds: 40);
    behavior.Stat(V(sad: 50), now.AddSeconds(4), busy: false);
    Check(behavior.Showing == "委屈", "a new emotion band is not held behind the previous cooldown");
    var restored = new Behavior(sent.Add, () => [], new Random(1));
    restored.Resume(now, 40);
    restored.Stat(V(angry: 50), now, busy: false);
    restored.Tick(now.AddSeconds(4), speaking: false, intervalSeconds: 40);
    restored.Stat(null, now.AddSeconds(4), busy: false);
    restored.Stat(V(angry: 50), now.AddSeconds(5), busy: false);
    Check(restored.Showing == "生气", "restoring a missing status does not wait for an old cooldown");
    var tired = new Behavior(sent.Add, () => [], new Random(1));
    tired.Resume(now, 40);
    tired.Stat(V(energyBand: "low"), now, busy: false);
    Check(sent.Any(command => command.Contains("7.28:0", StringComparison.Ordinal)), "tiredness slows the existing animation");

    // Read as numbers, and a broken or missing file is no data rather than a crash.
    var folder = Path.Combine(Path.GetTempPath(), "fishpet-state-" + Guid.NewGuid().ToString("n"));
    Directory.CreateDirectory(folder);
    var bodyFile = Path.Combine(folder, "state.json");
    var emotionFile = Path.Combine(folder, "emotion.json");
    var bodyJson = """{"body":{"values":{"energy":-0.71,"hunger":0.9,"stuffy":0.4,"desire":0.65},"bands":{"energy":"very-low","hunger":"clear","stuffy":"rising","desire":"floating"}}}""";
    var emotionJson = """{"dims":{"happy":38,"sad":14,"worry":22,"angry":13,"stress":59.5,"bored":0,"curious":50,"surprise":26}}""";
    File.WriteAllText(bodyFile, bodyJson);
    File.WriteAllText(emotionFile, emotionJson);
    var feed = new StatFeed(bodyFile, emotionFile);
    feed.Poll(now);
    Check(feed.Last is { Energy: -0.71, Hunger: 0.9, Desire: 0.65, EnergyBand: "very-low", HungerBand: "clear", StuffyBand: "rising", DesireBand: "floating", Angry: 13, Stress: 59.5, Surprise: 26 }, "the files include the plugin's current values and bands");
    feed.Poll(now.AddSeconds(1));
    Check(feed.Last!.Energy == -0.71, "read once every two seconds, not on every tick");
    feed.Poll(now.AddSeconds(3));
    File.WriteAllText(bodyFile, "not json");
    feed.Poll(now.AddSeconds(6));
    Check(feed.Last == null, "a broken file clears stale state without crashing");
    File.Delete(emotionFile);
    feed.Poll(now.AddSeconds(9));
    Check(feed.Last == null, "a missing file is no state");
    File.WriteAllText(bodyFile, bodyJson.Replace("\"floating\"", "\"yearning\""));
    File.WriteAllText(emotionFile, emotionJson);
    feed.Poll(now.AddSeconds(12));
    Check(feed.Last is { DesireBand: "floating" }, "older desire band aliases remain readable");
    Directory.Delete(folder, true);
}

void VerifyModelManagement()
{
    var temp = Path.Combine(Path.GetTempPath(), "fishpet-library-test-" + Guid.NewGuid().ToString("N"));
    Directory.CreateDirectory(temp);
    try
    {
        var package = Path.Combine(temp, "source-model");
        var nested = Path.Combine(package, "Model");
        Directory.CreateDirectory(Path.Combine(nested, "Textures"));
        File.WriteAllText(Path.Combine(nested, "sample.model3.json"),
            """{"FileReferences":{"Moc":"sample.moc3","Physics":"physics3.json","Textures":["Textures/texture.png"]}}""");
        File.WriteAllText(Path.Combine(nested, "sample.moc3"), "moc");
        File.WriteAllText(Path.Combine(nested, "physics3.json"), "{}");
        File.WriteAllText(Path.Combine(nested, "Textures", "texture.png"), "png");
        var manifest = Path.Combine(nested, "sample.model3.json");
        Check(ModelLibrary.ValidateModelPackage(package, manifest) == null, "a complete model package passes local validation");

        var importedModel = ModelLibrary.ImportModelFolder(package);
        var importedRoot = Path.GetDirectoryName(Path.GetDirectoryName(importedModel)!)!;
        try
        {
            Check(File.Exists(importedModel) && File.Exists(Path.Combine(Path.GetDirectoryName(importedModel)!, "Textures", "texture.png")),
                "model import preserves the nested model layout and its resources");
        }
        finally
        {
            var modelsRoot = Path.GetFullPath(Path.Combine(Places.Root, "models")).TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
            if (Path.GetFullPath(importedRoot).StartsWith(modelsRoot, StringComparison.OrdinalIgnoreCase))
                Directory.Delete(importedRoot, recursive: true);
        }

        var broken = Path.Combine(temp, "outside-reference.model3.json");
        File.WriteAllText(broken, """{"FileReferences":{"Moc":"../outside.moc3","Physics":"physics3.json","Textures":["texture.png"]}}""");
        File.WriteAllText(Path.Combine(temp, "outside.moc3"), "outside");
        File.WriteAllText(Path.Combine(temp, "physics3.json"), "{}");
        File.WriteAllText(Path.Combine(temp, "texture.png"), "png");
        Check(ModelLibrary.ValidateModelPackage(temp, broken)?.Contains("moc3", StringComparison.OrdinalIgnoreCase) == true,
            "model references cannot escape the imported package");

        var actions = Path.Combine(temp, "动作");
        Directory.CreateDirectory(actions);
        File.WriteAllText(Path.Combine(actions, "IDLE.motion3.json"),
            """{"Meta":{"Duration":1},"Curves":[{"Target":"Parameter","Id":"ParamA","Segments":[0,0]}]}""");
        Check(ModelLibrary.ValidateMotionFiles([Path.Combine(actions, "IDLE.motion3.json")]) == null,
            "a motion file with curves passes validation");
        var builtInMotions = Path.Combine(nested, "Animation");
        Directory.CreateDirectory(builtInMotions);
        var builtInMotion = Path.Combine(builtInMotions, "wave.motion3.json");
        File.WriteAllText(builtInMotion, "{}");
        Check(ModelLibrary.PlayableMotionName(manifest, actions, builtInMotion) == "wave" &&
            ModelLibrary.PlayableMotionName(manifest, actions, Path.Combine(actions, "IDLE.motion3.json")) == "IDLE",
            "only current model and applied library actions resolve to playable names");
        Check(ModelLibrary.PlayableMotionName(manifest, actions, Path.Combine(temp, "outside.motion3.json")) == null,
            "a motion file outside the active model and library cannot be played");
        var importedMotions = ModelLibrary.ImportMotionFolder(actions);
        var importedMotionRoot = Path.GetDirectoryName(importedMotions)!;
        try
        {
            Check(ModelLibrary.CountMotions(importedMotions) == 1 && File.Exists(Path.Combine(importedMotions, "IDLE.motion3.json")),
                "motion import installs the action file in a managed library");
        }
        finally
        {
            var motionsRoot = Path.GetFullPath(Path.Combine(Places.Root, "motions")).TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
            if (Path.GetFullPath(importedMotionRoot).StartsWith(motionsRoot, StringComparison.OrdinalIgnoreCase))
                Directory.Delete(importedMotionRoot, recursive: true);
        }

        var unsafeZip = Path.Combine(temp, "unsafe.zip");
        using (var archive = System.IO.Compression.ZipFile.Open(unsafeZip, System.IO.Compression.ZipArchiveMode.Create))
        {
            var entry = archive.CreateEntry("../outside.txt");
            using var writer = new StreamWriter(entry.Open());
            writer.Write("no");
        }
        bool rejected = false;
        try { ModelLibrary.ImportMotionZip(unsafeZip); }
        catch (InvalidDataException error) { rejected = error.Message.Contains("路径", StringComparison.Ordinal); }
        Check(rejected, "motion ZIP import rejects directory traversal");
    }
    finally { Directory.Delete(temp, recursive: true); }
}

void VerifyAppearanceSelection()
{
    Check(Shape.All.Select(item => item.Id).SequenceEqual(["small", "chibi", "full"]),
        "the panel exposes all three supported desktop pet forms");
    string root = Path.Combine(Path.GetTempPath(), "fishpet-expressions-" + Guid.NewGuid().ToString("N"));
    string firstModel = Path.Combine(root, "first", "model.model3.json");
    string secondModel = Path.Combine(root, "second", "model.model3.json");
    Directory.CreateDirectory(Path.Combine(Path.GetDirectoryName(firstModel)!, "Exp3"));
    Directory.CreateDirectory(Path.Combine(Path.GetDirectoryName(secondModel)!, "Exp3"));
    try
    {
        File.WriteAllText(Path.Combine(Path.GetDirectoryName(firstModel)!, "Exp3", "Long Coat.exp3.json"), "{}");
        File.WriteAllText(Path.Combine(Path.GetDirectoryName(firstModel)!, "Exp3", "Bright Eyes.exp3.json"), "{}");
        File.WriteAllText(Path.Combine(Path.GetDirectoryName(secondModel)!, "Exp3", "Blue Dress.exp3.json"), "{}");
        var firstAvailable = ModelLibrary.Expressions(firstModel);
        Check(firstAvailable.Select(item => item.Name).Order().SequenceEqual(["Bright Eyes", "Long Coat"]),
            "model differences are discovered from the current model Exp3 folder, including names with spaces");

        var settings = new Settings();
        settings.SetExpressions(firstModel, ["Long Coat", "Bright Eyes", "Long Coat"]);
        settings.SetExpressions(secondModel, ["Blue Dress"]);
        Check(settings.ExpressionsFor(firstModel).Order().SequenceEqual(["Bright Eyes", "Long Coat"]) &&
            settings.ExpressionsFor(secondModel).SequenceEqual(["Blue Dress"]),
            "each model keeps its own selected differences");

        bool unknownRejected = false;
        try { ModelLibrary.NormalizeExpressions(["outside-expression"], firstAvailable); }
        catch (ArgumentException error) { unknownRejected = error.Message.Contains("差分列表", StringComparison.Ordinal); }
        Check(unknownRejected, "panel selections reject expression commands not declared by the current model");
    }
    finally { Directory.Delete(root, recursive: true); }
}

void VerifyBuiltInPoses()
{
    string root = Path.Combine(Path.GetTempPath(), "fishpet-poses-" + Guid.NewGuid().ToString("N"));
    string model = Path.Combine(root, "大肥鱼.model3.json");
    string animations = Path.Combine(root, "Animation");
    Directory.CreateDirectory(animations);
    string Clip(double duration, params (string Id, double Value)[] values) =>
        JsonSerializer.Serialize(new
        {
            Meta = new { Duration = duration },
            Curves = values.Select(item => new
            {
                Target = "Parameter",
                item.Id,
                Segments = new[] { 0.0, 0.0, 0.0, duration, item.Value },
            }).ToArray(),
        });
    void Add(string name, double duration, params (string Id, double Value)[] values) =>
        File.WriteAllText(Path.Combine(animations, name + ".motion3.json"), Clip(duration, values));

    try
    {
        Add("默认手切举手", 1.133, ("Movement2", 1), ("Param56", 1), ("Param57", 0),
            ("Param59", .476), ("Param60", .86), ("Param61", .002), ("Param62", .034));
        Add("举手切默认手", 1.017, ("Movement2", 0), ("Param56", 1), ("Param57", 0),
            ("Param59", -.001), ("Param60", 0), ("Param61", .001), ("Param62", -.001));
        Add("竖手指切出来动画", 1.25, ("Movement3", 1), ("Param56", 1), ("Param57", 0));
        Add("竖手指切回默认", 1.25, ("Movement3", 0), ("Param56", 1), ("Param57", 0));
        Add("狗尾草切换出来", 1.233, ("Movement1", 1), ("Param56", 1), ("Param57", 0));
        Add("狗尾草切回默认手", 1.133, ("Movement1", 0), ("Param56", 1), ("Param57", 0));
        Add("custom-gesture", 2.4, ("CustomArmRaise", .75), ("ParamCustomTail", .42));

        var hand = ModelLibrary.Pose(model, "hand-up")!;
        Check(hand.TransitionSeconds == 1.133 && hand.HoldAfterTransition &&
            hand.Parameters["Movement1"] == 0 && hand.Parameters["Movement2"] == 1 && hand.Parameters["Movement3"] == 0,
            "the bundled hand cue adapter keeps its other movement switches off");
        Check(hand.Parameters["Param56"] == 1 && hand.Parameters["Param57"] == 0 && hand.Parameters["Param58"] == 0 &&
            hand.Parameters["Param59"] == .476 && hand.Parameters["Param60"] == .86 &&
            hand.Parameters["Param61"] == .002 && hand.Parameters["Param62"] == .034,
            "the bundled hand cue adapter reads all of its curve targets");
        var handCommand = hand.RendererCommand().Split(' ');
        var handTargets = Enumerable.Range(0, int.Parse(handCommand[3], CultureInfo.InvariantCulture))
            .ToDictionary(index => handCommand[4 + index * 2], index => double.Parse(handCommand[5 + index * 2], CultureInfo.InvariantCulture));
        Check(handCommand[0] == "pose" && handCommand[1] == "1.133" && handCommand[2] == "1" &&
            handCommand.Length == 4 + handTargets.Count * 2 && handTargets["Movement2"] == 1 &&
            handTargets["Param59"] == .476 && handTargets["Param60"] == .86,
            "the renderer receives a generic parameter map in one timed pose command");

        var generic = ModelLibrary.PoseFromMotion(Path.Combine(animations, "custom-gesture.motion3.json"), true, 1.15);
        Check(generic.TransitionSeconds == 1.15 && generic.Parameters.Count == 2 &&
            generic.Parameters["CustomArmRaise"] == .75 && generic.Parameters["ParamCustomTail"] == .42,
            "any motion's arbitrary parameter curves can become a pose");
        Check(generic.RendererCommand().Split(' ').SequenceEqual(
            ["pose", "1.15", "1", "2", "CustomArmRaise", "0.75", "ParamCustomTail", "0.42"]),
            "generic renderer commands carry dynamic parameter IDs and values");

        var finger = ModelLibrary.Pose(model, "finger-up")!;
        var grass = ModelLibrary.Pose(model, "grass-up")!;
        Check(finger.Parameters["Movement1"] == 0 && finger.Parameters["Movement2"] == 0 && finger.Parameters["Movement3"] == 1 &&
            grass.Parameters["Movement1"] == 1 && grass.Parameters["Movement2"] == 0 && grass.Parameters["Movement3"] == 0,
            "Movement3 selects the raised finger and Movement1 selects the grass pose");

        var down = ModelLibrary.Pose(model, "hand-down")!;
        Check(!down.HoldAfterTransition && down.Parameters["Movement1"] == 0 &&
            down.Parameters["Movement2"] == 0 && down.Parameters["Movement3"] == 0 &&
            down.Parameters["Param59"] == 0 && down.Parameters["Param61"] == 0 && down.Parameters["Param62"] == 0,
            "the bundled return cue clears every movement switch and near-zero residual values");
        Check(ModelLibrary.Pose(model, "missing") == null, "unknown built-in pose names are not accepted");
        bool badRequestRejected = false;
        try { ModelPose.Request("pose anything"); }
        catch (ArgumentException) { badRequestRejected = true; }
        Check(badRequestRejected, "pose requests cannot inject renderer commands");

        var setPose = Tools.Definitions.Select(tool => JsonSerializer.SerializeToElement(tool))
            .First(tool => tool.GetProperty("name").GetString() == "set_pose");
        Check(setPose.GetProperty("inputSchema").GetProperty("properties").GetProperty("motion")
                .GetProperty("type").GetString() == "string" &&
            !setPose.GetProperty("inputSchema").GetProperty("properties").GetProperty("motion").TryGetProperty("enum", out _),
            "the desktop tool accepts motion names generically instead of a fixed hand-action list");
    }
    finally { Directory.Delete(root, recursive: true); }
}

void VerifyMotionDocuments()
{
    string bundledAction = Directory.Exists(Path.Combine(Places.Root, "model"))
        ? Directory.EnumerateFiles(Path.Combine(Places.Root, "model"), "*.motion3.json", SearchOption.AllDirectories).FirstOrDefault() ?? ""
        : "";
    if (File.Exists(bundledAction))
    {
        var terminalPose = ModelLibrary.PoseFromMotion(bundledAction, holdAfterTransition: true, transitionSeconds: 1.15);
        Check(terminalPose.Parameters.Count > 0 && terminalPose.TransitionSeconds == 1.15,
            "a real bundled model action can provide a generic parameter pose");
        var bundled = MotionDraft.Load(bundledAction);
        var roundTrip = JsonNode.Parse(bundled.ToJson())!;
        Check((int)roundTrip["Meta"]!["CurveCount"]! == (int)roundTrip["Curves"]!.AsArray().Count,
            "an installed model motion can be opened and exported");
        Check((int)roundTrip["Meta"]!["TotalSegmentCount"]! == (int)JsonNode.Parse(File.ReadAllText(bundledAction))!["Meta"]!["TotalSegmentCount"]! &&
            (int)roundTrip["Meta"]!["TotalPointCount"]! == (int)JsonNode.Parse(File.ReadAllText(bundledAction))!["Meta"]!["TotalPointCount"]!,
            "opening a real model motion preserves Cubism segment and point totals");
    }

    var temp = Path.Combine(Path.GetTempPath(), "fishpet-motion-test-" + Guid.NewGuid().ToString("N"));
    Directory.CreateDirectory(temp);
    try
    {
        var path = Path.Combine(temp, "sample.motion3.json");
        File.WriteAllText(path,
            """{"Version":3,"Meta":{"Duration":3,"Fps":30,"Loop":false,"AreBeziersRestricted":false,"CurveCount":2,"TotalSegmentCount":3,"TotalPointCount":5,"UserDataCount":0,"TotalUserDataSize":0},"Curves":[{"Target":"Parameter","Id":"ParamA","Segments":[0,0,0,1,1]},{"Target":"Parameter","Id":"ParamB","Segments":[0,1,2,2,0,0,3,-1]}]}""");
        var draft = MotionDraft.Load(path);
        Check(draft.Curves.Count == 2 && !draft.Curves[0].IsDirty, "existing motion curves load without marking them changed");
        var originalLinear = draft.ToJson();
        var original = JsonNode.Parse(originalLinear)!;
        Check((int)original["Meta"]!["TotalSegmentCount"]! == 3 && (int)original["Meta"]!["TotalPointCount"]! == 5,
            "motion metadata counts the segments and points in existing actions");
        Check(original["Curves"]![0]!["Segments"]!.ToJsonString() == "[0,0,0,1,1]",
            "an untouched action curve keeps its original segment data");

        draft.Curves[0].Keyframes[1].Value = 0.5;
        draft.Curves.Add(new MotionCurve("Parameter", "ParamC", dirty: true));
        var bezier = draft.Curves[^1];
        bezier.Add(new MotionKeyframe
        {
            Time = 0, Value = 0, Interpolation = MotionInterpolation.Bezier,
            Control1Time = 0.2, Control1Value = 0.5, Control2Time = 0.8, Control2Value = 0.5,
        });
        bezier.Add(new MotionKeyframe { Time = 1, Value = 1, Interpolation = MotionInterpolation.Stepped });
        bezier.Add(new MotionKeyframe { Time = 2, Value = 0 });
        Check(draft.Validate([new ModelParameter("ParamA", -1, 0, 1)]) == null,
            "a changed motion with linear, bezier, and held values validates in parameter range");

        var updated = JsonNode.Parse(draft.ToJson())!;
        var curveSegments = updated["Curves"]![2]!["Segments"]!.AsArray();
        Check((int)curveSegments[2]! == 1 && (double)curveSegments[3]! == 0.2 &&
            (int)curveSegments[9]! == 2,
            "motion export writes bezier controls and stepped segments in Cubism order");
        Check((int)updated["Meta"]!["CurveCount"]! == 3 &&
            (int)updated["Meta"]!["TotalSegmentCount"]! == 5 &&
            (int)updated["Meta"]!["TotalPointCount"]! == 10,
            "motion export refreshes the curve, segment, and point totals");
        var roundTrip = Path.Combine(temp, "roundtrip.motion3.json");
        File.WriteAllText(roundTrip, draft.ToJson());
        var reopened = MotionDraft.Load(roundTrip);
        Check(reopened.Curves[0].Keyframes[1].Value == 0.5 &&
            reopened.Curves[2].Keyframes[0].Interpolation == MotionInterpolation.Bezier &&
            reopened.Curves[2].Keyframes[1].Interpolation == MotionInterpolation.Stepped,
            "saved motions reopen with their keyframe values and segment types");

        reopened.Curves[0].Keyframes[1].Value = 2;
        Check(reopened.Validate([new ModelParameter("ParamA", -1, 0, 1)])?.Contains("超出模型范围", StringComparison.Ordinal) == true,
            "motion values outside the model parameter range are rejected");
        reopened.Curves[0].Keyframes[1].Value = 0.5;
        reopened.Curves[0].Keyframes[1].Time = reopened.Curves[0].Keyframes[0].Time;
        Check(reopened.Validate([new ModelParameter("ParamA", -1, 0, 1)])?.Contains("不能重复", StringComparison.Ordinal) == true,
            "motion keyframes cannot share the same time");

        using var panelEdit = JsonDocument.Parse(
            """{"name":"面板动作","duration":1,"fps":30,"loop":false,"curves":[{"id":"ParamA","keyframes":[{"time":0,"value":0,"interpolation":"bezier","control1Time":0.2,"control1Value":0.3,"control2Time":0.8,"control2Value":0.7},{"time":1,"value":1,"interpolation":"linear"}]}]}""");
        var panelDraft = MotionDraft.Create();
        panelDraft.ApplyPanelChanges(panelEdit.RootElement);
        Check(panelDraft.Name == "面板动作" && panelDraft.Curves.Count == 1 &&
            panelDraft.Validate([new ModelParameter("ParamA", -1, 0, 1)]) == null,
            "DSH panel action drafts validate against the current model parameters");
        var panelJson = JsonNode.Parse(panelDraft.ToJson())!;
        Check((double)panelJson["Curves"]![0]!["Segments"]![3]! == 0.2 &&
            (int)panelJson["Curves"]![0]!["Segments"]![2]! == 1,
            "DSH panel action drafts preserve editable Bezier control points");
        var editedExisting = MotionDraft.Load(path);
        editedExisting.ApplyPanelChanges(panelEdit.RootElement);
        Check(editedExisting.Curves.Count == 1 && editedExisting.Curves[0].Id == "ParamA",
            "DSH panel action edits can remove parameter curves from an existing draft");
    }
    finally { Directory.Delete(temp, recursive: true); }
}

async Task VerifySpeechSynthesis()
{
    byte[] wave = WaveHeader();
    string referenceAudio = Path.Combine(Path.GetTempPath(), "lanxi-test", "ref.wav");
    var gptHandler = new RecordingSpeechHandler(_ => new System.Net.Http.HttpResponseMessage(System.Net.HttpStatusCode.OK)
    {
        Content = new System.Net.Http.ByteArrayContent(wave),
    });
    using var gptClient = new System.Net.Http.HttpClient(gptHandler);
    var gptSettings = new Settings
    {
        SpeechEngine = "gpt-sovits",
        SpeechEndpoint = "http://127.0.0.1:9880",
        SpeechReferenceAudio = referenceAudio,
        SpeechPromptText = "你好呀",
        SpeechPromptLanguage = "zh",
        SpeechTextLanguage = "zh",
    };
    byte[] result = await SpeechSynthesis.GenerateAsync(gptSettings, "今天过得怎么样？", gptClient);
    Check(result.AsSpan().SequenceEqual(wave), "GPT-SoVITS WAV is returned for desktop playback");
    Check(gptHandler.Method == "GET" && gptHandler.Path == "/tts" &&
        gptHandler.Query.Contains(Uri.EscapeDataString("今天过得怎么样？"), StringComparison.Ordinal) &&
        gptHandler.Query.Contains(Uri.EscapeDataString(referenceAudio), StringComparison.Ordinal) &&
        gptHandler.Query.Contains("media_type=wav", StringComparison.Ordinal) &&
        gptHandler.Query.Contains("text_split_method=cut0", StringComparison.Ordinal) &&
        gptHandler.Query.Contains("batch_size=1", StringComparison.Ordinal) &&
        gptHandler.Query.Contains("streaming_mode=false", StringComparison.Ordinal),
        "GPT-SoVITS requests the official query-style /tts WAV interface");

    string testEndpoint = "http://127.0.0.1:1/weight-test-" + Guid.NewGuid().ToString("N");
    var weightHandler = new RecordingSpeechHandler(_ => new System.Net.Http.HttpResponseMessage(System.Net.HttpStatusCode.OK)
    {
        Content = new System.Net.Http.ByteArrayContent(wave),
    });
    using var weightClient = new System.Net.Http.HttpClient(weightHandler);
    var weightedSettings = new Settings
    {
        SpeechEngine = "gpt-sovits",
        SpeechEndpoint = testEndpoint,
        SpeechReferenceAudio = "/mnt/d/lanxi/ref.wav",
        SpeechPromptText = "你好呀",
        SpeechGptWeightsPath = "/mnt/d/lanxi/model/gpt.ckpt",
        SpeechSovitsWeightsPath = "/mnt/d/lanxi/model/sovits.pth",
    };
    await SpeechSynthesis.GenerateAsync(weightedSettings, "第一次", weightClient);
    Check(weightHandler.Requests.Count == 3 &&
        weightHandler.Requests[0].Contains("/set_gpt_weights?", StringComparison.Ordinal) &&
        weightHandler.Requests[0].Contains(Uri.EscapeDataString(weightedSettings.SpeechGptWeightsPath), StringComparison.Ordinal) &&
        weightHandler.Requests[1].Contains("/set_sovits_weights?", StringComparison.Ordinal) &&
        weightHandler.Requests[1].Contains(Uri.EscapeDataString(weightedSettings.SpeechSovitsWeightsPath), StringComparison.Ordinal) &&
        weightHandler.Requests[2].Contains("/tts?", StringComparison.Ordinal),
        "imported GPT and SoVITS weights are selected through the provider API before synthesis");
    await SpeechSynthesis.GenerateAsync(weightedSettings, "第二次", weightClient);
    Check(weightHandler.Requests.Count == 4 && weightHandler.Requests[^1].Contains("/tts?", StringComparison.Ordinal),
        "unchanged GPT-SoVITS weights are not reloaded for every sentence");

    var compatibleHandler = new RecordingSpeechHandler(_ => new System.Net.Http.HttpResponseMessage(System.Net.HttpStatusCode.OK)
    {
        Content = new System.Net.Http.ByteArrayContent(wave),
    });
    using var compatibleClient = new System.Net.Http.HttpClient(compatibleHandler);
    var compatibleSettings = new Settings
    {
        SpeechEngine = "openai-audio",
        SpeechEndpoint = "http://127.0.0.1:8000/v1/audio/speech",
        SpeechModel = "cosyvoice-local",
        SpeechVoice = "lanxi",
        SpeechApiKey = "test-token",
    };
    await SpeechSynthesis.GenerateAsync(compatibleSettings, "你好", compatibleClient);
    using var request = System.Text.Json.JsonDocument.Parse(compatibleHandler.Body!);
    Check(compatibleHandler.Method == "POST" && compatibleHandler.Path == "/v1/audio/speech" &&
        compatibleHandler.Authorization == "Bearer test-token" &&
        request.RootElement.GetProperty("model").GetString() == "cosyvoice-local" &&
        request.RootElement.GetProperty("voice").GetString() == "lanxi" &&
        request.RootElement.GetProperty("response_format").GetString() == "wav",
        "CosyVoice-compatible speech requests ask for WAV and keep the API key in the authorization header");

    var customHandler = new RecordingSpeechHandler(_ => new System.Net.Http.HttpResponseMessage(System.Net.HttpStatusCode.OK)
    {
        Content = new System.Net.Http.ByteArrayContent(wave),
    });
    using var customClient = new System.Net.Http.HttpClient(customHandler);
    var customSettings = new Settings
    {
        SpeechEngine = "custom-http",
        SpeechEndpoint = "http://127.0.0.1:8000",
        SpeechApiPath = "/inference_zero_shot",
        SpeechModel = "cosyvoice-custom",
        SpeechReferenceAudio = "/mnt/d/lanxi/ref.wav",
        SpeechPromptText = "参考句",
        SpeechRequestTemplate = """{"tts_text":"{{text}}","model":"{{model}}","prompt_wav":"{{reference_audio}}","prompt_text":"{{prompt_text}}"}""",
    };
    await SpeechSynthesis.GenerateAsync(customSettings, "自定义接口", customClient);
    using var customRequest = System.Text.Json.JsonDocument.Parse(customHandler.Body!);
    Check(customHandler.Method == "POST" && customHandler.Path == "/inference_zero_shot" &&
        customRequest.RootElement.GetProperty("tts_text").GetString() == "自定义接口" &&
        customRequest.RootElement.GetProperty("model").GetString() == "cosyvoice-custom" &&
        customRequest.RootElement.GetProperty("prompt_wav").GetString() == "/mnt/d/lanxi/ref.wav" &&
        customRequest.RootElement.GetProperty("prompt_text").GetString() == "参考句",
        "custom provider templates map text, model and prompt fields to a native inference API");

    var badHandler = new RecordingSpeechHandler(_ => new System.Net.Http.HttpResponseMessage(System.Net.HttpStatusCode.OK)
    {
        Content = new System.Net.Http.ByteArrayContent([1, 2, 3]),
    });
    using var badClient = new System.Net.Http.HttpClient(badHandler);
    bool invalidWaveRejected = false;
    try { await SpeechSynthesis.GenerateAsync(compatibleSettings, "你好", badClient); }
    catch (InvalidDataException error) { invalidWaveRejected = error.Message.Contains("WAV", StringComparison.Ordinal); }
    Check(invalidWaveRejected, "a provider response that is not WAV is rejected");

    bool endpointCredentialsRejected = false;
    try
    {
        await SpeechSynthesis.GenerateAsync(new Settings
        {
            SpeechEngine = "openai-audio", SpeechEndpoint = "http://user:pass@127.0.0.1:8000",
        }, "你好", compatibleClient);
    }
    catch (InvalidOperationException error) { endpointCredentialsRejected = error.Message.Contains("HTTP/HTTPS", StringComparison.Ordinal); }
    Check(endpointCredentialsRejected, "credentials are not accepted inside URLs");
}

void VerifyVoiceLibrary()
{
    string temp = Path.Combine(Path.GetTempPath(), "fishpet-voice-library-test-" + Guid.NewGuid().ToString("N"));
    Directory.CreateDirectory(temp);
    string importedRoot = VoiceLibrary.RootPath;
    var owned = new List<string>();
    try
    {
        string waveFile = Path.Combine(temp, "reference.wav");
        File.WriteAllBytes(waveFile, WaveHeader());
        string importedWave = VoiceLibrary.ImportFile(waveFile, referenceAudio: true);
        owned.Add(Path.GetDirectoryName(importedWave)!);
        Check(File.Exists(importedWave) && VoiceLibrary.IsWave(importedWave), "reference WAV is copied into the managed voice library");
        bool badAudioRejected = false;
        string badFile = Path.Combine(temp, "not-a-wave.wav");
        File.WriteAllText(badFile, "not audio");
        try { VoiceLibrary.ImportFile(badFile, referenceAudio: true); }
        catch (InvalidDataException) { badAudioRejected = true; }
        Check(badAudioRejected, "reference audio import checks for a WAV header");

        string modelFolder = Path.Combine(temp, "cosy-model");
        Directory.CreateDirectory(Path.Combine(modelFolder, "weights"));
        File.WriteAllText(Path.Combine(modelFolder, "config.json"), "{}");
        File.WriteAllText(Path.Combine(modelFolder, "weights", "model.safetensors"), "weight");
        string importedFolder = VoiceLibrary.ImportFolder(modelFolder);
        owned.Add(importedFolder);
        Check(File.Exists(Path.Combine(importedFolder, "config.json")) &&
            File.Exists(Path.Combine(importedFolder, "weights", "model.safetensors")),
            "model folder import preserves nested files");

        string zip = Path.Combine(temp, "cosy-model.zip");
        using (var archive = System.IO.Compression.ZipFile.Open(zip, System.IO.Compression.ZipArchiveMode.Create))
        {
            var entry = archive.CreateEntry("nested/model.bin");
            using var writer = new StreamWriter(entry.Open());
            writer.Write("weights");
        }
        string importedZip = VoiceLibrary.ImportZip(zip);
        owned.Add(importedZip);
        Check(File.Exists(Path.Combine(importedZip, "nested", "model.bin")), "model ZIP import safely extracts nested files");

        string unsafeZip = Path.Combine(temp, "unsafe.zip");
        using (var archive = System.IO.Compression.ZipFile.Open(unsafeZip, System.IO.Compression.ZipArchiveMode.Create))
        {
            var entry = archive.CreateEntry("../outside.txt");
            using var writer = new StreamWriter(entry.Open());
            writer.Write("no");
        }
        bool traversalRejected = false;
        try { VoiceLibrary.ImportZip(unsafeZip); }
        catch (InvalidDataException error) { traversalRejected = error.Message.Contains("路径", StringComparison.Ordinal); }
        Check(traversalRejected, "voice model ZIP import rejects directory traversal");
    }
    finally
    {
        string root = Path.GetFullPath(importedRoot).TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
        foreach (string folder in owned)
        {
            string full = Path.GetFullPath(folder);
            if (full.StartsWith(root, StringComparison.OrdinalIgnoreCase) && Directory.Exists(full))
                Directory.Delete(full, recursive: true);
        }
        Directory.Delete(temp, recursive: true);
    }
}

static byte[] WaveHeader()
{
    byte[] bytes = new byte[12];
    "RIFF"u8.CopyTo(bytes);
    "WAVE"u8.CopyTo(bytes.AsSpan(8));
    return bytes;
}

sealed class RecordingSpeechHandler(Func<System.Net.Http.HttpRequestMessage, System.Net.Http.HttpResponseMessage> respond)
    : System.Net.Http.HttpMessageHandler
{
    public string Method { get; private set; } = "";
    public string Path { get; private set; } = "";
    public string Query { get; private set; } = "";
    public string? Authorization { get; private set; }
    public string? Body { get; private set; }
    public List<string> Requests { get; } = [];

    protected override async Task<System.Net.Http.HttpResponseMessage> SendAsync(
        System.Net.Http.HttpRequestMessage request, CancellationToken cancellationToken)
    {
        Method = request.Method.Method;
        Path = request.RequestUri!.AbsolutePath;
        Query = request.RequestUri.Query;
        Authorization = request.Headers.Authorization?.ToString();
        Requests.Add(request.RequestUri.ToString());
        Body = request.Content == null ? null : await request.Content.ReadAsStringAsync(cancellationToken);
        return respond(request);
    }
}

# 桌面 Live2D 身体

Live2D 桌宠现在是“鱼的身体”的内置显示模块。DSH 仍只加载 `dsh-lanxi-body`，不需要另配 FishPet MCP；桌面动作工具会以 `lanxi_fishpet_` 开头，避免和其他插件重名。

桌宠只读取身体插件实际写出的 `state.json` 和情绪插件的状态文件。身体状态使用 `body.bands` 当前已有的档位；桌宠不会按自己的一套阈值重算，也不会写回身体或情绪文件。说话、被拖动时，状态表情会让开；情绪档位优先于身体档位。数据缺失、读坏或字段不完整时，当作暂无状态，回到普通待机。

第一次使用要在这个目录放好两样东西：

- 按 [下载SDK.md](sdk/下载SDK.md) 的说明，从 Live2D 官方网站下载 SDK，解压到 `desktop/sdk/`。
- 按 [获取模型.md](model/获取模型.md) 的说明，从模型作者那里获取模型，解压到 `desktop/model/`。

`desktop\bin\FishPet.exe` 和 `desktop\renderer\build\Release\l2d-render.exe` 是本机编译产物，不会随源码提交。构建脚本有三个入口：

```powershell
# 只检查依赖，不编译
powershell -NoProfile -ExecutionPolicy Bypass -File .\desktop\setup.ps1 -Check

# 只编译渲染器和桌宠，不运行隔离测试
powershell -NoProfile -ExecutionPolicy Bypass -File .\desktop\setup.ps1 -BuildOnly

# 检查依赖、编译并运行桌宠逻辑测试
powershell -NoProfile -ExecutionPolicy Bypass -File .\desktop\setup.ps1
```

完整构建会发布 `FishPet.exe` 并运行桌宠逻辑测试；三种方式都不会启动桌宠窗口或创建 `api.json`。

DSH 的 `dsh-lanxi-body` 插件目录需要指向这个仓库。重载对应的 DSH profile 后，在已授权工作区加载插件时，插件默认会比较桌宠源码和两个构建产物的修改时间；发现源码更新或产物缺失时，先让旧桌宠退出，再用 `-BuildOnly` 编译，之后启动并注册 `lanxi_fishpet_` 转接工具。自动构建默认最多等 600 秒，可在插件配置中设 `fishpetBuildTimeoutMs`；设 `fishpetAutoBuild: false` 会关闭这项检查。构建失败或工具链缺失时，身体插件仍会继续工作；如果旧桌宠可用，会继续尝试启动旧版本。自动构建只在插件加载时检查，不会监视文件或在运行期间替换程序。

桌宠第一次启动时，`HttpApi` 会在 `desktop\api.json` 写入监听地址、端口和随机口令；文件不在 `desktop\bin`，也不会由构建脚本生成。后续启动会复用其中的端口和口令。

桌宠启动失败和成功就绪信息会追加到身体插件数据目录的 `fishpet.log`；日志超过 128 KB 时会保留尾部。启动等待默认最多 180 秒，可在插件配置中设 `fishpetStartTimeoutMs` 调整。插件启动桌宠时会传入自身 PID；DSH 进程退出后，桌宠会在五秒宽限后自行关闭。健康接口会报告实际读取的 `state.json` 路径，若与当前数据目录不同，插件会拒绝复用该实例。

DSH 内置“鱼的身体”设置页的“模型与大小”页签可以导入、切换模型，选择小只、Q 版或全身形态，调节显示大小到 25%–300%，并开关当前模型自带的差分和表情。开关名称从当前模型 `Exp3\*.exp3.json` 的文件名读取，切换模型后自动刷新；每个模型的选择分别保存，切回原模型时会恢复。面板不会把模型限定成大肥鱼，也不会修改模型文件。旧版桌宠保存的内置衣物设置只会迁移到原大肥鱼模型。在“动作库与编辑”页选择已经应用的模型或动作库里的动作，点“播放选中动作”就能在桌面预览；点“载入编辑”可以把它作为底稿修改。也可以新建动作。编辑器用“第几秒”和“部位状态数值”来安排关键帧，两帧之间会自动过渡；帧率、过渡方式和曲线控制点放在“进阶设置”里。保存前会用 Live2D 渲染器检查；通过后写入插件自己的 `desktop\motions\` 动作库并应用到桌面。动作库保存在 `desktop\motions\`，不会纳入 Git；新克隆下来的仓库动作列表为空，需要自己新建动作或导入附加动作库。模型自带文件和导入来源不会被直接修改。编辑器读取当前模型的参数 ID 和允许范围，因此需要先完成一次正式构建，让渲染器可用。桌宠窗口右键菜单仍保留模型与大小的基础设置。

DSH 面板“语音设置”页可以导入语音模型 ZIP、单个权重文件和 GPT-SoVITS 参考 WAV。桌宠窗口右键菜单中的“模型与动作设置”仍可用于本机设置。资源默认复制到 `D:\LanxiBody\voice-models\`；没有 D 盘时使用 `desktop\voice-models\`。单次导入最多 32 GB；ZIP 会拒绝越界路径和符号链接。导入只负责管理文件，不会执行文件或安装 Python/CUDA 推理环境。

语音由独立推理服务生成，桌宠负责发送文字、接收 WAV 并播放，同时按音量驱动口型。选 GPT-SoVITS API 时，客户端使用 `GET /tts`，传入文字、语言、参考音频路径和参考文本；填写 GPT / SoVITS 权重路径时，会在首次合成时请求 `/set_gpt_weights`、`/set_sovits_weights`。权重和参考音频路径必须是推理服务自己能读取的路径；服务运行在 WSL 或另一台机器时，需要在 GUI 里填对应的服务端路径。选 CosyVoice 时，可连接兼容 OpenAI 的 `POST /v1/audio/speech` 接口并要求 WAV。没有兼容接口时，可选“自定义 HTTP JSON”，按服务文档填写请求路径和 JSON 模板；自定义接口也须直接返回 WAV 字节。

语音默认关闭。填好引擎、HTTP/HTTPS 服务地址及所需模型/音色参数后点“保存语音设置”，再点“试说一句”验证连接和播放。启用后，每次 `say` 会自动合成当前气泡的 WAV；工具传入 `audio` 时仍优先播放指定的本机 WAV。服务暂不可用或返回非 WAV 时，桌宠会照常显示文字，并在工具结果里提醒本次语音生成未成功。API 口令只保存在被 Git 忽略的 `desktop\settings.json`，不会写入日志；生成 WAV 保存在 `desktop\cache\voice\`，超过一天的缓存会清理。

HTTP 接口只绑定 `127.0.0.1`，默认端口为 `39555`。端口被占用时，会从已有端口或默认端口开始逐个尝试，最多再往后找 20 个端口，并把实际端口写入 `api.json`。我检查时旧版 `D:\大肥鱼插件\bin\FishPet.exe` 正占用 `39555`；若重载时它仍在运行，新版会使用 `39556`。新旧程序的单实例锁、命名管道和设置文件按各自安装目录区分，因此不会接管旧窗口或复用旧 MCP 连接；并行运行会出现两只桌宠窗口。建议测试新版前先从旧插件退出 `FishPet.Mcp.exe` 并关闭旧桌宠，再重载 DSH。

最小操作顺序：

1. 退出旧 FishPet MCP 并关闭旧桌宠，避免两个窗口同时显示。
2. 确认 SDK 和模型分别在 `desktop\sdk\`、`desktop\model\`，且 SDK 内有 `Core\include\Live2DCubismCore.h`、模型内有 `大肥鱼.model3.json`。
3. 在仓库根目录运行上面的 `setup.ps1 -Check`；通过后运行不带参数的 `setup.ps1`。
4. 确认生成 `desktop\bin\FishPet.exe` 和 `desktop\renderer\build\Release\l2d-render.exe`。
5. 确认 DSH 中 `dsh-lanxi-body` 指向此仓库，然后重载对应 profile；在已授权工作区加载插件后，新桌宠会自动启动。
6. 首次启动后检查 `desktop\api.json` 已生成；它记录实际端口和本机口令，勿提交或分享。用户负责 DSH 重载及现场验收。

本机模型、SDK、`desktop/bin/`、渲染器构建目录、设置文件、`api.json` 和密钥都不会进入 Git。HTTP 控制接口只监听本机回环地址；口令留在被忽略的 `desktop/api.json`，不传给 GUI、提示或日志。

动作页提供通用的“应用选中动作的终点姿势”：从当前模型或附加动作库选一个动作后，只读取它的参数曲线终点，通过单条 `pose` 命令平滑过渡，不会重播整段动作。不同模型用自己的参数 ID 和动作文件；源文件保持原样不改。

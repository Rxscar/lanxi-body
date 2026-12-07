# ASTRbot 陪伴插件机制参考

检查对象：`menglimi/astrbot_plugin_private_companion`，README 声明版本 7.4.0；以下代码链接固定到检查时的 `main` 提交 `2530f2c02de4fdc8d79cf2dd18970db393916076`。这是第三方 AstrBot 插件，不是 AstrBot 核心自带的陪伴功能。

## 对澜汐需求有用的机制

- **生活计划与完成记录分开。** README 把“今日节目单”和角色状态作为连续生活的一部分；日程规划代码的任务说明明确写着“计划不是完成记录”。这能避免把打算看书、看片直接记成已经做过。来源：[README](https://github.com/menglimi/astrbot_plugin_private_companion/blob/2530f2c02de4fdc8d79cf2dd18970db393916076/README.md)、[planning.py](https://github.com/menglimi/astrbot_plugin_private_companion/blob/2530f2c02de4fdc8d79cf2dd18970db393916076/companion_v2/agenda/planning.py)。
- **用活动记录支撑身体状态。** 角色生活层把活动保存为带状态的记录；身体时钟从已完成或进行中的阅读活动、睡眠记录和近期交流推导负荷与睡眠状态，而不是靠每天人工改一组数。来源：[body_clock.py](https://github.com/menglimi/astrbot_plugin_private_companion/blob/2530f2c02de4fdc8d79cf2dd18970db393916076/companion_v2/role_work/life/body_clock.py)、[physiology.py](https://github.com/menglimi/astrbot_plugin_private_companion/blob/2530f2c02de4fdc8d79cf2dd18970db393916076/companion_v2/role_work/life/physiology.py)。
- **私有日记与个人作品。** README 将日记、梦境、独立作品和便签列为角色自己的内容能力，和用户对话记录分开。适合借鉴“生活条目可独立留下、以后能接着想”的方向。来源：[README 的 Content 与数据隔离说明](https://github.com/menglimi/astrbot_plugin_private_companion/blob/2530f2c02de4fdc8d79cf2dd18970db393916076/README.md)。

## 对 DSH 的取舍

建议借鉴活动记录和“计划不等于完成”，活动名称由澜汐自由决定，不预设活动清单；记录开始/结束或中断、简短感受及未完内容。状态仍从本插件现有时间戳按读取时计算，因此进程关闭或用户不在时也跨日推进；不需要每天定时写入重复快照。

不要照搬 ASTRbot 的睡眠压力、睡眠债、睡眠时段随机化、健康负荷算法或整套节目单编排。澜汐已定的身体模型更简单：能量只看昼夜曲线与距上次休息时间，饿和闷按各自事件时间自然增长；ASTRbot 的复杂生理体系与既定模型不一致。

适合继续参考的其他小机制是“活动中 / 已完成 / 中断”的清楚区分，以及把未完成念头留到以后；若要低频自主行动，则沿用 DSH-fish 的清醒时段、新事门槛、热窗和不打断规则，不引入 ASTRbot 的平台投递、账户授权或后台任务框架。

## 进一步值得考虑的机制（2026-12-01）

- **排除日记／作品区与梦境记录。** 用户确认已有足够的日记功能；澜汐目前也不会做梦，因此不新增重复的日记／作品模块，也不记录或推测梦境。
- **暂不采用：活动推算工作负荷和睡眠压力。** ASTRbot 会按阅读时长和近期交流推算工作负荷，再影响睡眠压力（[body_clock.py L91–L138](https://github.com/menglimi/astrbot_plugin_private_companion/blob/2530f2c02de4fdc8d79cf2dd18970db393916076/companion_v2/role_work/life/body_clock.py#L91-L138)、[physiology.py L33–L75](https://github.com/menglimi/astrbot_plugin_private_companion/blob/2530f2c02de4fdc8d79cf2dd18970db393916076/companion_v2/role_work/life/physiology.py#L33-L75)）。这会和澜汐已经定好的能量公式冲突：只看昼夜曲线与距上次休息的时间。
- **低优先级：活动历史翻页／按日期回看。** ASTRbot 的生活档案接口用游标分页返回活动及阅读、睡眠记录（[management.py L137–L196](https://github.com/menglimi/astrbot_plugin_private_companion/blob/2530f2c02de4fdc8d79cf2dd18970db393916076/companion_v2/role_work/life/management.py#L137-L196)、[L254–L265](https://github.com/menglimi/astrbot_plugin_private_companion/blob/2530f2c02de4fdc8d79cf2dd18970db393916076/companion_v2/role_work/life/management.py#L254-L265)）；鱼的身体面板目前只展示最近 20 条（`client.js`）。等记录多到不好找时再加，当前不急。
- **无需重复开发：** 自由活动名称、活动开始／完成／中断、计划不等于完成、未完事项续接，当前插件已经具备；固定节目单不符合澜汐“想做什么由她自己决定”的要求。

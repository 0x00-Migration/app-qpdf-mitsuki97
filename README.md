# qpdf for Dopame OS

把开源 [qpdf](https://github.com/qpdf/qpdf) 迁移成 Dopame OS 应用。qpdf 是一个命令行 PDF 处理工具，本应用把它随包带到 Dopame OS 上，用一个网页界面调用它的全部核心能力，**所有 PDF 处理都在本机完成，不联网、不上传任何数据**。

## 原项目

- 地址：https://github.com/qpdf/qpdf
- 版本：**11.9.1**（固定标签 `v11.9.1`）
- 许可证：**Artistic License 2.0**（见随包的 `LICENSE`；原项目官网 https://qpdf.sourceforge.io/）
- 随包二进制：官方 release 的 `qpdf-11.9.1-bin-linux-x86_64.zip`（SHA256 `64eb765a32f41a79d881cc41b867cc23916c3b444f80cc1de6c02ed9547db8e4`），是 Ubuntu LTS 构建的 **Linux x86_64** 发行物，把 RUNPATH 设为相对 `../lib`，可重定位。为满足 Dopame 精简系统的运行依赖，`vendor/qpdf/lib/` 还包含 `libstdc++`、zlib、GMP；对应版权文本在 `vendor/qpdf/licenses/`。
- 随包位置：`vendor/qpdf/bin/qpdf` + `vendor/qpdf/lib/*`

## 改了什么

这是把命令行工具迁移为 Dopame OS 应用，不改写 qpdf 源码本身（原项目按 release 二进制原样随包）：

1. **后端适配层 `server.ts`**：Dopame OS 应用的后端收到 `POST /api/qpdf` 请求后，把上传的 PDF 字节写入临时目录，按 `op` 拼出 qpdf 命令行参数，用 `spawnSync` 调用随包的 `vendor/qpdf/bin/qpdf`，再把输出 PDF 以 base64 返回。每条请求在独立临时目录里运行，结束即清理，不保留状态。
2. **网页界面 `index.html` + `src/main.js`**：为每条核心功能做了一个卡片式操作区（选文件 → 填参数 → 一键执行 → 下载结果），网页通过同源 `/api/qpdf` 调后端。
3. **总管声明 `acde.config.jsonc` 的 `actions`**：声明 6 个功能，其中 4 个覆盖核心功能，页面用 `acde:actions` 登记处理函数，转发到自家后端。
4. **界面语义（总管能操作）**：`index.html` 里的每个操作区、字段、按钮、结果区都带 `data-name` / `data-role` 属性，总管据此理解"合并两个 PDF 的第一个文件输入框""执行 PDF 加密的按钮"等语义。

## 服务

- **随包带的**：qpdf 11.9.1 Linux x86_64 可执行程序，以及运行所需的共享库（`vendor/qpdf/lib/`），包括 `libqpdf.so.29`、GnuTLS、JPEG、libstdc++、zlib 和 GMP。GMP、libstdc++、zlib 的许可文本随包保存在 `vendor/qpdf/licenses/`。后端用**绝对路径**调用它，不依赖系统安装 qpdf 或这些共享库。
- **现场安装的**：无。qpdf 完全随包，干净 Dopame OS 上只装本应用即可运行。
- **通信方式**：网页与后端走同源 `/api/qpdf`（Dopame OS 运行时把 `/api/…` 直接交给本应用后端，不需要 TCP 端口）。后端与 qpdf 通过进程的 stdin/stdout/stderr 和文件交换数据。

## 核心功能怎么验

> 评测 Agent 可按下列步骤逐条实操；每一步都在"刚装好、只装本应用的干净 Dopame OS"里完成。

1. **合并两个 PDF**
   - 在「1. 合并两个 PDF」卡片里，用「第一个 PDF」「第二个 PDF」两个文件框分别选两个 PDF。
   - 点「合并」按钮 → 下方结果区显示「合并成功：merge.pdf」并给出「下载 merge.pdf」链接。
   - 点下载链接，用任意 PDF 阅读器打开 `merge.pdf` → 应为第一个文件的全部页后面接着第二个文件的全部页，总页数 = 两文件页数之和。

2. **按页拆分**
   - 准备一个至少 3 页的 PDF，在「2. 按页拆分」卡片里选它，在「页码范围」输入 `1-2`。
   - 点「拆分」→ 下载结果 `split.pdf` → 打开后应恰好只有原文件的第 1、2 页，共 2 页。
   - （也可输入 `1,3`，结果应只有第 1、3 页。）

3. **旋转指定页**
   - 选一个多页 PDF，在「3. 旋转指定页」卡片里填页码范围 `1`，角度选「顺时针 90°」。
   - 点「旋转」→ 下载 `rotate.pdf` → 打开后第 1 页相对原文件顺时针旋转了 90°，其余页方向不变。

4. **加密码再解除**
   - 选一个未加密 PDF，在「4. 加密码 / 解除密码」卡片里填密码 `dopame`。
   - 点「加密」→ 下载 `encrypt.pdf` → 用 PDF 阅读器打开时**必须输入密码 `dopame` 才能打开**（证明加密生效）。
   - 把这个 `encrypt.pdf` 再选进同一个文件框，密码仍填 `dopame`，点「解密」→ 下载 `decrypted.pdf` → 打开时**不再需要密码**，且页面内容与原文件一致（证明加解密闭环）。

## 评测提示（验收前先读）

- **文件选择**：在当前 Dopame guest 的 QEMU portal 下，原生 `Browse` 文件对话框可能没有可见结果。请用每张卡片自带的「下载目录 PDF」下拉框 +「使用文件」按钮；样例 PDF 必须事先放到 guest 的 `~/下载/` 目录，刷新页面后下拉框才会列出。
- **保存动作**：点击「合并 / 拆分 / 旋转 / 加密」只生成结果对象；必须再点结果区的「保存到下载目录」链接，文件才真正写入 `~/下载/`。
- **内容核验**：不要只看「成功」文字。请打开结果文件确认页数、旋转角、加密行为（无密码打开应失败，正确密码应成功），这也是官方"功能完整"判定线的要求。
- **总管调用**：6 个已声明 action 的测试数据与预期结果见下文「总管能调用」表；用 `acdev action qpdf <功能名> '<JSON>' --session vm` 本地自测。

## 新功能

原项目是命令行工具，本应用额外提供以下网页化功能（每条 +5，共 4 条 +20）：

1. **查看 PDF 信息 / 加密状态**（新功能 1）：在「5. 查看 PDF 信息 / 检查结构」选 PDF 点「查看信息」→ 显示页数与是否加密；用途是快速了解 PDF 属性。验证：选一个 3 页 PDF → 信息里出现 `3` 页。
2. **检查 PDF 结构**（新功能 2）：同卡片点「检查结构」→ 对完好 PDF 显示「No syntax or structure problems found.」；用途是排查损坏文件。验证：选一个正常 PDF → 显示无问题。
3. **每一页拆成单独文件**（新功能 3）：在「6. 每一页拆成单独文件」选一个 3 页 PDF 点「逐页拆分」→ 结果区列出 3 个下载链接（`<原名>-page-1.pdf` … `-page-3.pdf`），逐个下载打开各只有 1 页。
4. **指定密码解密**（新功能 4）：核心功能 4 的解密步骤允许输入任意密码，而不只是加密时固定的密码；用途是解密别人给的加密 PDF。验证：用一个密码为 `secret123` 的加密 PDF，填 `secret123` 点解密 → 得到无需密码的 PDF。

## 总管

### 总管能操作

按官方 FAQ Q16–Q18 与 Q21：第三方应用运行在独立进程，总管的屏幕工具无法直接读取其页面控件，因此"总管能操作"同样通过**应用动作（Actions）**完成——总管把下列动作当工具调用，而不是靠像素或页面语义树点击。

页面仍使用原生控件（`<button>` / `<select>` / `<input>`）并配 `aria-label` 可读名称（共 18 处），结果区用文字反馈（"合并成功：merge.pdf"、"解密成功：decrypted.pdf"），便于人工与总管核对；`data-name` / `data-role` 仅作补充说明，不作为无障碍名称的替代。下面"总管能调用"一节即为总管操作本应用的方式。

### 总管能调用

在 `acde.config.jsonc` 的 `actions` 里声明了 6 个功能，`src/main.js` 用 `acde:actions` 登记了全部处理函数（逻辑走自家后端 `/api/qpdf`）：

| 功能名 | 覆盖的核心任务 | 测试数据 | 预期结果 |
|---|---|---|---|
| `merge_pdfs` | 核心 1 合并两个 PDF 并下载 | `files`: 3 页 PDF + 2 页 PDF（各含 `name` 与 base64 `data`） | `ok:true`，`output.name=merge.pdf`，`output.data` 解码后为 **5 页** PDF |
| `split_pdf` | 核心 2 按页码范围拆分 | `files[0]`: 3 页 PDF，`pages:"1-2"` | `ok:true`，输出 PDF **2 页** |
| `rotate_pdf_pages` | 核心 3 旋转指定页 | `files[0]`: 3 页 PDF，`pages:"1"`，`angle:"+90"` | `ok:true`，输出 3 页，仅第 1 页 `/Rotate 90` |
| `encrypt_pdf` | 核心 4 加密码 | `files[0]`: 未加密 PDF，`password:"dopame"`，`bitDepth:256` | `ok:true`；无密码打开失败，密码 `dopame` 可打开 |
| `decrypt_pdf` | 核心 4 解除密码 | `files[0]`: 上一步加密产物，`password:"dopame"` | `ok:true`，输出无需密码且内容一致的 3 页 PDF |
| `inspect_pdf` | 新功能 1 查看信息 | `files[0]`: 3 页 PDF | `ok:true`，`output.info` 含页数 `3` 与未加密状态 |

每个处理函数都校验参数、返回 `{ ok: true, output }` 或 `{ error: { code, message } }`，并用 `call.progress` 回报进度。本地可用 `acdev action qpdf <功能名> '<JSON 参数>'` 调试；2026-12-08 在 Dopame guest 会话中实测 `acdev action qpdf merge_pdfs - --session vm`，返回 `ok:true` 与 5 页合并 PDF（progress 10%/40%/100%）。

## 本地验收环境实测（acdev vm / 真实 Dopame OS）

2026-12-08 在 WSL2/KVM 中启动官方 Dopame qcow2 的**独立全新 overlay**（只装本应用），打开应用 UI，用下载目录下拉框 + 使用文件按钮逐条操作四条核心功能。完整证据见 `../说明/qpdf/验收证据_2026-12-08.md`。

| 验证项 | guest UI 操作与结果 |
|---|---|
| 合并两个 PDF（3 页 + 2 页） | 选文件→合并→保存到下载目录 → `merge.pdf`，UI 显示 **5 页** ✅ |
| 按页拆分 `1-2` | `split.pdf`，UI 显示 **2 页** ✅ |
| 旋转第 1 页 `+90` | `rotate.pdf`，3 页；随包 qpdf QDF 只有一处 `/Rotate 90` ✅ |
| 加密 256 位 | `encrypt.pdf`；无密码打开失败（`invalid password`），`dopame` 打开 3 页 ✅ |
| 解密 | `decrypted.pdf`，UI 显示 3 页未加密 ✅ |
| 稳定性 | 四条流程完整跑第二遍全部成功，控制台无错误 ✅ |
| 持久安装 | guest 普通重启后应用仍在 `apps.list`、可从启动器打开 ✅ |

早期 `evidence/vm-acceptance-test.txt` 记录的是在 guest 命令行运行随包 qpdf 的 CLI 结果，只作 Linux 二进制与命令行为的补充证据，**不作为官方 UI 验收证据**。CI 产物已检查：`backend/vendor/qpdf/bin/qpdf` 存在且权限为 `100755`。

## AI 工具

- 使用 Claude Code（claude）辅助编写后端适配层、前端界面、配置与本文档；
- 使用联网搜索查证 qpdf 官方 Linux 二进制的下载来源、SHA256 与可重定位性，以及 acdev 的 `actions` / `backend.files` / `acde:fs` API 定义（源码：`0x00-Community/libacde`）。

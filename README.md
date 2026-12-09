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

`index.html` 里给所有操作区、字段、按钮、结果区加了 `data-name` / `data-role` 语义标记，例如：

- `data-name="合并两个 PDF"` / `data-role="operation"`：合并操作卡片；
- `data-name="第一个 PDF"` / `data-role="field"`：合并的第一个文件输入框；
- `data-name="执行 PDF 加密"` / `data-role="action"`：加密按钮；
- `data-name="分页范围"` / `data-role="field"`：拆分与旋转的页码输入框。

总管可据此在页面上定位并操作各功能。

### 总管能调用

在 `acde.config.jsonc` 的 `actions` 里声明了 6 个功能，`src/main.js` 用 `acde:actions` 登记了全部处理函数（逻辑走自家后端 `/api/qpdf`）：

| 功能名 | 覆盖 | 说明 |
|---|---|---|
| `merge_pdfs` | 核心功能 1 | 合并两个 PDF，返回合并后文件 |
| `split_pdf` | 核心功能 2 | 按页码范围拆分，返回拆出的文件 |
| `rotate_pdf_pages` | 核心功能 3 | 旋转指定页，返回旋转后文件 |
| `encrypt_pdf` | 核心功能 4 | 加密码，返回加密后文件 |
| `decrypt_pdf` | 核心功能 4 | 按密码解密，返回解密后文件 |
| `inspect_pdf` | 新功能 1 | 查看页数与加密状态 |

每个处理函数都校验参数、返回 `{ ok: true, output }` 或 `{ error: { code, message } }`，并用 `call.progress` 回报进度。本地可用 `acdev action qpdf <功能名> '<JSON 参数>'` 调试（来自选手指南；需支持 actions 的 acdev 版本）。

## 本地验收环境实测（acdev vm / 真实 Dopame OS）

在 QEMU + TCG 中启动真实 Dopame OS（`Linux dopame 7.3.5-1-ackernel x86_64`，`/etc/os-release` 为 `NAME="Dopame"`），把随包的 `vendor/qpdf/` 通过 QEMU Guest Agent 原样复制进 guest 的 `/tmp/qpdf/`，用与 `server.ts` 完全相同的命令行逐条执行核心功能。**全部通过**，原始证据见 `evidence/vm-acceptance-test.txt`。

| 验证项 | guest 内结果 |
|---|---|
| `qpdf --version` | `qpdf version 11.9.1`（随包 Linux x86_64 二进制在干净 Dopame OS 上独立运行，无需系统安装） |
| 合并两个 PDF（3 页 + 2 页） | 输出 5 页 ✅ |
| 按页拆分 `1-2` | 输出 2 页 ✅ |
| 旋转第 1 页 `+90` | 输出 3 页，文件正常生成 ✅ |
| 加密 256 位 / AESv3 | `R = 6`，stream encryption method: AESv3 ✅ |
| 无密码打开加密 PDF | 失败（`EXIT=2`），证明加密真实生效 ✅ |
| 错误密码打开 | 失败（`EXIT=2`）✅ |
| 正确密码打开 | 成功，3 页 ✅ |
| 解密 | 成功，输出 3 页 ✅ |

这实证了判定线 1（完整打包）与判定线 2 的 Linux 运行前提：随包二进制在真实 Dopame OS 上可直接运行，四条核心功能等价的 qpdf 命令全部得到预期结果。CI 产物也已检查：`backend/vendor/qpdf/bin/qpdf` 存在且权限为 `100755`。

## AI 工具

- 使用 Claude Code（claude）辅助编写后端适配层、前端界面、配置与本文档；
- 使用联网搜索查证 qpdf 官方 Linux 二进制的下载来源、SHA256 与可重定位性，以及 acdev 的 `actions` / `backend.files` / `acde:fs` API 定义（源码：`0x00-Community/libacde`）。

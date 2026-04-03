# AI PR Reviewer (Moonshot)

基于 Probot 和 Moonshot AI 的 GitHub Pull Request 自动审查机器人。

## 功能特性

- **自动触发** - PR 创建、更新、重新打开时自动触发审查
- **AI 智能分析** - 使用 Moonshot AI 从代码质量、安全性、性能等维度进行审查
- **友好反馈** - 以 Markdown 格式在 PR 下方发布结构化的审查报告
- **大 PR 处理** - 自动截断超长 diff，避免超出模型限制
- **错误处理** - API 失败时提供清晰的错误提示

## 快速开始

### 1. 安装依赖

```bash
npm install
```

### 2. 获取 Moonshot API Key

访问 [Moonshot 开放平台](https://platform.moonshot.cn/) 注册账号并创建 API Key。

### 3. 初始化 GitHub App

运行以下命令启动应用，首次运行会引导你创建 GitHub App：

```bash
npx probot run ./src/index.js
```

按照浏览器提示完成以下步骤：

1. 点击 "Register GitHub App"
2. 授权创建 App
3. 系统会自动生成 `.env` 文件和 `private-key.pem`

### 4. 配置环境变量

编辑生成的 `.env` 文件，添加 Moonshot 配置：

```env
# GitHub App 配置（自动生成）
APP_ID=123456
PRIVATE_KEY_PATH=private-key.pem
WEBHOOK_SECRET=your_webhook_secret
GITHUB_CLIENT_ID=Iv1.xxxxxxxxxxxx
GITHUB_CLIENT_SECRET=xxxxxxxxxxxxxxxxxxxx

# Moonshot AI 配置（手动添加）
MOONSHOT_API_KEY=sk-xxxxxxxxxxxxxxxxxxxxxxxx
MOONSHOT_MODEL=moonshot-v1-8k

# 可选：限制 diff 最大字符数（默认 20000）
MAX_DIFF_LENGTH=20000
```

### 5. 启动服务

```bash
npm start
```

开发模式（支持热重载）：

```bash
npm run dev
```

---

## 使用方式

### 自动触发

安装 App 到目标仓库后，以下操作会自动触发 AI 审查：

| 事件 | 说明 |
|------|------|
| `pull_request.opened` | 创建新的 PR |
| `pull_request.synchronize` | 向 PR 推送新 commit |
| `pull_request.reopened` | 重新打开已关闭的 PR |

### 审查流程

1. Bot 会立即发布一条评论："🤖 **AI 代码审查中...**"
2. 调用 Moonshot AI 分析代码变更
3. 将完整的审查报告更新到该评论

### 审查报告示例

```markdown
## 🤖 AI 代码审查报告

> 由 [Moonshot AI](https://platform.moonshot.cn/) 自动生成，仅供参考，请结合实际情况判断。

---

### 代码质量
- ✅ 代码结构清晰，命名规范
- ⚠️ 建议为复杂函数添加注释

### 潜在 Bug
- ❗ 第 42 行：未处理空指针情况

### 安全性
- ✅ 未发现明显安全漏洞

### 性能
- 💡 建议使用 Map 替代数组查找以提升效率

### 总体评分：良好
```

---

## 配置选项

### 环境变量

| 变量名 | 必填 | 说明 | 默认值 |
|--------|------|------|--------|
| `MOONSHOT_API_KEY` | ✅ | Moonshot API Key | - |
| `MOONSHOT_MODEL` | ❌ | 使用的模型 | `moonshot-v1-8k` |
| `MAX_DIFF_LENGTH` | ❌ | Diff 最大字符数 | `20000` |

### 可用模型

| 模型 | 上下文长度 | 适用场景 |
|------|-----------|----------|
| `moonshot-v1-8k` | 8K | 小型 PR，响应快（推荐） |
| `moonshot-v1-32k` | 32K | 中型 PR |
| `moonshot-v1-128k` | 128K | 大型 PR，变更较多时使用 |

---

## 本地开发调试

### 使用 Smee 转发 Webhook

1. 访问 https://smee.io/ 创建一个新的 webhook 频道
2. 复制显示的 Webhook URL
3. 在 `.env` 中添加：
   ```env
   SMEE_URL=https://smee.io/your_channel_id
   ```
4. 运行：
   ```bash
   npx smee -u https://smee.io/your_channel_id --target http://localhost:3000
   ```

### 测试事件

可以使用 GitHub 的 "Redeliver event" 功能重放历史事件进行测试。

---

## Docker 部署（可选）

创建 `Dockerfile`：

```dockerfile
FROM node:18-alpine

WORKDIR /app

COPY package*.json ./
RUN npm ci --only=production

COPY . .

EXPOSE 3000

CMD ["npm", "start"]
```

构建并运行：

```bash
docker build -t probot-ai-reviewer .
docker run -p 3000:3000 --env-file .env probot-ai-reviewer
```

---

## 常见问题

### Q: 审查结果不准确怎么办？

A: 可以尝试以下方法：
- 更换更大的模型（如 `moonshot-v1-32k`）
- 修改 `src/moonshot.js` 中的系统提示词，调整审查侧重点
- 在 PR 描述中提供更多上下文信息

### Q: API 调用失败，提示 "Invalid API Key"

A: 检查以下几点：
- 确认 `MOONSHOT_API_KEY` 配置正确
- 确认 API Key 未过期且有足够配额
- 检查网络连接是否正常

### Q: 如何禁用自动审查？

A: 可以修改 `src/index.js`，移除不需要的事件监听：

```javascript
// 只监听 PR 打开事件
app.on("pull_request.opened", async (context) => {
  // ...
});
```

---

## 项目结构

```
probot-ai-reviewer/
├── src/
│   ├── index.js       # Probot 主入口，GitHub 事件处理
│   └── moonshot.js    # Moonshot AI 调用模块
├── .env.example       # 环境变量模板
├── .gitignore
├── package.json
└── README.md          # 本文件
```

---

## 许可证

MIT License

---

## 参考资源

- [Probot 官方文档](https://probot.github.io/docs/)
- [Moonshot AI 文档](https://platform.moonshot.cn/docs)
- [GitHub Apps 开发指南](https://docs.github.com/en/developers/apps)

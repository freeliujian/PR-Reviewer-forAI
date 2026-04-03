# Gitea Webhook Server 部署指南

## 方案概述

这是一个**独立的 Express 服务**，监听 Gitea Webhook 并自动触发 AI 代码审查。

**适用场景：**
- 需要在多个 Gitea 仓库统一使用 AI 审查
- 有可用的服务器资源（物理机/虚拟机/容器）
- 希望集中管理和配置

**架构流程：**
```
Gitea (PR 事件) 
  → Webhook HTTP POST 
  → Express Server (/webhook) 
  → Gitea API (获取 diff) 
  → Moonshot AI (审查) 
  → Gitea API (发布评论)
```

---

## 部署步骤

### 1. 准备环境

```bash
# 创建项目目录
mkdir gitea-ai-reviewer
cd gitea-ai-reviewer

# 初始化 npm 项目
npm init -y

# 安装依赖
npm install express body-parser openai dotenv

# 安装 TypeScript（可选，如需编译运行）
npm install -D typescript @types/node @types/express @types/body-parser ts-node
```

### 2. 复制源码

将以下文件复制到项目目录：

- `gitea-webhook-server.ts` → 主程序
- `.env.example.gitea-webhook` → 重命名为 `.env`

### 3. 配置环境变量

编辑 `.env` 文件：

```env
# 服务器端口
PORT=3000

# Gitea 实例地址（不含末尾斜杠）
GITEA_URL=https://your-gitea.com

# Webhook 密钥（自定义，需与 Gitea 配置一致）
GITEA_WEBHOOK_SECRET=my_secret_key_123

# Gitea API Token（需要 repo 权限）
GITEA_TOKEN=gta_xxxxxxxxxxxxxxxxxxxx

# Moonshot API Key
MOONSHOT_API_KEY=sk-xxxxxxxxxxxxxxxxxxxx

# 可选：模型选择
MOONSHOT_MODEL=moonshot-v1-8k
```

#### 获取 Gitea Token

1. 登录 Gitea
2. 右上角头像 → **Settings** → **Applications** → **Generate New Token**
3. 勾选 `repo` 权限
4. 复制生成的 token（只显示一次）

### 4. 启动服务

**开发模式（TypeScript 直接运行）：**

```bash
npx ts-node gitea-webhook-server.ts
```

**生产模式（编译后运行）：**

```bash
npx tsc
node dist/gitea-webhook-server.js
```

### 5. 配置公网访问（可选）

如果 Gitea 无法访问内网，需要暴露公网地址：

**方案 A: Nginx 反向代理**

```nginx
server {
    listen 443 ssl;
    server_name ai-reviewer.your-domain.com;

    location / {
        proxy_pass http://localhost:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

**方案 B: ngrok（临时测试）**

```bash
ngrok http 3000
# 获得 https://xxxx.ngrok.io
```

记录服务的可访问 URL（如 `https://ai-reviewer.your-domain.com`）。

---

## Gitea Webhook 配置

### 在目标仓库中配置

1. 进入仓库 → **Settings** → **Webhooks** → **Add Webhook**

2. 填写表单：

   | 字段 | 值 |
   |------|-----|
   | **Payload URL** | `https://ai-reviewer.your-domain.com/webhook` |
   | **HTTP Method** | `POST` |
   | **Content Type** | `JSON` |
   | **Secret** | 与 `.env` 中的 `GITEA_WEBHOOK_SECRET` 一致 |
   | **Trigger On** | 勾选 `Pull Request` |

3. 点击 **Add Webhook**

4. 测试：点击 webhook 右侧的 **⚙️** → **Redeliver**，查看服务器日志确认接收成功

### 全局配置（可选）

如果是组织管理员，可以在 **Organization Settings → Webhooks** 添加全局 Webhook，应用到所有仓库。

---

## Docker 部署（推荐）

创建 `Dockerfile`：

```dockerfile
FROM node:18-alpine

WORKDIR /app

COPY package*.json ./
RUN npm ci --only=production

COPY *.ts ./
COPY tsconfig.json ./

RUN npx tsc

EXPOSE 3000

CMD ["node", "dist/gitea-webhook-server.js"]
```

创建 `docker-compose.yml`：

```yaml
version: '3.8'

services:
  ai-reviewer:
    build: .
    ports:
      - "3000:3000"
    env_file:
      - .env
    restart: unless-stopped
    healthcheck:
      test: ["CMD", "wget", "-qO-", "http://localhost:3000/health"]
      interval: 30s
      timeout: 10s
      retries: 3
```

启动：

```bash
docker-compose up -d
```

---

## 验证部署

### 1. 健康检查

```bash
curl https://ai-reviewer.your-domain.com/health
# 返回：{"status":"ok","timestamp":"..."}
```

### 2. 手动触发测试

创建一个测试 PR，观察：

1. Gitea Actions 页面是否显示 webhook 发送成功
2. 服务器日志是否有 `Reviewing PR #X` 输出
3. PR 评论区是否出现 AI 审查报告

### 3. 查看日志

```bash
# Docker 方式
docker-compose logs -f ai-reviewer

# 直接运行
tail -f ~/.pm2/logs/ai-reviewer.log  # 如果用 PM2
```

---

## 安全建议

### 1. 启用 HTTPS

务必使用 HTTPS，避免 Webhook 密钥和 Token 泄露。

### 2. 限制 IP（可选）

如果 Gitea 实例有固定 IP，可在防火墙层面限制来源：

```bash
# iptables 示例
iptables -A INPUT -p tcp --dport 3000 -s <gitea-ip> -j ACCEPT
```

### 3. 定期轮换 Token

建议每 3-6 个月更新一次 Gitea Token 和 Webhook Secret。

---

## 故障排查

### Q1: Webhook 显示失败，返回 401

**原因：** 签名不匹配

**解决：**
- 确认 `.env` 中的 `GITEA_WEBHOOK_SECRET` 与 Gitea Webhook 配置的 Secret 完全一致
- 检查是否有空格或换行

### Q2: 收到 Webhook 但审查失败

**原因：** Gitea API 调用失败

**解决：**
- 检查 `GITEA_URL` 是否正确（不含末尾斜杠）
- 确认 `GITEA_TOKEN` 有效且有 `repo` 权限
- 手动测试：`curl -H "Authorization: token YOUR_TOKEN" https://your-gitea.com/api/v1/repos/owner/repo/pulls/1/files`

### Q3: Moonshot API 报错

**原因：** API Key 无效或配额不足

**解决：**
- 登录 https://platform.moonshot.cn/ 检查余额
- 确认 `MOONSHOT_API_KEY` 格式正确（以 `sk-` 开头）

---

## 监控与告警

### Prometheus Metrics（可选扩展）

在 `gitea-webhook-server.ts` 中添加 `/metrics` 端点，导出：

- `ai_review_requests_total` — 总请求数
- `ai_review_errors_total` — 错误数
- `ai_review_duration_seconds` — 审查耗时

### 日志聚合

使用 Winston + Loki 或 ELK Stack 集中管理日志。

---

## 性能优化

### 并发控制

默认无并发限制。如果担心 AI API 配额，可添加限流：

```typescript
import rateLimit from 'express-rate-limit';

const limiter = rateLimit({
  windowMs: 60 * 1000, // 1 分钟
  max: 10, // 最多 10 个请求
});

app.use('/webhook', limiter);
```

### 队列处理

高并发场景可使用 Bull + Redis 实现任务队列：

```typescript
import Queue from 'bull';

const reviewQueue = new Queue('ai-review', 'redis://localhost:6379');

// 入队
reviewQueue.add(payload);

// 消费
reviewQueue.process(async (job) => {
  await handlePullRequest(job.data);
});
```

---

## 多实例部署

如果需要高可用：

1. 部署多个实例（不同服务器/容器）
2. 使用负载均衡器（Nginx/HAProxy）分发请求
3. 共享同一套环境变量（特别是 Webhook Secret）

---

## 与原 Probot 方案的对比

| 维度 | Probot (GitHub) | Gitea Webhook Server |
|------|-----------------|----------------------|
| 部署复杂度 | 中（需配置 GitHub App） | 低（只需 Webhook） |
| 多仓库支持 | 安装 App 即可 | 每个仓库配置 Webhook |
| 认证方式 | GitHub App (JWT) | Access Token |
| 可扩展性 | 高（Probot 生态） | 中（自定义开发） |
| 运维成本 | 中 | 低 |

---

## 下一步

- [ ] 添加审查结果持久化（数据库存储历史报告）
- [ ] 支持自定义审查规则（按仓库/路径配置）
- [ ] 集成钉钉/企业微信通知
- [ ] 添加审查质量反馈机制（点赞/点踩）

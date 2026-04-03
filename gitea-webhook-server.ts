/**
 * Gitea Webhook Server - AI PR Reviewer
 * 
 * 独立的 Express 服务，接收 Gitea Webhook 并触发 AI 审查
 * 
 * 部署步骤：
 * 1. npm install express body-parser openai
 * 2. 配置环境变量（见下方 .env.example）
 * 3. ts-node gitea-webhook-server.ts 或编译后 node dist/gitea-webhook-server.js
 */

import express from 'express';
import bodyParser from 'body-parser';
import OpenAI from 'openai';
import { createHmac, timingSafeEqual } from 'crypto';

// ── 类型定义 ──

interface PullRequestPayload {
  action: 'opened' | 'synchronized' | 'reopened';
  number: number;
  pull_request: {
    id: number;
    number: number;
    title: string;
    body: string;
    diff_url: string;
    html_url: string;
  };
  repository: {
    owner: { login: string };
    name: string;
    full_name: string;
  };
}

interface GiteaFile {
  filename: string;
  status: 'added' | 'modified' | 'removed' | 'renamed' | 'changed';
  patch?: string | null;
}

interface GiteaComment {
  id: number;
  body: string;
}

// ── 配置 ──

const config = {
  port: parseInt(process.env.PORT || '3000', 10),
  webhookSecret: process.env.GITEA_WEBHOOK_SECRET || '',
  giteaUrl: process.env.GITEA_URL || '',
  giteaToken: process.env.GITEA_TOKEN || '',
  moonshotApiKey: process.env.MOONSHOT_API_KEY || '',
  moonshotModel: process.env.MOONSHOT_MODEL || 'moonshot-v1-8k',
  maxDiffLength: parseInt(process.env.MAX_DIFF_LENGTH || '30000', 10),
};

const IGNORE_PATTERNS = [
  'package-lock.json', 'yarn.lock', 'pnpm-lock.yaml',
  '*.min.js', '*.min.css', '*.map', '*.snap',
  'dist/', 'build/', 'node_modules/', '.git/',
];

const BOT_SIGNATURE = '<!-- ai-pr-reviewer-gitea -->';

// ── Gitea API Client ──

async function giteaApi(repoFullName: string, path: string, options: RequestInit = {}) {
  const url = `${config.giteaUrl}/api/v1/repos/${repoFullName}${path}`;
  const res = await fetch(url, {
    ...options,
    headers: {
      'Authorization': `token ${config.giteaToken}`,
      'Content-Type': 'application/json',
      ...options.headers,
    },
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Gitea API ${res.status}: ${text}`);
  }
  return res;
}

async function getDiff(repoFullName: string, prNumber: number): Promise<string> {
  const res = await giteaApi(repoFullName, `/pulls/${prNumber}.diff`, {
    headers: { 'Accept': 'text/plain' },
  });
  return res.text();
}

async function getChangedFiles(repoFullName: string, prNumber: number): Promise<GiteaFile[]> {
  const res = await giteaApi(repoFullName, `/pulls/${prNumber}/files`);
  return res.json();
}

async function getComments(repoFullName: string, issueNumber: number): Promise<GiteaComment[]> {
  const res = await giteaApi(repoFullName, `/issues/${issueNumber}/comments`);
  return res.json();
}

async function createComment(repoFullName: string, issueNumber: number, body: string) {
  await giteaApi(repoFullName, `/issues/${issueNumber}/comments`, {
    method: 'POST',
    body: JSON.stringify({ body }),
  });
}

async function updateComment(repoFullName: string, commentId: number, body: string) {
  await giteaApi(repoFullName, `/issues/comments/${commentId}`, {
    method: 'PATCH',
    body: JSON.stringify({ body }),
  });
}

// ── Comment Management (Idempotent) ──

async function findBotComment(repoFullName: string, issueNumber: number): Promise<GiteaComment | undefined> {
  const comments = await getComments(repoFullName, issueNumber);
  return comments.find(c => c.body && c.body.includes(BOT_SIGNATURE));
}

async function postOrUpdate(repoFullName: string, issueNumber: number, body: string) {
  const tagged = `${BOT_SIGNATURE}\n${body}`;
  const existing = await findBotComment(repoFullName, issueNumber);
  if (existing) {
    await updateComment(repoFullName, existing.id, tagged);
  } else {
    await createComment(repoFullName, issueNumber, tagged);
  }
}

// ── File Filtering ──

function shouldIgnore(filename: string): boolean {
  return IGNORE_PATTERNS.some(pattern => {
    if (pattern.endsWith('/')) {
      return filename.startsWith(pattern) || filename.includes('/' + pattern);
    }
    if (pattern.startsWith('*.')) {
      return filename.endsWith(pattern.slice(1));
    }
    return filename === pattern || filename.endsWith('/' + pattern);
  });
}

// ── Moonshot AI ──

const moonshotClient = new OpenAI({
  apiKey: config.moonshotApiKey,
  baseURL: 'https://api.moonshot.cn/v1',
});

async function callMoonshot(systemPrompt: string, userPrompt: string): Promise<string> {
  const response = await moonshotClient.chat.completions.create({
    model: config.moonshotModel,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
    temperature: 0.3,
  });
  return response.choices[0].message.content || '';
}

// ── Prompts ──

const SYSTEM_PROMPT = `你是一位资深的代码审查专家，拥有 10 年以上的软件开发和代码审查经验。
你的审查风格严谨但友善，善于发现问题并给出建设性的改进建议。

## 审查规则
- 只关注代码变更部分，不要评论未修改的代码
- 对于明确的问题给出具体的修复建议和示例代码
- 不要重复 diff 中已有的代码，用简洁的描述代替
- 用中文输出，代码部分保持原样`;

function buildReviewPrompt(title: string, body: string | null, diff: string, fileCount: number): string {
  return `## 审查任务

请对以下 Pull Request 进行全面的代码审查。

### PR 信息
- **标题**: ${title}
- **描述**: ${body || '（无描述）'}
- **变更文件数**: ${fileCount}

### 代码变更
\`\`\`diff
${diff}
\`\`\`

### 审查维度
请从以下维度逐一分析：
1. **代码质量** - 可读性、命名规范、代码风格一致性
2. **潜在 Bug** - 逻辑错误、边界条件、空值处理、类型安全
3. **安全性** - SQL 注入、XSS、敏感信息泄露、权限校验
4. **性能** - 不必要的计算、内存泄漏、N+1 查询
5. **设计** - 职责划分、模块耦合度、可扩展性

### 输出格式
**总体评价**：一句话总结

**详细审查**：
| 文件 | 级别 | 说明 |
|------|------|------|
| file.js:L10 | ❌ 必须修复 | 具体问题描述 |
| file.js:L20 | ⚠️ 建议改进 | 改进建议 |
| file.js:L30 | ✅ 写得好 | 值得肯定的地方 |

**改进建议**：（如有必须修复的问题，给出修复代码示例）

**总体评分**：优秀 / 良好 / 一般 / 需要修改`;
}

// ── Review Logic ──

async function handlePullRequest(payload: PullRequestPayload) {
  const { repository, pull_request, number } = payload;
  const repoFullName = repository.full_name;

  console.log(`[${new Date().toISOString()}] Reviewing PR #${number}: "${pull_request.title}"`);

  // 1. Post pending comment
  await postOrUpdate(repoFullName, number, '## 🤖 AI 代码审查报告\n\n⏳ AI 正在审查此 PR，请稍候...');

  // 2. Get diff and files
  let diff: string;
  let files: GiteaFile[];
  try {
    [diff, files] = await Promise.all([
      getDiff(repoFullName, number),
      getChangedFiles(repoFullName, number),
    ]);
  } catch (err) {
    await postOrUpdate(repoFullName, number, `## 🤖 AI 代码审查报告\n\n❌ 无法获取 PR 数据: ${(err as Error).message}`);
    return;
  }

  if (!diff || diff.trim().length === 0) {
    await postOrUpdate(repoFullName, number, '## 🤖 AI 代码审查报告\n\n此 PR 没有代码变更，无需审查。');
    return;
  }

  // 3. Filter files
  const filtered = files.filter(f =>
    f.status !== 'removed' && !shouldIgnore(f.filename)
  );

  if (filtered.length === 0) {
    await postOrUpdate(repoFullName, number, '## 🤖 AI 代码审查报告\n\n此 PR 的变更文件均为自动生成或锁文件，已跳过审查。');
    return;
  }

  // 4. Truncate diff if too long
  let truncated = false;
  if (diff.length > config.maxDiffLength) {
    diff = diff.slice(0, config.maxDiffLength);
    truncated = true;
  }

  // 5. Call AI
  let review: string;
  try {
    review = await callMoonshot(
      SYSTEM_PROMPT,
      buildReviewPrompt(pull_request.title, pull_request.body, diff, filtered.length)
    );
  } catch (err) {
    await postOrUpdate(repoFullName, number, `## 🤖 AI 代码审查报告\n\n❌ AI 审查出错: ${(err as Error).message}`);
    return;
  }

  // 6. Post result
  const header = '## 🤖 AI 代码审查报告\n\n> 由 Moonshot AI 自动生成，仅供参考，不影响 PR 合并。\n\n---\n\n';
  const stats = [
    `📁 审查文件数：${filtered.length}`,
    truncated ? '⚠️ diff 过长已截断' : '',
  ].filter(Boolean).join('\n');
  const footer = `\n\n---\n<details>\n<summary>审查详情</summary>\n\n${stats}\n</details>`;

  await postOrUpdate(repoFullName, number, header + review + footer);
  console.log(`[${new Date().toISOString()}] PR #${number} review completed.`);
}

// ── Webhook Signature Verification ──

function verifySignature(signature: string, body: Buffer): boolean {
  if (!signature || !config.webhookSecret) return false;

  const parts = signature.split('=');
  if (parts.length !== 2) return false;

  const [algorithm, receivedHash] = parts;
  const expectedHash = createHmac(algorithm, config.webhookSecret).update(body).digest('hex');

  try {
    return timingSafeEqual(Buffer.from(receivedHash, 'hex'), Buffer.from(expectedHash, 'hex'));
  } catch {
    return false;
  }
}

// ── Express Server ──

const app = express();

// 原始 body buffer（用于签名验证）
app.use(bodyParser.raw({ type: 'application/json', limit: '10mb' }));

app.post('/webhook', async (req, res) => {
  const signature = req.headers['x-gitea-signature'] as string;
  const event = req.headers['x-gitea-event'] as string;

  // 验证签名
  if (!verifySignature(signature, req.body)) {
    console.warn('[Webhook] Invalid signature');
    return res.status(401).json({ error: 'Invalid signature' });
  }

  // 只处理 pull_request 事件
  if (event !== 'pull_request') {
    console.log(`[Webhook] Ignoring event: ${event}`);
    return res.status(200).json({ ignored: true });
  }

  const payload = JSON.parse(req.body.toString()) as PullRequestPayload;

  // 只处理 opened/synchronized/reopened
  if (!['opened', 'synchronized', 'reopened'].includes(payload.action)) {
    console.log(`[Webhook] Ignoring action: ${payload.action}`);
    return res.status(200).json({ ignored: true });
  }

  // 异步处理，立即响应
  res.status(200).json({ received: true });
  handlePullRequest(payload).catch(err => {
    console.error('[Webhook] Error:', err);
  });
});

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

app.listen(config.port, () => {
  console.log(`[Server] Listening on port ${config.port}`);
  console.log(`[Server] Webhook endpoint: POST /webhook`);
  console.log(`[Server] Health check: GET /health`);
});

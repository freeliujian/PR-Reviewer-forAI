/**
 * 类型定义文件
 * 集中管理所有模块的公开类型
 */

// ============================================================
// 配置相关类型
// ============================================================

export interface MoonshotConfig {
  /** Moonshot API 密钥 */
  apiKey: string | undefined;
  /** API 基础 URL */
  baseURL: string;
  /** 使用的模型名称 */
  model: string;
  /** 生成温度参数 */
  temperature: number;
}

export interface ReviewConfig {
  /** diff 最大字符数，超出将截断 */
  maxDiffLength: number;
  /** 单文件 patch 最大字符数 */
  maxFilePatchLength: number;
  /** 按文件分批审查的阈值（变更文件数超过此值时启用） */
  batchThreshold: number;
  /** 忽略的文件模式（不审查） */
  ignorePatterns: string[];
}

export interface BotConfig {
  /** 评论签名，用于识别和管理 bot 自己的评论 */
  signature: string;
  /** 评论标题前缀 */
  headerPrefix: string;
}

export interface AppConfig {
  moonshot: MoonshotConfig;
  review: ReviewConfig;
  bot: BotConfig;
}

// ============================================================
// GitHub API 相关类型
// ============================================================

export interface Repo {
  owner: string;
  repo: string;
}

export type FileStatus = 'added' | 'modified' | 'removed' | 'renamed' | 'copied' | 'changed' | 'unchanged';

export interface PullRequestFile {
  filename: string;
  status: FileStatus;
  /** 文件变更的 patch 内容，可能为 null */
  patch: string | null;
  /** 新增行数 */
  additions?: number;
  /** 删除行数 */
  deletions?: number;
  /** 变更前行数 */
  previous_filename?: string;
}

export interface PullRequest {
  number: number;
  title: string;
  body: string | null;
}

export interface Comment {
  id: number;
  body: string | null;
}

// ============================================================
// Octokit 相关类型
// 使用 unknown 以兼容 Probot 的实际类型
// ============================================================

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Octokit = any;

// ============================================================
// Probot Context 类型
// 使用 unknown 以兼容 Probot 的实际类型
// ============================================================

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type ProbotContext = any;

export interface Logger {
  info: (message: string) => void;
  error: (message: string) => void;
  warn: (message: string) => void;
}

// ============================================================
// 审查相关类型
// ============================================================

export type ReviewMode = 'whole' | 'batch' | 'skipped';

export interface WholeReviewStats {
  mode: 'whole';
  fileCount: number;
  truncated: boolean;
}

export interface BatchReviewStats {
  mode: 'batch';
  fileCount: number;
  reviewed: number;
}

export interface SkippedReviewStats {
  mode: 'skipped';
  fileCount: number;
}

export type ReviewStats = WholeReviewStats | BatchReviewStats | SkippedReviewStats;

export interface ReviewResult {
  /** AI 生成的审查报告内容 */
  result: string;
  /** 审查统计信息 */
  stats: ReviewStats;
}

export interface ReviewInput {
  /** PR 的完整 diff 内容 */
  diff: string;
  /** 变更文件列表 */
  files: PullRequestFile[];
  /** PR 标题 */
  prTitle: string;
  /** PR 描述（可为 null） */
  prBody: string | null;
}

export interface FileReview {
  filename: string;
  review: string;
}

export interface PRData {
  diff: string;
  files: PullRequestFile[];
}

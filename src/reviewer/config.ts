/**
 * 集中配置管理
 * 所有环境变量和默认值统一在此维护
 */

import type { AppConfig, ReviewConfig } from './types';

/**
 * 默认忽略的文件模式
 */
const DEFAULT_IGNORE_PATTERNS: string[] = [
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  '*.min.js',
  '*.min.css',
  '*.map',
  '*.snap',
  'dist/',
  'build/',
  'node_modules/',
  '.git/',
];

/**
 * 应用配置
 */
export const config: AppConfig = {
  // Moonshot AI 配置
  moonshot: {
    apiKey: process.env.MOONSHOT_API_KEY,
    baseURL: process.env.MOONSHOT_BASE_URL || 'https://api.moonshot.cn/v1',
    model: process.env.MOONSHOT_MODEL || 'moonshot-v1-8k',
    temperature: parseFloat(process.env.MOONSHOT_TEMPERATURE || '0.3'),
  },

  // 审查策略配置
  review: {
    /** diff 最大字符数，超出将截断 */
    maxDiffLength: parseInt(process.env.MAX_DIFF_LENGTH || '30000', 10),
    /** 单文件 patch 最大字符数 */
    maxFilePatchLength: parseInt(process.env.MAX_FILE_PATCH_LENGTH || '8000', 10),
    /** 按文件分批审查的阈值（变更文件数超过此值时启用） */
    batchThreshold: parseInt(process.env.BATCH_THRESHOLD || '5', 10),
    /** 忽略的文件模式（不审查） */
    ignorePatterns: mergeIgnorePatterns(),
  },

  // Bot 标识配置
  bot: {
    /** 评论签名，用于识别和管理 bot 自己的评论 */
    signature: '<!-- ai-pr-reviewer -->',
    /** 评论标题前缀 */
    headerPrefix: '## 🤖 AI 代码审查报告',
  },
};

/**
 * 合并默认忽略模式和用户自定义模式
 */
function mergeIgnorePatterns(): string[] {
  const customPatterns = (process.env.IGNORE_PATTERNS || '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);

  return [...DEFAULT_IGNORE_PATTERNS, ...customPatterns];
}

export default config;

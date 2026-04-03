/**
 * AI 审查模块
 * 支持两种模式：整体 diff 审查 / 按文件分批审查
 */

import OpenAI from 'openai';
import type { ChatCompletionMessageParam } from 'openai/resources/chat/completions';
import { config } from './config';
import type {
  ReviewInput,
  ReviewResult,
  ReviewStats,
  PullRequestFile,
  FileReview,
} from './types';
import {
  SYSTEM_PROMPT,
  REVIEW_PROMPT,
  FILE_REVIEW_PROMPT,
  SUMMARY_PROMPT,
  type PromptVariables,
} from '../prompts';

/** OpenAI 客户端单例 */
let _client: OpenAI | null = null;

/**
 * 获取 OpenAI 客户端实例（懒加载）
 */
function getClient(): OpenAI {
  if (!_client) {
    if (!config.moonshot.apiKey) {
      throw new Error('MOONSHOT_API_KEY is not configured');
    }
    _client = new OpenAI({
      apiKey: config.moonshot.apiKey,
      baseURL: config.moonshot.baseURL,
    });
  }
  return _client;
}

/**
 * 调用 LLM 生成响应
 * @param messages - 对话消息列表
 * @returns 生成的文本内容
 */
async function chat(messages: ChatCompletionMessageParam[]): Promise<string> {
  const response = await getClient().chat.completions.create({
    model: config.moonshot.model,
    messages,
    temperature: config.moonshot.temperature,
  });
  return response.choices[0].message.content || '';
}

/**
 * 简单模板替换 {{key}}
 * @param template - 模板字符串
 * @param vars - 变量键值对
 * @returns 替换后的字符串
 */
function render(template: string, vars: PromptVariables): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => {
    return String(vars[key as keyof PromptVariables] ?? '');
  });
}

/**
 * 判断文件是否应该被忽略
 * @param filename - 文件名
 * @returns 是否应忽略
 */
export function shouldIgnoreFile(filename: string): boolean {
  return config.review.ignorePatterns.some((pattern) => {
    if (pattern.endsWith('/')) {
      return filename.startsWith(pattern) || filename.includes('/' + pattern);
    }
    if (pattern.startsWith('*.')) {
      return filename.endsWith(pattern.slice(1));
    }
    return filename === pattern || filename.endsWith('/' + pattern);
  });
}

/**
 * 过滤变更文件列表，移除应忽略的文件
 * @param files - 原始文件列表
 * @returns 过滤后的文件列表
 */
export function filterFiles(files: PullRequestFile[]): PullRequestFile[] {
  return files.filter(
    (f) => f.patch && f.status !== 'removed' && !shouldIgnoreFile(f.filename)
  );
}

/**
 * 整体 diff 审查（文件较少时使用）
 * @param diff - 完整 diff 内容
 * @param prTitle - PR 标题
 * @param prBody - PR 描述
 * @param fileCount - 文件数量
 * @returns 审查结果和截断状态
 */
async function reviewWholeDiff(
  diff: string,
  prTitle: string,
  prBody: string | null,
  fileCount: number
): Promise<{ result: string; truncated: boolean }> {
  let truncated = false;
  if (diff.length > config.review.maxDiffLength) {
    diff = diff.slice(0, config.review.maxDiffLength);
    truncated = true;
  }

  const prompt = render(REVIEW_PROMPT, {
    title: prTitle,
    body: prBody || '（无描述）',
    diff,
    fileCount: String(fileCount),
  });

  const result = await chat([
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: prompt },
  ]);

  return { result, truncated };
}

/**
 * 按文件分批审查（文件较多时使用）
 * @param files - 文件列表
 * @param prTitle - PR 标题
 * @param prBody - PR 描述
 * @returns 汇总结果和各文件审查结果
 */
async function reviewByFiles(
  files: PullRequestFile[],
  prTitle: string,
  prBody: string | null
): Promise<{ result: string; fileReviews: FileReview[] }> {
  const fileReviews: FileReview[] = [];

  for (const file of files) {
    let patch = file.patch || '';
    if (patch.length > config.review.maxFilePatchLength) {
      patch = patch.slice(0, config.review.maxFilePatchLength) + '\n... (truncated)';
    }

    const prompt = render(FILE_REVIEW_PROMPT, {
      filename: file.filename,
      status: file.status,
      patch,
    });

    const result = await chat([
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: prompt },
    ]);

    fileReviews.push({ filename: file.filename, review: result });
  }

  // 汇总所有文件审查结果
  const reviewsText = fileReviews
    .map((fr) => `### ${fr.filename}\n${fr.review}`)
    .join('\n\n---\n\n');

  const summaryPrompt = render(SUMMARY_PROMPT, {
    fileReviews: reviewsText,
    title: prTitle,
    body: prBody || '（无描述）',
  });

  const summary = await chat([
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: summaryPrompt },
  ]);

  return { result: summary, fileReviews };
}

/**
 * 主审查入口，根据变更文件数自动选择审查模式
 * @param input - 审查输入参数
 * @returns 审查结果和统计信息
 */
export async function reviewPullRequest(input: ReviewInput): Promise<ReviewResult> {
  const { diff, files, prTitle, prBody } = input;
  const filteredFiles = filterFiles(files);

  if (filteredFiles.length === 0) {
    return {
      result: '此 PR 的变更文件均为自动生成或锁文件，已跳过审查。',
      stats: { mode: 'skipped', fileCount: 0 },
    };
  }

  const useBatchMode = filteredFiles.length > config.review.batchThreshold;

  if (useBatchMode) {
    const { result, fileReviews } = await reviewByFiles(filteredFiles, prTitle, prBody);
    return {
      result,
      stats: {
        mode: 'batch',
        fileCount: filteredFiles.length,
        reviewed: fileReviews.length,
      },
    };
  }

  const { result, truncated } = await reviewWholeDiff(
    diff,
    prTitle,
    prBody,
    filteredFiles.length
  );
  return {
    result,
    stats: {
      mode: 'whole',
      fileCount: filteredFiles.length,
      truncated,
    },
  };
}

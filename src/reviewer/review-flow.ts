/**
 * 审查流程控制
 * 串联 diff 获取 -> AI 审查 -> 评论发布 的完整流程
 */

import type { Octokit, Repo, ProbotContext, Logger, PRData, ReviewStats } from './types';
import { reviewPullRequest } from './ai-review';
import {
  postPendingComment,
  postReviewReport,
  postErrorComment,
} from './comments';

/**
 * 获取 PR 的 diff 和文件列表
 *
 * @param octokit - GitHub API 客户端
 * @param repo - 仓库信息 { owner, repo }
 * @param pullNumber - PR 编号
 * @returns PR 数据，包含 diff 和文件列表
 */
export async function fetchPRData(
  octokit: Octokit,
  repo: Repo,
  pullNumber: number
): Promise<PRData> {
  const [diffRes, filesRes] = await Promise.all([
    octokit.pulls.get({
      ...repo,
      pull_number: pullNumber,
      mediaType: { format: 'diff' },
    }),
    octokit.pulls.listFiles({
      ...repo,
      pull_number: pullNumber,
      per_page: 100,
    }),
  ]);

  return {
    diff: diffRes.data,
    files: filesRes.data,
  };
}

/**
 * 构建审查统计信息（附加在报告末尾）
 *
 * @param stats - 审查统计信息
 * @returns 格式化的统计信息 HTML 片段
 */
export function buildStatsFooter(stats: ReviewStats): string {
  const parts: string[] = [];
  parts.push(`📊 审查模式: ${stats.mode === 'batch' ? '按文件分批' : '整体 diff'}`);
  parts.push(`📁 审查文件数: ${stats.fileCount}`);

  if (stats.mode === 'whole' && stats.truncated) {
    parts.push('⚠️ diff 内容过长，已截断部分内容');
  }

  if (stats.mode === 'batch' && stats.reviewed !== undefined) {
    parts.push(`✅ 已审查: ${stats.reviewed} 个文件`);
  }

  return `<details>\n<summary>审查详情</summary>\n\n${parts.join('\n')}\n</details>`;
}

/**
 * 执行完整的 PR 审查流程
 *
 * 流程步骤：
 * 1. 发布占位评论（提示用户正在审查）
 * 2. 获取 PR 的 diff 和文件列表
 * 3. 调用 AI 进行代码审查
 * 4. 发布审查报告
 *
 * @param context - Probot 上下文对象
 * @param log - 日志记录器
 */
export async function handlePRReview(
  context: ProbotContext,
  log: Logger
): Promise<void> {
  const pr = context.payload.pull_request;
  const repo = context.repo();
  const pullNumber = pr.number;

  log.info(`Starting review for PR #${pullNumber}: "${pr.title}"`);

  // 1. 发布占位评论
  await postPendingComment(context.octokit, repo, pullNumber);

  // 2. 获取 diff 和文件列表
  let prData: PRData;
  try {
    prData = await fetchPRData(context.octokit, repo, pullNumber);
  } catch (err) {
    const error = err as Error;
    log.error(`Failed to fetch PR data: ${error.message}`);
    await postErrorComment(
      context.octokit,
      repo,
      pullNumber,
      `无法获取 PR 数据: ${error.message}`
    );
    return;
  }

  if (!prData.diff || prData.diff.trim().length === 0) {
    log.info(`PR #${pullNumber} has no diff, skipping.`);
    await postReviewReport(
      context.octokit,
      repo,
      pullNumber,
      '此 PR 没有代码变更，无需审查。'
    );
    return;
  }

  // 3. 调用 AI 审查
  let reviewResult;
  try {
    reviewResult = await reviewPullRequest({
      diff: prData.diff,
      files: prData.files,
      prTitle: pr.title,
      prBody: pr.body,
    });
  } catch (err) {
    const error = err as Error;
    log.error(`AI review failed: ${error.message}`);
    await postErrorComment(
      context.octokit,
      repo,
      pullNumber,
      `AI 审查过程出错: ${error.message}`
    );
    return;
  }

  // 4. 发布审查报告
  const statsFooter = buildStatsFooter(reviewResult.stats);
  await postReviewReport(
    context.octokit,
    repo,
    pullNumber,
    reviewResult.result,
    statsFooter
  );

  log.info(`PR #${pullNumber} review completed (${reviewResult.stats.mode} mode).`);
}

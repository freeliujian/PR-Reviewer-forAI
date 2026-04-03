/**
 * 评论管理模块
 * 负责创建、更新、查找和清理 bot 的评论
 */

import type { Repo, Comment, Octokit } from './types';
import { config } from './config';

/**
 * 查找 bot 在某个 PR 下已有的审查评论
 * @param octokit - GitHub API 客户端
 * @param repo - 仓库信息 { owner, repo }
 * @param issueNumber - Issue/PR 编号
 * @returns 返回 bot 评论对象，不存在则返回 undefined
 */
export async function findBotComment(
  octokit: Octokit,
  repo: Repo,
  issueNumber: number
): Promise<Comment | undefined> {
  const comments = await octokit.paginate(
    octokit.issues.listComments,
    {
      ...repo,
      issue_number: issueNumber,
      per_page: 100,
    }
  );
  return comments.find((c: Comment) => c.body && c.body.includes(config.bot.signature));
}

/**
 * 发布或更新评论（幂等操作）
 * 如果已有 bot 评论则更新，否则创建新评论
 *
 * @param octokit - GitHub API 客户端
 * @param repo - 仓库信息 { owner, repo }
 * @param issueNumber - Issue/PR 编号
 * @param body - 评论正文（不含签名）
 * @returns 返回评论 ID
 */
export async function postOrUpdateComment(
  octokit: Octokit,
  repo: Repo,
  issueNumber: number,
  body: string
): Promise<number> {
  const taggedBody = `${config.bot.signature}\n${body}`;
  const existing = await findBotComment(octokit, repo, issueNumber);

  if (existing) {
    await octokit.issues.updateComment({
      ...repo,
      comment_id: existing.id,
      body: taggedBody,
    });
    return existing.id;
  }

  const { data } = await octokit.issues.createComment({
    ...repo,
    issue_number: issueNumber,
    body: taggedBody,
  });
  return data.id;
}

/**
 * 发布审查中的占位评论
 *
 * @param octokit - GitHub API 客户端
 * @param repo - 仓库信息 { owner, repo }
 * @param issueNumber - Issue/PR 编号
 * @returns 返回评论 ID
 */
export async function postPendingComment(
  octokit: Octokit,
  repo: Repo,
  issueNumber: number
): Promise<number> {
  return postOrUpdateComment(
    octokit,
    repo,
    issueNumber,
    `${config.bot.headerPrefix}\n\n⏳ Moonshot AI 正在审查此 PR，请稍候...`
  );
}

/**
 * 发布审查完成的报告
 *
 * @param octokit - GitHub API 客户端
 * @param repo - 仓库信息 { owner, repo }
 * @param issueNumber - Issue/PR 编号
 * @param report - 审查报告正文
 * @param extra - 可选的附加内容（如统计信息）
 * @returns 返回评论 ID
 */
export async function postReviewReport(
  octokit: Octokit,
  repo: Repo,
  issueNumber: number,
  report: string,
  extra?: string
): Promise<number> {
  const header = `${config.bot.headerPrefix}\n\n> 由 Moonshot AI 自动生成，仅供参考。\n\n---\n\n`;
  const footer = extra ? `\n\n---\n${extra}` : '';
  return postOrUpdateComment(octokit, repo, issueNumber, header + report + footer);
}

/**
 * 发布审查失败的错误信息
 *
 * @param octokit - GitHub API 客户端
 * @param repo - 仓库信息 { owner, repo }
 * @param issueNumber - Issue/PR 编号
 * @param errorMessage - 错误信息
 * @returns 返回评论 ID
 */
export async function postErrorComment(
  octokit: Octokit,
  repo: Repo,
  issueNumber: number,
  errorMessage: string
): Promise<number> {
  return postOrUpdateComment(
    octokit,
    repo,
    issueNumber,
    `${config.bot.headerPrefix}\n\n❌ **审查失败**\n\n${errorMessage}\n\n请检查 \`MOONSHOT_API_KEY\` 配置是否正确。`
  );
}

/**
 * 删除 bot 的评论
 *
 * @param octokit - GitHub API 客户端
 * @param repo - 仓库信息 { owner, repo }
 * @param issueNumber - Issue/PR 编号
 */
export async function deleteBotComment(
  octokit: Octokit,
  repo: Repo,
  issueNumber: number
): Promise<void> {
  const existing = await findBotComment(octokit, repo, issueNumber);
  if (existing) {
    await octokit.issues.deleteComment({
      ...repo,
      comment_id: existing.id,
    });
  }
}
